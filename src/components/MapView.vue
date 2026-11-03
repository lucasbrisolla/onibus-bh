<script lang="ts">
export { routeBasePathOptions, routeFlowPathOptions } from './municipalMapScene';
export type { UserLocation } from './mapScene';
</script>

<script setup lang="ts">
import { Crosshair, LocateFixed } from '@lucide/vue';
import { ref } from 'vue';
import 'leaflet/dist/leaflet.css';
import type { NearbyStop, RoutePoint, Vehicle, VehicleApproachInfo } from '../domain/types';
import type { UserLocation as MapUserLocation } from './mapScene';
import { useMapSession } from '../composables/useMapSession';
import { createMunicipalMapScene } from './municipalMapScene';

const props = withDefaults(
  defineProps<{
    monitoredStop?: NearbyStop | null;
    nearbyStops?: NearbyStop[];
    route?: RoutePoint[];
    vehicles?: Vehicle[];
    themeMode?: 'light' | 'dark';
    monochromeMap?: boolean;
    selectedVehicleId?: string | null;
    selectedVehicleStatus?: VehicleApproachInfo | null;
    userLocation?: MapUserLocation | null;
    isLocating?: boolean;
    locationStatus?: string;
    showNearbyStops?: boolean;
  }>(),
  {
    monitoredStop: null,
    nearbyStops: () => [],
    route: () => [],
    vehicles: () => [],
    themeMode: 'light',
    monochromeMap: false,
    selectedVehicleId: null,
    selectedVehicleStatus: null,
    userLocation: null,
    isLocating: false,
    locationStatus: 'Use sua localização para encontrar pontos por perto.',
    showNearbyStops: true,
  },
);

const emit = defineEmits<{
  useCurrentLocation: [];
  selectStop: [stop: NearbyStop];
  moveMapArea: [payload: MapUserLocation];
  toggleNearbyStops: [showNearbyStops: boolean];
  toggleTheme: [];
}>();

const mapElement = ref<HTMLElement | null>(null);
useMapSession({
  element: mapElement,
  input: () => ({
    monitoredStop: props.monitoredStop,
    nearbyStops: props.nearbyStops,
    route: props.route,
    vehicles: props.vehicles,
    selectedVehicleId: props.selectedVehicleId,
    selectedVehicleStatus: props.selectedVehicleStatus,
    userLocation: props.userLocation,
    showNearbyStops: props.showNearbyStops,
  }),
  appearance: () => ({
    themeMode: props.themeMode,
    monochromeMap: props.monochromeMap,
  }),
  scene: createMunicipalMapScene({
    selectStop: stop => emit('selectStop', stop),
    moveMapArea: location => emit('moveMapArea', location),
  }),
});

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

function getLocationButtonThemeClasses(): string {
  return props.themeMode === 'dark'
    ? 'tw:border-[#2dd4bf]! tw:bg-[#2dd4bf]! tw:text-bh-on-primary!'
    : 'tw:border-bh-primary! tw:bg-bh-primary! tw:text-bh-on-primary!';
}
</script>

<template>
  <section
    class="map-panel map-view-panel tw:relative tw:h-full tw:min-h-[calc(100vh-79px)] tw:overflow-hidden tw:bg-[#e8ece6] tw:dark:bg-[#0b1616] tw:max-[920px]:min-h-[calc(100vh-62px)]"
  >
    <div
      ref="mapElement"
      class="map-surface tw:h-full tw:min-h-[calc(100vh-79px)] tw:max-[920px]:min-h-[calc(100vh-62px)]"
      aria-label="Mapa de ônibus e paradas"
    ></div>
    <div
      class="map-toggle-controls tw:absolute tw:left-[18px] tw:top-[18px] tw:z-[700] tw:grid tw:max-w-[calc(100%-72px)] tw:justify-items-start tw:gap-2 tw:max-[920px]:top-3 tw:max-[920px]:left-3"
    >
      <button
        type="button"
        class="map-compact-toggle map-points-toggle tw:inline-flex tw:touch-manipulation tw:select-none tw:items-center tw:gap-2 tw:rounded-full! tw:px-[11px_9px_7px_11px]! tw:text-[0.76rem] tw:font-extrabold tw:shadow-[0_10px_24px_var(--bh-shadow-08)] tw:backdrop-blur-[10px] tw:transition-[filter,transform] tw:duration-[150ms] tw:hover:brightness-105 tw:active:scale-[.98] tw:max-[920px]:px-[10px_8px_7px_10px]!"
        :class="[{ 'is-active': showNearbyStops }, getCompactToggleThemeClasses(showNearbyStops)]"
        :aria-pressed="showNearbyStops"
        @click="emit('toggleNearbyStops', !showNearbyStops)"
      >
        <span>Mostrar pontos</span>
        <span
          class="compact-switch tw:inline-flex tw:h-[18px] tw:w-[30px] tw:items-center tw:rounded-full tw:bg-[#d0d5dd] tw:p-0.5 tw:transition-colors tw:duration-[160ms]"
          :class="
            showNearbyStops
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
            class="tw:size-[14px] tw:rounded-full tw:bg-white tw:shadow-[0_1px_3px_var(--bh-shadow-16)] tw:transition-transform tw:duration-[160ms]"
            :class="showNearbyStops ? 'tw:translate-x-3' : ''"
          ></span>
        </span>
      </button>
      <button
        type="button"
        class="map-compact-toggle map-theme-toggle tw:hidden tw:touch-manipulation tw:select-none tw:items-center tw:gap-2 tw:rounded-full! tw:px-[11px_9px_7px_11px]! tw:text-[0.76rem] tw:font-extrabold tw:shadow-[0_10px_24px_var(--bh-shadow-08)] tw:backdrop-blur-[10px] tw:transition-[filter,transform] tw:duration-[150ms] tw:hover:brightness-105 tw:active:scale-[.98] tw:max-[920px]:inline-flex tw:max-[920px]:px-[10px_8px_7px_10px]!"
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
            class="tw:size-[14px] tw:rounded-full tw:bg-white tw:shadow-[0_1px_3px_var(--bh-shadow-16)] tw:transition-transform tw:duration-[160ms]"
            :class="themeMode === 'dark' ? 'tw:translate-x-3' : ''"
          ></span>
        </span>
      </button>
    </div>
    <div
      class="map-location-control tw:absolute tw:right-[26px] tw:top-[18px] tw:z-[700] tw:grid tw:max-w-[280px] tw:justify-items-end tw:gap-[7px] tw:max-[920px]:top-3 tw:max-[920px]:right-4 tw:max-[920px]:max-w-[44px]"
    >
      <p id="map-location-status" class="tw:sr-only" role="status" aria-live="polite">
        {{ locationStatus }}
      </p>
      <button
        type="button"
        class="primary map-location-button tw:grid tw:touch-manipulation tw:size-12 tw:place-items-center tw:rounded-[14px]! tw:border-bh-primary tw:bg-bh-primary tw:p-0! tw:text-bh-on-primary tw:shadow-[0_12px_32px_var(--bh-accent-28)] tw:transition-[filter,transform] tw:duration-[150ms] tw:hover:brightness-105 tw:active:scale-[.98] tw:max-[920px]:size-[42px] tw:max-[920px]:rounded-xl!"
        :aria-label="isLocating ? 'Localizando sua posição' : 'Usar minha localização'"
        aria-describedby="map-location-status"
        :title="isLocating ? 'Localizando sua posição' : 'Usar minha localização'"
        :disabled="isLocating"
        :class="[
          'tw:disabled:cursor-progress tw:disabled:bg-bh-disabled-bg tw:disabled:text-bh-disabled-text tw:dark:disabled:bg-bh-disabled-dark-bg tw:dark:disabled:text-bh-disabled-dark-text',
          getLocationButtonThemeClasses(),
        ]"
        @click="emit('useCurrentLocation')"
      >
        <LocateFixed v-if="!isLocating" class="tw:size-5 tw:stroke-[2.4]" aria-hidden="true" />
        <Crosshair v-else class="tw:size-5 tw:stroke-[2.4]" aria-hidden="true" />
      </button>
    </div>
  </section>
</template>
