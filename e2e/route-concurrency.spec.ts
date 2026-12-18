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
