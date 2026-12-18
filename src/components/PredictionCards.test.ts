// @vitest-environment jsdom
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

import PredictionCards from './PredictionCards.vue';
import type { Prediction } from '../domain/types';

const predictions: Prediction[] = [
  {
    id: 'first',
    lineCode: '1145',
    description: 'BAIRRO DAS INDUSTRIAS/CENTRO VIA...',
    destination: 'BAIRRO DAS INDUSTRIAS/CENTRO VIA...',
    minutes: Number.NaN,
    departureLabel: 'Saída 19h45',
    queryTime: null,
    serviceId: '1145-1',
    vehicleId: null,
    color: null,
    accessibilityCode: null,
    variant: 'not-applicable',
  },
  {
    id: 'second',
    lineCode: '1145',
    description: 'BAIRRO DAS INDUSTRIAS/CENTRO VIA...',
    destination: 'BAIRRO DAS INDUSTRIAS/CENTRO VIA...',
    minutes: Number.NaN,
    departureLabel: 'Saída 20h15',
    queryTime: null,
    serviceId: '1145-2',
    vehicleId: null,
    color: null,
    accessibilityCode: null,
    variant: 'not-applicable',
  },
];

describe('PredictionCards', () => {
  it('renders each prediction as an accessible toggle button', async () => {
    const wrapper = mount(PredictionCards, {
      props: {
        predictions,
        selectedPredictionId: null,
      },
    });

    const firstCard = wrapper.find('.prediction-card');

    expect(firstCard.element.tagName).toBe('BUTTON');
    expect(firstCard.attributes('type')).toBe('button');
    expect(firstCard.attributes('aria-pressed')).toBe('false');

    await firstCard.trigger('click');

    expect(wrapper.emitted('selectPrediction')?.[0]).toEqual([predictions[0]]);
  });

  it('communicates when the first prediction query is still loading', () => {
    const wrapper = mount(PredictionCards, {
      props: {
        predictions: [],
        selectedPredictionId: null,
        isLoading: true,
      },
    });

    expect(wrapper.get('[role="status"]').text()).toContain('Buscando próximos ônibus');
  });

  it('highlights the soonest arrival as next only when no prediction is selected', () => {
    const wrapper = mount(PredictionCards, {
      props: {
        predictions: [
          { ...predictions[0], minutes: 9 },
          { ...predictions[1], minutes: 4 },
        ],
        selectedPredictionId: null,
      },
    });

    const cards = wrapper.findAll('.prediction-card');
    expect(cards[0].classes()).toContain('is-next');
    expect(cards[1].classes()).not.toContain('is-next');
  });

  it('does not mark a scheduled departure without minutes as next', () => {
    const wrapper = mount(PredictionCards, {
      props: { predictions, selectedPredictionId: null },
    });

    expect(wrapper.find('.is-next').exists()).toBe(false);
  });

  it('does not keep the first prediction highlighted when another prediction is selected', () => {
    const wrapper = mount(PredictionCards, {
      props: {
        predictions,
        selectedPredictionId: 'second',
      },
    });

    const cards = wrapper.findAll('.prediction-card');
    expect(cards[0].classes()).not.toContain('is-next');
    expect(cards[1].classes()).toContain('is-selected');
  });

  it('does not show arrival helper text in prediction cards', () => {
    const wrapper = mount(PredictionCards, {
      props: {
        predictions: [
          {
            ...predictions[0],
            id: 'minutes',
            minutes: 3,
            departureLabel: null,
          },
        ],
        selectedPredictionId: null,
      },
    });

    expect(wrapper.text()).toContain('3 min');
    expect(wrapper.text()).not.toContain('Chegando');
  });

  it('renders all-caps destinations with title-style casing', () => {
    const wrapper = mount(PredictionCards, {
      props: {
        predictions: [
          {
            ...predictions[0],
            destination: 'ESTACAO SAO GABRIEL/ESTACAO BARREIRO',
          },
        ],
        selectedPredictionId: null,
      },
    });

    expect(wrapper.text()).toContain('Estacao Sao Gabriel/Estacao Barreiro');
    expect(wrapper.text()).not.toContain('ESTACAO SAO GABRIEL');
  });
});
