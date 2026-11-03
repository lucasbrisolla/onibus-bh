import { createServer } from 'node:http';
import { expect, test } from '@playwright/test';
import { createMobilibusClient } from '../src/server/mobilibusClient';
import { createApiOperations } from '../src/server/apiOperations';
import { resolveLocalApiRequest } from '../src/server/localApiRouter';
import { createVercelApiHandler } from '../src/server/vercelApiAdapter';
import { mockMapTiles } from './helpers';

const rawPayloads: Record<string, unknown> = {
  routes: [
    {
      routeId: '572385',
      shortName: '2890',
      longName: 'São João / Cidade Industrial',
      price: '8.45',
    },
    { routeId: -1, shortName: 'inválida' },
    null,
  ],
  timetable: [
    {
      routeId: 572385,
      timetable: {
        directions: [
          {
            desc: ' Ida ',
            services: [
              { desc: ' Dias úteis ', departures: [{ dep: '09:30' }, { dep: ' ' }, null] },
            ],
          },
        ],
      },
    },
  ],
  stops: {
    stops: [
      {
        stopId: '15192689',
        projectId: 999,
        name: 'Ponto de integração',
        lat: '-19.9162',
        lng: '-43.9958',
        code: 'P-01',
        address: 'Avenida do Contorno, 20',
      },
      { stopId: 2, name: 'Coordenada inválida', lat: 100, lng: -43 },
    ],
  },
  departures: {
    stopName: 'Ponto de integração',
    time: 0,
    trips: [
      {
        routeId: '572385',
        shortName: '2890',
        longName: 'São João / Cidade Industrial',
        headsign: 'Cidade Industrial',
        departures: [
          { time: '09:30', nextDay: false },
          { time: '10:15', vehicleId: 42, positionAge: '5' },
          { time: '' },
        ],
      },
      null,
    ],
  },
};

for (const adapter of ['local', 'vercel'] as const) {
  test(`Mobilibus normaliza payloads brutos, preserva cache e serve a interface via ${adapter}`, async ({
    page,
  }, info) => {
    let now = 0;
    let invalidDepartures = false;
    const upstream: string[] = [];
    const client = createMobilibusClient({
      clock: { now: () => now },
      transport: async input => {
        const url = new URL(input);
        const resource = url.pathname.split('/').at(-1) ?? '';
        upstream.push(input);
        return {
          ok: true,
          status: 200,
          json: async () =>
            invalidDepartures && resource === 'departures' ? {} : rawPayloads[resource],
        };
      },
    });
    const operations = createApiOperations(client);
    const vercel = createVercelApiHandler(operations);
    const server = createServer(async (request, response) => {
      response.setHeader('content-type', 'application/json');
      if (adapter === 'vercel') {
        await vercel(
          { method: request.method, url: request.url, query: {} },
          {
            status(code) {
              response.statusCode = code;
              return {
                json(body) {
                  response.end(JSON.stringify(body));
                },
              };
            },
          },
        );
      } else {
        const result = await resolveLocalApiRequest({
          method: request.method,
          url: request.url,
          handlers: operations,
        });
        response.statusCode = result?.status ?? 404;
        response.end(JSON.stringify(result?.body ?? {}));
      }
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string')
      throw new Error('Servidor de contrato indisponível');
    try {
      await mockMapTiles(page);
      await page.route('**/api/**', async route => {
        const url = new URL(route.request().url());
        if (!url.pathname.startsWith('/api/mobilibus/'))
          return route.fulfill({ json: { predictions: [], stops: [] } });
        const response = await route.fetch({
          url: `http://127.0.0.1:${address.port}${url.pathname}${url.search}`,
        });
        await route.fulfill({ response });
      });
      await page.goto('/');
      const readResources = () =>
        page.evaluate(async () => {
          const api = await import('/src/services/apiClient.ts');
          const line = { projectId: 501, routeId: 572385 };
          const stop = { projectId: 501, stopId: 15192689 };
          return Promise.all([
            api.fetchMobilibusLines('SAO'),
            api.fetchMobilibusTimetable(line),
            api.fetchMobilibusStops(501, { x: 1, y: 2, zoom: 14 }),
            api.fetchMobilibusDepartures(stop),
          ]);
        });
      const [first, concurrent] = await Promise.all([readResources(), readResources()]);
      expect(concurrent).toEqual(first);
      expect(first[0]).toEqual([
        {
          projectId: 501,
          routeId: 572385,
          shortName: '2890',
          name: 'São João / Cidade Industrial',
          network: 'Ótimo/RMBH',
          fare: 8.45,
        },
      ]);
      expect(first[1]).toEqual({
        projectId: 501,
        routeId: 572385,
        directions: [{ name: 'Ida', services: [{ name: 'Dias úteis', departures: ['09:30'] }] }],
      });
      expect(first[2]).toHaveLength(1);
      expect(first[2][0]).toMatchObject({
        projectId: 501,
        stopId: 15192689,
        latitude: -19.9162,
        longitude: -43.9958,
        bearing: null,
      });
      expect(first[3].departures).toHaveLength(2);
      expect(first[3].departures[0]).toMatchObject({
        projectId: 501,
        stopId: 15192689,
        routeId: 572385,
        scheduledTime: '09:30',
        vehicleId: null,
        realtime: false,
      });
      expect(first[3].departures[1]).toMatchObject({
        vehicleId: '42',
        positionAge: 5,
        realtime: true,
      });
      const counts = () =>
        ['routes', 'timetable', 'stops', 'departures'].map(
          resource => upstream.filter(url => new URL(url).pathname.endsWith(`/${resource}`)).length,
        );
      expect(counts()).toEqual([1, 1, 1, 1]);
      now = 15_000;
      expect(await readResources()).toEqual(first);
      expect(counts()).toEqual([1, 1, 1, 2]);
      now = 300_000;
      await readResources();
      expect(counts()).toEqual([1, 2, 1, 3]);
      now = 1_800_000;
      await readResources();
      expect(counts()).toEqual([2, 3, 2, 4]);
      invalidDepartures = true;
      const malformed = await page.evaluate(async () => {
        const response = await fetch('/api/mobilibus/projetos/501/pontos/999/partidas');
        return { status: response.status, body: await response.json() };
      });
      expect(malformed).toEqual({
        status: 502,
        body: {
          error: { code: 'bad_gateway', message: 'Resposta de partidas da Mobilibus inválida' },
        },
      });
      invalidDepartures = false;
      await page
        .getByRole('navigation', { name: 'Navegação principal', exact: true })
        .getByRole('button', { name: 'Ótimo', exact: true })
        .click();
      await page.locator('.mobilibus-map-panel .leaflet-marker-icon').click();
      await expect(
        page.getByRole('heading', { name: 'Ponto de integração', exact: true }),
      ).toBeVisible();
      await expect(page.getByText('Programado', { exact: true }).first()).toBeVisible();
      await page.screenshot({ path: info.outputPath(`mobilibus-${adapter}.png`), fullPage: true });
      await info.attach('contratos-e-upstream.json', {
        body: JSON.stringify({ adapter, normalized: first, malformed, upstream }, null, 2),
        contentType: 'application/json',
      });
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) =>
        server.close(error => (error ? reject(error) : resolve())),
      );
    }
  });
}
