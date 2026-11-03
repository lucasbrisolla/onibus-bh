import {
  OTIMO_RMBH_NETWORK,
  OTIMO_RMBH_PROJECT_ID,
  type MobilibusLine,
  type MobilibusDeparture,
  type MobilibusPlannedDirection,
  type MobilibusPlannedService,
  type MobilibusStop,
  type MobilibusStopDepartures,
  type MobilibusTimetable,
} from '../domain/mobilibusTypes.js';
import { BadGatewayError, NotFoundError } from './errors.js';

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readPositiveInteger(record: UnknownRecord, key: string): number | null {
  const value = record[key];
  const parsed =
    typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;

  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return null;
  }

  return parsed;
}

function readRequiredString(record: UnknownRecord, key: string): string | null {
  const value = record[key];

  if (typeof value !== 'string' || !value.trim()) {
    return null;
  }

  return value.trim();
}

function readOptionalFare(record: UnknownRecord): number | null {
  const value = record.price;

  if (value === null || value === undefined || value === '') {
    return null;
  }

  const fare = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(fare) && fare >= 0 ? fare : null;
}

function normalizeRoute(record: unknown): MobilibusLine | null {
  if (!isRecord(record)) {
    return null;
  }

  const routeId = readPositiveInteger(record, 'routeId');
  const shortName = readRequiredString(record, 'shortName');
  const name = readRequiredString(record, 'longName');

  if (routeId === null || shortName === null || name === null) {
    return null;
  }

  return {
    projectId: OTIMO_RMBH_PROJECT_ID,
    routeId,
    shortName,
    name,
    network: OTIMO_RMBH_NETWORK,
    fare: readOptionalFare(record),
  };
}

export function normalizeRoutes(payload: unknown): MobilibusLine[] {
  if (!Array.isArray(payload)) {
    throw new BadGatewayError('Resposta de linhas da Mobilibus inválida');
  }

  return payload.map(normalizeRoute).filter((line): line is MobilibusLine => line !== null);
}

function readDescription(record: UnknownRecord, fallback: string): string {
  const value = record.desc;
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

function normalizeDepartures(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap(item => {
    if (!isRecord(item) || typeof item.dep !== 'string' || !item.dep.trim()) {
      return [];
    }

    return [item.dep.trim()];
  });
}

function normalizeServices(value: unknown): MobilibusPlannedService[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap(item => {
    if (!isRecord(item)) {
      return [];
    }

    return [
      {
        name: readDescription(item, 'Serviço não informado'),
        departures: normalizeDepartures(item.departures),
      },
    ];
  });
}

function normalizeDirections(value: unknown): MobilibusPlannedDirection[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap(item => {
    if (!isRecord(item)) {
      return [];
    }

    return [
      {
        name: readDescription(item, 'Sentido não informado'),
        services: normalizeServices(item.services),
      },
    ];
  });
}

export function normalizeTimetable(
  payload: unknown,
  projectId: number,
  routeId: number,
): MobilibusTimetable {
  if (!Array.isArray(payload)) {
    throw new BadGatewayError('Resposta de horários da Mobilibus inválida');
  }

  if (payload.length === 0) {
    throw new NotFoundError('Linha Mobilibus não encontrada');
  }

  if (!payload.some(isRecord)) {
    throw new BadGatewayError('Resposta de horários da Mobilibus inválida');
  }

  const route = payload.find(
    (item): item is UnknownRecord =>
      isRecord(item) && readPositiveInteger(item, 'routeId') === routeId,
  );

  if (!route) {
    throw new NotFoundError('Linha Mobilibus não encontrada');
  }

  if (!isRecord(route.timetable)) {
    return { projectId, routeId, directions: [] };
  }

  return {
    projectId,
    routeId,
    directions: normalizeDirections(route.timetable.directions),
  };
}

function readOptionalString(record: UnknownRecord, key: string): string | null {
  const value = record[key];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function readOptionalFiniteNumber(record: UnknownRecord, key: string): number | null {
  const value = record[key];
  const parsed =
    typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeStop(record: unknown, projectId: number): MobilibusStop | null {
  if (!isRecord(record)) {
    return null;
  }

  const stopId = readPositiveInteger(record, 'stopId');
  const latitude = readOptionalFiniteNumber(record, 'lat');
  const longitude = readOptionalFiniteNumber(record, 'lng');
  const name = readRequiredString(record, 'name');

  if (
    stopId === null ||
    latitude === null ||
    longitude === null ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180 ||
    name === null
  ) {
    return null;
  }

  return {
    projectId,
    stopId,
    latitude,
    longitude,
    name,
    code: readOptionalString(record, 'code'),
    address: readOptionalString(record, 'address'),
    bearing: readOptionalFiniteNumber(record, 'bearing'),
  };
}

export function normalizeStops(payload: unknown, projectId: number): MobilibusStop[] {
  const entries = Array.isArray(payload)
    ? payload
    : isRecord(payload) && Array.isArray(payload.stops)
      ? payload.stops
      : null;

  if (!entries) {
    throw new BadGatewayError('Resposta de pontos da Mobilibus inválida');
  }

  return entries
    .map(item => normalizeStop(item, projectId))
    .filter((stop): stop is MobilibusStop => stop !== null);
}

function readOptionalVehicleId(record: UnknownRecord): string | null {
  const value = record.vehicleId;

  if (typeof value === 'string' && value.trim()) {
    return value.trim();
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }

  return null;
}

function normalizeDeparture(
  record: unknown,
  trip: UnknownRecord,
  projectId: number,
  stopId: number,
): MobilibusDeparture | null {
  if (!isRecord(record)) {
    return null;
  }

  const routeId = readPositiveInteger(trip, 'routeId');
  const shortName = readRequiredString(trip, 'shortName');
  const scheduledTime = readRequiredString(record, 'time');

  if (routeId === null || shortName === null || scheduledTime === null) {
    return null;
  }

  const vehicleId = readOptionalVehicleId(record);
  const positionAge = readOptionalFiniteNumber(record, 'positionAge');
  const gpsTime = readOptionalString(record, 'gpsTime');

  return {
    projectId,
    stopId,
    routeId,
    shortName,
    lineName: readRequiredString(trip, 'longName') ?? shortName,
    headsign: readRequiredString(trip, 'headsign') ?? 'Destino não informado',
    color: readOptionalString(trip, 'color'),
    scheduledTime,
    nextDay: record.nextDay === true,
    vehicleId,
    positionAge,
    gpsTime,
    bearing: readOptionalFiniteNumber(record, 'bearing'),
    delay: readOptionalFiniteNumber(record, 'delay'),
    realtime: vehicleId !== null || positionAge !== null || gpsTime !== null,
  };
}

export function normalizeStopDepartures(
  payload: unknown,
  projectId: number,
  stopId: number,
): MobilibusStopDepartures {
  if (!isRecord(payload) || !Array.isArray(payload.trips)) {
    throw new BadGatewayError('Resposta de partidas da Mobilibus inválida');
  }

  const departures: MobilibusDeparture[] = [];
  for (const tripValue of payload.trips) {
    if (!isRecord(tripValue) || !Array.isArray(tripValue.departures)) {
      continue;
    }

    for (const departure of tripValue.departures) {
      const normalized = normalizeDeparture(departure, tripValue, projectId, stopId);
      if (normalized) {
        departures.push(normalized);
      }
    }
  }

  return {
    projectId,
    stopId,
    stopName: readRequiredString(payload, 'stopName') ?? 'Ponto Mobilibus',
    referenceTime: readOptionalFiniteNumber(payload, 'time'),
    departures,
  };
}
