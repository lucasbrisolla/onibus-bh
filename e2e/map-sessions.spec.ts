import { expect, test, type Page } from '@playwright/test';
import { mockMapTiles } from './helpers';

async function navigate(page: Page, name: string) {
  const desktop = page.getByRole('navigation', { name: 'Navegação principal', exact: true });
  if (await desktop.isVisible()) {
    await desktop.getByRole('button', { name, exact: true }).click();
    return;
  }
  const mobile = page.getByRole('navigation', { name: 'Navegação inferior', exact: true });
  if (name === 'Ótimo' || name === 'Configurações') {
    await mobile.getByRole('button', { name: 'Mais', exact: true }).click();
  }
  await mobile.getByRole('button', { name, exact: true }).click();
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 393, height: 852 },
]) {
  test(`remontar os dois mapas preserva controles e libera recursos (${viewport.width}px)`, async ({
    page,
  }, info) => {
    await page.setViewportSize(viewport);
    await mockMapTiles(page);
    await page.addInitScript(() => {
      localStorage.setItem('onibus-bh-theme', 'light');
      localStorage.setItem(
        'onibus-bh-alert-settings',
        JSON.stringify({
          stopCode: '13566',
          lineCode: '8350',
          variantFilter: 'qualquer',
          minutesBefore: 7,
          enabled: false,
          lastNotifiedPredictionId: null,
        }),
      );
      const observers = new Set<ResizeObserver>();
      const resizeListeners = new Set<unknown>();
      const NativeObserver = window.ResizeObserver;
      window.ResizeObserver = class extends NativeObserver {
        observe(target: Element, options?: ResizeObserverOptions) {
          if (target.classList.contains('map-surface')) observers.add(this);
          super.observe(target, options);
        }
        disconnect() {
          observers.delete(this);
          super.disconnect();
        }
      };
      const addListener = window.addEventListener.bind(window);
      const removeListener = window.removeEventListener.bind(window);
      window.addEventListener = (type, listener, options) => {
        if (type === 'resize') resizeListeners.add(listener);
        addListener(type, listener, options);
      };
      window.removeEventListener = (type, listener, options) => {
        if (type === 'resize') resizeListeners.delete(listener);
        removeListener(type, listener, options);
      };
      Object.assign(window, {
        __mapSessionAudit: {
          snapshot: () => ({ observers: observers.size, resizeListeners: resizeListeners.size }),
        },
      });
    });
    const stop = {
      projectId: 501,
      stopId: 13566,
      code: '90001',
      name: 'Ponto Ótimo de teste',
      address: 'Avenida do Contorno, 20',
      latitude: -19.9162,
      longitude: -43.9958,
      bearing: null,
    };
    const requests: string[] = [];
    await page.route('**/api/**', route => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      requests.push(path + url.search);
      const body = path.endsWith('/previsoes')
        ? { predictions: [] }
        : path.endsWith('/partidas')
          ? {
              departures: {
                projectId: 501,
                stopId: 13566,
                stopName: stop.name,
                referenceTime: null,
                departures: [],
              },
            }
          : path.startsWith('/api/mobilibus/')
            ? { stops: [stop] }
            : { stops: [] };
      return route.fulfill({ json: body });
    });
    await page.goto('/');
    const audit = () => page.evaluate(() => Reflect.get(window, '__mapSessionAudit').snapshot());
    await expect.poll(async () => (await audit()).observers).toBe(1);
    const municipalResources = await audit();
    const snapshots = [];
    for (let cycle = 0; cycle < 3; cycle += 1) {
      await navigate(page, 'Ótimo');
      await expect(page.locator('.leaflet-container')).toHaveCount(1);
      await expect.poll(async () => (await audit()).observers).toBe(1);
      await expect(page.locator('.mobilibus-map-panel .leaflet-marker-icon')).toHaveCount(1);
      await expect(page.locator('.leaflet-control-zoom')).toHaveCount(1);
      const marker = page.locator('.mobilibus-map-panel .leaflet-marker-icon');
      const wasSelected = await marker.evaluate(element =>
        element.classList.contains('is-selected-mobilibus-stop'),
      );
      const departureStart = requests.length;
      await page.locator('.mobilibus-map-panel .leaflet-marker-icon').click();
      await expect(page.getByRole('heading', { name: stop.name, exact: true })).toBeVisible();
      expect(requests.slice(departureStart).filter(url => url.endsWith('/partidas'))).toHaveLength(
        1,
      );
      if (!wasSelected) {
        await expect(marker).toHaveClass(/is-selected-mobilibus-stop/);
        await marker.click();
      }
      await expect(page.locator('.leaflet-popup').last()).toHaveCSS('opacity', '1');
      if (viewport.width < 920)
        await page.locator('.mobilibus-map-panel .map-theme-toggle').click();
      else await page.getByRole('switch', { name: 'Modo escuro' }).click();
      await expect(page.locator('.leaflet-popup').last()).toHaveCSS('opacity', '1');
      for (let zoom = 0; zoom < cycle; zoom += 1) {
        await page.locator('.map-surface').press('Equal');
        await expect(
          page.locator(`.map-base-tiles img[src*="/${15 + zoom}/"]`).first(),
        ).toBeAttached();
        await expect(page.locator('.leaflet-map-pane')).not.toHaveClass(/leaflet-zoom-anim/);
      }
      const tileRequestStart = requests.length;
      await page.locator('.map-surface').press('Equal');
      await expect(
        page.locator(`.map-base-tiles img[src*="/${15 + cycle}/"]`).first(),
      ).toBeAttached();
      await expect
        .poll(() => requests.slice(tileRequestStart).filter(url => url.includes('/pontos?')).length)
        .toBeGreaterThan(0);
      await expect(page.locator('.leaflet-map-pane')).not.toHaveClass(/leaflet-zoom-anim/);
      const tileRequests = requests.slice(tileRequestStart).filter(url => url.includes('/pontos?'));
      expect(new Set(tileRequests).size).toBe(tileRequests.length);
      snapshots.push({ cycle, network: 'Ótimo/RMBH', ...(await audit()) });
      await navigate(page, 'Configurações');
      await expect.poll(async () => (await audit()).observers).toBe(0);
      await page
        .getByRole('button', { name: cycle % 2 === 0 ? 'Escuro' : 'Claro', exact: true })
        .click();
      await page.getByRole('button', { name: 'Monocromático', exact: true }).click();
      await navigate(page, 'Mapa');
      await expect(page.locator('.leaflet-container')).toHaveCount(1);
      await expect.poll(audit).toEqual(municipalResources);
      const tile = page.locator('.map-view-panel .map-base-tiles img').first();
      await expect(tile).toBeVisible();
      await expect
        .poll(() => tile.evaluate(element => getComputedStyle(element).filter))
        .toContain('grayscale(1)');
      await expect(
        page.locator('.leaflet-control-attribution').getByRole('link', { name: 'OpenStreetMap' }),
      ).toBeVisible();
      const areaRequestStart = requests.length;
      await page.locator('.map-surface').press('+');
      await expect
        .poll(
          () =>
            requests.slice(areaRequestStart).filter(url => url.startsWith('/api/paradas/proximas'))
              .length,
        )
        .toBe(1);
      await expect(page.locator('.leaflet-map-pane')).not.toHaveClass(/leaflet-zoom-anim/);
      expect(
        requests.slice(areaRequestStart).filter(url => url.startsWith('/api/paradas/proximas')),
      ).toHaveLength(1);
      await page.setViewportSize({ width: viewport.width, height: viewport.height - 40 });
      await page.setViewportSize(viewport);
      snapshots.push({ cycle, network: 'SIU', ...(await audit()) });
    }
    await page.screenshot({ path: info.outputPath('mapas-remontados.png'), fullPage: true });
    await info.attach('ciclo-de-vida.json', {
      body: JSON.stringify({ viewport, snapshots, requests }, null, 2),
      contentType: 'application/json',
    });
  });
}
