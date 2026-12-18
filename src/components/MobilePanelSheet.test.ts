// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

import MobilePanelSheet from './MobilePanelSheet.vue';

function mountSheet(props: { peekOn?: string | null } = {}) {
  const wrapper = mount(MobilePanelSheet, {
    props: { panelName: 'de teste', ...props },
    slots: { default: '<p>conteúdo</p>' },
    attachTo: document.body,
  });
  Object.defineProperty(wrapper.element, 'getBoundingClientRect', {
    value: () => ({ top: 200, bottom: 700, height: 500, left: 0, right: 320, width: 320 }),
  });
  return wrapper;
}

async function swipe(wrapper: ReturnType<typeof mountSheet>, fromY: number, toY: number) {
  await wrapper.trigger('touchstart', { touches: [{ clientY: fromY }] });
  await wrapper.trigger('touchend', { changedTouches: [{ clientY: toY }] });
}

describe('MobilePanelSheet', () => {
  it('starts in peek and toggles between peek and open when the handle is tapped', async () => {
    const wrapper = mountSheet();

    expect(wrapper.classes()).toContain('is-peek');
    expect(wrapper.find('.sheet-toggle').attributes('aria-expanded')).toBe('false');

    await wrapper.find('.sheet-toggle').trigger('click');
    expect(wrapper.classes()).toContain('is-open');
    expect(wrapper.find('.sheet-toggle').attributes('aria-expanded')).toBe('true');

    await wrapper.find('.sheet-toggle').trigger('click');
    expect(wrapper.classes()).toContain('is-peek');
  });

  it('collapses with a swipe down and expands with a swipe up', async () => {
    const wrapper = mountSheet();

    await swipe(wrapper, 220, 130);
    expect(wrapper.classes()).toContain('is-open');

    await swipe(wrapper, 240, 330);
    expect(wrapper.classes()).toContain('is-peek');
  });

  it('collapses to peek when peekOn receives a value', async () => {
    const wrapper = mountSheet();
    await wrapper.find('.sheet-toggle').trigger('click');

    await wrapper.setProps({ peekOn: 'prediction-1' });

    expect(wrapper.classes()).toContain('is-peek');
  });

  it('exposes its final height so the map can fit around it', () => {
    const wrapper = mountSheet();

    expect(Number(wrapper.attributes('data-target-height'))).toBeGreaterThan(0);
  });
});
