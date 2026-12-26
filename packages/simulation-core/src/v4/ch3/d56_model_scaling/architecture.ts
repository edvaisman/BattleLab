/**
 * Star-graph GRU policy architecture catalog for Delivery 56.
 * Matches BattleLab's exact chain feature dimensions (C_obs=32 + 1 role bit -> C=33, G=40, P=56, A=2*H).
 * Exact parameter count formula: 15*H^2 + 209*H + 3.
 */
import { SeededRng } from './seeds.js';
import type { ModelScaleId, ScaleSpec, StarTensorName, TensorDescriptor } from './types.js';

export const CONTEXT_OBS_DIM = 32;
export const CONTEXT_TOTAL_DIM = 33; // includes 1 role bit (commander vs general)
export const GROUP_DIM = 40;
export const PLAN_DIM = 56;

export const TENSOR_ORDER: readonly StarTensorName[] = [
  'W_g',
  'b_g',
  'W_gg',
  'b_gg',
  'W_p',
  'b_p',
  'W_pg',
  'b_pg',
  'W_ih',
  'b_ih',
  'W_hh',
  'b_hh',
  'W_a1',
  'b_a1',
  'W_a2',
  'b_a2',
] as const;

export function computeStarParamCount(H: number): number {
  return 15 * H * H + 209 * H + 3;
}

export const SCALE_SPECS: Record<ModelScaleId, ScaleSpec> = {
  'baseline-45k': {
    id: 'baseline-45k',
    label: 'Baseline 45K (matches v3 small.json)',
    hiddenSize: 48,
    actorHiddenSize: 96,
    contextDim: CONTEXT_OBS_DIM,
    groupDim: GROUP_DIM,
    planDim: PLAN_DIM,
    expectedParams: computeStarParamCount(48), // 44,595
    isBaseline: true,
  },
  'baseline-113k': {
    id: 'baseline-113k',
    label: 'Baseline 113K (matches v3 large2.json)',
    hiddenSize: 80,
    actorHiddenSize: 160,
    contextDim: CONTEXT_OBS_DIM,
    groupDim: GROUP_DIM,
    planDim: PLAN_DIM,
    expectedParams: computeStarParamCount(80), // 112,723
    isBaseline: true,
  },
  'scale-250k': {
    id: 'scale-250k',
    label: 'Scaled ~250K (H=122)',
    hiddenSize: 122,
    actorHiddenSize: 244,
    contextDim: CONTEXT_OBS_DIM,
    groupDim: GROUP_DIM,
    planDim: PLAN_DIM,
    expectedParams: computeStarParamCount(122), // 248,761
    isBaseline: false,
  },
  'scale-1m': {
    id: 'scale-1m',
    label: 'Scaled ~1M (H=252)',
    hiddenSize: 252,
    actorHiddenSize: 504,
    contextDim: CONTEXT_OBS_DIM,
    groupDim: GROUP_DIM,
    planDim: PLAN_DIM,
    expectedParams: computeStarParamCount(252), // 1,005,231
    isBaseline: false,
  },
  'scale-2m': {
    id: 'scale-2m',
    label: 'Scaled ~2M (H=358)',
    hiddenSize: 358,
    actorHiddenSize: 716,
    contextDim: CONTEXT_OBS_DIM,
    groupDim: GROUP_DIM,
    planDim: PLAN_DIM,
    expectedParams: computeStarParamCount(358), // 1,997,285
    isBaseline: false,
  },
};

export interface TensorLayout {
  hiddenSize: number;
  actorHiddenSize: number;
  totalParams: number;
  descriptors: Record<StarTensorName, TensorDescriptor>;
}

export function buildTensorLayout(H: number): TensorLayout {
  const A = 2 * H;
  const C = CONTEXT_TOTAL_DIM;
  const G = GROUP_DIM;
  const P = PLAN_DIM;

  const shapes: Record<StarTensorName, readonly number[]> = {
    W_g: [G, H],
    b_g: [H],
    W_gg: [H, 1],
    b_gg: [1],
    W_p: [P, H],
    b_p: [H],
    W_pg: [H, 1],
    b_pg: [1],
    W_ih: [C + 2 * H, 3 * H],
    b_ih: [3 * H],
    W_hh: [H, 3 * H],
    b_hh: [3 * H],
    W_a1: [3 * H, A],
    b_a1: [A],
    W_a2: [A, 1],
    b_a2: [1],
  };

  let offset = 0;
  const descriptors = {} as Record<StarTensorName, TensorDescriptor>;
  for (const name of TENSOR_ORDER) {
    const shape = shapes[name];
    const length = shape.reduce((a, b) => a * b, 1);
    descriptors[name] = { shape, offset, length };
    offset += length;
  }

  return { hiddenSize: H, actorHiddenSize: A, totalParams: offset, descriptors };
}

export class StarGruModel {
  public readonly spec: ScaleSpec;
  public readonly layout: TensorLayout;
  public readonly params: Float32Array;
  public readonly views: Record<StarTensorName, Float32Array>;

  constructor(scaleId: ModelScaleId, params?: Float32Array) {
    this.spec = SCALE_SPECS[scaleId];
    this.layout = buildTensorLayout(this.spec.hiddenSize);
    if (this.layout.totalParams !== this.spec.expectedParams) {
      throw new Error(
        `Parameter count mismatch for ${scaleId}: got ${this.layout.totalParams}, expected ${this.spec.expectedParams}`,
      );
    }
    if (params) {
      if (params.length !== this.layout.totalParams) {
        throw new Error(
          `Provided params length ${params.length} != expected ${this.layout.totalParams}`,
        );
      }
      this.params = params;
    } else {
      this.params = new Float32Array(this.layout.totalParams);
    }
    this.views = {} as Record<StarTensorName, Float32Array>;
    for (const name of TENSOR_ORDER) {
      const d = this.layout.descriptors[name];
      this.views[name] = this.params.subarray(d.offset, d.offset + d.length);
    }
  }

  public static createInitialized(scaleId: ModelScaleId, seed: number): StarGruModel {
    const model = new StarGruModel(scaleId);
    const rng = new SeededRng(seed);
    for (const name of TENSOR_ORDER) {
      const d = model.layout.descriptors[name];
      const v = model.views[name];
      if (d.shape.length === 1) {
        // Biases zero-initialized
        v.fill(0);
      } else {
        // Xavier/Glorot uniform initialization
        const fanIn = d.shape[0];
        const fanOut = d.shape[1];
        const limit = Math.sqrt(6 / (fanIn + fanOut));
        for (let i = 0; i < v.length; i++) {
          v[i] = (rng.next() * 2 - 1) * limit;
        }
      }
    }
    return model;
  }

  public clone(): StarGruModel {
    return new StarGruModel(this.spec.id, new Float32Array(this.params));
  }
}
