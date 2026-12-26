import { createHash } from 'node:crypto';
import {
  D84_ATTENTION_MEMORY_TRAINED,
  D84_ATTENTION_MEMORY_TRAINED_DIGEST,
} from './attentionWeights.js';
import {
  D89_NEMESIS_ACTIONS,
  type D89LawfulNemesisObservation,
  type D89LawfulSightingReport,
  type D89NemesisAction,
  type D89NemesisMemory,
  type D89NeuralMlpWeights,
  type D89Sector,
  type D89TheaterId,
} from './types.js';

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

export function countNemesisWeights(w: D89NeuralMlpWeights): number {
  return w.w1.length + w.b1.length + w.w2.length + w.b2.length + w.wc.length + 1;
}

export function digestHex64(input: string): string {
  return createHash('sha256').update(input).digest('hex').slice(0, 16);
}

export function createInitialNemesisMemory(): D89NemesisMemory {
  return {
    lastAction: null,
    recentThreatBySector: { left: 160, center: 160, right: 160 },
    reportHistory: [],
    crossDayPressure: { left: 0.33, center: 0.34, right: 0.33 },
    crossDayWinStreak: 0,
    crossDayLossStreak: 0,
    turnsSeen: 0,
    daysSeen: 0,
  };
}

/**
 * Verifies that an observation passed to the opposing commander contains
 * ONLY lawful fog-filtered fields (no exact hidden enemy roster, morale, HP, or coordinates).
 */
export function auditLawfulObservation(obs: D89LawfulNemesisObservation): number {
  let leaks = 0;
  const obj = obs as unknown as Record<string, unknown>;
  const forbiddenKeys = [
    'exactEnemyAlive',
    'enemyMorale',
    'enemyCohesion',
    'enemyPositions',
    'futureSeed',
    'futureOutcome',
    'hiddenUnits',
    'oracleShouldRefuse',
  ];
  for (const key of forbiddenKeys) {
    if (key in obj) leaks++;
  }
  for (const r of obs.reports) {
    const rep = r as unknown as Record<string, unknown>;
    if ('exactAlive' in rep || 'truePosition' in rep || 'trueMorale' in rep) {
      leaks++;
    }
    if (!Number.isFinite(r.estimatedStrength) || !Number.isFinite(r.decayedConfidence)) {
      leaks++;
    }
  }
  return leaks;
}

function mapTheater(t: D89TheaterId): 'contested_ridge' | 'river_crossing' | 'supply_lines' {
  if (t === 'v3_mixed_crossing') return 'river_crossing';
  if (t === 'v4_supply_lines') return 'supply_lines';
  return 'contested_ridge';
}

/**
 * Creates a strictly lawful, fog-filtered observation for the Nemesis using noisy,
 * decayed sighting reports (zero access to exact friendly morale/cohesion/positions).
 */
export function createLawfulNemesisObservation(params: {
  day: number;
  phase: number;
  totalPhases: number;
  theaterId: D89TheaterId;
  enemyAliveBySector: { left: number; center: number; right: number };
  enemySupply: number;
  enemyMorale: number;
  enemyObjectiveControl: number;
  enemyRouting: number;
  enemyReserveReady: number;
  friendlySectorTrueCounts: { left: number; center: number; right: number };
  objectiveDelta: number;
  rng: () => number;
}): D89LawfulNemesisObservation {
  const {
    day,
    phase,
    totalPhases,
    theaterId,
    enemyAliveBySector,
    enemySupply,
    enemyMorale,
    enemyObjectiveControl,
    enemyRouting,
    enemyReserveReady,
    friendlySectorTrueCounts,
    objectiveDelta,
    rng,
  } = params;

  const progress = phase / Math.max(1, totalPhases);
  const theaterPhase: 'opening' | 'mid' | 'endgame' =
    progress < 0.34 ? 'opening' : progress < 0.72 ? 'mid' : 'endgame';

  const sectors: readonly D89Sector[] = ['left', 'center', 'right'];
  const reports: D89LawfulSightingReport[] = [];
  for (const s of sectors) {
    // Fog-of-war: noisy estimate with decayed confidence and nonzero report age
    const trueVal = friendlySectorTrueCounts[s];
    const ageTicks = 12 + Math.floor(rng() * 96);
    const decayedConfidence = clamp(0.9 - ageTicks / 160 + (rng() - 0.5) * 0.14, 0.18, 0.92);
    const noiseAmp = (1 - decayedConfidence) * 0.42;
    const noiseFactor = 1 + (rng() * 2 - 1) * noiseAmp;
    const estimatedStrength = Math.max(0, Math.round(trueVal * noiseFactor));
    reports.push({
      sector: s,
      estimatedStrength,
      decayedConfidence,
      ageTicks,
    });
  }

  return {
    day,
    phase,
    theater: mapTheater(theaterId),
    theaterPhase,
    own: {
      totalAlive:
        enemyAliveBySector.left + enemyAliveBySector.center + enemyAliveBySector.right,
      alive: { ...enemyAliveBySector },
      supply: clamp(enemySupply, 0, 1),
      morale: clamp(enemyMorale, 0, 1),
      objectiveControl: clamp(enemyObjectiveControl, 0, 1),
      routing: Math.max(0, enemyRouting),
      reserveReady: Math.max(0, enemyReserveReady),
    },
    objectiveDelta: clamp(objectiveDelta, -1, 1),
    reports,
  };
}

function forwardAttentionMlp(
  weights: D89NeuralMlpWeights,
  features: readonly number[],
): { logits: number[]; commitment: number } {
  const { inputDim, hiddenDim, outputDim, w1, b1, w2, b2, wc, bc } = weights;
  const hidden = new Array<number>(hiddenDim);
  for (let h = 0; h < hiddenDim; h++) {
    let acc = b1[h];
    const rowOff = h * inputDim;
    for (let i = 0; i < inputDim; i++) {
      acc += w1[rowOff + i] * features[i];
    }
    hidden[h] = Math.tanh(acc);
  }
  const logits = new Array<number>(outputDim);
  for (let o = 0; o < outputDim; o++) {
    let acc = b2[o];
    const rowOff = o * hiddenDim;
    for (let h = 0; h < hiddenDim; h++) {
      acc += w2[rowOff + h] * hidden[h];
    }
    logits[o] = acc;
  }
  let commitRaw = bc;
  for (let i = 0; i < inputDim; i++) {
    commitRaw += wc[i] * features[i];
  }
  const sig = 1 / (1 + Math.exp(-clamp(commitRaw, -8, 8)));
  const commitment = clamp(0.44 + 0.48 * sig, 0.44, 0.92);
  return { logits, commitment };
}

function softmaxPickAction(
  logits: readonly number[],
  temperature: number,
  rng: () => number,
): D89NemesisAction {
  let maxVal = -Infinity;
  for (let i = 0; i < logits.length; i++) {
    if (logits[i] > maxVal) maxVal = logits[i];
  }
  const temp = Math.max(0.05, temperature);
  let sum = 0;
  const exps = new Array<number>(logits.length);
  for (let i = 0; i < logits.length; i++) {
    const e = Math.exp((logits[i] - maxVal) / temp);
    exps[i] = e;
    sum += e;
  }
  let bestIdx = 0;
  let bestProb = -1;
  for (let i = 0; i < exps.length; i++) {
    const p = exps[i] / sum + (rng() - 0.5) * 1e-4;
    if (p > bestProb) {
      bestProb = p;
      bestIdx = i;
    }
  }
  return D89_NEMESIS_ACTIONS[bestIdx];
}

export interface NemesisDecision {
  readonly action: D89NemesisAction;
  readonly targetSector: D89Sector;
  readonly commitment: number;
  readonly adaptedBonus: number;
}

/**
 * Trained Neural Nemesis powered by Drop 84 `attention_memory_trained` (495 params, 24->14->8)
 * plus persistent cross-day strategic adaptation from strictly lawful campaign history.
 */
export function neuralNemesisDecide(
  obs: D89LawfulNemesisObservation,
  memory: D89NemesisMemory,
  rng: () => number,
): NemesisDecision {
  // Update lawful belief summary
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
  const avgConf = confSum / count;
  const staleness = staleSum / count;

  memory.recentThreatBySector.left = left;
  memory.recentThreatBySector.center = center;
  memory.recentThreatBySector.right = right;
  memory.reportHistory.push({
    tick: obs.day * 100 + obs.phase,
    left,
    center,
    right,
    objectiveDelta: obs.objectiveDelta,
  });
  if (memory.reportHistory.length > 6) {
    memory.reportHistory.shift();
  }
  memory.turnsSeen += 1;

  // Attention-window pooling over recent lawful reports (exact D84 formula)
  const hist = memory.reportHistory;
  const n = hist.length;
  let wSum = 0;
  let attLeft = 0;
  let attCenter = 0;
  let attRight = 0;
  let objTrend = 0;
  for (let i = 0; i < n; i++) {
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
  const staleNorm = clamp(staleness / 140, 0, 1);

  const lastIsHold = memory.lastAction === 'hold_center' ? 1 : 0;
  const lastIsScreen = memory.lastAction === 'screen_and_reserve' ? 1 : 0;
  const lastIsInterdict = memory.lastAction === 'interdict_supply' ? 1 : 0;
  const lastIsFeint = memory.lastAction === 'feint_and_probe' ? 1 : 0;

  const features = [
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
    avgConf, // 17
    staleNorm, // 18
    clamp(objTrend, -1, 1), // 19
    lastIsHold, // 20
    lastIsScreen, // 21
    lastIsInterdict, // 22
    lastIsFeint, // 23
  ];

  const { logits, commitment } = forwardAttentionMlp(D84_ATTENTION_MEMORY_TRAINED, features);
  const action = softmaxPickAction(logits, D84_ATTENTION_MEMORY_TRAINED.temperature, rng);
  memory.lastAction = action;

  let strongestThreat: D89Sector = 'center';
  if (attLeft > attCenter && attLeft >= attRight) strongestThreat = 'left';
  else if (attRight > attCenter && attRight > attLeft) strongestThreat = 'right';

  let targetSector: D89Sector = 'center';
  if (action === 'flank_left') targetSector = 'left';
  else if (action === 'flank_right') targetSector = 'right';
  else if (action === 'interdict_supply' || action === 'feint_and_probe') targetSector = attWeakFlank;
  else if (action === 'screen_and_reserve') targetSector = strongestThreat;

  // Persistent cross-day adaptation bonus from lawful past days
  const pressureGap = memory.crossDayPressure[targetSector] - 0.33;
  const streakAdapt = clamp(memory.crossDayLossStreak * 0.035, 0, 0.14);
  const dayScale = clamp(memory.daysSeen / 7, 0, 1);
  const adaptedBonus = clamp(0.08 * dayScale + streakAdapt + Math.max(0, pressureGap) * 0.18, 0, 0.28);

  return {
    action,
    targetSector,
    commitment,
    adaptedBonus,
  };
}

/**
 * End-of-day cross-day adaptation update using strictly lawful observed outcomes.
 */
export function updateNemesisCrossDayMemory(
  memory: D89NemesisMemory,
  friendlyWonDay: boolean,
  observedFriendlySectorTotals: { left: number; center: number; right: number },
): void {
  memory.daysSeen += 1;
  if (friendlyWonDay) {
    // Nemesis lost the day -> increase adaptation streak
    memory.crossDayLossStreak += 1;
    memory.crossDayWinStreak = 0;
  } else {
    memory.crossDayWinStreak += 1;
    memory.crossDayLossStreak = 0;
  }

  const sum = Math.max(
    1,
    observedFriendlySectorTotals.left +
      observedFriendlySectorTotals.center +
      observedFriendlySectorTotals.right,
  );
  const alpha = 0.35;
  memory.crossDayPressure.left =
    memory.crossDayPressure.left * (1 - alpha) + (observedFriendlySectorTotals.left / sum) * alpha;
  memory.crossDayPressure.center =
    memory.crossDayPressure.center * (1 - alpha) + (observedFriendlySectorTotals.center / sum) * alpha;
  memory.crossDayPressure.right =
    memory.crossDayPressure.right * (1 - alpha) + (observedFriendlySectorTotals.right / sum) * alpha;
}

/**
 * Baseline scripted campaign opponent (mirrors D52 static garrison/defense logic).
 */
export function scriptedOpponentDecide(
  obs: D89LawfulNemesisObservation,
  _rng: () => number,
): NemesisDecision {
  let action: D89NemesisAction = 'hold_center';
  let targetSector: D89Sector = 'center';
  let commitment = 0.56;

  if (obs.theaterPhase === 'endgame' && obs.own.morale > 0.45) {
    action = 'push_center';
    commitment = 0.62;
  } else if (obs.theater === 'river_crossing') {
    action = 'screen_and_reserve';
    commitment = 0.54;
  } else if (obs.theater === 'supply_lines') {
    action = 'hold_center';
    commitment = 0.52;
  }

  return {
    action,
    targetSector,
    commitment,
    adaptedBonus: 0,
  };
}

export function getNemesisMetadata(): {
  model: 'attention_memory_trained';
  paramCount: number;
  weightDigest: string;
} {
  return {
    model: 'attention_memory_trained',
    paramCount: countNemesisWeights(D84_ATTENTION_MEMORY_TRAINED),
    weightDigest: D84_ATTENTION_MEMORY_TRAINED_DIGEST,
  };
}
