import type { NearbyStop, RoutePoint, Vehicle, VehicleApproachInfo } from '../domain/types';
import { formatStopDescription } from './stopPresentation';

export interface MapCoordinate {
  latitude: number;
  longitude: number;
}

export type UserLocation = MapCoordinate;

export interface MapBounds {
  southWest: MapCoordinate;
  northEast: MapCoordinate;
}

export interface MapSceneLabel {
  text: string;
  secondaryText?: string;
  permanent: boolean;
}

export interface MapScenePopup {
  title: string;
  body: readonly string[];
}

export interface MapSceneStop {
  source: NearbyStop;
  coordinate: MapCoordinate;
  role: 'monitored' | 'nearby';
  markerTitle: string;
  popup: MapScenePopup;
  label: MapSceneLabel | null;
}

export interface MapSceneLocation {
  coordinate: MapCoordinate;
  markerTitle: string;
  popup: MapScenePopup;
}

export type MapRouteLayerKind = 'base' | 'flow';

export interface MapSceneRouteLayer {
  kind: MapRouteLayerKind;
  color: string;
  dashPattern?: string;
  lineCap: 'round';
  lineJoin: 'round';
  opacity: number;
  weight: number;
}

export interface MapSceneRoute {
  coordinates: readonly MapCoordinate[];
  layers: readonly MapSceneRouteLayer[];
}

export interface MapSceneVehicle {
  source: Vehicle;
  coordinate: MapCoordinate;
  markerTitle: string;
  isHighlighted: boolean;
  label: MapSceneLabel | null;
}

export interface MapScene {
  stops: readonly MapSceneStop[];
  userLocation: MapSceneLocation | null;
  route: MapSceneRoute | null;
  vehicles: readonly MapSceneVehicle[];
  bounds: MapBounds | null;
}

export interface MapSceneLayerChanges {
  stops: boolean;
  userLocation: boolean;
  route: boolean;
  vehicles: boolean;
}

export interface MapSceneInput {
  monitoredStop?: NearbyStop | null;
  nearbyStops?: readonly NearbyStop[];
  route?: readonly RoutePoint[];
  vehicles?: readonly Vehicle[];
  selectedVehicleId?: string | null;
  selectedVehicleStatus?: VehicleApproachInfo | null;
  userLocation?: MapCoordinate | null;
  showNearbyStops?: boolean;
}

export const mapRouteLayerStyles = {
  base: {
    kind: 'base',
    color: '#0f766e',
    lineCap: 'round',
    lineJoin: 'round',
    opacity: 0.88,
    weight: 5,
  },
  flow: {
    kind: 'flow',
    color: '#99f6e4',
    dashPattern: '2 12',
    lineCap: 'round',
    lineJoin: 'round',
    opacity: 0.58,
    weight: 3,
  },
} as const satisfies Record<MapRouteLayerKind, MapSceneRouteLayer>;

const routeLayers: readonly MapSceneRouteLayer[] = [
  mapRouteLayerStyles.base,
  mapRouteLayerStyles.flow,
];

function createMapBounds(coordinates: readonly MapCoordinate[]): MapBounds | null {
  if (coordinates.length === 0) {
    return null;
  }

  let minLatitude = coordinates[0].latitude;
  let maxLatitude = coordinates[0].latitude;
  let minLongitude = coordinates[0].longitude;
  let maxLongitude = coordinates[0].longitude;

  for (const coordinate of coordinates.slice(1)) {
    minLatitude = Math.min(minLatitude, coordinate.latitude);
    maxLatitude = Math.max(maxLatitude, coordinate.latitude);
    minLongitude = Math.min(minLongitude, coordinate.longitude);
    maxLongitude = Math.max(maxLongitude, coordinate.longitude);
  }

  return {
    southWest: {
      latitude: minLatitude,
      longitude: minLongitude,
    },
    northEast: {
      latitude: maxLatitude,
      longitude: maxLongitude,
    },
  };
}

export function createMapScene(input: MapSceneInput = {}): MapScene {
  const stops: MapSceneStop[] = [];
  const seenStopCodes = new Set<string>();

  function addStop(source: NearbyStop, role: MapSceneStop['role']): void {
    if (seenStopCodes.has(source.code)) {
      return;
    }

    seenStopCodes.add(source.code);
    const displayDescription = formatStopDescription(source.description);
    stops.push({
      source,
      coordinate: {
        latitude: source.latitude,
        longitude: source.longitude,
      },
      role,
      markerTitle: displayDescription.fullName,
      popup: {
        title: source.publicCode || source.code,
        body: [
          displayDescription.name,
          ...(displayDescription.addressNumber ? [`Nº ${displayDescription.addressNumber}`] : []),
          'Clique para ver os ônibus desta parada.',
        ],
      },
      label:
        role === 'monitored'
          ? {
              text: displayDescription.name,
              ...(displayDescription.addressNumber
                ? { secondaryText: `Nº ${displayDescription.addressNumber}` }
                : {}),
              permanent: true,
            }
          : null,
    });
  }

  if (input.monitoredStop) {
    addStop(input.monitoredStop, 'monitored');
  }

  if (input.showNearbyStops !== false) {
    for (const stop of input.nearbyStops ?? []) {
      addStop(stop, 'nearby');
    }
  }

  const userLocation = input.userLocation
    ? {
        coordinate: {
          latitude: input.userLocation.latitude,
          longitude: input.userLocation.longitude,
        },
        markerTitle: 'Sua posição',
        popup: {
          title: 'Sua posição',
          body: ['Localização ativa no mapa.'],
        },
      }
    : null;

  const visibleVehicles = input.selectedVehicleId
    ? (input.vehicles ?? []).filter(vehicle => vehicle.vehicleId === input.selectedVehicleId)
    : (input.vehicles ?? []);
  const vehicles = visibleVehicles.map<MapSceneVehicle>(source => {
    const isHighlighted =
      Boolean(input.selectedVehicleId) && source.vehicleId === input.selectedVehicleId;
    const hasFiniteMinutes =
      isHighlighted &&
      input.selectedVehicleStatus &&
      Number.isFinite(input.selectedVehicleStatus.minutes);

    return {
      source,
      coordinate: {
        latitude: source.latitude,
        longitude: source.longitude,
      },
      markerTitle: `${source.lineCode} - ${source.vehicleId}`,
      isHighlighted,
      label: isHighlighted
        ? {
            text: hasFiniteMinutes
              ? `${source.lineCode} • ${input.selectedVehicleStatus?.minutes} min`
              : source.lineCode,
            permanent: true,
          }
        : null,
    };
  });
  const routeCoordinates = (input.route ?? []).map(point => ({
    latitude: point.latitude,
    longitude: point.longitude,
  }));
  const route =
    routeCoordinates.length > 0 ? { coordinates: routeCoordinates, layers: routeLayers } : null;
  const bounds = createMapBounds([
    ...stops.map(stop => stop.coordinate),
    ...(userLocation ? [userLocation.coordinate] : []),
    ...(route?.coordinates ?? []),
    ...vehicles.map(vehicle => vehicle.coordinate),
  ]);

  return {
    stops,
    userLocation,
    route,
    vehicles,
    bounds,
  };
}

function areCoordinatesEqual(left: MapCoordinate, right: MapCoordinate): boolean {
  return left.latitude === right.latitude && left.longitude === right.longitude;
}

function arePopupsEqual(left: MapScenePopup, right: MapScenePopup): boolean {
  return (
    left.title === right.title &&
    left.body.length === right.body.length &&
    left.body.every((line, index) => line === right.body[index])
  );
}

function areLabelsEqual(left: MapSceneLabel | null, right: MapSceneLabel | null): boolean {
  return (
    left === right ||
    (left !== null &&
      right !== null &&
      left.text === right.text &&
      left.secondaryText === right.secondaryText &&
      left.permanent === right.permanent)
  );
}

function areStopsEqual(left: MapScene['stops'], right: MapScene['stops']): boolean {
  return (
    left.length === right.length &&
    left.every((stop, index) => {
      const nextStop = right[index];
      return (
        stop.source.code === nextStop.source.code &&
        stop.source.publicCode === nextStop.source.publicCode &&
        stop.source.latitude === nextStop.source.latitude &&
        stop.source.longitude === nextStop.source.longitude &&
        stop.source.description === nextStop.source.description &&
        stop.source.color === nextStop.source.color &&
        stop.role === nextStop.role &&
        stop.markerTitle === nextStop.markerTitle &&
        areCoordinatesEqual(stop.coordinate, nextStop.coordinate) &&
        arePopupsEqual(stop.popup, nextStop.popup) &&
        areLabelsEqual(stop.label, nextStop.label)
      );
    })
  );
}

function areUserLocationsEqual(
  left: MapScene['userLocation'],
  right: MapScene['userLocation'],
): boolean {
  return (
    left === right ||
    (left !== null &&
      right !== null &&
      areCoordinatesEqual(left.coordinate, right.coordinate) &&
      left.markerTitle === right.markerTitle &&
      arePopupsEqual(left.popup, right.popup))
  );
}

function areRoutesEqual(left: MapScene['route'], right: MapScene['route']): boolean {
  return (
    left === right ||
    (left !== null &&
      right !== null &&
      left.coordinates.length === right.coordinates.length &&
      left.coordinates.every((point, index) =>
        areCoordinatesEqual(point, right.coordinates[index]),
      ) &&
      left.layers.length === right.layers.length &&
      left.layers.every((layer, index) => {
        const nextLayer = right.layers[index];
        return (
          layer.kind === nextLayer.kind &&
          layer.color === nextLayer.color &&
          layer.dashPattern === nextLayer.dashPattern &&
          layer.lineCap === nextLayer.lineCap &&
          layer.lineJoin === nextLayer.lineJoin &&
          layer.opacity === nextLayer.opacity &&
          layer.weight === nextLayer.weight
        );
      }))
  );
}

function areVehiclesEqual(left: MapScene['vehicles'], right: MapScene['vehicles']): boolean {
  return (
    left.length === right.length &&
    left.every((vehicle, index) => {
      const nextVehicle = right[index];
      return (
        vehicle.source.latitude === nextVehicle.source.latitude &&
        vehicle.source.longitude === nextVehicle.source.longitude &&
        vehicle.source.color === nextVehicle.source.color &&
        vehicle.source.lineCode === nextVehicle.source.lineCode &&
        vehicle.source.vehicleId === nextVehicle.source.vehicleId &&
        vehicle.source.bearing === nextVehicle.source.bearing &&
        areCoordinatesEqual(vehicle.coordinate, nextVehicle.coordinate) &&
        vehicle.markerTitle === nextVehicle.markerTitle &&
        vehicle.isHighlighted === nextVehicle.isHighlighted &&
        areLabelsEqual(vehicle.label, nextVehicle.label)
      );
    })
  );
}

export function getChangedMapSceneLayers(
  previous: MapScene | null,
  current: MapScene,
): MapSceneLayerChanges {
  if (!previous) {
    return { stops: true, userLocation: true, route: true, vehicles: true };
  }

  return {
    stops: !areStopsEqual(previous.stops, current.stops),
    userLocation: !areUserLocationsEqual(previous.userLocation, current.userLocation),
    route: !areRoutesEqual(previous.route, current.route),
    vehicles: !areVehiclesEqual(previous.vehicles, current.vehicles),
  };
}
