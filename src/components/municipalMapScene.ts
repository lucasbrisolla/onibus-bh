import L from 'leaflet';
import type { NearbyStop } from '../domain/types';
import type { MapSceneDefinition } from '../composables/useMapSession';
import type { MapTheme } from './mapBaseLayer';
import { createMapBehavior } from './mapBehavior';
import { createMapInteractionOptions } from './mapInteractionOptions';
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
  mapRouteLayerStyles,
  type MapSceneRouteLayer as SceneRouteLayer,
  type MapBounds,
  type MapScene,
  type MapSceneInput,
  type MapSceneLayerChanges,
  type MapScenePopup,
  type MapSceneStop,
  type UserLocation as MapUserLocation,
} from './mapScene';
import type { MapViewportCommand } from './mapViewportPolicy';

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

interface MunicipalMapEvents {
  selectStop(stop: NearbyStop): void;
  moveMapArea(location: MapUserLocation): void;
}

export function createMunicipalMapScene(
  events: MunicipalMapEvents,
): MapSceneDefinition<MapSceneInput> {
  return {
    mapOptions: createMapInteractionOptions(),
    create(leafletMap) {
      let currentMap: L.Map | null = leafletMap;
      let themeMode: MapTheme = 'light';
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
        return currentMap;
      }

      function clearLayer(layer: L.Layer | null) {
        const currentMap = getMap();

        if (currentMap && layer) {
          currentMap.removeLayer(layer);
        }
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

          marker
            .bindPopup(renderPopup(stop.popup))
            .on('click', () => events.selectStop(stop.source));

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
          // Parada sozinha aparece como ela mesma em qualquer zoom; só grupos viram contagem.
          if (group.length === 1) {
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
        if (!sheet) {
          return 0;
        }

        // A altura final vem do atributo, pois a sheet pode estar no meio da transição.
        const targetHeight = Number(sheet.dataset.targetHeight);
        return Math.ceil(targetHeight > 0 ? targetHeight : sheet.getBoundingClientRect().height);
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
        L.marker(
          [scene.userLocation.coordinate.latitude, scene.userLocation.coordinate.longitude],
          {
            icon: createMarkerIcon('is-user-location', userLocationIconSvg),
            title: scene.userLocation.markerTitle,
            zIndexOffset: 1000,
          },
        )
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
            themeMode === 'dark'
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
                paddingBottomRight: [
                  command.padding[0],
                  command.padding[1] + getMobileSheetHeight(),
                ],
                maxZoom: command.maxZoom,
              });
            });
            return;
          case 'emit-area-change':
            events.moveMapArea(command.center);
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

      function renderMapData(input: MapSceneInput) {
        if (!getMap()) {
          return;
        }

        const renderStartedAt = performance.now();
        const result = mapBehavior.dispatch({
          type: 'scene-updated',
          input,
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

      return {
        update(input) {
          renderMapData(input);
        },
        setTheme(nextTheme) {
          if (themeMode === nextTheme) return;
          themeMode = nextTheme;
          if (activeMapScene) renderRoute(activeMapScene);
        },
        events: {
          movestart: handleMapMoveStart,
          moveend: handleMapMoveEnd,
          zoomend: handleMapZoomEnd,
        },
        destroy() {
          stopLayer = routeLayer = vehicleLayer = userLocationLayer = null;
          activeMapScene = null;
          currentMap = null;
        },
      };
    },
  };
}
