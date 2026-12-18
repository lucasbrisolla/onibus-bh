// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import L from 'leaflet';
import { describe, expect, it, vi } from 'vitest';

import MapView, { routeBasePathOptions, routeFlowPathOptions } from './MapView.vue';
import { getMapBaseLayerConfig } from './mapBaseLayer';
import type { NearbyStop, Vehicle, VehicleApproachInfo } from '../domain/types';

const stop: NearbyStop = {
  code: '13566',
  publicCode: '40134',
  latitude: -19.916136,
  longitude: -43.99563,
  description: 'ROD ANEL RODOVIARIO CELSO MELLO AZEVEDO, 11749',
  color: 4,
};

const nearbyStop: NearbyStop = {
  code: '14276',
  publicCode: '40170',
  latitude: -19.916051,
  longitude: -43.991969,
  description: 'PCA CAPELA NOVA, 20',
  color: 4,
};

const vehicles: Vehicle[] = [
  {
    latitude: -19.915,
    longitude: -43.995,
    color: null,
    lineCode: '8350',
    vehicleId: '40743',
    bearing: null,
  },
  {
    latitude: -19.917,
    longitude: -43.994,
    color: null,
    lineCode: '8350',
    vehicleId: '40799',
    bearing: null,
  },
];

const selectedVehicleStatus: VehicleApproachInfo = {
  lineCode: '8350',
  minutes: 2,
  state: 'approaching',
  vehicleId: '40743',
  message: 'Ônibus 8350 está se aproximando da sua parada',
};

describe('MapView', () => {
  it('emits selected stop when a stop marker is clicked', async () => {
    const wrapper = mount(MapView, {
      props: {
        nearbyStops: [stop],
      },
      attachTo: document.body,
    });

    await wrapper.vm.$nextTick();
    const marker = wrapper.element.querySelector(
      '[title="Rod Anel Rodoviário Celso Mello Azevedo, 11749"]',
    );
    expect(marker).not.toBeNull();

    marker?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(wrapper.emitted('selectStop')).toEqual([[stop]]);
    wrapper.unmount();
  });

  it('renders the pilot stop icon for regular stop markers', async () => {
    const wrapper = mount(MapView, {
      props: {
        nearbyStops: [stop],
      },
      attachTo: document.body,
    });

    await wrapper.vm.$nextTick();

    expect(wrapper.element.querySelector('[data-map-icon="stop"]')).not.toBeNull();
    wrapper.unmount();
  });

  it('uses the stop icon for the monitored stop marker too', async () => {
    const wrapper = mount(MapView, {
      props: {
        monitoredStop: stop,
        nearbyStops: [stop],
      },
      attachTo: document.body,
    });

    await wrapper.vm.$nextTick();

    expect(wrapper.element.querySelector('.is-monitored [data-map-icon="stop"]')).not.toBeNull();
    expect(wrapper.text()).not.toContain('🚌');
    wrapper.unmount();
  });

  it('shows a small permanent label with the address for the monitored stop', async () => {
    const wrapper = mount(MapView, {
      props: {
        monitoredStop: stop,
        nearbyStops: [stop],
      },
      attachTo: document.body,
    });

    await wrapper.vm.$nextTick();

    const monitoredStopLabel = wrapper.element.querySelector('.map-stop-tooltip');
    expect(monitoredStopLabel?.textContent).toContain(
      'Rod Anel Rodoviário Celso Mello AzevedoNº 11749',
    );
    expect(monitoredStopLabel?.textContent).not.toContain('ROD ANEL');
    wrapper.unmount();
  });

  it('does not render the location badge copy when user location is active', async () => {
    const wrapper = mount(MapView, {
      props: {
        userLocation: {
          latitude: -19.916,
          longitude: -43.994,
        },
      },
      attachTo: document.body,
    });

    await wrapper.vm.$nextTick();

    expect(wrapper.text()).not.toContain('Sua posição');
    expect(wrapper.text()).not.toContain('Localização ativa');
    wrapper.unmount();
  });

  it('renders only the selected vehicle when a prediction card is chosen', async () => {
    const wrapper = mount(MapView, {
      props: {
        monitoredStop: stop,
        nearbyStops: [stop],
        vehicles,
        selectedVehicleId: '40743',
        selectedVehicleStatus,
      },
      attachTo: document.body,
    });

    await wrapper.vm.$nextTick();

    expect(wrapper.element.querySelector('[title="8350 - 40743"]')).not.toBeNull();
    expect(wrapper.element.querySelector('[title="8350 - 40799"]')).toBeNull();
    wrapper.unmount();
  });

  it('redraws only the vehicle layer when a vehicle moves', async () => {
    const wrapper = mount(MapView, {
      props: { monitoredStop: stop, nearbyStops: [stop], vehicles, selectedVehicleId: '40743' },
      attachTo: document.body,
    });
    await wrapper.vm.$nextTick();
    const stopBefore = wrapper.element.querySelector('[title^="Rod Anel"]');
    const vehicleBefore = wrapper.element.querySelector('[title="8350 - 40743"]');

    await wrapper.setProps({ vehicles: [{ ...vehicles[0], latitude: -19.9149 }, vehicles[1]] });

    expect(wrapper.element.querySelector('[title^="Rod Anel"]')).toBe(stopBefore);
    expect(wrapper.element.querySelector('[title="8350 - 40743"]')).not.toBe(vehicleBefore);
    wrapper.unmount();
  });

  it('renders the selected vehicle label supplied by the declarative scene', async () => {
    const wrapper = mount(MapView, {
      props: {
        vehicles: [vehicles[0]],
        selectedVehicleId: '40743',
        selectedVehicleStatus,
      },
      attachTo: document.body,
    });

    await wrapper.vm.$nextTick();

    expect(wrapper.element.querySelector('.map-vehicle-tooltip')?.textContent).toContain(
      '8350 • 2 min',
    );
    wrapper.unmount();
  });

  it('configures the route with a solid base and subtle animated inner stroke', () => {
    expect(routeBasePathOptions).toMatchObject({
      className: 'map-route-base-path',
      lineCap: 'round',
      lineJoin: 'round',
      opacity: 0.88,
      weight: 5,
    });

    expect(routeFlowPathOptions).toMatchObject({
      className: 'map-route-flow-path',
      dashArray: '2 12',
      lineCap: 'round',
      lineJoin: 'round',
      opacity: 0.58,
      weight: 3,
    });
  });

  it('emits when the compact stop visibility toggle is clicked', async () => {
    const wrapper = mount(MapView, {
      props: {
        nearbyStops: [stop],
        showNearbyStops: true,
      },
      attachTo: document.body,
    });

    await wrapper.find('.map-points-toggle').trigger('click');

    expect(wrapper.emitted('toggleNearbyStops')).toEqual([[false]]);
    wrapper.unmount();
  });

  it('emits when the compact map theme toggle is clicked', async () => {
    const wrapper = mount(MapView, {
      props: {
        themeMode: 'light',
      },
      attachTo: document.body,
    });

    await wrapper.find('.map-theme-toggle').trigger('click');

    expect(wrapper.emitted('toggleTheme')).toEqual([[]]);
    wrapper.unmount();
  });

  it('hides nearby stop markers but keeps the monitored stop visible when points are off', async () => {
    const wrapper = mount(MapView, {
      props: {
        monitoredStop: stop,
        nearbyStops: [stop, nearbyStop],
        showNearbyStops: false,
      },
      attachTo: document.body,
    });

    await wrapper.vm.$nextTick();

    expect(
      wrapper.element.querySelector('[title="Rod Anel Rodoviário Celso Mello Azevedo, 11749"]'),
    ).not.toBeNull();
    expect(wrapper.element.querySelector('[title="Pca Capela Nova, 20"]')).toBeNull();
    wrapper.unmount();
  });

  it('marks the dark base tile layer in dark mode', async () => {
    const wrapper = mount(MapView, {
      props: {
        themeMode: 'dark',
        nearbyStops: [stop],
      },
      attachTo: document.body,
    });

    await wrapper.vm.$nextTick();

    expect(document.body.querySelector('.map-base-tiles-dark')).not.toBeNull();
    expect(document.body.querySelector('.map-label-tiles-dark')).toBeNull();
    wrapper.unmount();
  });

  it('invalidates the map on window resize and stops after unmount', async () => {
    const invalidateSize = vi.spyOn(L.Map.prototype, 'invalidateSize');
    let triggerFrame: FrameRequestCallback | null = null;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
      triggerFrame = callback;
      return 1;
    });
    const wrapper = mount(MapView, { attachTo: document.body });
    const runFrame = () => (triggerFrame as FrameRequestCallback | null)?.(0);

    await wrapper.vm.$nextTick();
    const mapSurface = wrapper.element.querySelector('.map-surface') as HTMLElement;
    Object.defineProperties(mapSurface, {
      clientHeight: { configurable: true, value: 480 },
      clientWidth: { configurable: true, value: 640 },
    });
    runFrame();
    invalidateSize.mockClear();

    window.dispatchEvent(new Event('resize'));
    runFrame();

    expect(invalidateSize).toHaveBeenCalledWith(false);

    wrapper.unmount();
    invalidateSize.mockClear();
    window.dispatchEvent(new Event('resize'));
    runFrame();

    expect(invalidateSize).not.toHaveBeenCalled();
  });

  it('uses the configured provider and keeps map attribution visible', async () => {
    const light = getMapBaseLayerConfig('light', { cartoApiKey: 'test-key' });
    const dark = getMapBaseLayerConfig('dark', { cartoApiKey: 'test-key' });
    const wrapper = mount(MapView, { attachTo: document.body });

    await wrapper.vm.$nextTick();

    expect(light.url).toContain('/rastertiles/positron/');
    expect(dark.url).toContain('/dark_all/');
    expect(document.body.querySelector('.leaflet-control-attribution')?.textContent).toContain(
      'OpenStreetMap',
    );
    wrapper.unmount();
  });

  it('executes the default viewport command when the scene has no bounds', async () => {
    const setView = vi.spyOn(L.Map.prototype, 'setView');
    const wrapper = mount(MapView, { attachTo: document.body });

    await wrapper.vm.$nextTick();

    expect(setView).toHaveBeenCalledWith([-19.916342, -43.993759], 14);
    wrapper.unmount();
  });

  it('executes the scene bounds with the declarative comfort options', async () => {
    const fitBounds = vi.spyOn(L.Map.prototype, 'fitBounds');
    const wrapper = mount(MapView, {
      props: { nearbyStops: [stop] },
      attachTo: document.body,
    });

    await wrapper.vm.$nextTick();

    expect(fitBounds).toHaveBeenCalledWith(expect.anything(), {
      paddingTopLeft: [72, 72],
      paddingBottomRight: [72, 72],
      maxZoom: 15,
    });
    wrapper.unmount();
  });

  it('consumes programmatic moveend and emits the center of a later manual move', async () => {
    const fitBounds = vi.spyOn(L.Map.prototype, 'fitBounds').mockImplementation(function (
      this: L.Map,
    ) {
      this.fire('movestart');
      return this;
    });
    const mapFactory = vi.spyOn(L, 'map');
    const wrapper = mount(MapView, {
      props: { nearbyStops: [stop] },
      attachTo: document.body,
    });

    await wrapper.vm.$nextTick();

    const map = mapFactory.mock.results[0]?.value as L.Map;
    const center = L.latLng(-19.93, -44.01);
    vi.spyOn(map, 'getCenter').mockReturnValue(center);

    map.fire('moveend');
    expect(wrapper.emitted('moveMapArea')).toBeUndefined();

    map.fire('moveend');
    expect(wrapper.emitted('moveMapArea')).toEqual([
      [{ latitude: center.lat, longitude: center.lng }],
    ]);

    fitBounds.mockRestore();
    wrapper.unmount();
  });

  it('does not consume a manual move when the viewport command did not start a move', async () => {
    const fitBounds = vi.spyOn(L.Map.prototype, 'fitBounds').mockImplementation(function (
      this: L.Map,
    ) {
      return this;
    });
    const mapFactory = vi.spyOn(L, 'map');
    const wrapper = mount(MapView, {
      props: { nearbyStops: [stop] },
      attachTo: document.body,
    });

    await wrapper.vm.$nextTick();

    const map = mapFactory.mock.results.at(-1)?.value as L.Map;
    const center = L.latLng(-19.94, -44.03);
    vi.spyOn(map, 'getCenter').mockReturnValue(center);

    map.fire('moveend');
    expect(wrapper.emitted('moveMapArea')).toEqual([
      [{ latitude: center.lat, longitude: center.lng }],
    ]);

    fitBounds.mockRestore();
    wrapper.unmount();
  });
});
