import {
  ASTRA_RESERVED_SEED_MAX,
  ASTRA_RESERVED_SEED_MIN,
  hashStringHex,
  mulberry32,
} from '../d113_attention_memory_v3/index.js';
import type { D123CommanderId, D97TheaterId } from './types.js';

export const D123_SEED_MIN = 191_000_000;
export const D123_SEED_MAX = 191_999_999;
export const D123_SEALED_SEED_MIN = 191_500_000;
export const D123_SEALED_SEED_MAX = 191_999_999;

export const D123_DEFAULT_MAX_TICKS = 1600;
export const D123_DEFAULT_DECISION_INTERVAL_TICKS = 100;
export const D123_DEFAULT_BOOTSTRAP_RESAMPLES = 1000;
export const D123_BOOTSTRAP_SEED = 191_093_999;

/**
 * 6 independent sealed evaluation seeds in 191,500,000-191,999,999:
 * 6 seeds x 3 theaters x 10 unique pairs x 2 side-swaps = 360 live 1,600-tick matches.
 */
export const D123_SEALED_EVAL_SEEDS: readonly number[] = [
  191_500_001,
  191_500_002,
  191_500_003,
  191_500_004,
  191_500_005,
  191_500_006,
];

export const D123_COMMANDERS: readonly D123CommanderId[] = [
  'theater_meta_router_v1',
  'attention_memory_trained',
  'attention_memory_v2',
  'attention_memory_v3',
  'rules_baseline',
];

export const D123_SINGLE_DOCTRINES: readonly Exclude<D123CommanderId, 'theater_meta_router_v1'>[] = [
  'attention_memory_trained',
  'attention_memory_v2',
  'attention_memory_v3',
  'rules_baseline',
];

export const D123_THEATERS: readonly D97TheaterId[] = [
  'v3_contested_ridge',
  'v3_mixed_crossing',
  'v4_supply_lines',
];

export function isD123AstraSeed(seed: number): boolean {
  return seed >= ASTRA_RESERVED_SEED_MIN && seed <= ASTRA_RESERVED_SEED_MAX;
}

export function assertD123SealedSeed(seed: number): void {
  if (!Number.isInteger(seed)) {
    throw new Error(`D123 seed must be an integer, got ${seed}`);
  }
  if (isD123AstraSeed(seed)) {
    throw new Error(`D123 seed ${seed} touches reserved Astra range (67M-69.99M)`);
  }
  if (seed < D123_SEALED_SEED_MIN || seed > D123_SEALED_SEED_MAX) {
    throw new Error(
      `D123 sealed seed ${seed} outside [${D123_SEALED_SEED_MIN}, ${D123_SEALED_SEED_MAX}]`,
    );
  }
}

export { hashStringHex, mulberry32 };
