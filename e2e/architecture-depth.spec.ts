import { writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import {
  mapSceneRenderingPolicy,
  type MapSceneRenderingStrategy,
} from '../src/components/mapSceneRenderingPolicy';
import { E2E_ORIGIN } from './server';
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

const routeUpdateRoute = [
  { latitude: -19.9164, longitude: -43.9954 },
  { latitude: -19.9151, longitude: -43.9944 },
  { latitude: -19.9145, longitude: -43.9932 },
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

interface MapRenderMeasurement {
  durationMs: number;
  strategy: MapSceneRenderingStrategy;
  changedLayers: Record<'stops' | 'userLocation' | 'route' | 'vehicles', boolean>;
  renderedLayers: Record<'stops' | 'userLocation' | 'route' | 'vehicles', boolean>;
  featureCounts: {
    stops: number;
    routePaths: number;
    vehicles: number;
    userLocation: number;
  };
}

interface MapSceneRun {
  strategy: MapSceneRenderingStrategy;
  measurements: Array<{
    change: string;
    strategy: MapSceneRenderingStrategy;
    renderDurationMs: number;
    renderDurationSamplesMs: number[];
    rendererCount: number;
    changedLayers: MapRenderMeasurement['changedLayers'];
    renderedLayers: MapRenderMeasurement['renderedLayers'];
    featureCounts: MapRenderMeasurement['featureCounts'];
    retainedLayers: Record<'stop' | 'route' | 'vehicle', boolean>;
  }>;
}

type MapLayerKey = 'stop' | 'route' | 'vehicle';

interface MapLayerSnapshot {
  stop: Element | null;
  route: Element | null;
  vehicle: Element | null;
}

interface BenchmarkWindow extends Window {
  __onibusBhMapRenderBenchmark?: {
    forceFullRender: boolean;
    forceIncremental: boolean;
    measurements: MapRenderMeasurement[];
  };
  __mapLayerSnapshots?: Record<string, MapLayerSnapshot>;
}

const initialVehicleLayerSelectors = {
  stop: '.leaflet-marker-icon[title="Rod Anel Rodoviário Celso Mello Azevedo, 11749"]',
  route: 'path.map-route-base-path',
  vehicle: '.leaflet-marker-icon[title="8350 - 40743"]',
};

async function captureMapLayerSnapshot(
  page: Page,
  snapshotName: string,
  selectors: Record<MapLayerKey, string>,
) {
  await page.evaluate(
    ({ snapshotName, selectors }) => {
      const nodes = Object.fromEntries(
        Object.entries(selectors).map(([key, selector]) => [key, document.querySelector(selector)]),
      ) as MapLayerSnapshot;
      if (Object.values(nodes).some(node => !node)) {
        throw new Error(`Camadas anteriores a ${snapshotName} não encontradas.`);
      }

      const trackingWindow = window as BenchmarkWindow;
      trackingWindow.__mapLayerSnapshots ??= {};
      trackingWindow.__mapLayerSnapshots[snapshotName] = nodes;
    },
    { snapshotName, selectors },
  );
}

async function compareMapLayerSnapshot(
  page: Page,
  snapshotName: string,
  selectors: Record<MapLayerKey, string>,
): Promise<Record<MapLayerKey, boolean>> {
  return page.evaluate(
    ({ snapshotName, selectors }) => {
      const snapshot = (window as BenchmarkWindow).__mapLayerSnapshots?.[snapshotName];
      if (!snapshot) {
        throw new Error(`Snapshot de camadas ${snapshotName} não encontrado.`);
      }

      return {
        stop: snapshot.stop === document.querySelector(selectors.stop),
        route: snapshot.route === document.querySelector(selectors.route),
        vehicle: snapshot.vehicle === document.querySelector(selectors.vehicle),
      };
    },
    { snapshotName, selectors },
  );
}

async function waitForRenderMeasurement(page: Page, previousCount: number) {
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as BenchmarkWindow).__onibusBhMapRenderBenchmark?.measurements.length ?? 0,
      ),
    )
    .toBeGreaterThan(previousCount);

  const newMeasurements = await page.evaluate(
    previousCount =>
      (window as BenchmarkWindow).__onibusBhMapRenderBenchmark?.measurements.slice(previousCount) ??
      [],
    previousCount,
  );
  const latestMeasurement = newMeasurements.at(-1);
  if (!latestMeasurement) {
    throw new Error('A atualização não produziu uma medição de renderização.');
  }
  return latestMeasurement;
}

function countRenderedLayers(layers: MapRenderMeasurement['renderedLayers']): number {
  return Object.values(layers).filter(Boolean).length;
}

function medianDuration(values: number[]): number {
  const sortedValues = [...values].sort((left, right) => left - right);
  return sortedValues[Math.floor(sortedValues.length / 2)] ?? 0;
}

type MapSceneBenchmarkMode = MapSceneRenderingStrategy | 'production';

async function measureMapSceneUpdates(
  page: Page,
  mode: MapSceneBenchmarkMode,
): Promise<MapSceneRun> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(
    ({ settings, mode }) => {
      localStorage.setItem('onibus-bh-theme', 'light');
      localStorage.setItem('onibus-bh-alert-settings', JSON.stringify(settings));
      (window as BenchmarkWindow).__onibusBhMapRenderBenchmark = {
        forceFullRender: mode === 'full-render',
        forceIncremental: mode === 'incremental',
        measurements: [],
      };
    },
    { settings: alertSettings, mode },
  );
  await mockMapTiles(page);

  let updateVehicleOnNextRequest = false;
  let nextVehicleIsUpdated = true;
  let activeVehicle = initialVehicle;
  let updateRouteOnNextRequest = false;
  let nextRouteIsUpdated = true;
  await page.route('**/api/**', async route => {
    const pathname = new URL(route.request().url()).pathname;
    let body: unknown = {};

    if (pathname === '/api/paradas/13566/previsoes') {
      body = { predictions };
    } else if (pathname === '/api/itinerarios/53565') {
      const shouldUpdateRoute = updateRouteOnNextRequest;
      updateRouteOnNextRequest = false;
      body = {
        route: shouldUpdateRoute && nextRouteIsUpdated ? routeUpdateRoute : currentRoute,
      };
      if (shouldUpdateRoute) {
        nextRouteIsUpdated = !nextRouteIsUpdated;
      }
    } else if (pathname === '/api/itinerarios/53565/veiculos') {
      body = { vehicles: currentVehicles };
    } else if (pathname === '/api/itinerarios/53564') {
      const shouldUpdateRoute = updateRouteOnNextRequest;
      updateRouteOnNextRequest = false;
      body = {
        route: shouldUpdateRoute && nextRouteIsUpdated ? routeUpdateRoute : vehicleUpdateRoute,
      };
      if (shouldUpdateRoute) {
        nextRouteIsUpdated = !nextRouteIsUpdated;
      }
    } else if (pathname === '/api/itinerarios/53564/veiculos') {
      const shouldUpdateVehicle = updateVehicleOnNextRequest;
      updateVehicleOnNextRequest = false;
      if (shouldUpdateVehicle) {
        activeVehicle = nextVehicleIsUpdated ? updatedVehicle : initialVehicle;
        nextVehicleIsUpdated = !nextVehicleIsUpdated;
      }
      body = { vehicles: [activeVehicle] };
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

  const stopSelector = initialVehicleLayerSelectors.stop;
  const routeSelector = initialVehicleLayerSelectors.route;
  const selectedVehicleTooltip = page.locator('.leaflet-tooltip.map-vehicle-tooltip').first();
  await expect(page.locator(stopSelector)).toHaveCount(1);
  await expect(page.locator(routeSelector)).toHaveCount(1);
  await expect(selectedVehicleTooltip).toContainText('8350');

  const measurements: MapSceneRun['measurements'] = [];
  let priorCount = await page.evaluate(
    () => (window as BenchmarkWindow).__onibusBhMapRenderBenchmark?.measurements.length ?? 0,
  );

  const vehicleSamples: MapRenderMeasurement[] = [];
  let vehicleUpdateLayers: Record<MapLayerKey, boolean> = {
    stop: false,
    route: false,
    vehicle: false,
  };
  for (let repetition = 0; repetition < 7; repetition += 1) {
    const snapshotName = `before-vehicle-update-${repetition}`;
    await captureMapLayerSnapshot(page, snapshotName, initialVehicleLayerSelectors);
    const nextVehicleResponse = page.waitForResponse(response => {
      const url = new URL(response.url());
      return url.pathname === '/api/itinerarios/53564/veiculos';
    });
    updateVehicleOnNextRequest = true;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    const vehicleResponse = await nextVehicleResponse;
    expect(vehicleResponse.ok()).toBe(true);
    await expect(selectedVehicleTooltip).toContainText('8350');
    await expect(page.locator(stopSelector)).toHaveCount(1);
    await expect(page.locator(routeSelector)).toHaveCount(1);
    const sample = await waitForRenderMeasurement(page, priorCount);
    vehicleUpdateLayers = await compareMapLayerSnapshot(
      page,
      snapshotName,
      initialVehicleLayerSelectors,
    );
    expect(sample.changedLayers).toEqual({
      stops: false,
      userLocation: false,
      route: false,
      vehicles: true,
    });
    priorCount = await page.evaluate(
      () => (window as BenchmarkWindow).__onibusBhMapRenderBenchmark?.measurements.length ?? 0,
    );
    vehicleSamples.push(sample);
  }
  if (mode !== 'production') {
    expect(vehicleUpdateLayers).toEqual(
      mode === 'full-render'
        ? { stop: false, route: false, vehicle: false }
        : { stop: true, route: true, vehicle: false },
    );
  }
  const vehicleUpdateMeasurement = vehicleSamples.at(-1);
  if (!vehicleUpdateMeasurement) {
    throw new Error('A atualização de veículo não produziu uma medição.');
  }
  measurements.push({
    change: 'veículo',
    strategy: vehicleUpdateMeasurement.strategy,
    renderDurationMs: medianDuration(vehicleSamples.map(sample => sample.durationMs)),
    renderDurationSamplesMs: vehicleSamples.map(sample => sample.durationMs),
    rendererCount: countRenderedLayers(vehicleUpdateMeasurement.renderedLayers),
    changedLayers: vehicleUpdateMeasurement.changedLayers,
    renderedLayers: vehicleUpdateMeasurement.renderedLayers,
    featureCounts: vehicleUpdateMeasurement.featureCounts,
    retainedLayers: vehicleUpdateLayers,
  });
  priorCount = await page.evaluate(
    () => (window as BenchmarkWindow).__onibusBhMapRenderBenchmark?.measurements.length ?? 0,
  );

  const routeSamples: MapRenderMeasurement[] = [];
  let routeLayers: Record<MapLayerKey, boolean> = {
    stop: false,
    route: false,
    vehicle: false,
  };
  for (let repetition = 0; repetition < 7; repetition += 1) {
    const snapshotName = `before-route-update-${repetition}`;
    await captureMapLayerSnapshot(page, snapshotName, {
      stop: stopSelector,
      route: routeSelector,
      vehicle: initialVehicleLayerSelectors.vehicle,
    });
    const previousGeometry = await page.locator(routeSelector).getAttribute('d');
    if (!previousGeometry) throw new Error('Geometria anterior do itinerário ausente.');
    const nextRouteResponse = page.waitForResponse(response => {
      return new URL(response.url()).pathname === '/api/itinerarios/53564';
    });
    updateRouteOnNextRequest = true;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    expect((await nextRouteResponse).ok()).toBe(true);
    await expect
      .poll(() => page.locator(routeSelector).getAttribute('d'))
      .not.toBe(previousGeometry);
    const sample = await waitForRenderMeasurement(page, priorCount);
    routeLayers = await compareMapLayerSnapshot(page, snapshotName, {
      stop: stopSelector,
      route: routeSelector,
      vehicle: initialVehicleLayerSelectors.vehicle,
    });
    expect(sample.changedLayers).toEqual({
      stops: false,
      userLocation: false,
      route: true,
      vehicles: false,
    });
    priorCount = await page.evaluate(
      () => (window as BenchmarkWindow).__onibusBhMapRenderBenchmark?.measurements.length ?? 0,
    );
    routeSamples.push(sample);
  }
  if (mode !== 'production') {
    expect(routeLayers).toEqual(
      mode === 'full-render'
        ? { stop: false, route: false, vehicle: false }
        : { stop: true, route: false, vehicle: true },
    );
  }
  const routeMeasurement = routeSamples.at(-1);
  if (!routeMeasurement) {
    throw new Error('A atualização de itinerário não produziu uma medição.');
  }
  measurements.push({
    change: 'itinerário',
    strategy: routeMeasurement.strategy,
    renderDurationMs: medianDuration(routeSamples.map(sample => sample.durationMs)),
    renderDurationSamplesMs: routeSamples.map(sample => sample.durationMs),
    rendererCount: countRenderedLayers(routeMeasurement.renderedLayers),
    changedLayers: routeMeasurement.changedLayers,
    renderedLayers: routeMeasurement.renderedLayers,
    featureCounts: routeMeasurement.featureCounts,
    retainedLayers: routeLayers,
  });
  priorCount = await page.evaluate(
    () => (window as BenchmarkWindow).__onibusBhMapRenderBenchmark?.measurements.length ?? 0,
  );

  const line8151Selector = '.leaflet-marker-icon[title="8151 - 40744"]';
  let selectedVehicleSelector = initialVehicleLayerSelectors.vehicle;
  let selectionLayers: Record<MapLayerKey, boolean> = {
    stop: false,
    route: false,
    vehicle: false,
  };
  const selectionSamples: MapRenderMeasurement[] = [];
  for (let repetition = 0; repetition < 7; repetition += 1) {
    const selects8151 = repetition % 2 === 0;
    const nextServiceId = selects8151 ? '53565' : '53564';
    const nextVehicleSelector = selects8151
      ? line8151Selector
      : initialVehicleLayerSelectors.vehicle;
    const snapshotName = `before-selection-${repetition}`;
    await captureMapLayerSnapshot(page, snapshotName, {
      stop: stopSelector,
      route: routeSelector,
      vehicle: selectedVehicleSelector,
    });
    const selectedRouteResponse = page.waitForResponse(response => {
      return new URL(response.url()).pathname === `/api/itinerarios/${nextServiceId}`;
    });
    const selectedVehiclesResponse = page.waitForResponse(response => {
      return new URL(response.url()).pathname === `/api/itinerarios/${nextServiceId}/veiculos`;
    });
    await page
      .getByRole('button', {
        name: selects8151 ? /8151 para Centro/ : /8350 para Estação São Gabriel/,
      })
      .click();
    const [routeResponse, vehiclesResponse] = await Promise.all([
      selectedRouteResponse,
      selectedVehiclesResponse,
    ]);
    expect(routeResponse.ok()).toBe(true);
    expect(vehiclesResponse.ok()).toBe(true);

    await expect(page.locator(nextVehicleSelector).first()).toBeVisible();
    const sample = await waitForRenderMeasurement(page, priorCount);
    selectionLayers = await compareMapLayerSnapshot(page, snapshotName, {
      stop: stopSelector,
      route: routeSelector,
      vehicle: nextVehicleSelector,
    });
    expect(sample.changedLayers).toEqual({
      stops: false,
      userLocation: false,
      route: true,
      vehicles: true,
    });
    priorCount = await page.evaluate(
      () => (window as BenchmarkWindow).__onibusBhMapRenderBenchmark?.measurements.length ?? 0,
    );
    selectionSamples.push(sample);
    selectedVehicleSelector = nextVehicleSelector;
  }
  if (mode !== 'production') {
    expect(selectionLayers).toEqual(
      mode === 'full-render'
        ? { stop: false, route: false, vehicle: false }
        : { stop: true, route: false, vehicle: false },
    );
  }
  const selectionMeasurement = selectionSamples.at(-1);
  if (!selectionMeasurement) {
    throw new Error('A seleção não produziu uma medição.');
  }
  measurements.push({
    change: 'seleção e itinerário',
    strategy: selectionMeasurement.strategy,
    renderDurationMs: medianDuration(selectionSamples.map(sample => sample.durationMs)),
    renderDurationSamplesMs: selectionSamples.map(sample => sample.durationMs),
    rendererCount: countRenderedLayers(selectionMeasurement.renderedLayers),
    changedLayers: selectionMeasurement.changedLayers,
    renderedLayers: selectionMeasurement.renderedLayers,
    featureCounts: selectionMeasurement.featureCounts,
    retainedLayers: selectionLayers,
  });
  priorCount = await page.evaluate(
    () => (window as BenchmarkWindow).__onibusBhMapRenderBenchmark?.measurements.length ?? 0,
  );

  const nearbyStopsToggle = page.getByRole('button', { name: 'Mostrar pontos' });
  const nearbyStopsSamples: MapRenderMeasurement[] = [];
  let nearbyStopsLayers: Record<MapLayerKey, boolean> = {
    stop: false,
    route: false,
    vehicle: false,
  };
  for (let repetition = 0; repetition < 7; repetition += 1) {
    const snapshotName = `before-nearby-stops-toggle-${repetition}`;
    await captureMapLayerSnapshot(page, snapshotName, {
      stop: stopSelector,
      route: routeSelector,
      vehicle: selectedVehicleSelector,
    });
    const expectedPressed = repetition % 2 === 0 ? 'false' : 'true';
    await nearbyStopsToggle.click();
    await expect(nearbyStopsToggle).toHaveAttribute('aria-pressed', expectedPressed);
    const sample = await waitForRenderMeasurement(page, priorCount);
    nearbyStopsLayers = await compareMapLayerSnapshot(page, snapshotName, {
      stop: stopSelector,
      route: routeSelector,
      vehicle: selectedVehicleSelector,
    });
    expect(sample.changedLayers).toEqual({
      stops: true,
      userLocation: false,
      route: false,
      vehicles: false,
    });
    priorCount = await page.evaluate(
      () => (window as BenchmarkWindow).__onibusBhMapRenderBenchmark?.measurements.length ?? 0,
    );
    nearbyStopsSamples.push(sample);
  }
  if (mode !== 'production') {
    expect(nearbyStopsLayers).toEqual(
      mode === 'full-render'
        ? { stop: false, route: false, vehicle: false }
        : { stop: false, route: true, vehicle: true },
    );
  }
  const nearbyStopsMeasurement = nearbyStopsSamples.at(-1);
  if (!nearbyStopsMeasurement) {
    throw new Error('A atualização de paradas não produziu uma medição.');
  }
  measurements.push({
    change: 'paradas próximas',
    strategy: nearbyStopsMeasurement.strategy,
    renderDurationMs: medianDuration(nearbyStopsSamples.map(sample => sample.durationMs)),
    renderDurationSamplesMs: nearbyStopsSamples.map(sample => sample.durationMs),
    rendererCount: countRenderedLayers(nearbyStopsMeasurement.renderedLayers),
    changedLayers: nearbyStopsMeasurement.changedLayers,
    renderedLayers: nearbyStopsMeasurement.renderedLayers,
    featureCounts: nearbyStopsMeasurement.featureCounts,
    retainedLayers: nearbyStopsLayers,
  });

  return {
    strategy: measurements.at(-1)?.strategy ?? 'full-render',
    measurements,
  };
}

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

test('uma solicitação de GPS pendente não inicia uma busca após o mapa virar a intenção vigente', async ({
  page,
  context,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await context.grantPermissions(['geolocation'], { origin: E2E_ORIGIN });
  await context.addInitScript(
    ({ settings }) => {
      localStorage.setItem('onibus-bh-theme', 'light');
      localStorage.setItem('onibus-bh-alert-settings', JSON.stringify(settings));

      const trackingWindow = window as Window & { __resolvePendingGeolocation?: () => void };
      const geolocation = {
        watchPosition(success: PositionCallback) {
          trackingWindow.__resolvePendingGeolocation = () =>
            success({
              coords: {
                latitude: -19.9162,
                longitude: -43.9945,
                accuracy: 10,
                altitude: null,
                altitudeAccuracy: null,
                heading: null,
                speed: null,
              },
              timestamp: Date.now(),
            });
          return 1;
        },
        clearWatch() {},
      };

      Object.defineProperty(navigator, 'geolocation', {
        configurable: true,
        value: geolocation,
      });
    },
    { settings: alertSettings },
  );
  await mockMapTiles(page);

  let nearbyRequestCount = 0;
  await page.route('**/api/**', async route => {
    const pathname = new URL(route.request().url()).pathname;
    let body: unknown = {};

    if (pathname === '/api/paradas/proximas') {
      nearbyRequestCount += 1;
      const query = new URL(route.request().url()).searchParams;
      body = {
        stops: [
          {
            ...mapAreaStop,
            latitude: Number(query.get('lat')),
            longitude: Number(query.get('lng')),
          },
        ],
      };
    } else if (pathname === '/api/paradas/13566/previsoes') {
      body = { predictions: [] };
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
  await page.getByRole('button', { name: 'Usar minha localização' }).click();
  await expect(page.locator('#map-location-status')).toHaveText('Localizando...');
  await expect
    .poll(() =>
      page.evaluate(() =>
        Boolean(
          (window as Window & { __resolvePendingGeolocation?: () => void })
            .__resolvePendingGeolocation,
        ),
      ),
    )
    .toBe(true);

  const map = page.locator('.leaflet-container').first();
  const mapBox = await map.boundingBox();
  if (!mapBox) throw new Error('Mapa sem área renderizada para arrastar.');

  const centerX = mapBox.x + mapBox.width / 2;
  const centerY = mapBox.y + mapBox.height / 2;
  const areaResponse = page.waitForResponse(response => {
    const url = new URL(response.url());
    return url.pathname === '/api/paradas/proximas' && response.ok();
  });
  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await page.mouse.move(centerX + 140, centerY + 80, { steps: 8 });
  await page.mouse.up();
  await areaResponse;

  const search = page.getByRole('textbox', { name: 'Buscar parada ou endereço' });
  await search.fill('50102');
  await expect(page.getByRole('button', { name: /50102/ })).toBeVisible();
  const areaStatus = page.locator('#map-location-status');
  await expect(areaStatus).toHaveText('Pontos desta área atualizados pelo mapa.');
  await page.evaluate(() => {
    (
      window as Window & { __resolvePendingGeolocation?: () => void }
    ).__resolvePendingGeolocation?.();
  });
  await page.waitForTimeout(100);

  await expect(page.getByRole('button', { name: /50102/ })).toBeVisible();
  await expect(areaStatus).toHaveText('Pontos desta área atualizados pelo mapa.');
  await expect(page.getByRole('button', { name: 'Usar minha localização' })).toBeEnabled();
  expect(nearbyRequestCount).toBe(1);
  await page.screenshot({
    path: testInfo.outputPath('gps-pendente-invalidado-pelo-mapa.png'),
    fullPage: true,
  });
});

test('respostas antigas do GPS não substituem a área vigente do mapa', async ({
  page,
  context,
}, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await context.grantPermissions(['geolocation'], { origin: E2E_ORIGIN });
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

test('a cena do mapa mede o custo integral e incremental em atualizações representativas @performance', async ({
  page,
  context,
}, testInfo) => {
  const referencePage = await context.newPage();
  const candidatePage = await context.newPage();
  const baseline = await measureMapSceneUpdates(referencePage, 'full-render');
  const incremental = await measureMapSceneUpdates(candidatePage, 'incremental');
  const production = await measureMapSceneUpdates(page, 'production');
  await referencePage.close();
  await candidatePage.close();

  const baselineByChange = new Map(baseline.measurements.map(result => [result.change, result]));
  const comparison = incremental.measurements.map(result => {
    const reference = baselineByChange.get(result.change);
    if (!reference) {
      throw new Error(`Medição de referência ausente para ${result.change}.`);
    }

    return {
      change: result.change,
      renderersAvoided: reference.rendererCount - result.rendererCount,
      fullRenderDurationMs: reference.renderDurationMs,
      incrementalRenderDurationMs: result.renderDurationMs,
      durationDifferenceMs: reference.renderDurationMs - result.renderDurationMs,
      durationReductionRatio:
        reference.renderDurationMs > 0
          ? (reference.renderDurationMs - result.renderDurationMs) / reference.renderDurationMs
          : 0,
    };
  });
  const everyScenarioAvoidsEnoughRenderers = comparison.every(
    result => result.renderersAvoided >= mapSceneRenderingPolicy.minimumRenderersAvoided,
  );
  const scenariosWithDurationBenefit = comparison.filter(
    result =>
      result.durationReductionRatio >= mapSceneRenderingPolicy.minimumMedianDurationReductionRatio,
  );
  const measuredStrategy: MapSceneRenderingStrategy =
    everyScenarioAvoidsEnoughRenderers &&
    scenariosWithDurationBenefit.length >=
      mapSceneRenderingPolicy.minimumScenariosWithDurationBenefit
      ? 'incremental'
      : 'full-render';
  const measurementPath = testInfo.outputPath('medicao-atualizacao-cena.json');
  await writeFile(
    measurementPath,
    JSON.stringify(
      {
        measurement: {
          source: 'performance.now() ao redor da atualização síncrona da cena Leaflet',
          comparison: 'mesmo navegador, fixture e sequência de atualizações',
          baseline: 'força as quatro renderizações de camada após cada mudança',
          repetitions: { vehicle: 7, route: 7, selection: 7, nearbyStops: 7 },
          decisionCriteria: {
            minimumRenderersAvoided: mapSceneRenderingPolicy.minimumRenderersAvoided,
            minimumMedianDurationReductionRatio:
              mapSceneRenderingPolicy.minimumMedianDurationReductionRatio,
            minimumScenariosWithDurationBenefit:
              mapSceneRenderingPolicy.minimumScenariosWithDurationBenefit,
            requiresEveryScenarioToPass: true,
            durationBenefitScenariosRequired:
              mapSceneRenderingPolicy.minimumScenariosWithDurationBenefit,
          },
        },
        baseline,
        incremental,
        production,
        comparison,
        decision: {
          measuredStrategy,
          configuredStrategy: mapSceneRenderingPolicy.strategy,
          appliedStrategy: production.strategy,
          scenariosWithDurationBenefit: scenariosWithDurationBenefit.map(result => result.change),
          everyScenarioAvoidsEnoughRenderers,
          benefitDemonstrated: measuredStrategy === 'incremental',
        },
      },
      null,
      2,
    ),
  );
  await testInfo.attach('medicao-atualizacao-cena.json', {
    path: measurementPath,
    contentType: 'application/json',
  });

  expect(baseline.strategy).toBe('full-render');
  expect(incremental.strategy).toBe('incremental');
  expect(mapSceneRenderingPolicy.strategy).toBe(measuredStrategy);
  expect(production.strategy).toBe(measuredStrategy);
  const expectedRetainedLayers =
    measuredStrategy === 'incremental'
      ? [
          { stop: true, route: true, vehicle: false },
          { stop: true, route: false, vehicle: true },
          { stop: true, route: false, vehicle: false },
          { stop: false, route: true, vehicle: true },
        ]
      : Array.from({ length: 4 }, () => ({ stop: false, route: false, vehicle: false }));
  expect(production.measurements.map(result => result.retainedLayers)).toEqual(
    expectedRetainedLayers,
  );

  await page.screenshot({
    path: testInfo.outputPath('cena-atualizada-com-camadas-preservadas.png'),
    fullPage: true,
  });
});
