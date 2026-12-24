import {
  ASTRA_RESERVED_SEED_MAX,
  ASTRA_RESERVED_SEED_MIN,
  hashStringHex,
  mulberry32,
} from '../d113_attention_memory_v3/index.js';
import type { D116CommanderId, D97TheaterId } from './types.js';

export const D116_SEED_MIN = 184_000_000;
export const D116_SEED_MAX = 184_999_999;
export const D116_SEALED_SEED_MIN = 184_500_000;
export const D116_SEALED_SEED_MAX = 184_999_999;

export const D116_DEFAULT_MAX_TICKS = 1600;
export const D116_DEFAULT_DECISION_INTERVAL_TICKS = 100;
export const D116_DEFAULT_BOOTSTRAP_RESAMPLES = 1000;
export const D116_BOOTSTRAP_SEED = 184_093_999;

/**
 * 6 independent sealed evaluation seeds in 184,500,000-184,999,999:
 * 6 seeds x 3 theaters x 6 pairs x 2 side-swaps = 216 live 1,600-tick matches.
 */
export const D116_SEALED_EVAL_SEEDS: readonly number[] = [
  184_500_001,
  184_500_002,
  184_500_003,
  184_500_004,
  184_500_005,
  184_500_006,
];

export const D116_COMMANDERS: readonly D116CommanderId[] = [
  'attention_memory_v3',
  'attention_memory_v2',
  'attention_memory_trained',
  'rules_baseline',
];

export const D116_THEATERS: readonly D97TheaterId[] = [
  'v3_contested_ridge',
  'v3_mixed_crossing',
  'v4_supply_lines',
];

export function isD116AstraSeed(seed: number): boolean {
  return seed >= ASTRA_RESERVED_SEED_MIN && seed <= ASTRA_RESERVED_SEED_MAX;
}

export function assertD116SealedSeed(seed: number): void {
  if (!Number.isInteger(seed)) {
    throw new Error(`D116 seed must be an integer, got ${seed}`);
  }
  if (isD116AstraSeed(seed)) {
    throw new Error(`D116 seed ${seed} touches reserved Astra range (67M-69.99M)`);
  }
  if (seed < D116_SEALED_SEED_MIN || seed > D116_SEALED_SEED_MAX) {
    throw new Error(
      `D116 sealed seed ${seed} outside [${D116_SEALED_SEED_MIN}, ${D116_SEALED_SEED_MAX}]`,
    );
  }
}

export { hashStringHex, mulberry32 };
