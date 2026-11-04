<script setup lang="ts">
import { watch } from 'vue';
import { useBottomSheet } from '../composables/useBottomSheet';

const props = withDefaults(
  defineProps<{
    panelName: string;
    placement?: 'viewport' | 'map';
    themeMode?: 'light' | 'dark';
    /** Quando muda para um valor preenchido, a sheet recolhe para o mapa ficar visível. */
    peekOn?: string | null;
  }>(),
  {
    placement: 'viewport',
    themeMode: 'light',
    peekOn: null,
  },
);

const {
  sheetState,
  setSheetElement,
  setState,
  heightStyle,
  targetHeight,
  isDragging,
  toggleSheet,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onTouchCancel,
} = useBottomSheet();

watch(
  () => props.peekOn,
  value => {
    if (value) {
      setState('peek');
    }
  },
);
</script>

<template>
  <div
    :ref="setSheetElement"
    class="mobile-panel-sheet tw:select-none tw:overflow-hidden tw:overscroll-contain tw:rounded-t-[18px] tw:border-x-0 tw:border-b-0 tw:border-t tw:border-[var(--bh-border-28)] tw:bg-white tw:shadow-[0_24px_60px_var(--bh-shadow-28)] tw:transition-[height,transform] tw:duration-[180ms] tw:will-change-transform tw:max-[920px]:flex tw:max-[920px]:flex-col tw:dark:border-[#1f4a47] tw:dark:bg-bh-surface-inset tw:dark:shadow-[0_24px_60px_var(--bh-shadow-16)]"
    :class="[
      placement === 'viewport'
        ? 'tw:fixed tw:inset-x-0 tw:z-[1000] tw:hidden tw:max-[920px]:flex tw:max-[920px]:flex-col tw:max-[920px]:bottom-[calc(var(--mobile-nav-height)_+_1px_+_env(safe-area-inset-bottom))]'
        : 'tw:dark:text-[#e5e7eb] tw:min-[921px]:contents tw:max-[920px]:absolute tw:max-[920px]:right-0 tw:max-[920px]:bottom-0 tw:max-[920px]:left-0 tw:max-[920px]:z-[800] tw:max-[920px]:flex tw:max-[920px]:flex-col',
      `is-${sheetState}`,
      isDragging ? 'is-dragging tw:shadow-none tw:transition-none' : '',
      themeMode === 'dark' ? 'tw:border-[#1f4a47] tw:bg-bh-surface-inset' : '',
    ]"
    :style="heightStyle"
    :data-target-height="targetHeight"
    @touchstart.passive="onTouchStart"
    @touchmove="onTouchMove"
    @touchend.passive="onTouchEnd"
    @touchcancel.passive="onTouchCancel"
  >
    <button
      type="button"
      class="sheet-toggle mobilibus-sheet-toggle tw:hidden tw:min-h-[34px] tw:w-full tw:cursor-grab tw:place-items-center tw:border-0 tw:bg-transparent tw:px-0 tw:py-[9px_0_6px] tw:active:cursor-grabbing tw:max-[920px]:grid tw:max-[920px]:shrink-0"
      :aria-expanded="sheetState === 'open'"
      :aria-label="
        sheetState === 'peek'
          ? `Expandir painel ${panelName}`
          : `Recolher painel ${panelName} para o mapa`
      "
      @click="toggleSheet"
    >
      <div
        class="sheet-handle tw:h-[5px] tw:w-12 tw:rounded-full tw:bg-[#d0d5dd] tw:dark:bg-[#9eb7b4]"
      ></div>
    </button>
    <slot />
  </div>
</template>
