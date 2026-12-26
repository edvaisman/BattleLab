import type { D142TrueSymmetricArenaId } from '../d142_true_symmetric_trilogy_and_router_v3/types.js';
import type { D158ArenaSeatBiasRow, D158SharedCommanderId } from './types.js';

/**
 * Exact verified aggregate counts from `155-router-v4-championship.zip` ->
 * `evidence/d155-championship-report.json` (reportDigest `1f318faac335bfce`,
 * routerDigest `d62f8badd72b860a`, 12 sealed seeds 224500001..224500012,
 * 432 live matches with D143 + D149 symmetry fixes active).
 *
 * Note: D155's ZIP archive contains aggregate report JSON without individual
 * per-seed match arrays (`d155PerSeedMatchesIncluded: false`).
 */
export const D155_BASELINE_SEEDS: readonly number[] = [
  224_500_001, 224_500_002, 224_500_003, 224_500_004,
  224_500_005, 224_500_006, 224_500_007, 224_500_008,
  224_500_009, 224_500_010, 224_500_011, 224_500_012,
] as const;

export const D155_BASELINE_MATCH_COUNT = 432;
export const D155_BASELINE_REPORT_DIGEST = '1f318faac335bfce';

export interface D155AggregateH2H {
  commanderA: D158SharedCommanderId;
  commanderB: D158SharedCommanderId;
  games: number;
  winsA: number;
  draws: number;
  winsB: number;
}

export const D155_SHARED_H2H: readonly D155AggregateH2H[] = Object.freeze([
  {
    commanderA: 'theater_meta_router_v4',
    commanderB: 'attention_memory_v2',
    games: 72,
    winsA: 52,
    draws: 0,
    winsB: 20,
  },
  {
    commanderA: 'theater_meta_router_v4',
    commanderB: 'rules_baseline',
    games: 72,
    winsA: 37,
    draws: 13,
    winsB: 22,
  },
  {
    commanderA: 'attention_memory_v2',
    commanderB: 'rules_baseline',
    games: 72,
    winsA: 26,
    draws: 3,
    winsB: 43,
  },
]);

export interface D155AggregateArenaRow {
  arena: D142TrueSymmetricArenaId;
  commander: D158SharedCommanderId;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  meanMargin: number;
  seat0Games: number;
  seat0Wins: number;
  seat1Games: number;
  seat1Wins: number;
}

export const D155_SHARED_BY_ARENA: readonly D155AggregateArenaRow[] = Object.freeze([
  {
    arena: 'v4_true_symmetric_crossing',
    commander: 'theater_meta_router_v4',
    games: 72,
    wins: 38,
    draws: 20,
    losses: 14,
    meanMargin: 0.00006,
    seat0Games: 36,
    seat0Wins: 20,
    seat1Games: 36,
    seat1Wins: 18,
  },
  {
    arena: 'v4_true_symmetric_crossing',
    commander: 'rules_baseline',
    games: 72,
    wins: 38,
    draws: 20,
    losses: 14,
    meanMargin: 0.00006,
    seat0Games: 36,
    seat0Wins: 20,
    seat1Games: 36,
    seat1Wins: 18,
  },
  {
    arena: 'v4_true_symmetric_crossing',
    commander: 'attention_memory_v2',
    games: 72,
    wins: 0,
    draws: 0,
    losses: 72,
    meanMargin: -0.000179,
    seat0Games: 36,
    seat0Wins: 0,
    seat1Games: 36,
    seat1Wins: 0,
  },
  {
    arena: 'v4_true_symmetric_ridge',
    commander: 'theater_meta_router_v4',
    games: 72,
    wins: 42,
    draws: 3,
    losses: 27,
    meanMargin: 0.010496,
    seat0Games: 36,
    seat0Wins: 16,
    seat1Games: 36,
    seat1Wins: 26,
  },
  {
    arena: 'v4_true_symmetric_ridge',
    commander: 'rules_baseline',
    games: 72,
    wins: 9,
    draws: 9,
    losses: 54,
    meanMargin: -0.031488,
    seat0Games: 36,
    seat0Wins: 3,
    seat1Games: 36,
    seat1Wins: 6,
  },
  {
    arena: 'v4_true_symmetric_ridge',
    commander: 'attention_memory_v2',
    games: 72,
    wins: 42,
    draws: 3,
    losses: 27,
    meanMargin: 0.010496,
    seat0Games: 36,
    seat0Wins: 16,
    seat1Games: 36,
    seat1Wins: 26,
  },
  {
    arena: 'v4_true_symmetric_supply',
    commander: 'theater_meta_router_v4',
    games: 72,
    wins: 42,
    draws: 0,
    losses: 30,
    meanMargin: 0.128261,
    seat0Games: 36,
    seat0Wins: 28,
    seat1Games: 36,
    seat1Wins: 14,
  },
  {
    arena: 'v4_true_symmetric_supply',
    commander: 'rules_baseline',
    games: 72,
    wins: 42,
    draws: 0,
    losses: 30,
    meanMargin: 0.128261,
    seat0Games: 36,
    seat0Wins: 28,
    seat1Games: 36,
    seat1Wins: 14,
  },
  {
    arena: 'v4_true_symmetric_supply',
    commander: 'attention_memory_v2',
    games: 72,
    wins: 26,
    draws: 0,
    losses: 46,
    meanMargin: -0.141297,
    seat0Games: 36,
    seat0Wins: 18,
    seat1Games: 36,
    seat1Wins: 8,
  },
]);

export const D155_ARENA_SEAT_BIAS: Readonly<
  Record<D142TrueSymmetricArenaId, D158ArenaSeatBiasRow>
> = Object.freeze({
  v4_true_symmetric_crossing: {
    games: 144,
    seat0Wins: 60,
    draws: 30,
    seat1Wins: 54,
    seat0Bias: 0.0417,
  },
  v4_true_symmetric_ridge: {
    games: 144,
    seat0Wins: 51,
    draws: 9,
    seat1Wins: 84,
    seat0Bias: -0.2292,
  },
  v4_true_symmetric_supply: {
    games: 144,
    seat0Wins: 96,
    draws: 0,
    seat1Wins: 48,
    seat0Bias: 0.3333,
  },
});

export const D155_VIOLATIONS = Object.freeze({
  conservation: 0,
  trueDead: 0,
  fogLeak: 0,
  nan: 0,
});
