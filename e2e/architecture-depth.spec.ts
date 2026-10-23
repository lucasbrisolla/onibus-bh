import { writeFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { mockMapTiles } from './helpers';

const alertSettings = {
  stopCode: '13566',
  lineCode: '8350',
  variantFilter: 'qualquer',
  minutesBefore: 7,
  enabled: false,
  lastNotifiedPredictionId: null,
};

const predictions = [
  {
    id: '8350-live-40743',
    lineCode: '8350',
    description: 'Estação Barreiro / Estação São Gabriel',
    destination: 'Estação São Gabriel',
    minutes: 5,
    queryTime: null,
    serviceId: '53564',
    vehicleId: '40743',
    color: null,
    accessibilityCode: null,
    variant: 'direto',
  },
  {
    id: '8151-live-40744',
    lineCode: '8151',
    description: 'Estação Barreiro / Centro',
    destination: 'Centro',
    minutes: 17,
    queryTime: null,
    serviceId: '53565',
    vehicleId: '40744',
    color: null,
    accessibilityCode: null,
    variant: 'direto',
  },
];

const currentRoute = [
  { latitude: -19.916136, longitude: -43.99563 },
  { latitude: -19.9152, longitude: -43.9948 },
  { latitude: -19.914713, longitude: -43.993678 },
];

const obsoleteRoute = [
  { latitude: -19.9201, longitude: -43.9901 },
  { latitude: -19.9194, longitude: -43.9897 },
  { latitude: -19.9186, longitude: -43.9892 },
];

const vehicleUpdateRoute = [
  { latitude: -19.9168, longitude: -43.9961 },
  { latitude: -19.9158, longitude: -43.9951 },
  { latitude: -19.9149, longitude: -43.9939 },
];

const currentVehicles = [
  {
    latitude: -19.9154,
    longitude: -43.9949,
    color: null,
    lineCode: '8151',
    vehicleId: '40744',
    bearing: 45,
  },
];

const gpsAreaStop = {
  code: 'gps-area',
  publicCode: '50101',
  latitude: -19.9162,
  longitude: -43.9945,
  description: 'Rua da Área do GPS, 123',
  color: null,
};

const mapAreaStop = {
  code: 'map-area',
  publicCode: '50102',
  latitude: -19.9159,
  longitude: -43.9942,
  description: 'Rua da Área do Mapa, 456',
  color: null,
};

const initialVehicle = {
  latitude: -19.9154,
  longitude: -43.9949,
  color: null,
  lineCode: '8350',
  vehicleId: '40743',
  bearing: 45,
};

const updatedVehicle = {
  ...initialVehicle,
  latitude: -19.9149,
  longitude: -43.9943,
  bearing: 70,
};

test('respostas antigas de itinerário não substituem os dados do ônibus selecionado', async ({
  page,
  context,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await context.addInitScript(
    ({ settings }) => {
      localStorage.setItem('onibus-bh-theme', 'light');
      localStorage.setItem('onibus-bh-alert-settings', JSON.stringify(settings));
    },
    { settings: alertSettings },
  );
  await mockMapTiles(page);

  let oldRouteRequestCount = 0;
  let markFirstOldRouteStarted = () => {};
  const firstOldRouteStarted = new Promise<void>(resolve => {
    markFirstOldRouteStarted = resolve;
  });
  let markSecondOldRouteStarted = () => {};
  const secondOldRouteStarted = new Promise<void>(resolve => {
    markSecondOldRouteStarted = resolve;
  });
  let releaseOldSuccess = () => {};
  const oldSuccessGate = new Promise<void>(resolve => {
    releaseOldSuccess = resolve;
  });
  let releaseOldFailure = () => {};
  const oldFailureGate = new Promise<void>(resolve => {
    releaseOldFailure = resolve;
  });

  await page.route('**/api/**', async route => {
    const pathname = new URL(route.request().url()).pathname;
    let body: unknown = {};

    if (pathname === '/api/paradas/13566/previsoes') {
      body = { predictions };
    } else if (pathname === '/api/itinerarios/53564') {
      const requestIndex = oldRouteRequestCount++;
      if (requestIndex === 0) {
        markFirstOldRouteStarted();
        await oldSuccessGate;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ route: obsoleteRoute }),
        });
      } else {
        markSecondOldRouteStarted();
        await oldFailureGate;
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: { message: 'Falha tardia do itinerário anterior.' } }),
        });
      }
      return;
    } else if (pathname === '/api/itinerarios/53565') {
      body = { route: currentRoute };
    } else if (pathname === '/api/itinerarios/53565/veiculos') {
      body = { vehicles: currentVehicles };
    } else if (pathname.endsWith('/veiculos')) {
      body = { vehicles: [] };
    } else if (pathname === '/api/paradas/proximas') {
      body = { stops: [] };
    } else if (pathname.includes('/mobilibus/projetos/501/pontos')) {
      body = { stops: [] };
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  });

  await page.goto('/');
  await firstOldRouteStarted;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await secondOldRouteStarted;

  const currentRouteResponse = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === '/api/itinerarios/53565';
  });
  const currentVehiclesResponse = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === '/api/itinerarios/53565/veiculos';
  });
  await page.getByRole('button', { name: /8151 para Centro/ }).click();
  const [routeResponse, vehiclesResponse] = await Promise.all([
    currentRouteResponse,
    currentVehiclesResponse,
  ]);
  expect(routeResponse.ok()).toBe(true);
  expect(vehiclesResponse.ok()).toBe(true);

  const selectedVehicleTooltip = page.locator('.leaflet-tooltip.map-vehicle-tooltip').first();
  await expect(selectedVehicleTooltip).toBeVisible();
  await expect(selectedVehicleTooltip).toContainText('8151');
  await expect(page.locator('path.map-route-base-path')).toHaveCount(1);

  const selectedRoutePath = page.locator('path.map-route-base-path');
  const selectedRouteGeometry = await selectedRoutePath.getAttribute('d');
  if (!selectedRouteGeometry) throw new Error('Geometria do itinerário selecionado ausente.');

  const oldSuccessfulRouteResponse = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === '/api/itinerarios/53564' && response.status() === 200;
  });
  releaseOldSuccess();
  await oldSuccessfulRouteResponse;
  await page.waitForTimeout(100);

  await expect(selectedVehicleTooltip).toBeVisible();
  await expect(selectedVehicleTooltip).toContainText('8151');
  await expect(selectedRoutePath).toHaveAttribute('d', selectedRouteGeometry);

  const oldFailedRouteResponse = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === '/api/itinerarios/53564' && response.status() === 500;
  });
  releaseOldFailure();
  await oldFailedRouteResponse;
  await page.waitForTimeout(100);

  await expect(selectedVehicleTooltip).toBeVisible();
  await expect(selectedVehicleTooltip).toContainText('8151');
  await expect(selectedRoutePath).toHaveAttribute('d', selectedRouteGeometry);
  await page.screenshot({
    path: testInfo.outputPath('itinerario-atual-apos-respostas-antigas.png'),
    fullPage: true,
  });
});

test('respostas antigas do GPS não substituem a área vigente do mapa', async ({
  page,
  context,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await context.grantPermissions(['geolocation'], { origin: 'http://127.0.0.1:4173' });
  await context.setGeolocation({ latitude: -19.9162, longitude: -43.9945 });
  await context.addInitScript(
    ({ settings }) => {
      localStorage.setItem('onibus-bh-theme', 'light');
      localStorage.setItem('onibus-bh-alert-settings', JSON.stringify(settings));
    },
    { settings: alertSettings },
  );
  await mockMapTiles(page);

  let nearbyRequestCount = 0;
  let treatNextNearbyRequestAsGpsFailure = false;
  let markGpsRequestStarted = () => {};
  const gpsRequestStarted = new Promise<void>(resolve => {
    markGpsRequestStarted = resolve;
  });
  let releaseGpsRequest = () => {};
  const gpsRequestGate = new Promise<void>(resolve => {
    releaseGpsRequest = resolve;
  });
  let markGpsResponseFinished = () => {};
  const gpsResponseFinished = new Promise<void>(resolve => {
    markGpsResponseFinished = resolve;
  });
  let markGpsFailureRequestStarted = () => {};
  const gpsFailureRequestStarted = new Promise<void>(resolve => {
    markGpsFailureRequestStarted = resolve;
  });
  let releaseGpsFailureRequest = () => {};
  const gpsFailureRequestGate = new Promise<void>(resolve => {
    releaseGpsFailureRequest = resolve;
  });
  let markGpsFailureResponseFinished = () => {};
  const gpsFailureResponseFinished = new Promise<void>(resolve => {
    markGpsFailureResponseFinished = resolve;
  });
  let markMapRequestStarted = () => {};
  const mapRequestStarted = new Promise<void>(resolve => {
    markMapRequestStarted = resolve;
  });
  let markMapResponseFinished = () => {};
  const mapResponseFinished = new Promise<void>(resolve => {
    markMapResponseFinished = resolve;
  });

  await page.route('**/api/**', async route => {
    const pathname = new URL(route.request().url()).pathname;

    if (pathname === '/api/paradas/proximas') {
      nearbyRequestCount += 1;
      if (treatNextNearbyRequestAsGpsFailure) {
        treatNextNearbyRequestAsGpsFailure = false;
        markGpsFailureRequestStarted();
        await gpsFailureRequestGate;
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: { message: 'Falha tardia da busca por GPS.' } }),
        });
        markGpsFailureResponseFinished();
        return;
      }

      if (nearbyRequestCount === 1) {
        markGpsRequestStarted();
        await gpsRequestGate;
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ stops: [gpsAreaStop] }),
        });
        markGpsResponseFinished();
        return;
      }

      if (nearbyRequestCount >= 2) {
        markMapRequestStarted();
        const query = new URL(route.request().url()).searchParams;
        const stopAtCurrentArea = {
          ...mapAreaStop,
          latitude: Number(query.get('lat')),
          longitude: Number(query.get('lng')),
        };
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ stops: [stopAtCurrentArea] }),
        });
        markMapResponseFinished();
        return;
      }
    }

    let body: unknown = {};
    if (pathname === '/api/paradas/13566/previsoes') body = { predictions: [] };
    else if (pathname.includes('/mobilibus/projetos/501/pontos')) body = { stops: [] };

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Usar minha localização' }).click();
  await gpsRequestStarted;

  const map = page.locator('.leaflet-container').first();
  const mapBox = await map.boundingBox();
  if (!mapBox) throw new Error('Mapa sem área renderizada para arrastar.');

  const centerX = mapBox.x + mapBox.width / 2;
  const centerY = mapBox.y + mapBox.height / 2;
  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await page.mouse.move(centerX + 140, centerY + 80, { steps: 8 });
  await page.mouse.up();
  await mapRequestStarted;
  await mapResponseFinished;

  const search = page.getByRole('textbox', { name: 'Buscar parada ou endereço' });
  await search.fill('50102');
  const latestAreaResult = page.getByRole('button', { name: /50102/ });
  await expect(latestAreaResult).toBeVisible();
  await page.waitForTimeout(750);
  const areaStatus = page.locator('#map-location-status');
  await expect(areaStatus).toHaveText('Pontos desta área atualizados pelo mapa.');

  releaseGpsRequest();
  await gpsResponseFinished;
  await page.waitForTimeout(100);

  await expect(latestAreaResult).toBeVisible();
  await expect(areaStatus).toHaveText('Pontos desta área atualizados pelo mapa.');

  const locationButton = page.getByRole('button', { name: 'Usar minha localização' });
  await expect(locationButton).toBeEnabled();
  treatNextNearbyRequestAsGpsFailure = true;
  await locationButton.click();
  await gpsFailureRequestStarted;

  const nextMapAreaResponse = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === '/api/paradas/proximas' && response.ok();
  });
  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await page.mouse.move(centerX + 100, centerY + 60, { steps: 8 });
  await page.mouse.up();
  await nextMapAreaResponse;

  const failedGpsResponse = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === '/api/paradas/proximas' && response.status() === 500;
  });
  releaseGpsFailureRequest();
  await failedGpsResponse;
  await gpsFailureResponseFinished;
  await page.waitForTimeout(100);

  await expect(latestAreaResult).toBeVisible();
  await expect(areaStatus).toHaveText('Pontos desta área atualizados pelo mapa.');
  await page.screenshot({
    path: testInfo.outputPath('area-atual-apos-respostas-tardias-do-gps.png'),
    fullPage: true,
  });
});

test('uma atualização de veículo preserva no mapa as paradas e a rota inalteradas', async ({
  page,
  context,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await context.addInitScript(
    ({ settings }) => {
      localStorage.setItem('onibus-bh-theme', 'light');
      localStorage.setItem('onibus-bh-alert-settings', JSON.stringify(settings));
    },
    { settings: alertSettings },
  );
  await mockMapTiles(page);

  let vehicleResponseCount = 0;
  let updateVehicleOnNextRequest = false;
  await page.route('**/api/**', async route => {
    const pathname = new URL(route.request().url()).pathname;
    let body: unknown = {};

    if (pathname === '/api/paradas/13566/previsoes') {
      body = { predictions };
    } else if (pathname === '/api/itinerarios/53565') {
      body = { route: currentRoute };
    } else if (pathname === '/api/itinerarios/53565/veiculos') {
      body = { vehicles: currentVehicles };
    } else if (pathname === '/api/itinerarios/53564') {
      body = { route: vehicleUpdateRoute };
    } else if (pathname === '/api/itinerarios/53564/veiculos') {
      vehicleResponseCount += 1;
      body = {
        vehicles: [updateVehicleOnNextRequest ? updatedVehicle : initialVehicle],
      };
    } else if (pathname === '/api/paradas/proximas') {
      body = { stops: [] };
    } else if (pathname.includes('/mobilibus/projetos/501/pontos')) {
      body = { stops: [] };
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(body),
    });
  });

  await page.goto('/');

  const stopSelector =
    '.leaflet-marker-icon[title="Rod Anel Rodoviário Celso Mello Azevedo, 11749"]';
  const routeSelector = 'path.map-route-base-path';
  const vehicleSelector = '.leaflet-marker-icon[title="8350 - 40743"]';
  const selectedVehicleTooltip = page.locator('.leaflet-tooltip.map-vehicle-tooltip').first();
  await expect(page.locator(stopSelector)).toHaveCount(1);
  await expect(page.locator(routeSelector)).toHaveCount(1);
  await expect(selectedVehicleTooltip).toContainText('8350');

  await page.evaluate(
    ({ stopSelector, routeSelector, vehicleSelector }) => {
      const trackingWindow = window as Window & {
        __mapStopBeforeUpdate?: Element;
        __mapRouteBeforeUpdate?: Element;
        __mapVehicleBeforeUpdate?: Element;
      };
      const stop = document.querySelector(stopSelector);
      const route = document.querySelector(routeSelector);
      const vehicle = document.querySelector(vehicleSelector);
      if (!stop || !route || !vehicle) {
        throw new Error('Camadas de parada, rota ou veículo não encontradas.');
      }
      trackingWindow.__mapStopBeforeUpdate = stop;
      trackingWindow.__mapRouteBeforeUpdate = route;
      trackingWindow.__mapVehicleBeforeUpdate = vehicle;
    },
    { stopSelector, routeSelector, vehicleSelector },
  );

  const nextVehicleResponse = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === '/api/itinerarios/53564/veiculos';
  });
  const startedAt = Date.now();
  updateVehicleOnNextRequest = true;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  const vehicleResponse = await nextVehicleResponse;
  expect(vehicleResponse.ok()).toBe(true);

  await expect(selectedVehicleTooltip).toContainText('8350');
  await expect(page.locator(stopSelector)).toHaveCount(1);
  await expect(page.locator(routeSelector)).toHaveCount(1);

  const vehicleUpdateLayers = await page.evaluate(
    ({ stopSelector, routeSelector, vehicleSelector }) => {
      const trackingWindow = window as Window & {
        __mapStopBeforeUpdate?: Element;
        __mapRouteBeforeUpdate?: Element;
        __mapVehicleBeforeUpdate?: Element;
      };
      return {
        stop: trackingWindow.__mapStopBeforeUpdate === document.querySelector(stopSelector),
        route: trackingWindow.__mapRouteBeforeUpdate === document.querySelector(routeSelector),
        vehicle:
          trackingWindow.__mapVehicleBeforeUpdate === document.querySelector(vehicleSelector),
      };
    },
    { stopSelector, routeSelector, vehicleSelector },
  );
  await expect(vehicleUpdateLayers).toEqual({ stop: true, route: true, vehicle: false });

  const selectionStartedAt = Date.now();
  await page.evaluate(
    ({ stopSelector, routeSelector, vehicleSelector }) => {
      const trackingWindow = window as Window & {
        __mapStopBeforeSelection?: Element;
        __mapRouteBeforeSelection?: Element;
        __mapVehicleBeforeSelection?: Element;
      };
      const stop = document.querySelector(stopSelector);
      const route = document.querySelector(routeSelector);
      const vehicle = document.querySelector(vehicleSelector);
      if (!stop || !route || !vehicle) {
        throw new Error('Camadas anteriores à seleção não encontradas.');
      }
      trackingWindow.__mapStopBeforeSelection = stop;
      trackingWindow.__mapRouteBeforeSelection = route;
      trackingWindow.__mapVehicleBeforeSelection = vehicle;
    },
    { stopSelector, routeSelector, vehicleSelector },
  );

  const selectedRouteResponse = page.waitForResponse(response => {
    return new URL(response.url()).pathname === '/api/itinerarios/53565';
  });
  const selectedVehiclesResponse = page.waitForResponse(response => {
    return new URL(response.url()).pathname === '/api/itinerarios/53565/veiculos';
  });
  await page.getByRole('button', { name: /8151 para Centro/ }).click();
  const [routeResponse, vehiclesResponse] = await Promise.all([
    selectedRouteResponse,
    selectedVehiclesResponse,
  ]);
  expect(routeResponse.ok()).toBe(true);
  expect(vehiclesResponse.ok()).toBe(true);

  const selectedVehicleSelector = '.leaflet-marker-icon[title="8151 - 40744"]';
  await expect(page.locator(selectedVehicleSelector).first()).toBeVisible();
  const selectionLayers = await page.evaluate(
    ({ stopSelector, routeSelector, selectedVehicleSelector }) => {
      const trackingWindow = window as Window & {
        __mapStopBeforeSelection?: Element;
        __mapRouteBeforeSelection?: Element;
        __mapVehicleBeforeSelection?: Element;
      };
      return {
        stop: trackingWindow.__mapStopBeforeSelection === document.querySelector(stopSelector),
        route: trackingWindow.__mapRouteBeforeSelection === document.querySelector(routeSelector),
        vehicle:
          trackingWindow.__mapVehicleBeforeSelection ===
          document.querySelector(selectedVehicleSelector),
      };
    },
    { stopSelector, routeSelector, selectedVehicleSelector },
  );
  await expect(selectionLayers).toEqual({ stop: true, route: false, vehicle: false });

  const stopUpdateStartedAt = Date.now();
  await page.evaluate(
    ({ stopSelector, routeSelector, selectedVehicleSelector }) => {
      const trackingWindow = window as Window & {
        __mapStopBeforeToggle?: Element;
        __mapRouteBeforeToggle?: Element;
        __mapVehicleBeforeToggle?: Element;
      };
      const stop = document.querySelector(stopSelector);
      const route = document.querySelector(routeSelector);
      const vehicle = document.querySelector(selectedVehicleSelector);
      if (!stop || !route || !vehicle) {
        throw new Error('Camadas anteriores à atualização de paradas não encontradas.');
      }
      trackingWindow.__mapStopBeforeToggle = stop;
      trackingWindow.__mapRouteBeforeToggle = route;
      trackingWindow.__mapVehicleBeforeToggle = vehicle;
    },
    { stopSelector, routeSelector, selectedVehicleSelector },
  );
  const nearbyStopsToggle = page.getByRole('button', { name: 'Mostrar pontos' });
  await nearbyStopsToggle.click();
  await expect(nearbyStopsToggle).toHaveAttribute('aria-pressed', 'false');
  const stopUpdateLayers = await page.evaluate(
    ({ stopSelector, routeSelector, selectedVehicleSelector }) => {
      const trackingWindow = window as Window & {
        __mapStopBeforeToggle?: Element;
        __mapRouteBeforeToggle?: Element;
        __mapVehicleBeforeToggle?: Element;
      };
      return {
        stop: trackingWindow.__mapStopBeforeToggle === document.querySelector(stopSelector),
        route: trackingWindow.__mapRouteBeforeToggle === document.querySelector(routeSelector),
        vehicle:
          trackingWindow.__mapVehicleBeforeToggle ===
          document.querySelector(selectedVehicleSelector),
      };
    },
    { stopSelector, routeSelector, selectedVehicleSelector },
  );
  await expect(stopUpdateLayers).toEqual({ stop: false, route: true, vehicle: true });

  const measurementPath = testInfo.outputPath('medicao-atualizacao-cena.json');
  await writeFile(
    measurementPath,
    JSON.stringify(
      {
        baseline: {
          renderer: 'renderização integral da cena a cada alteração',
          layersRetainedAfterVehicleUpdate: { stop: false, route: false, vehicle: false },
        },
        measurements: [
          {
            change: 'veículo',
            elapsedMs: Date.now() - startedAt,
            retainedLayers: vehicleUpdateLayers,
            vehicleRequests: vehicleResponseCount,
          },
          {
            change: 'seleção e itinerário',
            elapsedMs: Date.now() - selectionStartedAt,
            retainedLayers: selectionLayers,
          },
          {
            change: 'paradas próximas',
            elapsedMs: Date.now() - stopUpdateStartedAt,
            retainedLayers: stopUpdateLayers,
          },
        ],
      },
      null,
      2,
    ),
  );
  await testInfo.attach('medicao-atualizacao-cena.json', {
    path: measurementPath,
    contentType: 'application/json',
  });

  await page.screenshot({
    path: testInfo.outputPath('cena-atualizada-com-camadas-preservadas.png'),
    fullPage: true,
  });
});
