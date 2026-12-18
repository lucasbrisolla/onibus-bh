import { expect, test, type Route } from '@playwright/test';
import { alertSettings, mockApp, navigate, prediction, searchStop } from './helpers';

const direct = { ...prediction, id: 'direct-a', destination: 'Direto atual', minutes: 5 };
const indirect = { ...direct, id: 'indirect', minutes: 2, variant: 'nao-direto' };

test('polling, pausa e alertas preservam a parada atual após resposta antiga', async ({ page }) => {
  await page.addInitScript(() => {
    class BrowserNotification {
      static permission = 'granted';
      static tags: string[] = [];
      constructor(_title: string, options: NotificationOptions) {
        BrowserNotification.tags.push(options.tag ?? '');
      }
    }
    Object.defineProperty(window, 'Notification', { value: BrowserNotification });
  });
  await page.clock.install();
  await mockApp(page, {
    storage: { 'alert-settings': { ...alertSettings, variantFilter: 'direto', enabled: true } },
    api: () => ({ stops: [], route: [], vehicles: [] }),
  });
  let current = [direct, indirect];
  let hold = false;
  let stale: Route | undefined;
  const requests: string[] = [];
  await page.route('**/previsoes', route => {
    const path = new URL(route.request().url()).pathname;
    requests.push(path);
    if (path.includes('/14276/')) {
      const next = { ...direct, id: 'current-stop', lineCode: '8151' };
      return route.fulfill({ json: { predictions: [next] } });
    }
    if (hold) stale = route;
    else return route.fulfill({ json: { predictions: current } });
  });
  await page.goto('/');

  const tags = () => page.evaluate(() => Reflect.get(Notification, 'tags'));
  const live = () =>
    expect(page.locator('.sidebar-footer')).toHaveAttribute('aria-label', /^Ao vivo/);
  const poll = async () => {
    const before = requests.length;
    await page.clock.fastForward(10_000);
    await expect.poll(() => requests.length).toBe(before + 1);
  };

  await expect.poll(tags).toEqual(['direct-a']);
  await expect(page.locator('.prediction-card:visible')).toHaveCount(2);
  await live();
  await poll();
  await live();
  await expect.poll(tags).toEqual(['direct-a']);

  await navigate(page, 'Alerta');
  await page.getByRole('button', { name: 'Pausar monitoramento' }).click();
  current = [{ ...direct, id: 'direct-b' }, indirect];
  await poll();
  await live();
  await expect.poll(tags).toEqual(['direct-a']);
  await page.getByRole('button', { name: 'Iniciar monitoramento' }).click();
  await page.clock.fastForward(10_000);
  await expect.poll(tags).toEqual(['direct-a', 'direct-b']);

  hold = true;
  await poll();
  await searchStop(page, '40170');
  await expect(page.locator('.desktop-monitoring-panel').getByText('Ponto 40170')).toBeVisible();
  await stale!.fulfill({
    json: { predictions: [{ ...direct, id: 'obsolete', destination: 'Resposta antiga' }] },
  });
  await expect(page.locator('.prediction-card:visible').filter({ hasText: '8151' })).toBeVisible();
  await expect(page.getByText('Resposta antiga', { exact: true })).toHaveCount(0);
  expect(requests.at(-1)).toBe('/api/paradas/14276/previsoes');
  expect(await tags()).toEqual(['direct-a', 'direct-b']);
});
