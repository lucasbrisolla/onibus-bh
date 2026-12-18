import { expect, test, type Page, type Route } from '@playwright/test';
import { mockApp } from './helpers';

const gpsStop = {
  code: 'gps-area',
  publicCode: '50101',
  latitude: -19.9162,
  longitude: -43.9945,
  description: 'Rua da Área do GPS, 123',
  color: null,
};
const mapStop = { ...gpsStop, code: 'map-area', publicCode: '50102' };
const NEARBY = '**/api/paradas/proximas*';

test.use({ permissions: ['geolocation'], geolocation: gpsStop });

/** Responde com um ponto no centro da área consultada. */
function answerWithMapStop(route: Route) {
  const query = new URL(route.request().url()).searchParams;
  const area = { latitude: Number(query.get('lat')), longitude: Number(query.get('lng')) };
  return route.fulfill({ json: { stops: [{ ...mapStop, ...area }] } });
}

async function dragMap(page: Page, x: number, y: number) {
  const box = (await page.locator('.leaflet-container').first().boundingBox())!;
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const answered = page.waitForResponse(
    response => response.url().includes('/paradas/proximas') && response.ok(),
  );
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x + x, center.y + y, { steps: 8 });
  await page.mouse.up();
  await answered;
}

async function expectMapAreaKept(page: Page) {
  await expect(page.getByRole('button', { name: /50102/ })).toBeVisible();
  await expect(page.locator('#map-location-status')).toHaveText(
    'Pontos desta área atualizados pelo mapa.',
  );
}

const locate = (page: Page) => page.getByRole('button', { name: 'Usar minha localização' }).click();
const search = (page: Page) =>
  page.getByRole('textbox', { name: 'Buscar parada ou endereço' }).fill('50102');

test('GPS que responde depois do mapa não inicia outra busca', async ({ page }) => {
  // O GPS só responde quando o teste mandar.
  await page.addInitScript(coords => {
    navigator.geolocation.watchPosition = success => {
      Object.assign(window, {
        answerGps: () => success({ coords } as unknown as GeolocationPosition),
      });
      return 1;
    };
  }, gpsStop);
  let requests = 0;
  await mockApp(page);
  await page.route(NEARBY, route => {
    requests += 1;
    return answerWithMapStop(route);
  });
  await page.goto('/');

  await locate(page);
  await expect(page.locator('#map-location-status')).toHaveText('Localizando...');
  await page.waitForFunction(() => 'answerGps' in window);
  await dragMap(page, 140, 80);
  await search(page);
  await expectMapAreaKept(page);
  await page.evaluate(() => (window as unknown as { answerGps(): void }).answerGps());
  await page.waitForTimeout(100);

  await expectMapAreaKept(page);
  expect(requests).toBe(1);
});

test('respostas antigas do GPS, com sucesso ou erro, não substituem a área do mapa', async ({
  page,
}) => {
  // Enquanto `holdNext`, a consulta disparada pelo GPS fica presa até o teste respondê-la.
  let holdNext = true;
  const held: Route[] = [];
  await mockApp(page);
  await page.route(NEARBY, route => {
    if (!holdNext) return answerWithMapStop(route);
    holdNext = false;
    held.push(route);
  });
  await page.goto('/');
  const answerHeld = async (response: Parameters<Route['fulfill']>[0]) => {
    await held.at(-1)!.fulfill(response);
    await page.waitForTimeout(100);
    await expectMapAreaKept(page);
  };

  await locate(page);
  await expect.poll(() => held.length).toBe(1);
  await dragMap(page, 140, 80);
  await search(page);
  await expectMapAreaKept(page);
  await answerHeld({ json: { stops: [gpsStop] } });

  holdNext = true;
  await locate(page);
  await expect.poll(() => held.length).toBe(2);
  await dragMap(page, 100, 60);
  await answerHeld({ status: 500, json: { error: { message: 'Falha tardia do GPS.' } } });
});
