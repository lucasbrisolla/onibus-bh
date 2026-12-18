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

test('polling, pausa e alertas preservam a parada atual após resposta antiga', async ({ page }) => {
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
  await expect(page.locator('.desktop-monitoring-panel').getByText('Ponto 40170')).toBeVisible();
  const response = stale;
  if (!response) throw new Error('Consulta antiga não foi capturada');
  await response.fulfill({
    json: {
      predictions: [
        { ...direct, id: 'obsolete', lineCode: '9999', destination: 'Resposta antiga' },
      ],
    },
  });
  await expect(page.locator('.prediction-card:visible').filter({ hasText: '8151' })).toBeVisible();
  await expect(page.getByText('Resposta antiga', { exact: true })).toHaveCount(0);
  expect(requests.at(-1)).toBe('/api/paradas/14276/previsoes');
  expect(await tags()).toEqual(['direct-a', 'direct-b']);
});
