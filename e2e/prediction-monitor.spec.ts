import { expect, test, type Route } from '@playwright/test';
import { mockMapTiles } from './helpers';

const settings = {
  stopCode: '13566',
  lineCode: '8350',
  variantFilter: 'direto',
  minutesBefore: 7,
  enabled: true,
  lastNotifiedPredictionId: null,
};
const direct = {
  id: 'direct-a',
  lineCode: '8350',
  description: 'Serviço direto',
  destination: 'Direto atual',
  minutes: 5,
  queryTime: null,
  serviceId: '53564',
  vehicleId: '40743',
  color: null,
  accessibilityCode: null,
  variant: 'direto',
};
const indirect = {
  ...direct,
  id: 'indirect',
  description: 'Via centro',
  destination: 'Via centro',
  minutes: 2,
  variant: 'nao-direto',
};

test('monitores isolam consultas e reúnem refreshes sem acumular polling após stop', async ({
  page,
}, info) => {
  await mockMapTiles(page);
  const pending: Route[] = [];
  const requests: string[] = [];
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/previsoes')) {
      requests.push(path);
      pending.push(route);
      return;
    }
    return route.fulfill({ json: { stops: [], route: [], vehicles: [] } });
  });
  await page.clock.install();
  await page.goto('/');
  await page.evaluate(async initial => {
    const { createPredictionMonitor } = await import('/src/services/predictionMonitor.ts');
    const create = () =>
      createPredictionMonitor({
        initialSettings: { ...initial, enabled: false },
        notifyArrival: () => false,
      });
    const first = create();
    const second = create();
    Object.assign(window, { __predictionMonitors: { first, second } });
    first.start();
    second.start();
  }, settings);
  const state = () =>
    page.evaluate(() => {
      const { first, second } = Reflect.get(window, '__predictionMonitors');
      return {
        first: first.state.predictions.map((prediction: { id: string }) => prediction.id),
        second: second.state.predictions.map((prediction: { id: string }) => prediction.id),
      };
    });
  await expect.poll(() => pending.length).toBe(2);
  await pending[0].fulfill({ json: { predictions: [{ ...direct, id: 'first' }] } });
  await pending[1].fulfill({ json: { predictions: [{ ...direct, id: 'second' }] } });
  await expect.poll(state).toEqual({ first: ['first'], second: ['second'] });
  await page.evaluate(() => {
    const { first } = Reflect.get(window, '__predictionMonitors');
    void first.refresh();
    void first.refresh();
    void first.refresh();
  });
  await expect.poll(() => pending.length).toBe(3);
  await expect.poll(state).toEqual({ first: ['first'], second: ['second'] });
  await pending[2].fulfill({ json: { predictions: [{ ...direct, id: 'refresh' }] } });
  await expect.poll(() => pending.length).toBe(4);
  await pending[3].fulfill({ json: { predictions: [{ ...direct, id: 'latest' }] } });
  await expect.poll(state).toEqual({ first: ['latest'], second: ['second'] });
  await page.evaluate(() => {
    const { first, second } = Reflect.get(window, '__predictionMonitors');
    first.stop();
    second.stop();
  });
  await page.clock.fastForward(30_000);
  expect(requests).toHaveLength(4);
  expect(requests.every(path => path === '/api/paradas/13566/previsoes')).toBe(true);
  await info.attach('isolamento-e-refresh.json', {
    body: JSON.stringify({ requests, state: await state() }, null, 2),
    contentType: 'application/json',
  });
});

for (const obsolete of ['success', 'failure'] as const) {
  test(`polling, pausa e alertas preservam a parada atual após resposta antiga ${obsolete}`, async ({
    page,
  }, info) => {
    await mockMapTiles(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(initial => {
      localStorage.setItem('onibus-bh-alert-settings', JSON.stringify(initial));
      class BrowserNotification {
        static permission = 'granted';
        static tags: string[] = [];
        constructor(_title: string, options: NotificationOptions) {
          BrowserNotification.tags.push(options.tag ?? '');
        }
      }
      Object.defineProperty(window, 'Notification', { value: BrowserNotification });
    }, settings);
    let current = [direct, indirect];
    let hold = false;
    let stale: Route | null = null;
    const requests: string[] = [];
    await page.route('**/api/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/previsoes')) {
        requests.push(path);
        if (path.includes('/13566/') && hold) {
          stale = route;
          return;
        }
        return route.fulfill({
          json: {
            predictions: path.includes('/14276/')
              ? [{ ...direct, id: 'current-stop', lineCode: '8151', destination: 'Parada atual' }]
              : current,
          },
        });
      }
      return route.fulfill({ json: { stops: [], route: [], vehicles: [] } });
    });
    await page.clock.install();
    await page.goto('/');
    const tags = () => page.evaluate(() => Reflect.get(Notification, 'tags'));
    await expect.poll(tags).toEqual(['direct-a']);
    await expect(page.locator('.prediction-card:visible')).toHaveCount(2);
    await expect(page.locator('.sidebar-footer')).toHaveAttribute('aria-label', /^Ao vivo/);
    const initialRequests = requests.length;
    await page.clock.fastForward(10_000);
    await expect.poll(() => requests.length).toBe(initialRequests + 1);
    await expect(page.locator('.sidebar-footer')).toHaveAttribute('aria-label', /^Ao vivo/);
    await expect.poll(tags).toEqual(['direct-a']);
    await page
      .getByRole('navigation', { name: 'Navegação principal', exact: true })
      .getByRole('button', { name: 'Alerta', exact: true })
      .click();
    await page.getByRole('button', { name: 'Pausar monitoramento', exact: true }).click();
    current = [{ ...direct, id: 'direct-b' }, indirect];
    await page.clock.fastForward(10_000);
    await expect.poll(() => requests.length).toBe(initialRequests + 2);
    await expect(page.locator('.sidebar-footer')).toHaveAttribute('aria-label', /^Ao vivo/);
    await expect.poll(tags).toEqual(['direct-a']);
    await page.getByRole('button', { name: 'Iniciar monitoramento', exact: true }).click();
    await page.clock.fastForward(10_000);
    await expect.poll(tags).toEqual(['direct-a', 'direct-b']);
    hold = true;
    await page.clock.fastForward(10_000);
    await expect.poll(() => stale !== null).toBe(true);
    await page.getByPlaceholder('Buscar parada ou endereço').fill('40170');
    await page.locator('.search-results').getByRole('button').click();
    await expect(
      page.locator('.desktop-monitoring-panel').getByText('Ponto 40170', { exact: true }),
    ).toBeVisible();
    const response = stale;
    if (!response) throw new Error('Consulta antiga não foi capturada');
    await response.fulfill(
      obsolete === 'failure'
        ? { status: 502, json: { error: { code: 'bad_gateway', message: 'Falha antiga' } } }
        : {
            json: {
              predictions: [
                { ...direct, id: 'obsolete', lineCode: '9999', destination: 'Resposta antiga' },
              ],
            },
          },
    );
    await expect(
      page.locator('.prediction-card:visible').filter({ hasText: '8151' }),
    ).toBeVisible();
    await expect(page.getByText('Resposta antiga', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Falha antiga', { exact: true })).toHaveCount(0);
    expect(requests.at(-1)).toBe('/api/paradas/14276/previsoes');
    expect(await tags()).toEqual(['direct-a', 'direct-b']);
    await page.screenshot({
      path: info.outputPath(`parada-atual-${obsolete}.png`),
      fullPage: true,
    });
    await info.attach('consultas-e-alertas.json', {
      body: JSON.stringify({ obsolete, requests, notifications: await tags() }, null, 2),
      contentType: 'application/json',
    });
  });
}
