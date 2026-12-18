import {
  normalizeRoutes,
  normalizeTimetable,
  normalizeStops,
  normalizeStopDepartures,
} from './mobilibusNormalizers.js';
import {
  OTIMO_RMBH_PROJECT_ID,
  type MobilibusLine,
  type MobilibusMapTile,
  type MobilibusStop,
  type MobilibusStopDepartures,
  type MobilibusTimetable,
} from '../domain/mobilibusTypes.js';
import {
  AppError,
  BadGatewayError,
  BadRequestError,
  GatewayTimeoutError,
  NotFoundError,
} from './errors.js';
import { createCircuitBreaker } from './circuitBreaker.js';

export const MOBILIBUS_BASE_URL = 'https://ss7u5urlxs.singularcdn.net.br/api/';
export const MOBILIBUS_CATALOG_CACHE_TTL_MS = 30 * 60 * 1000;
export const MOBILIBUS_TIMETABLE_CACHE_TTL_MS = 5 * 60 * 1000;
export const MOBILIBUS_STOPS_CACHE_TTL_MS = 30 * 60 * 1000;
export const MOBILIBUS_DEPARTURES_CACHE_TTL_MS = 15 * 1000;

const DEFAULT_TIMEOUT_MS = 8_000;

export interface MobilibusHttpResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

export type MobilibusHttpTransport = (
  input: string,
  init: RequestInit,
) => Promise<MobilibusHttpResponse>;

export interface MobilibusClock {
  now(): number;
}

export interface MobilibusClientOptions {
  transport?: MobilibusHttpTransport;
  clock?: MobilibusClock;
  timeoutMs?: number;
  baseUrl?: string;
}

export interface MobilibusClient {
  searchLines(query: string): Promise<MobilibusLine[]>;
  getTimetable(projectId: number, routeId: number): Promise<MobilibusTimetable>;
  getStopsInTile(projectId: number, tile: MobilibusMapTile): Promise<MobilibusStop[]>;
  getDepartures(projectId: number, stopId: number): Promise<MobilibusStopDepartures>;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR');
}

function defaultTransport(input: string, init: RequestInit): Promise<MobilibusHttpResponse> {
  return fetch(input, init);
}

function defaultClock(): MobilibusClock {
  return { now: () => Date.now() };
}

function trimBaseUrl(baseUrl: string): string {
  return baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
}

function buildPath(baseUrl: string, resource: string, params: Record<string, number>): string {
  const searchParams = new URLSearchParams(
    Object.entries(params).map(([key, value]) => [key, String(value)]),
  );

  return `${trimBaseUrl(baseUrl)}${resource}?${searchParams.toString()}`;
}

function buildStopsPath(baseUrl: string, projectId: number, tile: MobilibusMapTile): string {
  return `${trimBaseUrl(baseUrl)}stops?project_id=${projectId}&tile=${tile.x},${tile.y},${tile.zoom}`;
}

export function createMobilibusClient(options: MobilibusClientOptions = {}): MobilibusClient {
  const transport = options.transport ?? defaultTransport;
  const clock = options.clock ?? defaultClock();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const baseUrl = options.baseUrl ?? MOBILIBUS_BASE_URL;

  let catalogCache: CacheEntry<MobilibusLine[]> | null = null;
  let catalogRequest: Promise<MobilibusLine[]> | null = null;
  const timetableCache = new Map<string, CacheEntry<MobilibusTimetable>>();
  const timetableRequests = new Map<string, Promise<MobilibusTimetable>>();
  const stopsCache = new Map<string, CacheEntry<MobilibusStop[]>>();
  const stopsRequests = new Map<string, Promise<MobilibusStop[]>>();
  const departuresCache = new Map<string, CacheEntry<MobilibusStopDepartures>>();
  const departuresRequests = new Map<string, Promise<MobilibusStopDepartures>>();
  const breaker = createCircuitBreaker('Mobilibus', { now: () => clock.now() });

  function requestJson(path: string, resource: string): Promise<unknown> {
    return breaker.run(() => fetchJson(path, resource));
  }

  async function fetchJson(path: string, resource: string): Promise<unknown> {
    const controller = new AbortController();
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const timeout = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        controller.abort();
        reject(new GatewayTimeoutError('Mobilibus não respondeu no tempo esperado'));
      }, timeoutMs);
    });

    try {
      let response: MobilibusHttpResponse;
      try {
        response = await Promise.race([transport(path, { signal: controller.signal }), timeout]);
      } catch (error) {
        if (error instanceof AppError) {
          throw error;
        }

        if (error instanceof Error && error.name === 'AbortError') {
          throw new GatewayTimeoutError('Mobilibus não respondeu no tempo esperado', error);
        }

        throw new BadGatewayError(`Falha ao consultar a Mobilibus para ${resource}`, error);
      }

      if (!response.ok) {
        if (response.status === 404) {
          throw new NotFoundError('Recurso Mobilibus não encontrado');
        }

        throw new BadGatewayError(`Mobilibus respondeu com HTTP ${response.status}`);
      }

      try {
        return await response.json();
      } catch (error) {
        throw new BadGatewayError(`Resposta de ${resource} da Mobilibus inválida`, error);
      }
    } finally {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
      }
    }
  }

  async function loadCatalog(): Promise<MobilibusLine[]> {
    const now = clock.now();
    if (catalogCache && now < catalogCache.expiresAt) {
      return catalogCache.value;
    }

    if (catalogRequest) {
      return catalogRequest;
    }

    const request = requestJson(
      buildPath(baseUrl, 'routes', { project_id: OTIMO_RMBH_PROJECT_ID }),
      'linhas',
    )
      .then(normalizeRoutes)
      .then(lines => {
        catalogCache = {
          value: lines,
          expiresAt: clock.now() + MOBILIBUS_CATALOG_CACHE_TTL_MS,
        };
        return lines;
      });

    catalogRequest = request;

    try {
      return await request;
    } finally {
      if (catalogRequest === request) {
        catalogRequest = null;
      }
    }
  }

  async function searchLines(query: string): Promise<MobilibusLine[]> {
    const trimmedQuery = query.trim();
    if (Array.from(trimmedQuery).length < 2) {
      throw new BadRequestError('A consulta deve ter pelo menos dois caracteres');
    }

    const normalizedQuery = normalizeSearchText(trimmedQuery);
    const lines = await loadCatalog();

    return lines.filter(line =>
      [line.shortName, line.name].some(value =>
        normalizeSearchText(value).includes(normalizedQuery),
      ),
    );
  }

  async function getTimetable(projectId: number, routeId: number): Promise<MobilibusTimetable> {
    if (projectId !== OTIMO_RMBH_PROJECT_ID) {
      throw new BadRequestError('Projeto Mobilibus não suportado');
    }

    if (!Number.isSafeInteger(routeId) || routeId <= 0) {
      throw new BadRequestError('Rota Mobilibus inválida');
    }

    const key = `${projectId}:${routeId}`;
    const cached = timetableCache.get(key);
    if (cached && clock.now() < cached.expiresAt) {
      return cached.value;
    }

    const pending = timetableRequests.get(key);
    if (pending) {
      return pending;
    }

    const request = requestJson(
      buildPath(baseUrl, 'timetable', { project_id: projectId, route_id: routeId }),
      'horários',
    )
      .then(payload => normalizeTimetable(payload, projectId, routeId))
      .then(timetable => {
        timetableCache.set(key, {
          value: timetable,
          expiresAt: clock.now() + MOBILIBUS_TIMETABLE_CACHE_TTL_MS,
        });
        return timetable;
      });

    timetableRequests.set(key, request);

    try {
      return await request;
    } finally {
      if (timetableRequests.get(key) === request) {
        timetableRequests.delete(key);
      }
    }
  }

  async function getStopsInTile(
    projectId: number,
    tile: MobilibusMapTile,
  ): Promise<MobilibusStop[]> {
    if (projectId !== OTIMO_RMBH_PROJECT_ID) {
      throw new BadRequestError('Projeto Mobilibus não suportado');
    }

    if (
      !Number.isSafeInteger(tile.x) ||
      tile.x < 0 ||
      !Number.isSafeInteger(tile.y) ||
      tile.y < 0 ||
      !Number.isSafeInteger(tile.zoom) ||
      tile.zoom < 14 ||
      tile.zoom > 20
    ) {
      throw new BadRequestError('Tile Mobilibus inválido');
    }

    const key = `${projectId}:${tile.x},${tile.y},${tile.zoom}`;
    const cached = stopsCache.get(key);
    if (cached && clock.now() < cached.expiresAt) {
      return cached.value;
    }

    const pending = stopsRequests.get(key);
    if (pending) {
      return pending;
    }

    const request = requestJson(buildStopsPath(baseUrl, projectId, tile), 'pontos')
      .then(payload => normalizeStops(payload, projectId))
      .then(stops => {
        stopsCache.set(key, {
          value: stops,
          expiresAt: clock.now() + MOBILIBUS_STOPS_CACHE_TTL_MS,
        });
        return stops;
      });

    stopsRequests.set(key, request);

    try {
      return await request;
    } finally {
      if (stopsRequests.get(key) === request) {
        stopsRequests.delete(key);
      }
    }
  }

  async function getDepartures(
    projectId: number,
    stopId: number,
  ): Promise<MobilibusStopDepartures> {
    if (projectId !== OTIMO_RMBH_PROJECT_ID) {
      throw new BadRequestError('Projeto Mobilibus não suportado');
    }

    if (!Number.isSafeInteger(stopId) || stopId <= 0) {
      throw new BadRequestError('Ponto Mobilibus inválido');
    }

    const key = `${projectId}:${stopId}`;
    const cached = departuresCache.get(key);
    if (cached && clock.now() < cached.expiresAt) {
      return cached.value;
    }

    const pending = departuresRequests.get(key);
    if (pending) {
      return pending;
    }

    const request = requestJson(
      buildPath(baseUrl, 'departures', { stop_id: stopId, project_id: projectId }),
      'partidas',
    )
      .then(payload => normalizeStopDepartures(payload, projectId, stopId))
      .then(result => {
        departuresCache.set(key, {
          value: result,
          expiresAt: clock.now() + MOBILIBUS_DEPARTURES_CACHE_TTL_MS,
        });
        return result;
      });

    departuresRequests.set(key, request);

    try {
      return await request;
    } finally {
      if (departuresRequests.get(key) === request) {
        departuresRequests.delete(key);
      }
    }
  }

  return { searchLines, getTimetable, getStopsInTile, getDepartures };
}
