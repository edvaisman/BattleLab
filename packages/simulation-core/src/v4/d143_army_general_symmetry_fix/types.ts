import type { D142TrueSymmetricArenaId } from '../d142_true_symmetric_trilogy_and_router_v3/types.js';

export type D143ArenaId = D142TrueSymmetricArenaId;

export interface D143MatchResult {
  seed: number;
  arena: D143ArenaId;
  mode: 'before' | 'after';
  symmetricExecution: boolean;
  winnerArmyId: -1 | 0 | 1;
  ctrlDiff: number; // score0 - score1
  margin: number; // normalized margin (s0 - s1)
  spawnMaxDx: number;
  spawnMaxDz: number;
  firstDivergenceTick: number; // -1 if none in run
  firstDivergenceMaxErr: number;
  firstDivergencePair: string;
  conservationViolations: number;
  nanViolations: number;
}

export interface D143ArenaSummary {
  arena: D143ArenaId;
  mode: 'before' | 'after';
  symmetricExecution: boolean;
  seeds: number;
  s0Wins: number;
  draws: number;
  s1Wins: number;
  seat0Bias: number; // (s0Wins - s1Wins) / seeds
  meanCtrlDiff: number;
  meanMargin: number;
  minFirstDivergenceTick: number;
  maxFirstDivergenceTick: number;
  medianFirstDivergenceTick: number;
  maxSpawnDx: number;
  maxSpawnDz: number;
  conservationViolations: number;
  nanViolations: number;
  matches: D143MatchResult[];
}

export interface D143AuditReport {
  delivery: 143;
  seedPartition: string;
  ticks: number;
  v3ParityDigest: string;
  v3ParityExpected: string;
  v3ParityMatch: boolean;
  summaries: D143ArenaSummary[];
  reportDigest: string;
}
