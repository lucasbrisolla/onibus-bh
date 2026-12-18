import { flushPromises } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';

import type { AlertSettings, Prediction } from '../domain/types';
import {
  createPredictionMonitor,
  PREDICTION_STALE_LIMIT_MS,
  type PredictionMonitorScheduler,
} from './predictionMonitor';

const baseSettings: AlertSettings = {
  stopCode: '1234',
  lineCode: '8350',
  variantFilter: 'direto',
  minutesBefore: 7,
  enabled: false,
  lastNotifiedPredictionId: null,
};

const firstPrediction: Prediction = {
  id: '8350-direto-5',
  lineCode: '8350',
  description: '8350 Direto Centro',
  destination: 'Centro',
  minutes: 5,
  queryTime: null,
  serviceId: 'service-1',
  vehicleId: 'vehicle-1',
  color: null,
  accessibilityCode: null,
  variant: 'direto',
};

function createScheduler() {
  let nextHandle = 1;
  const tasks = new Map<number, () => void>();
  const scheduler: PredictionMonitorScheduler = {
    schedule: vi.fn((task: () => void) => {
      const handle = nextHandle;
      nextHandle += 1;
      tasks.set(handle, task);
      return handle;
    }),
    cancel: vi.fn((handle: unknown) => {
      tasks.delete(handle as number);
    }),
  };

  return {
    scheduler,
    runNext(): void {
      const next = tasks.entries().next().value as [number, () => void] | undefined;
      if (!next) {
        throw new Error('Nenhuma tarefa agendada.');
      }

      tasks.delete(next[0]);
      next[1]();
    },
    pendingCount(): number {
      return tasks.size;
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });

  return { promise, resolve, reject };
}

function createMonitor(
  fetchPredictions: (stopCode: string) => Promise<Prediction[]>,
  overrides: Partial<Parameters<typeof createPredictionMonitor>[0]> = {},
) {
  return createPredictionMonitor({
    initialSettings: baseSettings,
    fetchPredictions,
    notifyArrival: vi.fn(() => true),
    clock: { now: () => new Date('2026-08-23T15:04:05.000Z') },
    ...overrides,
  });
}

describe('createPredictionMonitor', () => {
  it('consulta imediatamente e continua a cada 10 segundos mesmo com alertas pausados', async () => {
    const fetchPredictions = vi.fn(async () => [firstPrediction]);
    const fakeScheduler = createScheduler();
    const monitor = createMonitor(fetchPredictions, { scheduler: fakeScheduler.scheduler });

    monitor.start();
    await flushPromises();

    expect(fetchPredictions).toHaveBeenCalledWith('1234');
    expect(fakeScheduler.scheduler.schedule).toHaveBeenCalledWith(expect.any(Function), 10_000);
    expect(monitor.state.isLoading).toBe(false);

    fakeScheduler.runNext();
    await flushPromises();

    expect(fetchPredictions).toHaveBeenCalledTimes(2);
  });

  it('retoma uma consulta imediatamente quando o ciclo é retomado', async () => {
    const fetchPredictions = vi.fn(async () => [firstPrediction]);
    const fakeScheduler = createScheduler();
    const monitor = createMonitor(fetchPredictions, { scheduler: fakeScheduler.scheduler });

    monitor.start();
    await flushPromises();
    monitor.resume();
    await flushPromises();

    expect(fetchPredictions).toHaveBeenCalledTimes(2);
    expect(fakeScheduler.pendingCount()).toBe(1);
  });

  it('impede sobreposição e descarta resposta de uma configuração obsoleta', async () => {
    const firstRequest = deferred<Prediction[]>();
    const fetchPredictions = vi.fn(() => firstRequest.promise);
    const notifyArrival = vi.fn(() => true);
    const monitor = createMonitor(fetchPredictions, { notifyArrival });

    monitor.start();

    expect(fetchPredictions).toHaveBeenCalledTimes(1);

    monitor.updateSettings({ ...baseSettings, lineCode: '9200', enabled: true });
    firstRequest.resolve([firstPrediction]);
    await flushPromises();

    expect(monitor.state.predictions).toEqual([]);
    expect(monitor.state.lastUpdated).toBeNull();
    expect(notifyArrival).not.toHaveBeenCalled();
    expect(fetchPredictions).toHaveBeenCalledTimes(1);
  });

  it('reúne refreshes durante uma consulta e não agenda nada depois de encerrado', async () => {
    const request = deferred<Prediction[]>();
    const fetchFirst = vi.fn(() => request.promise);
    const fetchSecond = vi.fn(async () => [firstPrediction]);
    const fakeScheduler = createScheduler();
    const first = createMonitor(fetchFirst, { scheduler: fakeScheduler.scheduler });
    const second = createMonitor(fetchSecond);

    first.start();
    second.start();
    void first.refresh();
    void first.refresh();
    request.resolve([]);
    await flushPromises();

    expect(fetchFirst).toHaveBeenCalledTimes(2);
    expect(fetchSecond).toHaveBeenCalledTimes(1);
    expect(second.state.predictions).toEqual([firstPrediction]);

    first.stop();
    expect(fakeScheduler.pendingCount()).toBe(0);
  });

  it('ignora a falha atrasada de uma parada que já foi trocada', async () => {
    const oldRequest = deferred<Prediction[]>();
    const fetchPredictions = vi
      .fn<(_: string) => Promise<Prediction[]>>()
      .mockReturnValueOnce(oldRequest.promise)
      .mockResolvedValueOnce([firstPrediction]);
    const monitor = createMonitor(fetchPredictions);

    monitor.start();
    monitor.selectStop({ code: '5678', publicCode: '40199' });
    oldRequest.reject(new Error('Falha antiga'));
    await flushPromises();

    expect(monitor.state.predictions).toEqual([firstPrediction]);
    expect(monitor.state.statusMessage).not.toBe('Falha antiga');
  });

  it('faz a seleção de uma nova parada imediatamente após uma consulta em andamento', async () => {
    const firstRequest = deferred<Prediction[]>();
    const secondRequest = deferred<Prediction[]>();
    const fetchPredictions = vi
      .fn<(_: string) => Promise<Prediction[]>>()
      .mockReturnValueOnce(firstRequest.promise)
      .mockReturnValueOnce(secondRequest.promise);
    const monitor = createMonitor(fetchPredictions);

    monitor.start();
    monitor.selectStop({ code: '5678', publicCode: '40199' });

    expect(fetchPredictions).toHaveBeenCalledTimes(1);

    firstRequest.resolve([firstPrediction]);
    await flushPromises();

    expect(fetchPredictions).toHaveBeenNthCalledWith(2, '5678');

    const secondPrediction = { ...firstPrediction, id: '9200-2', lineCode: '9200' };
    secondRequest.resolve([secondPrediction]);
    await flushPromises();

    expect(monitor.state.predictions).toEqual([secondPrediction]);
    expect(monitor.state.settings.stopCode).toBe('5678');
  });

  it('mantém a última previsão marcada como antiga e a descarta quando envelhece', async () => {
    let time = new Date('2026-01-01T12:00:00Z').getTime();
    const fetchPredictions = vi
      .fn<(_: string) => Promise<Prediction[]>>()
      .mockResolvedValueOnce([firstPrediction])
      .mockRejectedValue(new Error('Falha temporária'));
    const fakeScheduler = createScheduler();
    const monitor = createPredictionMonitor({
      initialSettings: { ...baseSettings },
      fetchPredictions,
      notifyArrival: vi.fn(() => true),
      scheduler: fakeScheduler.scheduler,
      clock: { now: () => new Date(time) },
    });

    monitor.start();
    await flushPromises();
    const updatedAt = monitor.state.lastUpdated;

    fakeScheduler.runNext();
    await flushPromises();
    expect(monitor.state.predictions).toEqual([firstPrediction]);
    expect(monitor.state.staleSince).toBe(updatedAt);
    expect(monitor.state.statusMessage).toBe('Falha temporária');

    time += PREDICTION_STALE_LIMIT_MS + 1;
    fakeScheduler.runNext();
    await flushPromises();
    expect(monitor.state.predictions).toEqual([]);
    expect(monitor.state.staleSince).toBeNull();
    expect(monitor.state.lastUpdated).toBeNull();
  });

  it('espaça as consultas enquanto a fonte falha e volta ao normal no sucesso', async () => {
    const fetchPredictions = vi
      .fn<(_: string) => Promise<Prediction[]>>()
      .mockRejectedValue(new Error('fora'));
    const delays: number[] = [];
    let pending: () => void = () => {};
    const monitor = createPredictionMonitor({
      initialSettings: { ...baseSettings },
      fetchPredictions,
      notifyArrival: vi.fn(() => true),
      random: () => 1,
      scheduler: {
        schedule: (task, delayMs) => {
          delays.push(delayMs);
          pending = task;
          return delays.length;
        },
        cancel: () => {},
      },
    });

    monitor.start();
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await flushPromises();
      pending();
    }
    fetchPredictions.mockResolvedValue([firstPrediction]);
    await flushPromises();
    pending();
    await flushPromises();

    expect(delays).toEqual([10_000, 20_000, 40_000, 60_000, 60_000, 60_000, 10_000]);
  });

  it('consulta imediatamente quando uma parada é configurada pelo formulário', async () => {
    const fetchPredictions = vi.fn(async () => [firstPrediction]);
    const fakeScheduler = createScheduler();
    const monitor = createMonitor(fetchPredictions, { scheduler: fakeScheduler.scheduler });

    monitor.start();
    await flushPromises();

    monitor.updateSettings({ ...baseSettings, stopCode: '5678' });
    await flushPromises();

    expect(fetchPredictions).toHaveBeenCalledTimes(2);
    expect(fetchPredictions).toHaveBeenLastCalledWith('5678');
  });

  it('atualiza o status imediatamente quando as configurações do alerta mudam', async () => {
    const monitor = createMonitor(
      vi.fn(async () => [firstPrediction]),
      {
        initialSettings: { ...baseSettings, enabled: true },
      },
    );

    monitor.start();
    await flushPromises();
    expect(monitor.state.statusMessage).toBe('Ônibus dentro do limite configurado.');

    monitor.updateSettings({ ...monitor.state.settings, enabled: false });

    expect(monitor.state.statusMessage).toBe('Monitoramento pausado.');
  });

  it('preserva a previsão priorizando id, depois veículo e serviço, e depois equivalência de serviço', async () => {
    const sameId = { ...firstPrediction, minutes: 4 };
    const sameVehicle = { ...firstPrediction, id: 'id-renovado', minutes: 4 };
    const sameService = {
      ...firstPrediction,
      id: 'servico-renovado',
      vehicleId: 'vehicle-other',
      minutes: 3,
    };
    const fallback = { ...firstPrediction, id: 'fallback', serviceId: 'service-other' };
    const fetchPredictions = vi
      .fn<(_: string) => Promise<Prediction[]>>()
      .mockResolvedValueOnce([firstPrediction])
      .mockResolvedValueOnce([sameVehicle, sameId])
      .mockResolvedValueOnce([sameService, sameVehicle])
      .mockResolvedValueOnce([fallback, sameService])
      .mockResolvedValueOnce([fallback]);
    const monitor = createMonitor(fetchPredictions);

    monitor.start();
    await flushPromises();
    expect(monitor.state.selectedPredictionId).toBe(firstPrediction.id);

    await monitor.refresh();
    expect(monitor.state.selectedPredictionId).toBe(sameId.id);

    await monitor.refresh();
    expect(monitor.state.selectedPredictionId).toBe(sameVehicle.id);

    await monitor.refresh();
    expect(monitor.state.selectedPredictionId).toBe(sameService.id);

    await monitor.refresh();
    expect(monitor.state.selectedPredictionId).toBe(fallback.id);
  });

  it('considera apenas minutos finitos e persiste a previsão notificada', async () => {
    const notifyArrival = vi.fn(() => true);
    const finitePrediction = { ...firstPrediction, id: 'finite-5' };
    const scheduledPrediction = { ...firstPrediction, id: 'scheduled', minutes: Infinity };
    const fetchPredictions = vi
      .fn<(_: string) => Promise<Prediction[]>>()
      .mockResolvedValueOnce([scheduledPrediction])
      .mockResolvedValueOnce([finitePrediction])
      .mockResolvedValueOnce([finitePrediction]);
    const monitor = createMonitor(fetchPredictions, {
      initialSettings: { ...baseSettings, enabled: true },
      notifyArrival,
    });

    monitor.start();
    await flushPromises();
    expect(notifyArrival).not.toHaveBeenCalled();

    await monitor.refresh();
    expect(notifyArrival).toHaveBeenCalledOnce();
    expect(monitor.state.settings.lastNotifiedPredictionId).toBe(finitePrediction.id);

    await monitor.refresh();
    expect(notifyArrival).toHaveBeenCalledOnce();
  });

  it('emite o contexto da previsão aceita e da seleção explícita', async () => {
    const selectedPrediction = { ...firstPrediction, id: 'selected-2' };
    const onContextChange = vi.fn();
    const monitor = createMonitor(
      vi.fn(async () => [firstPrediction, selectedPrediction]),
      {
        onContextChange,
      },
    );

    monitor.start();
    await flushPromises();
    monitor.selectPrediction(selectedPrediction.id);

    expect(onContextChange).toHaveBeenLastCalledWith({
      predictions: [firstPrediction, selectedPrediction],
      selectedPrediction,
      settings: baseSettings,
    });
  });
});
