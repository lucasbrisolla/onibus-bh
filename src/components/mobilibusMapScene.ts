import L from 'leaflet';
import type { MobilibusMapTile, MobilibusStop } from '../domain/mobilibusTypes';
import type { MapSceneDefinition } from '../composables/useMapSession';
import { getMapMarkerUtilityClasses, mapMarkerContentUtilities } from './mapMarkerStyles';
import { MOBILIBUS_STOPS_MIN_ZOOM, tilesFromBounds } from './mobilibusMapTiles';

interface MobilibusMapInput {
  stops: MobilibusStop[];
  selectedStopId: number | null;
  showStops: boolean;
}

interface MobilibusMapEvents {
  requestTiles(tiles: MobilibusMapTile[]): void;
  selectStop(stop: MobilibusStop): void;
  zoomChanged(zoom: number): void;
}

export function createMobilibusMapScene(
  events: MobilibusMapEvents,
): MapSceneDefinition<MobilibusMapInput> {
  return {
    initialView: { center: [-19.916342, -43.993759], zoom: MOBILIBUS_STOPS_MIN_ZOOM },
    create(leafletMap) {
      let currentMap: L.Map | null = leafletMap;
      let stopLayer: L.LayerGroup | null = null;
      let input: MobilibusMapInput = { stops: [], selectedStopId: null, showStops: true };
      let hasRequestedInitialTiles = false;
      const stopIconSvg = `
  <svg data-map-icon="mobilibus-stop" class="tw:size-[14px] tw:fill-none tw:stroke-current tw:stroke-[2.2] tw:stroke-linecap-round tw:stroke-linejoin-round" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 1 1 16 0" />
    <circle cx="12" cy="10" r="3" />
  </svg>
`;

      function createMarkerIcon(isSelected: boolean) {
        const semanticClassName = isSelected
          ? 'is-stop is-mobilibus-stop is-selected-mobilibus-stop'
          : 'is-stop is-mobilibus-stop';

        return L.divIcon({
          className: [
            'map-marker',
            semanticClassName,
            getMapMarkerUtilityClasses(semanticClassName),
          ].join(' '),
          html: '<span class="' + mapMarkerContentUtilities + '">' + stopIconSvg + '</span>',
          iconSize: [34, 34],
          iconAnchor: [17, 17],
        });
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

      function renderPopup(stop: MobilibusStop): string {
        const body = [
          stop.address,
          stop.code ? `Código: ${stop.code}` : null,
          'Ponto da rede Ótimo/RMBH.',
        ].filter((value): value is string => value !== null);

        return [
          `<strong>${escapePopupText(stop.name)}</strong>`,
          ...body.map(line => `<br>${escapePopupText(line)}`),
        ].join('');
      }

      function getMap(): L.Map | null {
        return currentMap;
      }

      function requestVisibleTiles() {
        const currentMap = getMap();

        if (!currentMap) {
          return;
        }

        const zoom = Math.round(currentMap.getZoom());
        events.zoomChanged(zoom);
        events.requestTiles(tilesFromBounds(currentMap.getBounds(), zoom));
      }

      function clearStopLayer() {
        const currentMap = getMap();

        if (currentMap && stopLayer) {
          currentMap.removeLayer(stopLayer);
        }
        stopLayer = null;
      }

      function renderStops() {
        const currentMap = getMap();

        if (!currentMap) {
          return;
        }

        clearStopLayer();
        stopLayer = L.layerGroup();

        if (input.showStops) {
          const seenStopIds = new Set<number>();
          for (const stop of input.stops) {
            if (seenStopIds.has(stop.stopId)) {
              continue;
            }

            seenStopIds.add(stop.stopId);
            L.marker([stop.latitude, stop.longitude], {
              icon: createMarkerIcon(input.selectedStopId === stop.stopId),
              title: stop.name,
              keyboard: true,
            })
              .bindPopup(renderPopup(stop))
              .on('click', () => events.selectStop(stop))
              .addTo(stopLayer);
          }
        }

        stopLayer.addTo(currentMap);
      }

      return {
        update(nextInput) {
          input = nextInput;
          renderStops();
          if (!hasRequestedInitialTiles) {
            hasRequestedInitialTiles = true;
            requestVisibleTiles();
          }
        },
        events: { moveend: requestVisibleTiles },
        destroy() {
          stopLayer = null;
          currentMap = null;
        },
      };
    },
  };
}
