<script lang="ts">
import { mapRouteLayerStyles, type MapSceneRouteLayer as SceneRouteLayer } from './mapScene';

function createRoutePathOptions(layer: SceneRouteLayer) {
  return {
    className: layer.kind === 'base' ? 'map-route-base-path' : 'map-route-flow-path',
    color: layer.color,
    ...(layer.dashPattern ? { dashArray: layer.dashPattern } : {}),
    lineCap: layer.lineCap,
    lineJoin: layer.lineJoin,
    opacity: layer.opacity,
    weight: layer.weight,
  };
}

const routePathUtilityClasses: Record<SceneRouteLayer['kind'], string> = {
  base: 'tw:drop-shadow-[0_0_3px_var(--bh-action-28)]',
  flow: 'tw:animate-route-flow tw:[mix-blend-mode:screen] tw:pointer-events-none tw:motion-reduce:animate-none',
};

export const routeBasePathOptions = {
  ...createRoutePathOptions(mapRouteLayerStyles.base),
};

export const routeFlowPathOptions = {
  ...createRoutePathOptions(mapRouteLayerStyles.flow),
};

export type { UserLocation } from './mapScene';
</script>

<script setup lang="ts">
import { Crosshair, LocateFixed } from '@lucide/vue';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { NearbyStop, RoutePoint, Vehicle, VehicleApproachInfo } from '../domain/types';
import { createMapBehavior } from './mapBehavior';
import { createMapInteractionOptions } from './mapInteractionOptions';
import { createMapLifecycle, type MapLifecycle } from './mapLifecycle';
import { mapSceneRenderingPolicy, type MapSceneRenderingStrategy } from './mapSceneRenderingPolicy';
import {
  getMapMarkerUtilityClasses,
  mapMarkerContentUtilities,
  mapStopClusterTextUtilities,
  mapStopClusterUtilities,
  mapStopTooltipClassName,
  mapStopTooltipContentClassName,
  mapStopTooltipNumberClassName,
  mapVehicleTooltipClassName,
} from './mapMarkerStyles';
import {
  getChangedMapSceneLayers,
  type MapBounds,
  type MapScene,
  type MapSceneInput,
  type MapSceneLayerChanges,
  type MapScenePopup,
  type MapSceneStop,
  type UserLocation as MapUserLocation,
} from './mapScene';
import type { MapViewportCommand } from './mapViewportPolicy';

const STOP_CLUSTER_ZOOM_THRESHOLD = 16;
const STOP_CLUSTER_RADIUS_PX = 44;

interface MapRenderMeasurement {
  durationMs: number;
  strategy: MapSceneRenderingStrategy;
  changedLayers: MapSceneLayerChanges;
  renderedLayers: MapSceneLayerChanges;
  featureCounts: {
    stops: number;
    routePaths: number;
    vehicles: number;
    userLocation: number;
  };
}

interface MapRenderBenchmark {
  forceFullRender: boolean;
  forceIncremental: boolean;
  measurements: MapRenderMeasurement[];
}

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
let mapLifecycle: MapLifecycle | null = null;
let stopLayer: L.LayerGroup | null = null;
let routeLayer: L.LayerGroup | null = null;
let vehicleLayer: L.LayerGroup | null = null;
let userLocationLayer: L.LayerGroup | null = null;
let isExecutingProgrammaticViewportCommand = false;
let activeMapScene: MapScene | null = null;
const mapBehavior = createMapBehavior();

const stopIconSvg = `
  <svg data-map-icon="stop" class="tw:size-[14px] tw:fill-none tw:stroke-current tw:stroke-[2.2] tw:stroke-linecap-round tw:stroke-linejoin-round" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" />
    <circle cx="12" cy="10" r="3" />
  </svg>
`;
const monitoredStopIconSvg = stopIconSvg
  .replace('tw:size-[14px]', 'tw:size-5')
  .replace('tw:stroke-[2.2]', 'tw:stroke-2');
const vehicleIconSvg = `
  <svg data-map-icon="vehicle" class="tw:size-[18px] tw:fill-none tw:stroke-current tw:stroke-[2.1] tw:stroke-linecap-round tw:stroke-linejoin-round" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 6 2 7" />
    <path d="M10 6h4" />
    <path d="m22 7-2-1" />
    <rect width="16" height="16" x="4" y="3" rx="2" />
    <path d="M4 11h16" />
    <path d="M8 15h.01" />
    <path d="M16 15h.01" />
    <path d="M6 19v2" />
    <path d="M18 21v-2" />
  </svg>
`;
const userLocationIconSvg = `
  <svg data-map-icon="user-location" class="tw:size-[22px] tw:fill-none tw:stroke-current tw:stroke-2 tw:stroke-linecap-round tw:stroke-linejoin-round" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="12" cy="12" r="3.5" />
    <path d="M12 2v3" />
    <path d="M12 19v3" />
    <path d="M2 12h3" />
    <path d="M19 12h3" />
    <circle cx="12" cy="12" r="8" opacity="0.35" />
  </svg>
`;

function createMarkerIcon(className: string, markup: string, size = 34) {
  return L.divIcon({
    className: ['map-marker', className, getMapMarkerUtilityClasses(className)].join(' '),
    html: '<span class="' + mapMarkerContentUtilities + '">' + markup + '</span>',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function getMap(): L.Map | null {
  return mapLifecycle?.getMap() ?? null;
}

function clearLayer(layer: L.Layer | null) {
  const currentMap = getMap();

  if (currentMap && layer) {
    currentMap.removeLayer(layer);
  }
}

function invalidateMapSize() {
  mapLifecycle?.invalidateSize();
}

function buildMapSceneInput(): MapSceneInput {
  return {
    monitoredStop: props.monitoredStop,
    nearbyStops: props.nearbyStops,
    route: props.route,
    vehicles: props.vehicles,
    selectedVehicleId: props.selectedVehicleId,
    selectedVehicleStatus: props.selectedVehicleStatus,
    userLocation: props.userLocation,
    showNearbyStops: props.showNearbyStops,
  };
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

function getLocationButtonThemeClasses(): string {
  return props.themeMode === 'dark'
    ? 'tw:border-[#2dd4bf]! tw:bg-[#2dd4bf]! tw:text-bh-on-primary!'
    : 'tw:border-bh-primary! tw:bg-bh-primary! tw:text-bh-on-primary!';
}

function escapePopupText(value: string): string {
  return value.replace(/[&<>"']/g, character => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };

    return entities[character] ?? character;
  });
}

function renderPopup(popup: MapScenePopup): string {
  return [
    `<strong>${escapePopupText(popup.title)}</strong>`,
    ...popup.body.map(line => `<br>${escapePopupText(line)}`),
  ].join('');
}

function renderStops(scene: MapScene) {
  const currentMap = getMap();

  if (!currentMap) {
    return;
  }
  const map: L.Map = currentMap;

  clearLayer(stopLayer);
  const nextLayer = L.layerGroup();
  stopLayer = nextLayer;

  function renderStopMarker(stop: MapSceneStop) {
    const isMonitored = stop.role === 'monitored';
    const marker = L.marker([stop.coordinate.latitude, stop.coordinate.longitude], {
      icon: createMarkerIcon(
        isMonitored ? 'is-monitored' : 'is-stop',
        isMonitored ? monitoredStopIconSvg : stopIconSvg,
        isMonitored ? 34 : 24,
      ),
      title: stop.markerTitle,
      keyboard: true,
      zIndexOffset: isMonitored ? 1400 : 0,
    });

    marker.bindPopup(renderPopup(stop.popup)).on('click', () => emit('selectStop', stop.source));

    if (stop.label) {
      const tooltipContent = document.createElement('span');
      tooltipContent.className = mapStopTooltipContentClassName;
      const name = document.createElement('span');
      name.textContent = stop.label.text;
      tooltipContent.append(name);

      if (stop.label.secondaryText) {
        const number = document.createElement('span');
        number.className = mapStopTooltipNumberClassName;
        number.textContent = stop.label.secondaryText;
        tooltipContent.append(number);
      }

      marker.bindTooltip(tooltipContent, {
        className: mapStopTooltipClassName,
        direction: 'top',
        offset: [0, -18],
        opacity: 1,
        permanent: stop.label.permanent,
      });
    }

    marker.addTo(nextLayer);
  }

  function renderStopCluster(stops: readonly MapSceneStop[]) {
    if (stops.length < 2) {
      return;
    }

    const locations = stops.map(stop =>
      L.latLng(stop.coordinate.latitude, stop.coordinate.longitude),
    );
    const bounds = L.latLngBounds(locations);
    const marker = L.marker(bounds.getCenter(), {
      icon: L.divIcon({
        className: 'map-stop-cluster ' + mapStopClusterUtilities,
        html:
          '<span aria-hidden="true" class="' +
          mapStopClusterTextUtilities +
          '">' +
          stops.length +
          '</span>',
        iconSize: [36, 36],
        iconAnchor: [18, 18],
      }),
      title: `${stops.length} pontos próximos`,
      keyboard: true,
      zIndexOffset: 100,
    });

    marker.on('click', () =>
      executeProgrammaticViewportChange(() => {
        map.fitBounds(bounds, { padding: [48, 48], maxZoom: STOP_CLUSTER_ZOOM_THRESHOLD });
      }),
    );
    marker.addTo(nextLayer);
  }

  function groupNearbyStops(stops: readonly MapSceneStop[]): MapSceneStop[][] {
    if (map.getZoom() >= STOP_CLUSTER_ZOOM_THRESHOLD) {
      return stops.map(stop => [stop]);
    }

    const projected = stops.map(stop => ({
      stop,
      point: map.project([stop.coordinate.latitude, stop.coordinate.longitude]),
    }));
    const parents = projected.map((_, index) => index);
    const buckets = new Map<string, number[]>();

    function find(index: number): number {
      if (parents[index] !== index) {
        parents[index] = find(parents[index]);
      }
      return parents[index];
    }

    function unite(left: number, right: number) {
      const leftRoot = find(left);
      const rightRoot = find(right);
      if (leftRoot !== rightRoot) {
        parents[rightRoot] = leftRoot;
      }
    }

    projected.forEach(({ point }, index) => {
      const cellX = Math.floor(point.x / STOP_CLUSTER_RADIUS_PX);
      const cellY = Math.floor(point.y / STOP_CLUSTER_RADIUS_PX);

      for (let offsetX = -1; offsetX <= 1; offsetX += 1) {
        for (let offsetY = -1; offsetY <= 1; offsetY += 1) {
          const neighborKey = `${cellX + offsetX}:${cellY + offsetY}`;
          for (const otherIndex of buckets.get(neighborKey) ?? []) {
            if (point.distanceTo(projected[otherIndex].point) <= STOP_CLUSTER_RADIUS_PX) {
              unite(index, otherIndex);
            }
          }
        }
      }

      const key = `${cellX}:${cellY}`;
      const cell = buckets.get(key) ?? [];
      cell.push(index);
      buckets.set(key, cell);
    });

    const groups = new Map<number, MapSceneStop[]>();
    projected.forEach(({ stop }, index) => {
      const root = find(index);
      const group = groups.get(root) ?? [];
      group.push(stop);
      groups.set(root, group);
    });

    return [...groups.values()];
  }

  const monitoredStop = scene.stops.find(stop => stop.role === 'monitored');
  if (monitoredStop) {
    renderStopMarker(monitoredStop);
  }

  const nearbyStops = scene.stops.filter(stop => stop.role === 'nearby');
  for (const group of groupNearbyStops(nearbyStops)) {
    if (map.getZoom() >= STOP_CLUSTER_ZOOM_THRESHOLD) {
      renderStopMarker(group[0]);
    } else {
      renderStopCluster(group);
    }
  }

  nextLayer.addTo(map);
}

function getMobileSheetHeight(): number {
  if (
    typeof window === 'undefined' ||
    typeof window.matchMedia !== 'function' ||
    !window.matchMedia('(max-width: 920px)').matches
  ) {
    return 0;
  }

  const sheet = document.querySelector<HTMLElement>('.mobile-bottom-sheet');
  return sheet ? Math.ceil(sheet.getBoundingClientRect().height) : 0;
}

function renderUserLocation(scene: MapScene) {
  const currentMap = getMap();

  if (!currentMap) {
    return;
  }

  clearLayer(userLocationLayer);
  userLocationLayer = null;

  if (!scene.userLocation) {
    return;
  }

  userLocationLayer = L.layerGroup();
  L.marker([scene.userLocation.coordinate.latitude, scene.userLocation.coordinate.longitude], {
    icon: createMarkerIcon('is-user-location', userLocationIconSvg),
    title: scene.userLocation.markerTitle,
    zIndexOffset: 1000,
  })
    .bindPopup(renderPopup(scene.userLocation.popup))
    .addTo(userLocationLayer);

  userLocationLayer.addTo(currentMap);
}

function renderRoute(scene: MapScene) {
  const currentMap = getMap();

  if (!currentMap) {
    return;
  }

  clearLayer(routeLayer);
  routeLayer = null;

  if (!scene.route) {
    return;
  }

  const routeCoordinates = scene.route.coordinates.map(
    point => [point.latitude, point.longitude] as L.LatLngTuple,
  );
  const routePaths = scene.route.layers.map(layer => {
    const themedLayer =
      props.themeMode === 'dark'
        ? { ...layer, color: layer.kind === 'base' ? '#14b8a6' : '#ccfbf1' }
        : layer;

    return L.polyline(routeCoordinates, createRoutePathOptions(themedLayer));
  });
  routeLayer = L.layerGroup(routePaths);

  try {
    routeLayer.addTo(currentMap);
    routePaths.forEach((path, index) => {
      const kind = scene.route?.layers[index]?.kind;
      if (kind) {
        path.getElement()?.classList.add(...routePathUtilityClasses[kind].split(/\s+/));
      }
    });
  } catch {
    routeLayer = null;
  }
}

function renderVehicles(scene: MapScene) {
  const currentMap = getMap();

  if (!currentMap) {
    return;
  }

  clearLayer(vehicleLayer);
  vehicleLayer = L.layerGroup();

  for (const vehicle of scene.vehicles) {
    const marker = L.marker([vehicle.coordinate.latitude, vehicle.coordinate.longitude], {
      icon: createMarkerIcon(
        vehicle.isHighlighted ? 'is-vehicle is-selected-vehicle' : 'is-vehicle',
        vehicleIconSvg,
      ),
      title: vehicle.markerTitle,
      zIndexOffset: vehicle.isHighlighted ? 1200 : 0,
    });

    if (vehicle.label) {
      marker.bindTooltip(vehicle.label.text, {
        className: mapVehicleTooltipClassName,
        direction: 'top',
        offset: [0, -18],
        opacity: 1,
        permanent: vehicle.label.permanent,
      });
    }

    marker.addTo(vehicleLayer);
  }

  try {
    vehicleLayer.addTo(currentMap);
  } catch {
    vehicleLayer = null;
  }
}

function createComfortableBounds(bounds: MapBounds, minimumSpan: number) {
  const leafletBounds = L.latLngBounds(
    [bounds.southWest.latitude, bounds.southWest.longitude],
    [bounds.northEast.latitude, bounds.northEast.longitude],
  );
  const southWest = leafletBounds.getSouthWest();
  const northEast = leafletBounds.getNorthEast();
  const latSpan = Math.max(northEast.lat - southWest.lat, minimumSpan);
  const lngSpan = Math.max(northEast.lng - southWest.lng, minimumSpan);
  const center = leafletBounds.getCenter();

  return L.latLngBounds(
    [center.lat - latSpan / 2, center.lng - lngSpan / 2],
    [center.lat + latSpan / 2, center.lng + lngSpan / 2],
  );
}

function executeProgrammaticViewportChange(change: () => void) {
  isExecutingProgrammaticViewportCommand = true;
  try {
    change();
  } finally {
    isExecutingProgrammaticViewportCommand = false;
  }
}

function executeViewportCommand(command: MapViewportCommand) {
  const currentMap = getMap();
  if (!currentMap) {
    return;
  }

  switch (command.type) {
    case 'keep':
      return;
    case 'set-default-view':
      executeProgrammaticViewportChange(() => {
        currentMap.setView([command.center.latitude, command.center.longitude], command.zoom);
      });
      return;
    case 'fit-bounds':
      executeProgrammaticViewportChange(() => {
        currentMap.fitBounds(createComfortableBounds(command.bounds, command.minimumSpan), {
          paddingTopLeft: [...command.padding],
          paddingBottomRight: [command.padding[0], command.padding[1] + getMobileSheetHeight()],
          maxZoom: command.maxZoom,
        });
      });
      return;
    case 'emit-area-change':
      emit('moveMapArea', command.center);
  }
}

function handleMapMoveStart() {
  if (!isExecutingProgrammaticViewportCommand) {
    return;
  }

  mapBehavior.dispatch({ type: 'programmatic-move-started' });
}

function handleMapMoveEnd() {
  const currentMap = getMap();

  if (!currentMap) {
    return;
  }

  const center = currentMap.getCenter();
  const result = mapBehavior.dispatch({
    type: 'moveend',
    center: {
      latitude: center.lat,
      longitude: center.lng,
    },
  });
  executeViewportCommand(result.viewport);
}

function renderMapData() {
  if (!getMap()) {
    return;
  }

  const renderStartedAt = performance.now();
  const result = mapBehavior.dispatch({
    type: 'scene-updated',
    input: buildMapSceneInput(),
  });
  const previousScene = activeMapScene;
  const changedLayers = getChangedMapSceneLayers(previousScene, result.scene);
  const benchmark = (window as Window & { __onibusBhMapRenderBenchmark?: MapRenderBenchmark })
    .__onibusBhMapRenderBenchmark;
  const useIncrementalRendering =
    benchmark?.forceIncremental ||
    (!benchmark?.forceFullRender && mapSceneRenderingPolicy.strategy === 'incremental');
  const renderedLayers = useIncrementalRendering
    ? changedLayers
    : { stops: true, userLocation: true, route: true, vehicles: true };
  activeMapScene = result.scene;
  if (renderedLayers.stops) {
    renderStops(result.scene);
  }
  if (renderedLayers.userLocation) {
    renderUserLocation(result.scene);
  }
  if (renderedLayers.route) {
    renderRoute(result.scene);
  }
  if (renderedLayers.vehicles) {
    renderVehicles(result.scene);
  }
  executeViewportCommand(result.viewport);
  invalidateMapSize();

  benchmark?.measurements.push({
    durationMs: performance.now() - renderStartedAt,
    strategy: useIncrementalRendering ? 'incremental' : 'full-render',
    changedLayers,
    renderedLayers,
    featureCounts: {
      stops: result.scene.stops.length,
      routePaths: result.scene.route?.layers.length ?? 0,
      vehicles: result.scene.vehicles.length,
      userLocation: result.scene.userLocation ? 1 : 0,
    },
  });
}

function handleMapZoomEnd() {
  if (activeMapScene) {
    renderStops(activeMapScene);
  }
}

onMounted(() => {
  if (!mapElement.value) {
    return;
  }

  mapLifecycle = createMapLifecycle({
    element: mapElement.value,
    themeMode: props.themeMode,
    monochromeMap: props.monochromeMap,
    mapOptions: createMapInteractionOptions(),
  });
  mapLifecycle.mount();
  mapLifecycle.listen('movestart', handleMapMoveStart);
  mapLifecycle.listen('moveend', handleMapMoveEnd);
  mapLifecycle.listen('zoomend', handleMapZoomEnd);
  renderMapData();
  invalidateMapSize();
});

onBeforeUnmount(() => {
  mapLifecycle?.destroy();
  mapLifecycle = null;
});

watch(
  () => [
    props.monitoredStop,
    props.nearbyStops,
    props.showNearbyStops,
    props.userLocation,
    props.route,
    props.vehicles,
    props.selectedVehicleId,
    props.selectedVehicleStatus,
  ],
  () => renderMapData(),
  { deep: true },
);

watch(
  () => props.themeMode,
  themeMode => {
    mapLifecycle?.setTheme(themeMode);
    if (activeMapScene) {
      renderRoute(activeMapScene);
    }
  },
);

watch(
  () => props.monochromeMap,
  monochromeMap => mapLifecycle?.setMonochromeMap(monochromeMap),
);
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
