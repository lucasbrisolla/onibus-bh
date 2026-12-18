import { expect, test, type Locator, type Page } from '@playwright/test';
import { navigate, mockApp, searchStop } from './helpers';

const municipalStop = {
  code: '13566',
  publicCode: '40134',
  description: 'RUA DA ESTAÇÃO, 10',
  latitude: -19.916136,
  longitude: -43.99563,
  color: null,
};
const metropolitanStop = {
  projectId: 501,
  stopId: 13566,
  code: '90001',
  name: 'Ponto metropolitano',
  address: 'AVENIDA DO CONTORNO, 20',
  latitude: -19.9162,
  longitude: -43.9958,
  bearing: null,
};
const departures = {
  projectId: 501,
  stopId: 13566,
  stopName: metropolitanStop.name,
  referenceTime: null,
  departures: [],
};

async function prepare(
  page: Page,
  { permission = 'default', blockStorage = false } = {},
): Promise<void> {
  await page.addInitScript(initial => {
    class BrowserNotification {
      static permission = sessionStorage.getItem('permission') ?? initial;
      static requests = 0;
      static async requestPermission() {
        this.requests += 1;
        sessionStorage.setItem('permission', (this.permission = 'granted'));
        return 'granted';
      }
    }
    Object.defineProperty(window, 'Notification', { value: BrowserNotification });
  }, permission);
  await mockApp(page, {
    blockStorage,
    storage: {
      'favorite-stops': [municipalStop],
      'mobilibus-favorite-stops': [metropolitanStop],
      'favorite-aliases': { 'siu:13566': 'Casa', 'otimo:501:13566': 'Trabalho' },
    },
    api: path => {
      if (path.endsWith('/previsoes')) return { predictions: [] };
      if (path.endsWith('/partidas')) return { departures };
      return { stops: [path.startsWith('/api/mobilibus/') ? metropolitanStop : municipalStop] };
    },
  });
  await page.goto('/');
}

const favorite = (page: Page, code: string) =>
  page.locator('.favorite-stop-row').filter({ hasText: `Ponto ${code}` });
const click = (scope: Page | Locator, name: string) =>
  scope.getByRole('button', { name, exact: true }).click();
const title = (row: Locator, name: string) =>
  expect(row.getByRole('heading', { name, exact: true })).toBeVisible();

async function rename(row: Locator, open: string, name: string, close = 'Salvar') {
  await click(row, open);
  await row.getByLabel('Nome do favorito').fill(name);
  await click(row, close);
}

async function reloadFavorites(page: Page) {
  await page.reload();
  await navigate(page, 'Favoritos');
}

test('favoritos das duas redes preservam nomes e confirmação após recarregar', async ({ page }) => {
  await prepare(page);
  await navigate(page, 'Favoritos');
  const municipal = favorite(page, '40134');
  const metropolitan = favorite(page, '90001');
  await title(municipal, 'Casa');
  await title(metropolitan, 'Trabalho');
  await rename(municipal, 'Renomear', '  Minha casa  ');
  await title(municipal, 'Minha casa');
  await rename(municipal, 'Renomear', 'Descartar', 'Cancelar');
  await click(metropolitan, 'Remover');
  await click(metropolitan, 'Manter');

  await reloadFavorites(page);
  await title(municipal, 'Minha casa');
  await title(metropolitan, 'Trabalho');
  await rename(municipal, 'Renomear', '');
  await title(municipal, 'Rua da Estação, 10');
  await rename(municipal, 'Dar nome', '1234567890'.repeat(5));
  await title(municipal, '1234567890'.repeat(4));
  await click(municipal, 'Remover');
  await click(municipal, 'Confirmar remoção');

  await reloadFavorites(page);
  await expect(municipal).toHaveCount(0);
  await expect(metropolitan).toHaveCount(1);
});

test('favoritos abrem na rede correta e podem ser removidos e salvos de novo', async ({ page }) => {
  await prepare(page);
  await navigate(page, 'Favoritos');
  const predictions = page.waitForRequest('**/api/paradas/13566/previsoes');
  await click(page, 'Abrir parada');
  await predictions;
  await click(page, 'Remover dos favoritos');
  await click(page, 'Salvar parada');
  await navigate(page, 'Favoritos');
  await click(page, 'Abrir no Ótimo');
  await expect(page.getByRole('heading', { name: metropolitanStop.name })).toBeVisible();
  await click(page, 'Remover ponto Ótimo dos favoritos');
  await click(page, 'Salvar ponto Ótimo');
  await reloadFavorites(page);
  await expect(page.locator('.favorite-stop-row')).toHaveCount(2);
});

const pressed = async (page: Page, ...names: string[]) => {
  for (const name of names) {
    await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  }
};

async function expectMapStyle(page: Page, dark: boolean) {
  await expect(page.locator('.app-theme')).toHaveAttribute('data-theme', dark ? 'dark' : 'light');
  const tiles = page.locator('.map-panel:visible .map-base-tiles').first();
  await expect(tiles).toHaveClass(dark ? /map-base-tiles-dark/ : /^(?!.*map-base-tiles-dark)/);
  // Escuro e monocromático mudam juntos neste teste; marcadores nunca levam filtro.
  await expect(tiles.locator('img').first()).toHaveCSS(
    'filter',
    dark ? /grayscale\(1\)/ : /^(?!.*grayscale\(1\))/,
  );
  await expect(page.locator('.map-panel:visible .leaflet-marker-pane').first()).toHaveCSS(
    'filter',
    'none',
  );
  await expect(page.locator('.leaflet-control-attribution:visible')).toContainText('OpenStreetMap');
}

test('tema e mapa monocromático persistem e afetam só os tiles nas duas redes', async ({
  page,
}) => {
  await prepare(page);
  await navigate(page, 'Configurações');
  await click(page, 'Escuro');
  await click(page, 'Monocromático');
  await page.reload();
  await expectMapStyle(page, true);
  await navigate(page, 'Ótimo');
  await expectMapStyle(page, true);
  await navigate(page, 'Configurações');
  await pressed(page, 'Escuro', 'Monocromático');
  await click(page, 'Colorido');
  await click(page, 'Claro');
  await navigate(page, 'Mapa');
  await expectMapStyle(page, false);
});

test('notificações só pedem permissão quando a pessoa clica em permitir', async ({ page }) => {
  await prepare(page);
  await navigate(page, 'Configurações');
  const requests = () => page.evaluate(() => Reflect.get(Notification, 'requests'));
  await expect(page.getByText('Não solicitada', { exact: true })).toBeVisible();
  expect(await requests()).toBe(0);
  await click(page, 'Permitir notificações');
  await expect(page.getByText('Permitida', { exact: true })).toBeVisible();
  expect(await requests()).toBe(1);
});

test('restaurar limpa dados, permite cancelar e preserva a permissão', async ({ page }) => {
  await prepare(page, { permission: 'granted' });
  await navigate(page, 'Configurações');
  await click(page, 'Escuro');
  page.once('dialog', dialog => dialog.dismiss());
  await click(page, 'Limpar dados salvos');
  await pressed(page, 'Escuro');
  page.once('dialog', dialog => dialog.accept());
  await Promise.all([page.waitForEvent('load'), click(page, 'Limpar dados salvos')]);
  await navigate(page, 'Configurações');
  await pressed(page, 'Claro', 'Colorido');
  await expect(page.getByText('Permitida', { exact: true })).toBeVisible();
  await navigate(page, 'Favoritos');
  await expect(page.getByText('Nenhuma parada salva', { exact: true })).toBeVisible();
});

test('armazenamento bloqueado mantém favoritos, nomes e preferências em memória', async ({
  page,
}) => {
  await prepare(page, { blockStorage: true });
  await searchStop(page, '40134');
  await click(page, 'Salvar parada');
  await navigate(page, 'Ótimo');
  await page.locator('.mobilibus-map-panel .leaflet-marker-icon').first().click();
  await click(page, 'Salvar ponto Ótimo');
  await navigate(page, 'Favoritos');
  const municipal = favorite(page, '40134');
  await rename(municipal, 'Dar nome', 'Casa em memória');
  await navigate(page, 'Configurações');
  await click(page, 'Escuro');
  await click(page, 'Monocromático');
  await navigate(page, 'Mapa');
  await expectMapStyle(page, true);
  await navigate(page, 'Favoritos');
  await title(municipal, 'Casa em memória');
  await click(municipal, 'Remover');
  await click(municipal, 'Confirmar remoção');
  await expect(page.locator('.favorite-stop-row')).toHaveCount(1);
});
