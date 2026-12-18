import type { Page } from '@playwright/test';

const TILE_IMAGE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p7sAAAAASUVORK5CYII=',
  'base64',
);

export const alertSettings = {
  stopCode: '13566',
  lineCode: '8350',
  variantFilter: 'qualquer',
  minutesBefore: 7,
  enabled: false,
  lastNotifiedPredictionId: null,
};

export const prediction = {
  id: '8350-direto',
  lineCode: '8350',
  description: 'Estacao Barreiro / Estacao Sao Gabriel',
  destination: 'Estacao Sao Gabriel',
  minutes: 4,
  queryTime: null,
  serviceId: '53564',
  vehicleId: '40743',
  color: null,
  accessibilityCode: null,
  variant: 'direto',
};

/**
 * Prepara a página sem rede externa: API respondida por `api` e localStorage semeado uma vez
 * (ou bloqueado). Rotas registradas depois têm precedência; abra o app com `page.goto('/')`.
 */
export async function mockApp(
  page: Page,
  {
    storage = {},
    api = () => ({}),
    blockStorage = false,
  }: {
    storage?: Record<string, unknown>;
    api?: (path: string) => unknown;
    blockStorage?: boolean;
  } = {},
): Promise<void> {
  await page.route(
    /^https:\/\/(?:[a-d]\.)?(?:tile\.openstreetmap\.org|basemaps\.cartocdn\.com)\//,
    route => route.fulfill({ contentType: 'image/png', body: TILE_IMAGE }),
  );
  await page.route('**/api/**', route =>
    route.fulfill({ json: api(new URL(route.request().url()).pathname) ?? {} }),
  );
  const entries = { theme: 'light', 'alert-settings': alertSettings, ...storage };
  await page.addInitScript(
    ({ entries, blockStorage }) => {
      if (blockStorage) {
        Object.defineProperty(window, 'localStorage', {
          get() {
            throw new DOMException('Storage bloqueado', 'SecurityError');
          },
        });
        return;
      }
      if (sessionStorage.getItem('seeded')) return;
      for (const [key, value] of Object.entries(entries)) {
        const stored = typeof value === 'string' ? value : JSON.stringify(value);
        localStorage.setItem(`onibus-bh-${key}`, stored);
      }
      sessionStorage.setItem('seeded', 'true');
    },
    { entries, blockStorage },
  );
}

export async function navigate(page: Page, name: string): Promise<void> {
  await page
    .getByRole('navigation', { name: 'Navegação principal', exact: true })
    .getByRole('button', { name, exact: true })
    .click();
}

export async function searchStop(page: Page, code: string): Promise<void> {
  await page.getByPlaceholder('Buscar parada ou endereço').fill(code);
  await page.locator('.search-results').getByRole('button').click();
}
