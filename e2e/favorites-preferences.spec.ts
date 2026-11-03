import { expect, test, type Page, type TestInfo } from '@playwright/test';
import { mockMapTiles } from './helpers';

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
const alertSettings = {
  stopCode: '13566',
  lineCode: '8350',
  variantFilter: 'qualquer',
  minutesBefore: 7,
  enabled: false,
  lastNotifiedPredictionId: null,
};

async function prepare(
  page: Page,
  options: {
    storageUnavailable?: boolean;
    permission?: NotificationPermission | 'unsupported';
  } = {},
) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ colorScheme: 'light' });
  await mockMapTiles(page);
  await page.addInitScript(
    ({ municipal, metropolitan, settings, options }) => {
      if (!sessionStorage.getItem('fixture-ready')) {
        localStorage.setItem('onibus-bh-theme', 'light');
        localStorage.setItem('onibus-bh-alert-settings', JSON.stringify(settings));
        localStorage.setItem('onibus-bh-favorite-stops', JSON.stringify([municipal]));
        localStorage.setItem('onibus-bh-mobilibus-favorite-stops', JSON.stringify([metropolitan]));
        localStorage.setItem(
          'onibus-bh-favorite-aliases',
          JSON.stringify({
            'siu:13566': 'Casa',
            'otimo:501:13566': 'Trabalho',
          }),
        );
        sessionStorage.setItem('fixture-ready', 'true');
      }
      if (options.permission === 'unsupported') {
        Object.defineProperty(window, 'Notification', { value: undefined, configurable: true });
      } else {
        class BrowserNotification {
          static permission =
            sessionStorage.getItem('notification-permission') ?? options.permission ?? 'default';
          static requests = 0;
          static async requestPermission() {
            this.requests += 1;
            this.permission = 'granted';
            sessionStorage.setItem('notification-permission', 'granted');
            return 'granted';
          }
        }
        Object.defineProperty(window, 'Notification', {
          value: BrowserNotification,
          configurable: true,
        });
      }
      if (options.storageUnavailable) {
        Object.defineProperty(window, 'localStorage', {
          get() {
            throw new DOMException('Storage bloqueado', 'SecurityError');
          },
        });
      }
    },
    { municipal: municipalStop, metropolitan: metropolitanStop, settings: alertSettings, options },
  );
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    const body = path.endsWith('/previsoes')
      ? { predictions: [] }
      : path.endsWith('/partidas')
        ? {
            departures: {
              projectId: 501,
              stopId: 13566,
              stopName: 'Ponto metropolitano',
              referenceTime: null,
              departures: [],
            },
          }
        : { stops: path.startsWith('/api/mobilibus/') ? [metropolitanStop] : [municipalStop] };
    return route.fulfill({ json: body });
  });
  await page.goto('/');
}

async function navigate(page: Page, name: string) {
  await page
    .getByRole('navigation', { name: 'Navegação principal', exact: true })
    .getByRole('button', { name, exact: true })
    .click();
}

async function evidence(page: Page, info: TestInfo, name: string) {
  await page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
  await info.attach(name, {
    body: await page.screenshot({ fullPage: true }),
    contentType: 'image/png',
  });
}

test('favoritos das duas redes preservam identidade, nomes e confirmação após recarregar', async ({
  page,
}, info) => {
  await prepare(page);
  await navigate(page, 'Favoritos');
  const municipal = page.locator('.favorite-stop-row').filter({ hasText: 'Ponto 40134' });
  const metropolitan = page.locator('.favorite-stop-row').filter({ hasText: 'Ponto 90001' });
  await expect(municipal.getByRole('heading', { name: 'Casa', exact: true })).toBeVisible();
  await expect(metropolitan.getByRole('heading', { name: 'Trabalho', exact: true })).toBeVisible();
  await municipal.getByRole('button', { name: 'Renomear' }).click();
  await municipal.getByLabel('Nome do favorito').fill('  Minha casa  ');
  await municipal.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(municipal.getByRole('heading', { name: 'Minha casa', exact: true })).toBeVisible();
  await municipal.getByRole('button', { name: 'Renomear' }).click();
  await municipal.getByLabel('Nome do favorito').fill('Descartar');
  await municipal.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await expect(municipal.getByRole('heading', { name: 'Minha casa', exact: true })).toBeVisible();
  await metropolitan.getByRole('button', { name: 'Remover', exact: true }).click();
  await metropolitan.getByRole('button', { name: 'Manter', exact: true }).click();
  await page.reload();
  await navigate(page, 'Favoritos');
  await expect(municipal.getByRole('heading', { name: 'Minha casa', exact: true })).toBeVisible();
  await expect(metropolitan.getByRole('heading', { name: 'Trabalho', exact: true })).toBeVisible();
  await municipal.getByRole('button', { name: 'Renomear' }).click();
  await municipal.getByLabel('Nome do favorito').fill('');
  await municipal.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(municipal.getByRole('heading', { name: 'Rua da Estação, 10' })).toBeVisible();
  await municipal.getByRole('button', { name: 'Dar nome' }).click();
  await municipal
    .getByLabel('Nome do favorito')
    .fill('123456789012345678901234567890123456789012345');
  await expect(municipal.getByLabel('Nome do favorito')).toHaveValue(
    '1234567890123456789012345678901234567890',
  );
  await municipal.getByRole('button', { name: 'Salvar', exact: true }).click();
  await municipal.getByRole('button', { name: 'Remover', exact: true }).click();
  await municipal.getByRole('button', { name: 'Confirmar remoção' }).click();
  await expect(municipal).toHaveCount(0);
  await expect(metropolitan.getByRole('heading', { name: 'Trabalho', exact: true })).toBeVisible();
  await page.reload();
  await navigate(page, 'Favoritos');
  await expect(municipal).toHaveCount(0);
  await expect(metropolitan).toHaveCount(1);
  await evidence(page, info, 'identidade-e-remocao');
});

test('favoritos abrem na rede correta e podem ser removidos e salvos novamente', async ({
  page,
}, info) => {
  await prepare(page);
  await navigate(page, 'Favoritos');
  const predictionsRequest = page.waitForRequest('**/api/paradas/13566/previsoes');
  await page.getByRole('button', { name: 'Abrir parada', exact: true }).click();
  await predictionsRequest;
  await expect(
    page.getByRole('button', { name: 'Remover dos favoritos', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Remover dos favoritos', exact: true }).click();
  await page.getByRole('button', { name: 'Salvar parada', exact: true }).click();
  await navigate(page, 'Favoritos');
  await page.getByRole('button', { name: 'Abrir no Ótimo', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Ponto metropolitano', exact: true }),
  ).toBeVisible();
  await page
    .getByRole('button', { name: 'Remover ponto Ótimo dos favoritos', exact: true })
    .click();
  await page.getByRole('button', { name: 'Salvar ponto Ótimo', exact: true }).click();
  await page.reload();
  await navigate(page, 'Favoritos');
  await expect(page.locator('.favorite-stop-row')).toHaveCount(2);
  await evidence(page, info, 'abertura-e-persistencia');
});

async function expectMapStyle(page: Page, dark: boolean, monochrome: boolean) {
  await expect(page.locator('.app-theme')).toHaveAttribute('data-theme', dark ? 'dark' : 'light');
  const tiles = page.locator('.map-panel:visible .map-base-tiles');
  await expect(tiles.first().locator('img').first()).toBeVisible();
  if (dark) await expect(tiles.first()).toHaveClass(/map-base-tiles-dark/);
  else await expect(tiles.first()).not.toHaveClass(/map-base-tiles-dark/);
  const filter = await tiles
    .first()
    .locator('img')
    .first()
    .evaluate(image => getComputedStyle(image).filter);
  expect(filter.includes('grayscale(1)')).toBe(monochrome);
  await expect(
    page
      .locator('.leaflet-control-attribution:visible')
      .getByRole('link', { name: 'OpenStreetMap' }),
  ).toBeVisible();
  const markerFilter = await page
    .locator('.map-panel:visible .leaflet-marker-pane')
    .first()
    .evaluate(pane => getComputedStyle(pane).filter);
  expect(markerFilter).toBe('none');
}

test('tema e mapa monocromático persistem e afetam somente os tiles nas duas redes', async ({
  page,
}, info) => {
  await prepare(page);
  await navigate(page, 'Configurações');
  await page.getByRole('button', { name: 'Escuro', exact: true }).click();
  await page.getByRole('button', { name: 'Monocromático', exact: true }).click();
  await page.reload();
  await expectMapStyle(page, true, true);
  await navigate(page, 'Ótimo');
  await expectMapStyle(page, true, true);
  await navigate(page, 'Configurações');
  await expect(page.getByRole('button', { name: 'Escuro', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Monocromático', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'Colorido', exact: true }).click();
  await page.getByRole('button', { name: 'Claro', exact: true }).click();
  await navigate(page, 'Mapa');
  await expectMapStyle(page, false, false);
  await evidence(page, info, 'preferencias-nos-mapas');
});

for (const [permission, label] of [
  ['default', 'Não solicitada'],
  ['granted', 'Permitida'],
  ['denied', 'Bloqueada'],
  ['unsupported', 'Indisponível'],
] as const) {
  test(`notificações representam a permissão ${permission} sem solicitar automaticamente`, async ({
    page,
  }, info) => {
    await prepare(page, { permission });
    await navigate(page, 'Configurações');
    const notifications = page
      .locator('.settings-row')
      .filter({ has: page.getByRole('heading', { name: 'Notificações', exact: true }) });
    await expect(notifications.getByText(label, { exact: true })).toBeVisible();
    const allow = notifications.getByRole('button', { name: 'Permitir notificações' });
    if (permission === 'default') {
      expect(await page.evaluate(() => Reflect.get(Notification, 'requests'))).toBe(0);
      await allow.click();
      await expect(notifications.getByText('Permitida', { exact: true })).toBeVisible();
      expect(await page.evaluate(() => Reflect.get(Notification, 'requests'))).toBe(1);
    } else {
      await expect(allow).toHaveCount(0);
      if (permission !== 'unsupported')
        expect(await page.evaluate(() => Reflect.get(Notification, 'requests'))).toBe(0);
    }
    await evidence(page, info, `permissao-${permission}`);
  });
}

test('restaurar limpa dados do app, permite cancelar e preserva a permissão do navegador', async ({
  page,
}, info) => {
  await prepare(page, { permission: 'granted' });
  await navigate(page, 'Configurações');
  await page.getByRole('button', { name: 'Escuro', exact: true }).click();
  await page.getByRole('button', { name: 'Monocromático', exact: true }).click();
  page.once('dialog', dialog => dialog.dismiss());
  await page.getByRole('button', { name: 'Limpar dados salvos' }).click();
  await expect(page.getByRole('button', { name: 'Escuro', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await navigate(page, 'Favoritos');
  await expect(page.locator('.favorite-stop-row')).toHaveCount(2);
  await navigate(page, 'Configurações');
  page.once('dialog', dialog => dialog.accept());
  await Promise.all([
    page.waitForEvent('load'),
    page.getByRole('button', { name: 'Limpar dados salvos' }).click(),
  ]);
  await navigate(page, 'Configurações');
  await expect(page.getByRole('button', { name: 'Claro', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: 'Colorido', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByText('Permitida', { exact: true })).toBeVisible();
  await navigate(page, 'Favoritos');
  await expect(page.getByText('Nenhuma parada salva', { exact: true })).toBeVisible();
  await navigate(page, 'Mapa');
  await page.getByPlaceholder('Buscar parada ou endereço').fill('40134');
  await page.locator('.search-results').getByRole('button').click();
  await page.getByRole('button', { name: 'Salvar parada', exact: true }).click();
  await navigate(page, 'Favoritos');
  await expect(
    page.locator('.favorite-stop-row').getByRole('button', { name: 'Dar nome' }),
  ).toBeVisible();
  await evidence(page, info, 'restauracao');
});

test('armazenamento bloqueado mantém favoritos, nomes e preferências utilizáveis em memória', async ({
  page,
}, info) => {
  await prepare(page, { storageUnavailable: true });
  await page.getByPlaceholder('Buscar parada ou endereço').fill('40134');
  await page.locator('.search-results').getByRole('button').click();
  await page.getByRole('button', { name: 'Salvar parada', exact: true }).click();
  await navigate(page, 'Ótimo');
  await page.locator('.mobilibus-map-panel .leaflet-marker-icon').first().click();
  await page.getByRole('button', { name: 'Salvar ponto Ótimo', exact: true }).click();
  await navigate(page, 'Favoritos');
  const municipal = page.locator('.favorite-stop-row').filter({ hasText: 'Ponto 40134' });
  await municipal.getByRole('button', { name: 'Dar nome' }).click();
  await municipal.getByLabel('Nome do favorito').fill('Casa em memória');
  await municipal.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(municipal.getByRole('heading', { name: 'Casa em memória' })).toBeVisible();
  await expect(page.locator('.favorite-stop-row')).toHaveCount(2);
  await navigate(page, 'Configurações');
  await page.getByRole('button', { name: 'Escuro', exact: true }).click();
  await page.getByRole('button', { name: 'Monocromático', exact: true }).click();
  await navigate(page, 'Mapa');
  await expectMapStyle(page, true, true);
  await navigate(page, 'Favoritos');
  await expect(municipal.getByRole('heading', { name: 'Casa em memória' })).toBeVisible();
  await municipal.getByRole('button', { name: 'Remover', exact: true }).click();
  await municipal.getByRole('button', { name: 'Confirmar remoção' }).click();
  await expect(page.locator('.favorite-stop-row')).toHaveCount(1);
  await evidence(page, info, 'armazenamento-bloqueado');
});
