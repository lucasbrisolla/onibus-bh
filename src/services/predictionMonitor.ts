import { reactive } from 'vue';
import { QueryClient } from '@tanstack/vue-query';
import { fetchStopPredictions } from './apiClient';
import { findAlertMatch } from '../domain/alertRules';
import type { AlertMatch, AlertSettings, Prediction, StopIdentity } from '../domain/types';

export const PREDICTION_POLL_INTERVAL_MS = 10_000;
export const PREDICTION_MAX_BACKOFF_MS = 60_000;
/** Depois disso a previsão guardada engana mais do que ajuda. */
export const PREDICTION_STALE_LIMIT_MS = 3 * 60_000;

const INITIAL_STATUS = 'Configure uma parada e ative o monitoramento.';
const REQUEST_STATUS = 'Consultando previsões...';

export interface ArrivalNotification {
  id: string;
  lineCode: string;
  minutes: number;
  destination: string;
}

export interface PredictionMonitorClock {
  now(): Date;
}

export interface PredictionMonitorScheduler {
  schedule(task: () => void, delayMs: number): unknown;
  cancel(handle: unknown): void;
}

export interface PredictionMonitorContext {
  predictions: Prediction[];
  selectedPrediction: Prediction | null;
  settings: AlertSettings;
}

export interface PredictionMonitorState {
  settings: AlertSettings;
  predictions: Prediction[];
  selectedPredictionId: string | null;
  lastUpdated: string | null;
  /** Horário da previsão exibida quando a consulta seguinte falhou. */
  staleSince: string | null;
  statusMessage: string;
  isLoading: boolean;
}

export interface PredictionMonitorDependencies {
  initialSettings: AlertSettings;
  fetchPredictions?: (stopCode: string) => Promise<Prediction[]>;
  notifyArrival: (input: ArrivalNotification) => boolean;
  clock?: PredictionMonitorClock;
  scheduler?: PredictionMonitorScheduler;
  pollIntervalMs?: number;
  random?: () => number;
  onContextChange?: (context: PredictionMonitorContext) => void;
}

export interface PredictionMonitor {
  state: PredictionMonitorState;
  start(): void;
  stop(): void;
  refresh(): Promise<void>;
  resume(): void;
  updateSettings(nextSettings: AlertSettings): void;
  selectStop(stop: StopIdentity): void;
  selectPrediction(predictionId: string | null): void;
}

const defaultClock: PredictionMonitorClock = {
  now: () => new Date(),
};

const defaultScheduler: PredictionMonitorScheduler = {
  schedule: (task, delayMs) => globalThis.setTimeout(task, delayMs),
  cancel: handle => globalThis.clearTimeout(handle as number),
};

function describeAlertMatch(reason: AlertMatch['reason']): string {
  const messages: Record<AlertMatch['reason'], string> = {
    matched: 'Ônibus dentro do limite configurado.',
    disabled: 'Monitoramento pausado.',
    'missing-settings': 'Informe uma parada e uma linha.',
    'no-matching-line': 'Nenhuma previsão bate com a linha/variante configurada.',
    'above-threshold': 'Há previsão, mas ainda acima do limite configurado.',
    'already-notified': 'Previsão já notificada.',
  };

  return messages[reason];
}

function formatUpdatedAt(date: Date): string {
  return date.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function hasSameAlertSettings(left: AlertSettings, right: AlertSettings): boolean {
  return (
    left.enabled === right.enabled &&
    left.stopCode === right.stopCode &&
    left.lineCode === right.lineCode &&
    left.variantFilter === right.variantFilter &&
    left.minutesBefore === right.minutesBefore
  );
}

function cloneSettings(settings: AlertSettings): AlertSettings {
  return { ...settings };
}

function findSelectedPrediction(
  candidates: Prediction[],
  selectedPrediction: Prediction | null,
): Prediction | null {
  if (!selectedPrediction) {
    return null;
  }

  const selectedById = candidates.find(candidate => candidate.id === selectedPrediction.id);
  if (selectedById) {
    return selectedById;
  }

  if (selectedPrediction.vehicleId) {
    const sameVehicleAndService = candidates.find(
      candidate =>
        candidate.vehicleId === selectedPrediction.vehicleId &&
        candidate.serviceId === selectedPrediction.serviceId,
    );
    if (sameVehicleAndService) {
      return sameVehicleAndService;
    }
  }

  return (
    candidates.find(
      candidate =>
        candidate.serviceId === selectedPrediction.serviceId &&
        candidate.lineCode === selectedPrediction.lineCode &&
        candidate.destination === selectedPrediction.destination,
    ) ?? null
  );
}

export function createPredictionMonitor(
  dependencies: PredictionMonitorDependencies,
): PredictionMonitor {
  const queries = new QueryClient({
    defaultOptions: {
      queries: {
        gcTime: 5 * 60 * 1000,
        refetchOnWindowFocus: false,
        retry: 0,
      },
    },
  });
  const fetchPredictions = dependencies.fetchPredictions ?? fetchStopPredictions;
  const clock = dependencies.clock ?? defaultClock;
  const scheduler = dependencies.scheduler ?? defaultScheduler;
  const pollIntervalMs = dependencies.pollIntervalMs ?? PREDICTION_POLL_INTERVAL_MS;
  const state = reactive<PredictionMonitorState>({
    settings: cloneSettings(dependencies.initialSettings),
    predictions: [],
    selectedPredictionId: null,
    lastUpdated: null,
    staleSince: null,
    statusMessage: INITIAL_STATUS,
    isLoading: false,
  });

  let isStarted = false;
  let scheduledPoll: unknown = null;
  let activeRequest: Promise<void> | null = null;
  let refreshRequested = false;
  let settingsVersion = 0;
  let consecutiveFailures = 0;
  let lastSuccessAt = 0;
  const random = dependencies.random ?? Math.random;

  // Recuo exponencial com jitter: quem falhou junto não volta a consultar junto.
  function nextPollDelay(): number {
    if (consecutiveFailures === 0) return pollIntervalMs;
    const backoff = Math.min(
      pollIntervalMs * 2 ** (consecutiveFailures - 1),
      PREDICTION_MAX_BACKOFF_MS,
    );
    return Math.round(backoff * (0.5 + random() * 0.5));
  }

  function forgetPredictions(): void {
    state.predictions = [];
    state.selectedPredictionId = null;
    state.lastUpdated = null;
    state.staleSince = null;
  }

  function selectedPrediction(): Prediction | null {
    return state.predictions.find(item => item.id === state.selectedPredictionId) ?? null;
  }

  function emitContext(): void {
    dependencies.onContextChange?.({
      predictions: [...state.predictions],
      selectedPrediction: selectedPrediction(),
      settings: cloneSettings(state.settings),
    });
  }

  function clearScheduledPoll(): void {
    if (scheduledPoll === null) {
      return;
    }

    scheduler.cancel(scheduledPoll);
    scheduledPoll = null;
  }

  function scheduleNextPoll(): void {
    if (!isStarted) {
      return;
    }

    clearScheduledPoll();
    scheduledPoll = scheduler.schedule(() => {
      scheduledPoll = null;
      void refresh();
    }, nextPollDelay());
  }

  function isCurrentRequest(snapshot: AlertSettings, version: number): boolean {
    return version === settingsVersion && hasSameAlertSettings(state.settings, snapshot);
  }

  function completeRequestCycle(): void {
    if (refreshRequested) {
      refreshRequested = false;
      void executeRequest();
      return;
    }

    state.isLoading = false;
    scheduleNextPoll();
  }

  function executeRequest(): Promise<void> {
    const settingsSnapshot = cloneSettings(state.settings);
    const stopCode = settingsSnapshot.stopCode.trim();

    if (!stopCode) {
      state.isLoading = false;
      scheduleNextPoll();
      return Promise.resolve();
    }

    const requestVersion = settingsVersion;
    state.isLoading = true;
    state.statusMessage = REQUEST_STATUS;

    let request: Promise<void> | null = null;
    request = (async () => {
      try {
        const nextPredictions = await queries.fetchQuery({
          queryKey: ['stop-predictions', stopCode],
          queryFn: () => fetchPredictions(stopCode),
          // Cada refresh consulta a fonte; a query ainda deduplica requisições em andamento.
          staleTime: 0,
        });

        if (!isCurrentRequest(settingsSnapshot, requestVersion)) {
          return;
        }

        consecutiveFailures = 0;
        lastSuccessAt = clock.now().getTime();
        state.staleSince = null;
        const previousSelectedPrediction = selectedPrediction();
        const selectedPredictionMatch =
          findSelectedPrediction(nextPredictions, previousSelectedPrediction) ??
          nextPredictions[0] ??
          null;

        state.predictions = nextPredictions;
        state.selectedPredictionId = selectedPredictionMatch?.id ?? null;
        state.lastUpdated = formatUpdatedAt(clock.now());

        const alertMatch = findAlertMatch(settingsSnapshot, nextPredictions);
        state.statusMessage = describeAlertMatch(alertMatch.reason);

        if (alertMatch.shouldNotify && alertMatch.prediction) {
          let didNotify = false;
          try {
            didNotify = dependencies.notifyArrival({
              id: alertMatch.prediction.id,
              lineCode: alertMatch.prediction.lineCode,
              minutes: alertMatch.prediction.minutes,
              destination: alertMatch.prediction.destination,
            });
          } catch {
            didNotify = false;
          }

          if (didNotify) {
            state.settings = {
              ...state.settings,
              lastNotifiedPredictionId: alertMatch.prediction.id,
            };
          }
        }

        emitContext();
      } catch (error) {
        if (!isCurrentRequest(settingsSnapshot, requestVersion)) {
          return;
        }

        consecutiveFailures += 1;
        const message = error instanceof Error ? error.message : 'Erro ao consultar previsões.';
        const canKeepPredictions =
          state.predictions.length > 0 &&
          clock.now().getTime() - lastSuccessAt <= PREDICTION_STALE_LIMIT_MS;

        if (canKeepPredictions) {
          state.staleSince = state.lastUpdated;
          state.statusMessage = message;
          return;
        }

        forgetPredictions();
        state.statusMessage = message;
        emitContext();
      } finally {
        if (request !== null && activeRequest === request) {
          activeRequest = null;
          completeRequestCycle();
        }
      }
    })();

    activeRequest = request;
    return request as Promise<void>;
  }

  function refresh(): Promise<void> {
    clearScheduledPoll();

    if (activeRequest) {
      refreshRequested = true;
      return activeRequest;
    }

    return executeRequest();
  }

  function start(): void {
    if (isStarted) {
      return;
    }

    isStarted = true;
    queries.mount();
    void refresh();
  }

  function stop(): void {
    if (isStarted) queries.unmount();
    isStarted = false;
    settingsVersion += 1;
    refreshRequested = false;
    clearScheduledPoll();
    state.isLoading = false;
    queries.clear();
  }

  function resume(): void {
    if (!isStarted) {
      start();
      return;
    }

    void refresh();
  }

  function updateSettings(nextSettings: AlertSettings): void {
    const previousSettings = state.settings;
    const querySettingsChanged = !hasSameAlertSettings(previousSettings, nextSettings);
    const stopChanged = previousSettings.stopCode !== nextSettings.stopCode;
    state.settings = cloneSettings(nextSettings);

    if (!querySettingsChanged) {
      return;
    }

    settingsVersion += 1;

    if (stopChanged) {
      consecutiveFailures = 0;
      forgetPredictions();
      state.statusMessage = INITIAL_STATUS;
    } else {
      const alertMatch = findAlertMatch(state.settings, state.predictions);
      state.statusMessage = describeAlertMatch(alertMatch.reason);
    }

    emitContext();

    if (stopChanged && isStarted) {
      void refresh();
    }
  }

  function selectStop(stop: StopIdentity): void {
    const normalizedStopCode = stop.code.trim();
    const publicCode = stop.publicCode.trim() || normalizedStopCode;
    const isSameStop = state.settings.stopCode.trim() === normalizedStopCode;
    state.settings = {
      ...state.settings,
      stopCode: normalizedStopCode,
    };
    settingsVersion += 1;
    state.selectedPredictionId = null;

    if (!isSameStop) {
      consecutiveFailures = 0;
      forgetPredictions();
    }

    state.statusMessage = `Parada ${publicCode || normalizedStopCode} selecionada. Buscando ônibus que passam nela...`;
    emitContext();
    void refresh();
  }

  function selectPrediction(predictionId: string | null): void {
    if (
      predictionId !== null &&
      !state.predictions.some(prediction => prediction.id === predictionId)
    ) {
      return;
    }

    state.selectedPredictionId = predictionId;
    emitContext();
  }

  return {
    state,
    start,
    stop,
    refresh,
    resume,
    updateSettings,
    selectStop,
    selectPrediction,
  };
}
