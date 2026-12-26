export const D149_SEED_MIN = 218_000_000;
export const D149_SEED_MAX = 218_999_999;

export const D149_DEFAULT_SEEDS: readonly number[] = Array.from(
  { length: 12 },
  (_, i) => 218_500_001 + i,
);

export const D149_DEFAULT_MAX_TICKS = 1600;
export const D149_DEFAULT_DECISION_INTERVAL_TICKS = 100;

export type D149MirrorCommanderId = 'attention_memory_v2' | 'rules_baseline';

export interface D149MirrorMatchResult {
  readonly commanderId: D149MirrorCommanderId;
  readonly seed: number;
  readonly symmetricExecution: boolean;
  readonly winnerArmyId: -1 | 0 | 1;
  readonly ticks: number;
  readonly ctrlDiff: number;
  readonly margin: number;
  readonly firstDivTick: number;
  readonly firstDivPair: string;
  readonly firstDivDx: number;
  readonly firstDivDz: number;
  readonly tick446GoalSumX: number;
  readonly tick446GoalSumZ: number;
}

export interface D149MirrorSuiteSummary {
  readonly commanderId: D149MirrorCommanderId;
  readonly symmetricExecution: boolean;
  readonly seedCount: number;
  readonly seat0Wins: number;
  readonly draws: number;
  readonly seat1Wins: number;
  readonly seat0Bias: number;
  readonly meanCtrlDiff: number;
  readonly meanMargin: number;
  readonly minFirstDivTick: number;
  readonly maxFirstDivTick: number;
  readonly results: readonly D149MirrorMatchResult[];
}

export function assertD149Seed(seed: number): void {
  if (!Number.isInteger(seed) || seed < D149_SEED_MIN || seed > D149_SEED_MAX) {
    throw new Error(
      `D149 seed ${seed} out of partition [${D149_SEED_MIN}, ${D149_SEED_MAX}]`,
    );
  }
}
