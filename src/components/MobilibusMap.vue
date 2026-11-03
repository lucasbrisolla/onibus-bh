<script setup lang="ts">
import { ref } from 'vue';
import 'leaflet/dist/leaflet.css';
import type {
  MobilibusMapTile,
  MobilibusStop,
  MobilibusStopsStatus,
} from '../domain/mobilibusTypes';
import { useMapSession } from '../composables/useMapSession';
import { createMobilibusMapScene } from './mobilibusMapScene';
import { MOBILIBUS_STOPS_MIN_ZOOM } from './mobilibusMapTiles';

const props = withDefaults(
  defineProps<{
    stops?: MobilibusStop[];
    status?: MobilibusStopsStatus;
    error?: string | null;
    selectedStopId?: number | null;
    themeMode?: 'light' | 'dark';
    monochromeMap?: boolean;
  }>(),
  {
    stops: () => [],
    status: 'initial',
    error: null,
    selectedStopId: null,
    themeMode: 'light',
    monochromeMap: false,
  },
);

const emit = defineEmits<{
  requestTiles: [tiles: MobilibusMapTile[]];
  retry: [];
  selectStop: [stop: MobilibusStop];
  toggleTheme: [];
}>();

const mapElement = ref<HTMLElement | null>(null);
const showStops = ref(true);
const currentZoom = ref(MOBILIBUS_STOPS_MIN_ZOOM);
useMapSession({
  element: mapElement,
  input: () => ({
    stops: props.stops,
    selectedStopId: props.selectedStopId,
    showStops: showStops.value,
  }),
  appearance: () => ({
    themeMode: props.themeMode,
    monochromeMap: props.monochromeMap,
  }),
  scene: createMobilibusMapScene({
    requestTiles: tiles => emit('requestTiles', tiles),
    selectStop: stop => emit('selectStop', stop),
    zoomChanged: zoom => {
      currentZoom.value = zoom;
    },
  }),
});

function toggleStops() {
  showStops.value = !showStops.value;
}

function getCompactToggleThemeClasses(isActive: boolean): string {
  if (props.themeMode === 'dark') {
    return isActive
      ? 'tw:border-[#2dd4bf]! tw:bg-[var(--bh-glass-inset)]! tw:text-[#5eead4]!'
      : 'tw:border-[#28514d]! tw:bg-[var(--bh-glass-inset)]! tw:text-[#e5e7eb]!';
  }

  return isActive
    ? 'tw:border-[#99f6e4]! tw:bg-[var(--bh-glass-white)]! tw:text-[#0f766e]!'
    : 'tw:border-[#d0d5dd]! tw:bg-[var(--bh-glass-white)]! tw:text-[#344054]!';
}
</script>

<template>
  <section
    class="map-panel mobilibus-map-panel tw:relative tw:h-full tw:min-h-[calc(100vh-79px)] tw:overflow-hidden tw:rounded-none tw:border-0 tw:bg-[#e8ece6] tw:shadow-none tw:dark:bg-[#0b1616] tw:max-[920px]:h-[58vh] tw:max-[920px]:min-h-[calc(100vh-62px)] tw:max-[920px]:rounded-[14px] tw:max-[920px]:border tw:max-[920px]:border-[#d0d5dd] tw:max-[920px]:shadow-[0_14px_34px_var(--bh-shadow-16)]"
    aria-label="Mapa de pontos do Ótimo"
  >
    <div
      ref="mapElement"
      class="map-surface tw:h-full tw:min-h-[calc(100vh-79px)] tw:max-[920px]:min-h-[calc(100vh-62px)]"
      aria-label="Mapa de pontos do Ótimo"
    ></div>

    <div
      class="map-toggle-controls tw:absolute tw:left-[18px] tw:top-[18px] tw:z-[700] tw:grid tw:max-w-[calc(100%-72px)] tw:justify-items-start tw:gap-2 tw:max-[920px]:top-3 tw:max-[920px]:left-3"
    >
      <button
        type="button"
        class="map-compact-toggle map-points-toggle tw:inline-flex tw:items-center tw:gap-2 tw:rounded-full tw:border tw:border-[#d0d5dd] tw:bg-[var(--bh-glass-white)] tw:px-[11px] tw:py-[7px] tw:text-[.76rem] tw:font-extrabold tw:text-[#344054] tw:shadow-[0_10px_24px_var(--bh-shadow-08)] tw:backdrop-blur-[10px] tw:transition-colors tw:duration-[160ms] tw:max-[920px]:px-[10px_8px_7px_10px]"
        :class="[{ 'is-active': showStops }, getCompactToggleThemeClasses(showStops)]"
        :aria-pressed="showStops"
        @click="toggleStops"
      >
        <span>Mostrar pontos</span>
        <span
          class="compact-switch tw:inline-flex tw:h-[18px] tw:w-[30px] tw:items-center tw:rounded-full tw:bg-[#d0d5dd] tw:p-0.5 tw:transition-colors tw:duration-[160ms]"
          :class="
            showStops
              ? themeMode === 'dark'
                ? 'tw:bg-[#2dd4bf]!'
                : 'tw:bg-[#0d9488]!'
              : themeMode === 'dark'
                ? 'tw:bg-[#28514d]!'
                : 'tw:bg-[#d0d5dd]!'
          "
          aria-hidden="true"
        >
          <span
            class="tw:size-3.5 tw:rounded-full tw:bg-white tw:shadow-[0_1px_3px_var(--bh-shadow-16)] tw:transition-transform tw:duration-[160ms]"
            :class="showStops ? 'tw:translate-x-3' : ''"
          ></span>
        </span>
      </button>
      <button
        type="button"
        class="map-compact-toggle map-theme-toggle tw:hidden tw:items-center tw:gap-2 tw:rounded-full tw:border tw:border-[#d0d5dd] tw:bg-[var(--bh-glass-white)] tw:px-[11px] tw:py-[7px] tw:text-[.76rem] tw:font-extrabold tw:text-[#344054] tw:shadow-[0_10px_24px_var(--bh-shadow-08)] tw:backdrop-blur-[10px] tw:transition-colors tw:duration-[160ms] tw:max-[920px]:inline-flex tw:max-[920px]:px-[10px_8px_7px_10px]"
        :class="[
          { 'is-active': themeMode === 'dark' },
          getCompactToggleThemeClasses(themeMode === 'dark'),
        ]"
        :aria-pressed="themeMode === 'dark'"
        @click="emit('toggleTheme')"
      >
        <span>Modo escuro</span>
        <span
          class="compact-switch tw:inline-flex tw:h-[18px] tw:w-[30px] tw:items-center tw:rounded-full tw:bg-[#d0d5dd] tw:p-0.5 tw:transition-colors tw:duration-[160ms]"
          :class="themeMode === 'dark' ? 'tw:bg-[#2dd4bf]!' : 'tw:bg-[#d0d5dd]!'"
          aria-hidden="true"
        >
          <span
            class="tw:size-3.5 tw:rounded-full tw:bg-white tw:shadow-[0_1px_3px_var(--bh-shadow-16)] tw:transition-transform tw:duration-[160ms]"
            :class="themeMode === 'dark' ? 'tw:translate-x-3' : ''"
          ></span>
        </span>
      </button>
    </div>

    <p
      v-if="currentZoom < MOBILIBUS_STOPS_MIN_ZOOM"
      class="mobilibus-map-message tw:absolute tw:bottom-[18px] tw:left-[18px] tw:z-[700] tw:m-0 tw:max-w-[min(420px,calc(100%-36px))] tw:rounded-[10px] tw:border tw:border-[#d0d5dd] tw:bg-[var(--bh-glass-white)] tw:px-3 tw:py-2.5 tw:text-[.82rem] tw:font-bold tw:leading-[1.4] tw:text-[#344054] tw:shadow-[0_10px_24px_var(--bh-shadow-16)] tw:backdrop-blur-[8px] tw:dark:border-[#28514d] tw:dark:bg-[var(--bh-glass-inset)] tw:dark:text-[#c7d7d4]"
      role="status"
    >
      Aproxime o mapa para carregar os pontos do Ótimo.
    </p>
    <p
      v-else-if="status === 'loading' && stops.length === 0"
      class="mobilibus-map-message tw:absolute tw:bottom-[18px] tw:left-[18px] tw:z-[700] tw:m-0 tw:max-w-[min(420px,calc(100%-36px))] tw:rounded-[10px] tw:border tw:border-[#d0d5dd] tw:bg-[var(--bh-glass-white)] tw:px-3 tw:py-2.5 tw:text-[.82rem] tw:font-bold tw:leading-[1.4] tw:text-[#344054] tw:shadow-[0_10px_24px_var(--bh-shadow-16)] tw:backdrop-blur-[8px] tw:dark:border-[#28514d] tw:dark:bg-[var(--bh-glass-inset)] tw:dark:text-[#c7d7d4]"
      role="status"
      aria-live="polite"
    >
      Carregando pontos do Ótimo...
    </p>
    <p
      v-else-if="status === 'empty'"
      class="mobilibus-map-message tw:absolute tw:bottom-[18px] tw:left-[18px] tw:z-[700] tw:m-0 tw:max-w-[min(420px,calc(100%-36px))] tw:rounded-[10px] tw:border tw:border-[#d0d5dd] tw:bg-[var(--bh-glass-white)] tw:px-3 tw:py-2.5 tw:text-[.82rem] tw:font-bold tw:leading-[1.4] tw:text-[#344054] tw:shadow-[0_10px_24px_var(--bh-shadow-16)] tw:backdrop-blur-[8px] tw:dark:border-[#28514d] tw:dark:bg-[var(--bh-glass-inset)] tw:dark:text-[#c7d7d4]"
      role="status"
    >
      Nenhum ponto do Ótimo foi encontrado nesta área.
    </p>
    <div
      v-else-if="status === 'error'"
      class="mobilibus-map-message mobilibus-map-message--error tw:absolute tw:bottom-[18px] tw:left-[18px] tw:z-[700] tw:m-0 tw:flex tw:max-w-[min(420px,calc(100%-36px))] tw:items-center tw:gap-3 tw:rounded-[10px] tw:border tw:border-[#fda29b] tw:bg-[#fff5f5] tw:px-3 tw:py-2.5 tw:text-[0.82rem] tw:font-bold tw:leading-[1.4] tw:text-[#b42318] tw:shadow-[0_10px_24px_var(--bh-shadow-16)] tw:backdrop-blur-[8px] tw:dark:border-[#7f1d1d] tw:dark:bg-[#3b1717] tw:dark:text-[#fecaca] tw:max-[920px]:items-stretch tw:max-[920px]:flex-col"
      role="alert"
    >
      <span>{{ error ?? 'Não foi possível carregar os pontos do Ótimo.' }}</span>
      <button
        type="button"
        class="primary tw:shrink-0 tw:border-bh-primary tw:bg-bh-primary tw:px-2.5 tw:py-2 tw:text-[.76rem] tw:text-bh-on-primary tw:dark:border-[#2dd4bf] tw:dark:bg-[#2dd4bf]"
        @click="emit('retry')"
      >
        Tentar novamente
      </button>
    </div>
    <p
      v-else-if="stops.length > 0"
      class="mobilibus-map-count tw:absolute tw:right-[18px] tw:top-[18px] tw:bottom-auto tw:left-auto tw:z-[700] tw:m-0 tw:rounded-[10px] tw:border tw:border-[#d0d5dd] tw:bg-[var(--bh-glass-white)] tw:px-3 tw:py-2.5 tw:text-[.82rem] tw:font-bold tw:text-bh-primary-hover tw:shadow-[0_10px_24px_var(--bh-shadow-16)] tw:backdrop-blur-[8px] tw:dark:border-[#28514d] tw:dark:bg-[var(--bh-glass-inset)] tw:dark:text-[#c7d7d4]"
      role="status"
      aria-live="polite"
    >
      {{ stops.length }} {{ stops.length === 1 ? 'ponto visível' : 'pontos visíveis' }}
    </p>
  </section>
</template>
