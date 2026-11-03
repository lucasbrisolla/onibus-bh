import type L from 'leaflet';
import { onBeforeUnmount, onMounted, watch, type Ref } from 'vue';
import {
  createMapLifecycle,
  type MapLifecycle,
  type MapLifecycleOptions,
} from '../components/mapLifecycle';
import type { MapTheme } from '../components/mapBaseLayer';

interface MapSessionAppearance {
  themeMode: MapTheme;
  monochromeMap: boolean;
}

export interface MapSceneAdapter<Input> {
  update(input: Input): void;
  setTheme?(themeMode: MapTheme): void;
  events?: Record<string, L.LeafletEventHandlerFn>;
  destroy(): void;
}

export interface MapSceneDefinition<Input> {
  mapOptions?: L.MapOptions;
  initialView?: MapLifecycleOptions['initialView'];
  create(map: L.Map): MapSceneAdapter<Input>;
}

interface MapSessionOptions<Input> {
  element: Ref<HTMLElement | null>;
  input(): Input;
  appearance(): MapSessionAppearance;
  scene: MapSceneDefinition<Input>;
}

export function useMapSession<Input>(options: MapSessionOptions<Input>): void {
  let lifecycle: MapLifecycle | null = null;
  let scene: MapSceneAdapter<Input> | null = null;

  function update(input: Input): void {
    if (!lifecycle || !scene) return;
    scene.update(input);
    lifecycle.invalidateSize();
  }

  function updateAppearance(appearance: MapSessionAppearance): void {
    if (!lifecycle || !scene) return;
    lifecycle.setTheme(appearance.themeMode);
    lifecycle.setMonochromeMap(appearance.monochromeMap);
    scene.setTheme?.(appearance.themeMode);
  }

  function destroy(): void {
    const previousScene = scene;
    const previousLifecycle = lifecycle;
    scene = null;
    lifecycle = null;
    try {
      previousScene?.destroy();
    } finally {
      previousLifecycle?.destroy();
    }
  }

  onMounted(() => {
    if (!options.element.value) return;
    const appearance = options.appearance();
    lifecycle = createMapLifecycle({
      element: options.element.value,
      themeMode: appearance.themeMode,
      monochromeMap: appearance.monochromeMap,
      mapOptions: options.scene.mapOptions,
      initialView: options.scene.initialView,
    });
    try {
      scene = options.scene.create(lifecycle.mount());
      for (const [name, handler] of Object.entries(scene.events ?? {})) {
        lifecycle.listen(name, handler);
      }
      updateAppearance(appearance);
      update(options.input());
    } catch (error) {
      destroy();
      throw error;
    }
  });

  watch(options.input, update, { deep: true });
  watch(options.appearance, updateAppearance);
  onBeforeUnmount(destroy);
}
