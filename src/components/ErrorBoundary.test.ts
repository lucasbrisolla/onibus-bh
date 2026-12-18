// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { defineComponent, h } from 'vue';

import ErrorBoundary from './ErrorBoundary.vue';

afterEach(() => vi.restoreAllMocks());

describe('ErrorBoundary', () => {
  it('troca a tela quebrada por um aviso e permite tentar de novo', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let isBroken = true;
    const Screen = defineComponent(() => {
      if (isBroken) throw new Error('quebrou');
      return () => h('p', 'tela ok');
    });

    const wrapper = mount(ErrorBoundary, { slots: { default: () => h(Screen) } });
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain('Não foi possível mostrar esta tela.');

    isBroken = false;
    await wrapper.get('button').trigger('click');
    expect(wrapper.text()).toContain('tela ok');
  });
});
