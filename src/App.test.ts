// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import App from './App.vue';
import type { MobilibusStop, MobilibusStopDepartures } from './domain/mobilibusTypes';
import type { Prediction } from './domain/types';

const notifyArrival = vi.fn();
const requestPermission = vi.fn(async () => 'granted' as const);

vi.mock('./services/notificationService', () => ({
  createNotificationService: () => ({
    getPermission: () => 'granted',
    requestPermission,
    notifyArrival,
  }),
}));

function response(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

const prediction: Prediction = {
  id: '8350-direto-5',
  lineCode: '8350',
  description: 'Estacao Barreiro / Estacao Sao Gabriel',
  destination: 'Estacao Sao Gabriel',
  minutes: 5,
  queryTime: null,
  serviceId: '53564',
  vehicleId: '40743',
  color: null,
  accessibilityCode: null,
  variant: 'direto',
};

const mobilibusStop: MobilibusStop = {
  projectId: 501,
  stopId: 15192689,
  latitude: -19.93193292,
  longitude: -43.93043518,
  name: 'Av. Afonso Pena, 2323 - Parada DEOESP',
  code: null,
  address: 'Avenida Afonso Pena 2328',
  bearing: 340,
};

const mobilibusDepartures: MobilibusStopDepartures = {
  projectId: 501,
  stopId: 15192689,
  stopName: mobilibusStop.name,
  referenceTime: 1787529945917,
  departures: [
    {
      projectId: 501,
      stopId: 15192689,
      routeId: 572156,
      shortName: '3838',
      lineName: 'Rio Acima / Belo Horizonte',
      headsign: 'Belo Horizonte',
      color: '#ef7d01',
      scheduledTime: '21:22:09',
      nextDay: false,
      vehicleId: '25H74',
      positionAge: 91,
      gpsTime: '21:04:14',
      bearing: 320,
      delay: 0,
      realtime: true,
    },
  ],
};

function findClickableByText(wrapper: ReturnType<typeof mount>, text: string) {
  const target = wrapper
    .findAll('button, a, [role="button"]')
    .find(element => element.text().includes(text));

  if (!target) {
    throw new Error(`Clickable element not found: ${text}`);
  }

  return target;
}

// O painel de alerta fica na seção "Alerta" e só aparece com uma parada resolvida. A parada
// guardada nas configurações é reconhecida no carregamento quando também é uma favorita.
async function mountAlertSection(stopCode = storedStopCode()) {
  const favorite = {
    code: stopCode,
    publicCode: stopCode,
    latitude: -19.9,
    longitude: -43.9,
    description: 'RUA DO PONTO, 100',
    color: null,
  };
  if (!localStorage.getItem('onibus-bh-alert-settings')) {
    localStorage.setItem('onibus-bh-alert-settings', JSON.stringify({ stopCode }));
  }
  if (!localStorage.getItem('onibus-bh-favorite-stops')) {
    localStorage.setItem('onibus-bh-favorite-stops', JSON.stringify([favorite]));
  }
  const wrapper = mount(App);
  await findClickableByText(wrapper, 'Alerta').trigger('click');
  return wrapper;
}

function storedStopCode(): string {
  const stored = JSON.parse(localStorage.getItem('onibus-bh-alert-settings') ?? '{}') as {
    stopCode?: string;
  };
  return stored.stopCode || '1034';
}

describe('App', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    notifyArrival.mockReset();
    notifyArrival.mockReturnValue(true);
    requestPermission.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('renders alert controls and initial status', async () => {
    const wrapper = await mountAlertSection();

    expect(wrapper.text()).toContain('Próximos ônibus');
    expect(wrapper.text()).toContain('Mapa');
    expect(wrapper.text()).toContain('Alerta');
    expect(wrapper.text()).toContain('Favoritos');
    expect(wrapper.text()).toContain('Histórico');
    expect(wrapper.text()).toContain('Configurações');
    expect(wrapper.text()).toContain('Iniciar monitoramento');
    expect(wrapper.find('.map-surface').exists()).toBe(true);
  });

  it('polls enabled settings, renders predictions, and stores the notified prediction id', async () => {
    localStorage.setItem(
      'onibus-bh-alert-settings',
      JSON.stringify({
        stopCode: '1034',
        lineCode: '8350',
        variantFilter: 'direto',
        minutesBefore: 7,
        enabled: true,
        lastNotifiedPredictionId: null,
      }),
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => response({ predictions: [prediction] })),
    );

    const wrapper = await mountAlertSection();
    await flushPromises();
    await wrapper.vm.$nextTick();

    expect(fetch).toHaveBeenCalledWith(
      '/api/paradas/1034/previsoes',
      expect.objectContaining({ cache: 'no-store', signal: expect.any(AbortSignal) }),
    );
    expect(wrapper.text()).toContain('Estacao Sao Gabriel');
    expect(wrapper.text()).toContain('Direto');
    expect(wrapper.text()).toContain('5 min');
    expect(wrapper.findAll('.prediction-card')).toHaveLength(1);
    expect(wrapper.text()).not.toContain('Veículo 40743');
    expect(notifyArrival).toHaveBeenCalledWith({
      id: prediction.id,
      lineCode: prediction.lineCode,
      minutes: prediction.minutes,
      destination: prediction.destination,
    });

    const stored = JSON.parse(localStorage.getItem('onibus-bh-alert-settings') ?? '{}') as {
      lastNotifiedPredictionId?: string;
    };
    expect(stored.lastNotifiedPredictionId).toBe(prediction.id);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(
      vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/paradas/1034/previsoes').length,
    ).toBe(2);
  });

  it('polls immediately again when the window regains focus', async () => {
    localStorage.setItem(
      'onibus-bh-alert-settings',
      JSON.stringify({
        stopCode: '1034',
        lineCode: '8350',
        variantFilter: 'direto',
        minutesBefore: 7,
        enabled: true,
        lastNotifiedPredictionId: null,
      }),
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => response({ predictions: [prediction] })),
    );

    const wrapper = mount(App);
    await flushPromises();
    await wrapper.vm.$nextTick();

    const requestsBeforeFocus = vi
      .mocked(fetch)
      .mock.calls.filter(([url]) => url === '/api/paradas/1034/previsoes').length;

    window.dispatchEvent(new Event('focus'));
    await flushPromises();
    await wrapper.vm.$nextTick();

    expect(
      vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/paradas/1034/previsoes').length,
    ).toBeGreaterThan(requestsBeforeFocus);
  });

  it('retoma imediatamente em pageshow e ao voltar para uma aba visível', async () => {
    localStorage.setItem(
      'onibus-bh-alert-settings',
      JSON.stringify({
        stopCode: '1034',
        lineCode: '8350',
        variantFilter: 'direto',
        minutesBefore: 7,
        enabled: false,
        lastNotifiedPredictionId: null,
      }),
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => response({ predictions: [prediction] })),
    );

    const wrapper = mount(App);
    await flushPromises();
    await wrapper.vm.$nextTick();

    const predictionRequests = () =>
      vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/paradas/1034/previsoes').length;
    const requestsBeforeResume = predictionRequests();

    window.dispatchEvent(new Event('pageshow'));
    await flushPromises();
    await wrapper.vm.$nextTick();
    expect(predictionRequests()).toBeGreaterThan(requestsBeforeResume);

    const requestsBeforeVisibility = predictionRequests();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    await flushPromises();
    await wrapper.vm.$nextTick();

    expect(predictionRequests()).toBeGreaterThan(requestsBeforeVisibility);
  });

  it('keeps polling after selecting a stop while alerts are paused', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);

        if (url === '/api/paradas/13566/previsoes') {
          return response({ predictions: [prediction] });
        }

        if (url === '/api/itinerarios/53564') {
          return response({ route: [] });
        }

        if (url === '/api/itinerarios/53564/veiculos') {
          return response({ vehicles: [] });
        }

        return response({});
      }),
    );

    const wrapper = mount(App);

    await wrapper.find('input[placeholder="Buscar parada ou endereço"]').setValue('40134');
    await wrapper.vm.$nextTick();
    await findClickableByText(wrapper, '40134').trigger('click');
    await flushPromises();
    await wrapper.vm.$nextTick();

    expect(
      vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/paradas/13566/previsoes').length,
    ).toBe(1);
    expect(notifyArrival).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(10_000);
    await flushPromises();
    await wrapper.vm.$nextTick();

    expect(
      vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/paradas/13566/previsoes').length,
    ).toBe(2);
    expect(notifyArrival).not.toHaveBeenCalled();
  });

  it('keeps the last predictions marked as old when a refresh fails', async () => {
    localStorage.setItem(
      'onibus-bh-alert-settings',
      JSON.stringify({
        stopCode: '1034',
        lineCode: '8350',
        variantFilter: 'direto',
        minutesBefore: 7,
        enabled: true,
        lastNotifiedPredictionId: null,
      }),
    );

    let predictionRequests = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);

        if (url === '/api/paradas/1034/previsoes') {
          predictionRequests += 1;

          if (predictionRequests === 1) {
            return response({ predictions: [prediction] });
          }

          throw new TypeError('Failed to fetch');
        }

        if (url === '/api/itinerarios/53564') {
          return response({ route: [] });
        }

        if (url === '/api/itinerarios/53564/veiculos') {
          return response({ vehicles: [] });
        }

        return response({});
      }),
    );

    const wrapper = await mountAlertSection();
    await flushPromises();
    await wrapper.vm.$nextTick();

    expect(wrapper.text()).toContain('Estacao Sao Gabriel');

    await vi.advanceTimersByTimeAsync(10_000);
    await flushPromises();
    await wrapper.vm.$nextTick();

    await findClickableByText(wrapper, 'Alerta').trigger('click');
    expect(wrapper.text()).toContain('Estacao Sao Gabriel');
    expect(wrapper.text()).toContain('Não foi possível conectar à API');
    expect(wrapper.find('.stale-notice').text()).toContain('Previsão desatualizada');
  });

  it('does not render or notify non-finite prediction minutes', async () => {
    localStorage.setItem(
      'onibus-bh-alert-settings',
      JSON.stringify({
        stopCode: '1034',
        lineCode: '8350',
        variantFilter: 'direto',
        minutesBefore: 7,
        enabled: true,
        lastNotifiedPredictionId: null,
      }),
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ predictions: [{ ...prediction, minutes: Infinity }] }),
      })),
    );

    const wrapper = await mountAlertSection();
    await flushPromises();
    await wrapper.vm.$nextTick();

    expect(wrapper.text()).not.toContain('Infinity min');
    expect(wrapper.text()).toContain('Sem previsão');
    expect(notifyArrival).not.toHaveBeenCalled();
  });

  it('renders departure labels without treating them as arrival minutes', async () => {
    localStorage.setItem(
      'onibus-bh-alert-settings',
      JSON.stringify({
        stopCode: '1034',
        lineCode: '8350',
        variantFilter: 'direto',
        minutesBefore: 7,
        enabled: true,
        lastNotifiedPredictionId: null,
      }),
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        response({
          predictions: [{ ...prediction, minutes: Infinity, departureLabel: 'Saída 12h45' }],
        }),
      ),
    );

    const wrapper = await mountAlertSection();
    await flushPromises();
    await wrapper.vm.$nextTick();

    expect(wrapper.text()).toContain('Saída 12h45');
    expect(wrapper.text()).not.toContain('Infinity min');
    expect(notifyArrival).not.toHaveBeenCalled();
  });

  it('clamps alert minutes input into the supported range', async () => {
    localStorage.setItem(
      'onibus-bh-alert-settings',
      JSON.stringify({ stopCode: '1034', minutesBefore: 59 }),
    );
    const wrapper = await mountAlertSection();
    const storedMinutes = () =>
      (
        JSON.parse(localStorage.getItem('onibus-bh-alert-settings') ?? '{}') as {
          minutesBefore?: number;
        }
      ).minutesBefore;
    const increase = wrapper.find('button[aria-label="Aumentar antecedência"]');
    const decrease = wrapper.find('button[aria-label="Diminuir antecedência"]');

    await increase.trigger('click');
    expect(storedMinutes()).toBe(60);
    expect(increase.attributes('disabled')).toBeDefined();

    for (let step = 0; step < 59; step += 1) {
      await decrease.trigger('click');
    }
    expect(storedMinutes()).toBe(1);
    expect(decrease.attributes('disabled')).toBeDefined();
  });

  it('ignores overlapping poll requests and stale responses', async () => {
    localStorage.setItem(
      'onibus-bh-alert-settings',
      JSON.stringify({
        stopCode: '1034',
        lineCode: '8350',
        variantFilter: 'direto',
        minutesBefore: 7,
        enabled: true,
        lastNotifiedPredictionId: null,
      }),
    );

    let resolveFetch: (value: Response) => void = () => {};
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>(resolve => {
            resolveFetch = resolve;
          }),
      ),
    );

    const wrapper = await mountAlertSection();
    await vi.advanceTimersByTimeAsync(10_000);

    expect(fetch).toHaveBeenCalledTimes(1);

    await findClickableByText(wrapper, 'Alerta').trigger('click');
    const resolveFirstStop = resolveFetch;
    await wrapper.find('input[placeholder="Buscar parada ou endereço"]').setValue('40134');
    await findClickableByText(wrapper, '40134').trigger('click');
    resolveFirstStop(response({ predictions: [prediction] }));
    await flushPromises();
    await wrapper.vm.$nextTick();

    expect(wrapper.text()).not.toContain('Estacao Sao Gabriel');
    expect(notifyArrival).not.toHaveBeenCalled();
  });

  it('retries polling after a stalled request times out', async () => {
    localStorage.setItem(
      'onibus-bh-alert-settings',
      JSON.stringify({
        stopCode: '1034',
        lineCode: '8350',
        variantFilter: 'direto',
        minutesBefore: 7,
        enabled: true,
        lastNotifiedPredictionId: null,
      }),
    );

    let predictionRequests = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);

        if (url === '/api/paradas/1034/previsoes') {
          predictionRequests += 1;

          if (predictionRequests === 1) {
            return new Promise<Response>((_resolve, reject) => {
              init?.signal?.addEventListener('abort', () => {
                const error = new Error('Aborted');
                error.name = 'AbortError';
                reject(error);
              });
            });
          }

          return Promise.resolve(response({ predictions: [prediction] }));
        }

        if (url === '/api/itinerarios/53564') {
          return Promise.resolve(response({ route: [] }));
        }

        if (url === '/api/itinerarios/53564/veiculos') {
          return Promise.resolve(response({ vehicles: [] }));
        }

        return Promise.resolve(response({}));
      }),
    );

    const wrapper = await mountAlertSection();
    await vi.advanceTimersByTimeAsync(8_000);
    await flushPromises();
    await wrapper.vm.$nextTick();

    await vi.advanceTimersByTimeAsync(10_000);
    await flushPromises();
    await wrapper.vm.$nextTick();

    expect(
      vi.mocked(fetch).mock.calls.filter(([url]) => url === '/api/paradas/1034/previsoes').length,
    ).toBe(2);
    expect(wrapper.text()).toContain('Estacao Sao Gabriel');
  });

  it('ignores an in-flight response when alert settings change before it resolves', async () => {
    localStorage.setItem(
      'onibus-bh-alert-settings',
      JSON.stringify({
        stopCode: '1034',
        lineCode: '8350',
        variantFilter: 'direto',
        minutesBefore: 7,
        enabled: true,
        lastNotifiedPredictionId: null,
      }),
    );

    let resolveFetch: (value: Response) => void = () => {};
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>(resolve => {
            resolveFetch = resolve;
          }),
      ),
    );

    const wrapper = await mountAlertSection();
    await findClickableByText(wrapper, 'Alerta').trigger('click');
    await wrapper.find('select').setValue('nao-direto');

    resolveFetch(response({ predictions: [prediction] }));
    await flushPromises();
    await wrapper.vm.$nextTick();

    expect(wrapper.text()).not.toContain('Estacao Sao Gabriel');
    expect(wrapper.text()).toContain('Nenhuma previsão carregada.');
    expect(notifyArrival).not.toHaveBeenCalled();
  });

  it('switches dashboard sections from the sidebar', async () => {
    const wrapper = await mountAlertSection();

    const favoritosButton = findClickableByText(wrapper, 'Favoritos');
    expect(favoritosButton.find('svg').exists()).toBe(true);

    await findClickableByText(wrapper, 'Favoritos').trigger('click');
    expect(wrapper.text()).toContain('Favoritos salvos');
    expect(wrapper.text()).toContain(
      'Acesse rapidamente os pontos que você consulta com frequência.',
    );

    await findClickableByText(wrapper, 'Histórico').trigger('click');
    expect(wrapper.text()).toContain('Histórico de alertas');

    await findClickableByText(wrapper, 'Configurações').trigger('click');
    expect(wrapper.text()).toContain(
      'Tema, mapa, notificações e preferências de alerta deste dispositivo.',
    );

    await findClickableByText(wrapper, 'Alerta').trigger('click');
    expect(wrapper.text()).toContain('Receba um aviso antes do ônibus chegar');
    expect(wrapper.text()).toContain('Próximos ônibus');

    await findClickableByText(wrapper, 'Mapa').trigger('click');
    expect(wrapper.text()).not.toContain('Receba um aviso antes do ônibus chegar');
  });

  it('hides and reopens the sidebar from the topbar toggle', async () => {
    const wrapper = await mountAlertSection();

    const shell = wrapper.find('.dashboard-shell');
    const sidebar = wrapper.find('.sidebar');
    const hideButton = wrapper.find('button[aria-label="Recolher sidebar"]');

    expect(shell.classes()).not.toContain('tw:grid-cols-[minmax(0,1fr)]');
    expect(sidebar.attributes('style') ?? '').not.toContain('display: none');
    expect(hideButton.exists()).toBe(true);

    await hideButton.trigger('click');

    expect(shell.classes()).toContain('tw:grid-cols-[minmax(0,1fr)]');
    expect(wrapper.find('.sidebar').attributes('style')).toContain('display: none');
    expect(wrapper.find('button[aria-label="Abrir sidebar"]').exists()).toBe(true);

    await wrapper.find('button[aria-label="Abrir sidebar"]').trigger('click');

    expect(shell.classes()).not.toContain('tw:grid-cols-[minmax(0,1fr)]');
    expect(wrapper.find('.sidebar').attributes('style') ?? '').not.toContain('display: none');
    expect(wrapper.find('button[aria-label="Recolher sidebar"]').exists()).toBe(true);
  });

  it('searches loaded stops and selects a stop from the topbar', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => response({ predictions: [prediction] })),
    );

    const wrapper = await mountAlertSection();

    await wrapper.find('input[placeholder="Buscar parada ou endereço"]').setValue('40134');
    await wrapper.vm.$nextTick();

    // O resultado da busca mostra a descrição como veio da fonte; o card selecionado a formata.
    expect(wrapper.text()).toContain('40134');
    expect(wrapper.text()).toContain('ROD ANEL RODOVIARIO CELSO MELLO AZEVEDO, 11749');

    await findClickableByText(wrapper, '40134').trigger('click');
    await wrapper.vm.$nextTick();

    await findClickableByText(wrapper, 'Alerta').trigger('click');
    await flushPromises();
    expect(fetch).toHaveBeenCalledWith(
      '/api/paradas/13566/previsoes',
      expect.objectContaining({ cache: 'no-store', signal: expect.any(AbortSignal) }),
    );
    expect(wrapper.text()).toContain('Estacao Sao Gabriel');
    expect(wrapper.text()).toContain('Parada selecionada');

    const selectedStopCard = wrapper.find('.alert-stop-summary');
    expect(selectedStopCard.exists()).toBe(true);
    expect(selectedStopCard.find('h3').text()).toBe('Rod Anel Rodoviário Celso Mello Azevedo');
    expect(selectedStopCard.text()).toContain('40134');
    expect(selectedStopCard.text()).not.toContain('Ponto selecionado');
  });

  it('saves the selected stop as favorite and opens it from the favorites section', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => response({ predictions: [prediction] })),
    );

    const wrapper = await mountAlertSection();

    await wrapper.find('input[placeholder="Buscar parada ou endereço"]').setValue('40134');
    await wrapper.vm.$nextTick();
    await findClickableByText(wrapper, '40134').trigger('click');
    await flushPromises();
    await wrapper.vm.$nextTick();

    await findClickableByText(wrapper, 'Alerta').trigger('click');
    await wrapper.find('button[aria-label="Salvar parada"]').trigger('click');
    await wrapper.vm.$nextTick();

    await findClickableByText(wrapper, 'Favoritos').trigger('click');
    expect(wrapper.text()).toContain('Rod Anel Rodoviario Celso Mello Azevedo, 11749');
    expect(wrapper.text()).toContain('Abrir parada');

    await findClickableByText(wrapper, 'Abrir parada').trigger('click');
    await wrapper.vm.$nextTick();

    await findClickableByText(wrapper, 'Alerta').trigger('click');
    expect(wrapper.text()).toContain('Parada selecionada');
    expect(wrapper.find('.alert-stop-summary').text()).toContain(
      'Rod Anel Rodoviário Celso Mello Azevedo',
    );
    expect(wrapper.find('.alert-stop-summary').text()).not.toContain('Ponto selecionado');
    expect(wrapper.text()).toContain('Estacao Sao Gabriel');
  });

  it('keeps the selected stop card visible when opening a favorite outside the loaded nearby stops', async () => {
    localStorage.setItem(
      'onibus-bh-favorite-stops',
      JSON.stringify([
        {
          code: '99999',
          publicCode: '50001',
          latitude: -19.9,
          longitude: -43.9,
          description: 'Rua Teste',
          color: 4,
        },
      ]),
    );

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);

        if (url === '/api/paradas/99999/previsoes') {
          return response({
            predictions: [
              {
                ...prediction,
                id: '9200-99999-5',
                lineCode: '9200',
                description: 'Circular Bairro',
                destination: 'Centro',
                serviceId: '99999',
                vehicleId: '99901',
              },
            ],
          });
        }

        if (url === '/api/itinerarios/99999') {
          return response({ route: [] });
        }

        if (url === '/api/itinerarios/99999/veiculos') {
          return response({ vehicles: [] });
        }

        return response({ predictions: [] });
      }),
    );

    const wrapper = await mountAlertSection();

    await findClickableByText(wrapper, 'Favoritos').trigger('click');
    await wrapper.vm.$nextTick();
    await findClickableByText(wrapper, 'Abrir parada').trigger('click');
    await flushPromises();
    await wrapper.vm.$nextTick();

    await findClickableByText(wrapper, 'Alerta').trigger('click');
    expect(wrapper.text()).toContain('Rua Teste');
    expect(wrapper.text()).toContain('Ponto 50001');
    expect(wrapper.find('.alert-stop-summary').text()).not.toContain('Ponto selecionado');
  });

  it('shows the selected bus trajectory context on the map when a prediction card is clicked', async () => {
    const fasterPrediction: Prediction = {
      ...prediction,
      id: '8350-direto-2',
      minutes: 2,
      vehicleId: '50743',
      serviceId: '54545',
    };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);

        if (url === '/api/paradas/13566/previsoes') {
          return response({ predictions: [prediction, fasterPrediction] });
        }

        if (url === '/api/itinerarios/53564') {
          return response({
            route: [
              { latitude: -19.94, longitude: -43.94 },
              { latitude: -19.93, longitude: -43.93 },
              { latitude: -19.92, longitude: -43.92 },
            ],
          });
        }

        if (url === '/api/itinerarios/53564/veiculos') {
          return response({
            vehicles: [
              {
                latitude: -19.939,
                longitude: -43.939,
                color: 3,
                lineCode: '8350',
                vehicleId: '40743',
                bearing: 135,
              },
            ],
          });
        }

        if (url === '/api/itinerarios/54545') {
          return response({
            route: [
              { latitude: -19.94, longitude: -43.94 },
              { latitude: -19.93, longitude: -43.93 },
              { latitude: -19.92, longitude: -43.92 },
            ],
          });
        }

        if (url === '/api/itinerarios/54545/veiculos') {
          return response({
            vehicles: [
              {
                latitude: -19.91,
                longitude: -43.91,
                color: 3,
                lineCode: '8350',
                vehicleId: '50743',
                bearing: 135,
              },
            ],
          });
        }

        return new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } });
      }),
    );

    localStorage.setItem(
      'onibus-bh-alert-settings',
      JSON.stringify({
        stopCode: '13566',
        lineCode: '8350',
        variantFilter: 'direto',
        minutesBefore: 7,
        enabled: true,
        lastNotifiedPredictionId: null,
      }),
    );

    const wrapper = mount(App);
    await flushPromises();
    await wrapper.vm.$nextTick();

    expect(wrapper.text()).toContain('8350 • 5 min');

    await findClickableByText(wrapper, '2 min').trigger('click');
    await flushPromises();
    await wrapper.vm.$nextTick();

    expect(wrapper.text()).toContain('8350 • 2 min');
    expect(wrapper.find('.prediction-card.is-selected').text()).toContain('2 min');
  });

  it('keeps the selected bus highlighted after polling updates its minutes', async () => {
    const updatedPrediction: Prediction = {
      ...prediction,
      id: '8350-direto-4',
      minutes: 4,
    };

    let predictionRequests = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);

        if (url === '/api/paradas/1034/previsoes') {
          predictionRequests += 1;
          return response({
            predictions: [predictionRequests === 1 ? prediction : updatedPrediction],
          });
        }

        if (url === '/api/itinerarios/53564') {
          return response({
            route: [
              { latitude: -19.94, longitude: -43.94 },
              { latitude: -19.93, longitude: -43.93 },
            ],
          });
        }

        if (url === '/api/itinerarios/53564/veiculos') {
          return response({
            vehicles: [
              {
                latitude: -19.939,
                longitude: -43.939,
                color: 3,
                lineCode: '8350',
                vehicleId: '40743',
                bearing: 135,
              },
            ],
          });
        }

        return response({});
      }),
    );

    localStorage.setItem(
      'onibus-bh-alert-settings',
      JSON.stringify({
        stopCode: '1034',
        lineCode: '8350',
        variantFilter: 'direto',
        minutesBefore: 7,
        enabled: true,
        lastNotifiedPredictionId: null,
      }),
    );

    const wrapper = await mountAlertSection();
    await flushPromises();
    await wrapper.vm.$nextTick();

    expect(wrapper.text()).toContain('8350 • 5 min');

    await vi.advanceTimersByTimeAsync(10_000);
    await flushPromises();
    await wrapper.vm.$nextTick();

    expect(wrapper.text()).toContain('8350 • 4 min');
    expect(wrapper.find('.prediction-card.is-selected').text()).toContain('4 min');
  });

  it('uses the geolocation control from the map', async () => {
    const getCurrentPosition = vi.fn();
    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition,
      },
    });

    const wrapper = mount(App);

    const locationButton = wrapper.find('button[aria-label="Usar minha localização"]');
    expect(locationButton.exists()).toBe(true);
    await locationButton.trigger('click');

    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(wrapper.find('button[aria-label="Localizando sua posição"]').exists()).toBe(true);
  });

  it('toggles dark mode from the sidebar', async () => {
    const wrapper = mount(App);

    expect(wrapper.find('.app-theme').attributes('data-theme')).toBe('light');

    await findClickableByText(wrapper, 'Modo escuro').trigger('click');

    expect(wrapper.find('.app-theme').attributes('data-theme')).toBe('dark');
    expect(localStorage.getItem('onibus-bh-theme')).toBe('dark');
  });

  it('shows the current location marker after geolocation succeeds', async () => {
    const getCurrentPosition = vi.fn(success => {
      success({
        coords: {
          latitude: -19.916342,
          longitude: -43.993759,
        },
      });
    });

    vi.stubGlobal('navigator', {
      geolocation: {
        getCurrentPosition,
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        response({
          stops: [
            {
              code: '13566',
              publicCode: '40134',
              latitude: -19.916136,
              longitude: -43.99563,
              description: 'ROD ANEL',
              color: 4,
            },
          ],
        }),
      ),
    );

    const wrapper = mount(App);
    await wrapper.find('button[aria-label="Usar minha localização"]').trigger('click');
    await flushPromises();
    await wrapper.vm.$nextTick();

    expect(wrapper.find('[data-map-icon="user-location"]').exists()).toBe(true);
    expect(wrapper.text()).not.toContain('Sua posição');
    expect(wrapper.text()).not.toContain('Localização ativa');
  });

  it('navega para Ótimo com mapa e sem o painel de busca metropolitana', async () => {
    const wrapper = mount(App);

    await findClickableByText(wrapper, 'Ótimo').trigger('click');

    expect(wrapper.find('.mobilibus-map-panel').exists()).toBe(true);
    expect(wrapper.find('input[placeholder="Buscar parada ou endereço"]').exists()).toBe(true);
    expect(wrapper.find('input[placeholder="Código ou nome da linha"]').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('Mapa de pontos · Ótimo/RMBH · Mobilibus');
    expect(wrapper.text()).not.toContain('Linhas metropolitanas');
    expect(wrapper.text()).not.toContain('Digite pelo menos dois caracteres para pesquisar linhas');

    wrapper.unmount();
  });

  it('mostra o mapa completo e os pontos Mobilibus da área visível', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/pontos?tile=')) {
          return response({ stops: [mobilibusStop] });
        }

        return response({});
      }),
    );

    const wrapper = mount(App);
    await findClickableByText(wrapper, 'Ótimo').trigger('click');
    await flushPromises();
    await wrapper.vm.$nextTick();

    expect(wrapper.find('.mobilibus-map-panel').exists()).toBe(true);
    expect(wrapper.find('[data-map-icon="mobilibus-stop"]').exists()).toBe(true);
    expect(wrapper.text()).toContain('1 ponto visível');
    expect(wrapper.find(`[title="${mobilibusStop.name}"]`).exists()).toBe(true);
    expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('/pontos?tile='))).toBe(
      true,
    );

    wrapper.unmount();
  });

  it('seleciona um ponto do mapa e mostra os ônibus informados naquele ponto', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/pontos?tile=')) {
          return response({ stops: [mobilibusStop] });
        }

        if (url.includes('/partidas')) {
          return response({ departures: mobilibusDepartures });
        }

        return response({});
      }),
    );

    const wrapper = mount(App);
    await findClickableByText(wrapper, 'Ótimo').trigger('click');
    await flushPromises();
    await wrapper.vm.$nextTick();

    await wrapper.find(`[title="${mobilibusStop.name}"]`).trigger('click');
    await flushPromises();
    await wrapper.vm.$nextTick();

    expect(fetch).toHaveBeenCalledWith(
      '/api/mobilibus/projetos/501/pontos/15192689/partidas',
      expect.objectContaining({ cache: 'no-store' }),
    );
    expect(wrapper.text()).toContain('Filtrar linha ou ônibus');
    expect(wrapper.text()).not.toContain('Filtra as opções já carregadas neste ponto.');
    expect(wrapper.text()).not.toContain('Atualizar');
    expect(wrapper.find('.mobilibus-selected-stop-card').text()).not.toContain('Ponto selecionado');
    expect(wrapper.text()).toContain('3838');
    // O número do veículo e a situação em tempo real vêm no título e no rótulo de cada horário.
    expect(wrapper.find('[title*="Ônibus 25H74"]').attributes('aria-label')).toContain(
      'Em tempo real',
    );

    const departureFilter = wrapper.find('#mobilibus-stop-filter-input');
    await departureFilter.setValue('3838');
    expect(wrapper.findAll('.mobilibus-departure-card')).toHaveLength(1);

    await departureFilter.setValue('9999');
    expect(wrapper.findAll('.mobilibus-departure-card')).toHaveLength(0);
    expect(wrapper.text()).toContain('Nenhum ônibus corresponde ao número informado.');

    wrapper.unmount();
  });

  it('permite mover o painel Ótimo com gesto vertical no mobile', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/pontos?tile=')) {
          return response({ stops: [mobilibusStop] });
        }

        return response({});
      }),
    );

    const wrapper = mount(App);
    await findClickableByText(wrapper, 'Ótimo').trigger('click');
    await flushPromises();
    await wrapper.vm.$nextTick();

    const sheet = wrapper.find('.mobilibus-mobile-bottom-sheet');
    expect(sheet.exists()).toBe(true);
    expect(sheet.classes()).toContain('is-peek');

    await sheet.trigger('touchstart', { touches: [{ clientY: 70 }] });
    await sheet.trigger('touchend', { changedTouches: [{ clientY: 0 }] });
    expect(sheet.classes()).toContain('is-open');

    await wrapper.find('.mobilibus-sheet-toggle').trigger('click');
    expect(sheet.classes()).toContain('is-peek');

    wrapper.unmount();
  });

  it('salva o ponto Ótimo selecionado como favorito e o reabre pela seção de favoritos', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/pontos?tile=')) {
          return response({ stops: [mobilibusStop] });
        }

        if (url.includes('/partidas')) {
          return response({ departures: mobilibusDepartures });
        }

        return response({});
      }),
    );

    const wrapper = mount(App);
    await findClickableByText(wrapper, 'Ótimo').trigger('click');
    await flushPromises();
    await wrapper.vm.$nextTick();
    await wrapper.find(`[title="${mobilibusStop.name}"]`).trigger('click');
    await flushPromises();
    await wrapper.vm.$nextTick();

    await wrapper.find('button[aria-label="Salvar ponto Ótimo"]').trigger('click');
    expect(wrapper.find('button[aria-label="Remover ponto Ótimo dos favoritos"]').exists()).toBe(
      true,
    );
    expect(
      JSON.parse(localStorage.getItem('onibus-bh-mobilibus-favorite-stops') ?? 'null'),
    ).toEqual([mobilibusStop]);

    await findClickableByText(wrapper, 'Favoritos').trigger('click');
    expect(wrapper.text()).toContain(`Ponto ${mobilibusStop.stopId}`);
    expect(wrapper.text()).toContain('Abrir no Ótimo');

    await findClickableByText(wrapper, 'Abrir no Ótimo').trigger('click');
    await flushPromises();
    await wrapper.vm.$nextTick();
    expect(wrapper.find('.mobilibus-map-panel').exists()).toBe(true);
    expect(wrapper.find('button[aria-label="Remover ponto Ótimo dos favoritos"]').exists()).toBe(
      true,
    );

    wrapper.unmount();
  });

  it('mantém o mapa Mobilibus local quando os pontos falham e permite repetir', async () => {
    let stopAttempts = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/pontos?tile=')) {
          stopAttempts += 1;
          return stopAttempts === 1
            ? response({ error: { message: 'Pontos indisponíveis' } }, 502)
            : response({ stops: [mobilibusStop] });
        }

        return response({});
      }),
    );

    const wrapper = mount(App);
    await findClickableByText(wrapper, 'Ótimo').trigger('click');
    await flushPromises();
    await wrapper.vm.$nextTick();

    expect(wrapper.text()).toContain('Pontos indisponíveis');
    await wrapper.find('.mobilibus-map-message--error button').trigger('click');
    await flushPromises();
    await wrapper.vm.$nextTick();

    expect(wrapper.text()).toContain('1 ponto visível');
    wrapper.unmount();
  });

  it('mantém o monitoramento SIU funcionando quando o mapa Mobilibus falha', async () => {
    localStorage.setItem(
      'onibus-bh-alert-settings',
      JSON.stringify({
        stopCode: '1034',
        lineCode: '8350',
        variantFilter: 'direto',
        minutesBefore: 7,
        enabled: true,
        lastNotifiedPredictionId: null,
      }),
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('/pontos?tile=')) {
          return response({ error: { message: 'Mobilibus indisponível' } }, 502);
        }

        if (url === '/api/paradas/1034/previsoes') {
          return response({ predictions: [prediction] });
        }

        if (url === '/api/itinerarios/53564') {
          return response({ route: [] });
        }

        if (url === '/api/itinerarios/53564/veiculos') {
          return response({ vehicles: [] });
        }

        return response({});
      }),
    );

    const wrapper = await mountAlertSection();
    await flushPromises();
    expect(wrapper.text()).toContain('Estacao Sao Gabriel');

    await findClickableByText(wrapper, 'Ótimo').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('Mobilibus indisponível');

    await findClickableByText(wrapper, 'Alerta').trigger('click');
    expect(wrapper.text()).toContain('Estacao Sao Gabriel');
    expect(wrapper.text()).toContain('Próximos ônibus');

    wrapper.unmount();
  });
});
