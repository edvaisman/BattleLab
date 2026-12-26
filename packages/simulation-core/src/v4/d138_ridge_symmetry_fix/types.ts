export type D138ModeId = 'v4_symmetric_ridge' | 'v4_true_symmetric_ridge';

export interface D138RootCauseEntry {
  id: string;
  file: string;
  lines: string;
  summary: string;
  mechanism: string;
}

export interface D138DivergenceTrace {
  mode: D138ModeId;
  seed: number;
  symmetricExecution: boolean;
  spawnMaxDx: number;
  spawnMaxDz: number;
  firstPosDivTick: number;
  firstPosDivDetail: string;
  firstMoraleDivTick: number;
  firstMoraleDivDetail: string;
  firstDmgDivTick: number;
  firstDmgDivDetail: string;
  firstInsideDivTick: number;
  firstInsideDivDetail: string;
  firstCtrlDivTick: number;
  firstCtrlDivDetail: string;
}

export interface D138MirrorMatchRow {
  mode: D138ModeId;
  seed: number;
  ticks: number;
  winnerArmyId: -1 | 0 | 1;
  controlTicks: [number, number];
  controlDiffSeat0MinusSeat1: number;
  casualties: [number, number];
  casualtyDiffSeat0MinusSeat1: number;
  scoreMarginSeat0MinusSeat1: number;
  conservationViolations: number;
  trueDeadViolations: number;
  fogLeakViolations: number;
  nanViolations: number;
}

export interface D138BatchSummary {
  mode: D138ModeId;
  symmetricExecution: boolean;
  seeds: number;
  seat0Wins: number;
  draws: number;
  seat1Wins: number;
  seat0Bias: number;
  meanControlDiff: number;
  meanCasualtyDiff: number;
  meanScoreMargin: number;
  conservationViolations: number;
  trueDeadViolations: number;
  fogLeakViolations: number;
  nanViolations: number;
  rows: D138MirrorMatchRow[];
}

export interface D138AuditReport {
  delivery: 138;
  seedPartition: { min: number; max: number; sealedSeeds: number[] };
  maxTicks: number;
  decisionIntervalTicks: number;
  v3ParitySeed: number;
  v3ParityTick: number;
  v3ParityDigest: string;
  v3ParityExpected: string;
  v3ParityPass: boolean;
  rootCauses: D138RootCauseEntry[];
  divergenceBefore: D138DivergenceTrace;
  divergenceAfter: D138DivergenceTrace;
  before: D138BatchSummary;
  after: D138BatchSummary;
  reportDigest: string;
}
