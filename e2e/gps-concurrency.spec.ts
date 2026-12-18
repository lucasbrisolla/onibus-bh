import { expect, test } from '@playwright/test';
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
