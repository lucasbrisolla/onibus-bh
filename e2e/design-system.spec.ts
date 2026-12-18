import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { mockApp, navigate, prediction } from './helpers';

const routePoints = [
  { latitude: -19.916136, longitude: -43.99563 },
  { latitude: -19.9152, longitude: -43.9948 },
  { latitude: -19.914713, longitude: -43.993678 },
];

const vehicles = [
  {
    latitude: -19.9154,
    longitude: -43.9949,
    color: null,
    lineCode: '8350',
    vehicleId: '40743',
    bearing: 45,
  },
];

const sections = [
  { id: 'mapa', label: 'Mapa' },
  { id: 'alerta', label: 'Alerta' },
  { id: 'otimo', label: 'Ótimo' },
  { id: 'favoritos', label: 'Favoritos' },
  { id: 'historico', label: 'Histórico' },
  { id: 'configuracoes', label: 'Configurações' },
] as const;

// No celular, só estas seções têm layout próprio (o painel deslizante).
const mobileSections = sections.filter(section => ['mapa', 'alerta', 'otimo'].includes(section.id));

const themes = ['light', 'dark'] as const;
const mobileViewport = { width: 393, height: 852 };

async function prepare(page: Page, theme: (typeof themes)[number]): Promise<void> {
  await mockApp(page, {
    storage: { theme },
    api: path => {
      if (path === '/api/paradas/13566/previsoes') return { predictions: [prediction] };
      if (path === '/api/itinerarios/53564') return { route: routePoints };
      if (path === '/api/itinerarios/53564/veiculos') return { vehicles };
      if (path.includes('/mobilibus/projetos/501/pontos')) return { stops: [] };
    },
  });
  await page.goto('/');
}

type Rgb = number[];

/** Aceita `rgb()` e `rgba()`; o quarto item é a opacidade. */
function parseCssColor(value: string): Rgb {
  const [red, green, blue, alpha = 1] = value.match(/[\d.]+/g)!.map(Number);
  return [red, green, blue, alpha];
}

const blend = (over: Rgb, under: Rgb, alpha: number): Rgb =>
  [0, 1, 2].map(i => over[i] * alpha + under[i] * (1 - alpha));

function luminance(color: Rgb): number {
  const [red, green, blue] = color.map(channel => {
    const value = channel / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrastRatio(first: Rgb, second: Rgb): number {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

async function expandMobileSheet(page: Page, selector: string): Promise<void> {
  const sheet = page.locator(selector);
  await expect(sheet).toBeVisible();
  if (await sheet.evaluate(element => element.classList.contains('is-open'))) return;

  const box = await sheet.boundingBox();
  if (!box) throw new Error(`Painel mobile sem área renderizada: ${selector}`);

  const browserSession = await page.context().newCDPSession(page);
  const x = box.x + box.width / 2;
  const startY = box.y + 18;
  await browserSession.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ id: 1, x, y: startY }],
  });
  for (let index = 1; index <= 12; index += 1) {
    await browserSession.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ id: 1, x, y: startY - (120 * index) / 12 }],
    });
    await page.waitForTimeout(16);
  }
  await browserSession.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect(sheet).toHaveClass(/is-open/);
}

async function navigateMobileSection(
  page: Page,
  section: (typeof sections)[number],
): Promise<void> {
  const navigation = page.getByRole('navigation', { name: 'Navegação inferior' });
  const moreSections = ['otimo', 'historico', 'configuracoes'];

  if (moreSections.includes(section.id)) {
    await navigation.getByRole('button', { name: 'Mais' }).click();
    await navigation
      .getByRole('group', { name: 'Mais opções' })
      .getByRole('button', { name: section.label })
      .click();
    await expect(navigation.getByRole('button', { name: 'Mais' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  } else {
    const item = navigation.getByRole('button', { name: section.label });
    await item.click();
    await expect(item).toHaveAttribute('aria-current', 'page');
  }
}

// O balão do veículo fica sobre o mapa, então é medido contra o tile mais claro e o mais escuro.
async function expectVehicleTooltipContrast(page: Page): Promise<void> {
  const tooltip = page.locator('.leaflet-tooltip.map-vehicle-tooltip').first();
  await expect(tooltip).toContainText('8350');
  await expect(tooltip).toBeVisible();
  const style = await tooltip.evaluate(element => {
    const { backgroundColor, color, opacity } = getComputedStyle(element);
    return { backgroundColor, color, opacity: Number(opacity) };
  });
  const background = parseCssColor(style.backgroundColor);
  const text = parseCssColor(style.color);
  expect(background[3]).toBeGreaterThanOrEqual(0.9);
  for (const tile of [
    [255, 255, 255],
    [11, 22, 22],
  ]) {
    const pill = blend(background, tile, background[3] * style.opacity);
    const label = blend(blend(text, background, text[3]), tile, style.opacity);
    expect(contrastRatio(label, pill)).toBeGreaterThanOrEqual(4.5);
  }
}

async function expectContrast(page: Page): Promise<void> {
  const result = await new AxeBuilder({ page })
    .withRules(['color-contrast'])
    .exclude('.leaflet-tile-pane')
    .analyze();
  expect(result.violations, JSON.stringify(result.violations, null, 2)).toEqual([]);
}

for (const theme of themes) {
  test(`contraste no computador, tema ${theme}`, async ({ page }) => {
    await prepare(page, theme);
    await expectVehicleTooltipContrast(page);

    for (const section of sections) {
      await test.step(section.label, async () => {
        await navigate(page, section.label);
        await page.waitForTimeout(200);
        await expectContrast(page);
      });
    }
  });

  test(`contraste no celular, tema ${theme}`, async ({ page }) => {
    await page.setViewportSize(mobileViewport);
    await prepare(page, theme);

    for (const section of mobileSections) {
      await test.step(section.label, async () => {
        await navigateMobileSection(page, section);
        await expandMobileSheet(
          page,
          section.id === 'otimo' ? '.mobilibus-mobile-bottom-sheet' : '.mobile-bottom-sheet',
        );
        await expectContrast(page);
      });
    }
  });
}
