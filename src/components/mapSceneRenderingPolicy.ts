export type MapSceneRenderingStrategy = 'full-render' | 'incremental';

export const mapSceneRenderingPolicy = {
  strategy: 'incremental',
  minimumRenderersAvoided: 2,
  minimumMedianDurationReductionRatio: 0.15,
  minimumScenariosWithDurationBenefit: 1,
} as const satisfies {
  strategy: MapSceneRenderingStrategy;
  minimumRenderersAvoided: number;
  minimumMedianDurationReductionRatio: number;
  minimumScenariosWithDurationBenefit: number;
};
