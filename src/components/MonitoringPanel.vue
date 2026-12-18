<script setup lang="ts">
import { Star } from '@lucide/vue';
import { computed } from 'vue';
import AlertSetupPanel from './AlertSetupPanel.vue';
import PredictionCards from './PredictionCards.vue';
import { formatStopDescription } from './stopPresentation';
import type {
  AlertSettings,
  NearbyStop,
  Prediction,
  PredictionAlertRequest,
} from '../domain/types';
import type { PermissionState } from '../services/notificationService';

const props = defineProps<{
  settings: AlertSettings;
  predictions: Prediction[];
  selectedPredictionId: string | null;
  statusMessage: string;
  isLoading: boolean;
  permission: PermissionState;
  lastUpdated: string | null;
  staleSince?: string | null;
  selectedStop: NearbyStop | null;
  isSelectedStopFavorite: boolean;
  themeMode?: 'light' | 'dark';
  displayMode?: 'full' | 'predictions-only';
}>();

const emit = defineEmits<{
  update: [settings: AlertSettings];
  selectPrediction: [prediction: Prediction];
  createAlert: [request: PredictionAlertRequest];
  toggleSelectedStopFavorite: [];
  requestPermission: [];
  startMonitoring: [];
}>();

const selectedStopPresentation = computed(() =>
  props.selectedStop ? formatStopDescription(props.selectedStop.description) : null,
);
</script>

<template>
  <AlertSetupPanel
    v-if="displayMode !== 'predictions-only'"
    :settings="settings"
    :predictions="predictions"
    :selected-prediction-id="selectedPredictionId"
    :status-message="statusMessage"
    :is-loading="isLoading"
    :permission="permission"
    :last-updated="lastUpdated"
    :stale-since="staleSince"
    :selected-stop="selectedStop"
    :is-selected-stop-favorite="isSelectedStopFavorite"
    @update="emit('update', $event)"
    @select-prediction="emit('selectPrediction', $event)"
    @create-alert="emit('createAlert', $event)"
    @toggle-selected-stop-favorite="emit('toggleSelectedStopFavorite')"
    @request-permission="emit('requestPermission')"
    @start-monitoring="emit('startMonitoring')"
  />

  <aside
    v-else
    class="monitoring-panel tw:grid tw:content-start tw:gap-3 tw:overflow-y-auto tw:border-r tw:border-bh-border tw:bg-white tw:p-[18px] tw:dark:border-[#1f4a47] tw:dark:bg-bh-surface-2 tw:dark:text-[#e5e7eb] tw:max-[920px]:min-h-0 tw:max-[920px]:max-h-[calc(100%-34px)] tw:max-[920px]:border-r-0 tw:max-[920px]:p-[6px_8px_10px]"
  >
    <header v-if="selectedStop" class="selected-stop-card tw:flex tw:items-center tw:gap-3 tw:px-1">
      <div class="tw:grid tw:min-w-0 tw:flex-1 tw:gap-0.5">
        <h3
          class="tw:m-0 tw:truncate tw:text-bh-title tw:text-[1rem] tw:leading-[1.3] tw:dark:text-[#f9fafb]"
        >
          {{ selectedStopPresentation?.name }}
        </h3>
        <p class="tw:m-0 tw:text-[0.8rem] tw:text-bh-muted tw:dark:text-[#9eb7b4]">
          <template v-if="selectedStopPresentation?.addressNumber"
            >Nº {{ selectedStopPresentation.addressNumber }} ·
          </template>
          Ponto {{ selectedStop.publicCode || selectedStop.code }}
        </p>
      </div>
      <button
        type="button"
        class="favorite-stop-button tw:grid tw:size-11 tw:shrink-0 tw:place-items-center tw:rounded-full tw:border tw:border-[var(--bh-accent-16)] tw:bg-[var(--bh-accent-08)] tw:p-0 tw:text-bh-accent tw:transition-colors tw:duration-[160ms] tw:hover:bg-[var(--bh-accent-16)] tw:dark:border-[var(--bh-focus-16)] tw:dark:bg-[var(--bh-mint-08)] tw:dark:text-[#5eead4] tw:dark:hover:bg-[var(--bh-mint-16)]"
        :class="
          isSelectedStopFavorite
            ? 'tw:border-[#d97706] tw:bg-[#fff7ed] tw:text-[#d97706] tw:dark:border-[#fbbf24] tw:dark:bg-[#3b2410] tw:dark:text-[#fbbf24]'
            : ''
        "
        :aria-label="isSelectedStopFavorite ? 'Remover dos favoritos' : 'Salvar parada'"
        :title="isSelectedStopFavorite ? 'Remover dos favoritos' : 'Salvar parada'"
        :data-active="isSelectedStopFavorite"
        @click="emit('toggleSelectedStopFavorite')"
      >
        <Star
          class="tw:size-4"
          :class="isSelectedStopFavorite ? 'tw:fill-current' : ''"
          aria-hidden="true"
        />
      </button>
    </header>

    <p
      v-else
      class="tw:m-0 tw:rounded-lg tw:bg-[#f9fafb] tw:p-3 tw:text-[0.88rem] tw:leading-[1.4] tw:text-[#475467] tw:dark:bg-bh-surface-inset tw:dark:text-[#c7d7d4]"
    >
      Selecione um ponto no mapa para ver os próximos ônibus.
    </p>

    <PredictionCards
      v-if="selectedStop"
      :theme-mode="themeMode"
      :predictions="predictions"
      :selected-prediction-id="selectedPredictionId"
      :is-loading="isLoading"
      :stale-since="staleSince"
      @select-prediction="emit('selectPrediction', $event)"
      @create-alert="emit('createAlert', $event)"
    />
  </aside>
</template>
