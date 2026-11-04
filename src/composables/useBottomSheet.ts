import { useWindowSize } from '@vueuse/core';
import { computed, ref } from 'vue';

// Única fonte de verdade das alturas da sheet; o CSS não repete esses valores.
const PEEK_HEIGHT_PX = 184;
const OPEN_HEIGHT_RATIO = 0.62;
const GESTURE_ZONE_PX = 108;
const SWIPE_THRESHOLD_PX = 56;
const DRAG_START_TOLERANCE_PX = 8;
const CLICK_SUPPRESSION_MS = 400;

export type SheetState = 'peek' | 'open';

export function useBottomSheet() {
  const { height: viewportHeight } = useWindowSize();
  const sheetState = ref<SheetState>('peek');
  const sheetElement = ref<HTMLElement | null>(null);
  const dragHeight = ref<number | null>(null);
  const isDragging = computed(() => dragHeight.value !== null);

  let touchStartY: number | null = null;
  let touchStartHeight = 0;
  let hasDragged = false;
  let ignoreClickUntil = 0;

  const openHeight = computed(() =>
    Math.max(PEEK_HEIGHT_PX, Math.round(viewportHeight.value * OPEN_HEIGHT_RATIO)),
  );
  const targetHeight = computed(() =>
    sheetState.value === 'peek' ? PEEK_HEIGHT_PX : openHeight.value,
  );
  const heightStyle = computed(() => ({ height: `${dragHeight.value ?? targetHeight.value}px` }));

  function setSheetElement(element: unknown) {
    sheetElement.value = element instanceof HTMLElement ? element : null;
  }

  function setState(state: SheetState) {
    sheetState.value = state;
  }

  function toggleSheet() {
    if (Date.now() < ignoreClickUntil) {
      ignoreClickUntil = 0;
      return;
    }

    setState(sheetState.value === 'peek' ? 'open' : 'peek');
  }

  function onTouchStart(event: TouchEvent) {
    const touch = event.touches[0];
    const sheetTop = sheetElement.value?.getBoundingClientRect().top ?? 0;
    if (!touch || touch.clientY > sheetTop + GESTURE_ZONE_PX) {
      touchStartY = null;
      return;
    }

    touchStartY = touch.clientY;
    touchStartHeight = sheetElement.value?.getBoundingClientRect().height ?? targetHeight.value;
    hasDragged = false;
    dragHeight.value = touchStartHeight;
  }

  function onTouchMove(event: TouchEvent) {
    const touch = event.touches[0];
    if (touchStartY === null || !touch) {
      return;
    }

    const deltaY = touchStartY - touch.clientY;
    if (Math.abs(deltaY) > DRAG_START_TOLERANCE_PX) {
      hasDragged = true;
      event.preventDefault();
    }

    dragHeight.value = Math.min(
      openHeight.value,
      Math.max(PEEK_HEIGHT_PX, touchStartHeight + deltaY),
    );
  }

  function endGesture(deltaY: number) {
    touchStartY = null;
    dragHeight.value = null;

    if (hasDragged) {
      ignoreClickUntil = Date.now() + CLICK_SUPPRESSION_MS;
    }

    if (deltaY > SWIPE_THRESHOLD_PX) {
      setState('peek');
    } else if (deltaY < -SWIPE_THRESHOLD_PX) {
      setState('open');
    }
  }

  function onTouchEnd(event: TouchEvent) {
    if (touchStartY !== null) {
      endGesture((event.changedTouches[0]?.clientY ?? touchStartY) - touchStartY);
    }
  }

  function onTouchCancel() {
    if (touchStartY !== null) {
      endGesture(0);
    }
  }

  return {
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
  };
}
