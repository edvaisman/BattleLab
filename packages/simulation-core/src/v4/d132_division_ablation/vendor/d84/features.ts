import type {
  D84Action,
  D84CommanderMemory,
  D84LawfulObservation,
  D84Sector,
} from './types.js';

export const D84_ACTIONS: readonly D84Action[] = [
  'hold_center',
  'push_center',
  'flank_left',
  'flank_right',
  'feint_and_probe',
  'screen_and_reserve',
  'interdict_supply',
  'coordinated_push',
];

export const D84_TEACHER_INPUT_DIM = 20;
export const D84_STUDENT_INPUT_DIM = 16;
export const D84_ATTENTION_INPUT_DIM = 24;

export interface D84BeliefSummary {
  left: number;
  center: number;
  right: number;
  avgConf: number;
  staleness: number;
  weakestFlank: 'left' | 'right';
  strongestThreat: D84Sector;
}

export function createInitialMemory(): D84CommanderMemory {
  return {
    lastAction: null,
    recentThreatBySector: { left: 260, center: 480, right: 260 },
    reportHistory: [],
    gruHidden: [0, 0, 0, 0, 0, 0],
    feintStreak: 0,
    turnsSeen: 0,
  };
}

export function summarizeBeliefs(obs: D84LawfulObservation, memory: D84CommanderMemory): D84BeliefSummary {
  let left = memory.recentThreatBySector.left;
  let center = memory.recentThreatBySector.center;
  let right = memory.recentThreatBySector.right;
  let confSum = 0;
  let staleSum = 0;

  for (const r of obs.reports) {
    const blend = 0.25 + 0.65 * r.decayedConfidence;
    if (r.sector === 'left') left = left * (1 - blend) + r.estimatedStrength * blend;
    if (r.sector === 'center') center = center * (1 - blend) + r.estimatedStrength * blend;
    if (r.sector === 'right') right = right * (1 - blend) + r.estimatedStrength * blend;
    confSum += r.decayedConfidence;
    staleSum += r.ageTicks;
  }

  const count = Math.max(1, obs.reports.length);
  memory.recentThreatBySector.left = left;
  memory.recentThreatBySector.center = center;
  memory.recentThreatBySector.right = right;
  memory.reportHistory.push({
    tick: obs.tick,
    left,
    center,
    right,
    objectiveDelta: obs.objectiveDelta,
  });
  if (memory.reportHistory.length > 6) {
    memory.reportHistory.shift();
  }
  memory.turnsSeen += 1;

  const weakestFlank: 'left' | 'right' = left <= right ? 'left' : 'right';
  let strongestThreat: D84Sector = 'center';
  if (left > center && left >= right) strongestThreat = 'left';
  else if (right > center && right > left) strongestThreat = 'right';

  return {
    left,
    center,
    right,
    avgConf: confSum / count,
    staleness: staleSum / count,
    weakestFlank,
    strongestThreat,
  };
}

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return 0;
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

export function extractTeacherFeatures(
  obs: D84LawfulObservation,
  memory: D84CommanderMemory,
  b: D84BeliefSummary,
): number[] {
  const ownTotal = Math.max(1, obs.own.totalAlive);
  const estTotal = Math.max(1, b.left + b.center + b.right);
  const forceAdv = clamp((ownTotal - estTotal) / 500, -1.5, 1.5);
  const ratioGap = clamp(ownTotal / estTotal - 1, -1, 1);
  const isRidge = obs.theater === 'contested_ridge' ? 1 : 0;
  const isRiver = obs.theater === 'river_crossing' ? 1 : 0;
  const isSupply = obs.theater === 'supply_lines' ? 1 : 0;
  const isOpening = obs.theaterPhase === 'opening' ? 1 : 0;
  const isMid = obs.theaterPhase === 'mid' ? 1 : 0;
  const isEndgame = obs.theaterPhase === 'endgame' ? 1 : 0;
  const leftWeak = b.weakestFlank === 'left' ? 1 : 0;
  const rightWeak = 1 - leftWeak;
  const staleNorm = clamp(b.staleness / 150, 0, 1);

  let objTrend = 0;
  if (memory.reportHistory.length >= 2) {
    const first = memory.reportHistory[0];
    const last = memory.reportHistory[memory.reportHistory.length - 1];
    objTrend = clamp(last.objectiveDelta - first.objectiveDelta, -1, 1);
  }

  return [
    1.0, // 0: bias
    forceAdv, // 1
    ratioGap, // 2
    obs.own.supply, // 3
    obs.own.morale, // 4
    obs.own.objectiveControl, // 5
    clamp(obs.objectiveDelta, -1, 1), // 6
    clamp(obs.own.routing / 300, 0, 1), // 7
    clamp(obs.own.reserveReady / 260, 0, 1), // 8
    isRidge, // 9
    isRiver, // 10
    isSupply, // 11
    isOpening, // 12
    isMid, // 13
    isEndgame, // 14
    leftWeak, // 15
    rightWeak, // 16
    b.avgConf, // 17
    staleNorm, // 18
    objTrend, // 19
  ];
}

export function extractStudentFeatures(
  obs: D84LawfulObservation,
  memory: D84CommanderMemory,
  b: D84BeliefSummary,
): number[] {
  const ownTotal = Math.max(1, obs.own.totalAlive);
  const estTotal = Math.max(1, b.left + b.center + b.right);
  const forceAdv = clamp((ownTotal - estTotal) / 500, -1.5, 1.5);
  const supplyGap = obs.own.supply - 0.55;
  const moraleGap = obs.own.morale - 0.6;
  const staleNorm = clamp(b.staleness / 150, 0, 1);

  // Compact GRU-lite recurrent hidden state (strictly lawful observations).
  const prev = memory.gruHidden;
  memory.gruHidden = [
    0.5 * prev[0] + 0.5 * forceAdv,
    0.5 * prev[1] + 0.5 * clamp(obs.objectiveDelta, -1, 1),
    0.5 * prev[2] + 0.5 * supplyGap,
    0.5 * prev[3] + 0.5 * clamp((b.right - b.left) / 300, -1, 1),
    0.5 * prev[4] + 0.5 * staleNorm,
    0.5 * prev[5] + 0.5 * moraleGap,
  ];
  const h = memory.gruHidden;

  return [
    1.0, // 0: bias
    forceAdv, // 1
    obs.own.supply, // 2
    obs.own.morale, // 3
    clamp(obs.objectiveDelta, -1, 1), // 4
    obs.theater === 'contested_ridge' ? 1 : 0, // 5
    obs.theater === 'river_crossing' ? 1 : 0, // 6
    obs.theater === 'supply_lines' ? 1 : 0, // 7
    b.weakestFlank === 'left' ? 1 : 0, // 8
    b.avgConf, // 9
    staleNorm, // 10
    h[0], // 11
    h[1], // 12
    h[2], // 13
    h[4], // 14
    h[5], // 15
  ];
}

export function extractAttentionFeatures(
  obs: D84LawfulObservation,
  memory: D84CommanderMemory,
  b: D84BeliefSummary,
): { features: number[]; attWeakFlank: 'left' | 'right' } {
  const hist = memory.reportHistory;
  const n = hist.length;
  let wSum = 0;
  let attLeft = 0;
  let attCenter = 0;
  let attRight = 0;
  let objTrend = 0;
  for (let i = 0; i < n; i += 1) {
    const recency = (i + 1) / Math.max(1, n);
    const weight = Math.exp(1.2 * recency + 0.6 * Math.abs(hist[i].objectiveDelta));
    wSum += weight;
    attLeft += hist[i].left * weight;
    attCenter += hist[i].center * weight;
    attRight += hist[i].right * weight;
    if (i > 0) objTrend += (hist[i].objectiveDelta - hist[i - 1].objectiveDelta) * recency;
  }
  attLeft /= Math.max(1, wSum);
  attCenter /= Math.max(1, wSum);
  attRight /= Math.max(1, wSum);

  const attWeakFlank: 'left' | 'right' = attLeft <= attRight ? 'left' : 'right';
  const ownTotal = Math.max(1, obs.own.totalAlive);
  const attTotal = Math.max(1, attLeft + attCenter + attRight);
  const attAdv = clamp((ownTotal - attTotal) / 480, -1.5, 1.5);
  const attAsym = clamp((attRight - attLeft) / 300, -1, 1);
  const attCenterGap = clamp((obs.own.alive.center - attCenter) / 300, -1, 1);
  const staleNorm = clamp(b.staleness / 140, 0, 1);

  const lastIsHold = memory.lastAction === 'hold_center' ? 1 : 0;
  const lastIsScreen = memory.lastAction === 'screen_and_reserve' ? 1 : 0;
  const lastIsInterdict = memory.lastAction === 'interdict_supply' ? 1 : 0;
  const lastIsFeint = memory.lastAction === 'feint_and_probe' ? 1 : 0;

  return {
    attWeakFlank,
    features: [
      1.0, // 0: bias
      attAdv, // 1
      attAsym, // 2
      attCenterGap, // 3
      obs.own.supply, // 4
      obs.own.morale, // 5
      obs.own.objectiveControl, // 6
      clamp(obs.objectiveDelta, -1, 1), // 7
      clamp(obs.own.routing / 300, 0, 1), // 8
      clamp(obs.own.reserveReady / 260, 0, 1), // 9
      obs.theater === 'contested_ridge' ? 1 : 0, // 10
      obs.theater === 'river_crossing' ? 1 : 0, // 11
      obs.theater === 'supply_lines' ? 1 : 0, // 12
      obs.theaterPhase === 'opening' ? 1 : 0, // 13
      obs.theaterPhase === 'mid' ? 1 : 0, // 14
      obs.theaterPhase === 'endgame' ? 1 : 0, // 15
      attWeakFlank === 'left' ? 1 : 0, // 16
      b.avgConf, // 17
      staleNorm, // 18
      clamp(objTrend, -1, 1), // 19
      lastIsHold, // 20
      lastIsScreen, // 21
      lastIsInterdict, // 22
      lastIsFeint, // 23
    ],
  };
}
