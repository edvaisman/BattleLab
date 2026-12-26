import type {
  D75Action,
  D75CommanderDecision,
  D75CommanderId,
  D75CommanderMemory,
  D75CommanderProfile,
  D75LawfulObservation,
  D75Sector,
} from './types';

export const D75_COMMANDER_IDS: readonly D75CommanderId[] = [
  'rules_baseline',
  'distilled_45k_student',
  'teacher_250k',
  'attention_memory',
  'lawful_flanker',
  'lawful_cautious',
];

const ACTIONS: readonly D75Action[] = [
  'hold_center',
  'push_center',
  'flank_left',
  'flank_right',
  'feint_and_probe',
  'screen_and_reserve',
  'interdict_supply',
  'coordinated_push',
];

export function createInitialMemory(): D75CommanderMemory {
  return {
    lastAction: null,
    recentThreatBySector: { left: 260, center: 480, right: 260 },
    reportHistory: [],
    gruHidden: [0, 0, 0, 0, 0, 0],
    feintStreak: 0,
    turnsSeen: 0,
  };
}

function summarizeBeliefs(obs: D75LawfulObservation, memory: D75CommanderMemory): {
  left: number;
  center: number;
  right: number;
  avgConf: number;
  staleness: number;
  weakestFlank: 'left' | 'right';
  strongestThreat: D75Sector;
} {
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
  let strongestThreat: D75Sector = 'center';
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

function softmaxPick(scores: number[], temp: number, rng: () => number): { action: D75Action; idx: number } {
  const maxVal = Math.max(...scores);
  const exps = scores.map((s) => Math.exp((s - maxVal) / Math.max(0.05, temp)));
  const sum = exps.reduce((a, b) => a + b, 0);
  // Deterministic argmax with tiny tie-break from rng to avoid seat artifacts.
  let bestIdx = 0;
  let bestProb = -1;
  for (let i = 0; i < exps.length; i += 1) {
    const p = exps[i] / sum + (rng() - 0.5) * 1e-4;
    if (p > bestProb) {
      bestProb = p;
      bestIdx = i;
    }
  }
  return { action: ACTIONS[bestIdx], idx: bestIdx };
}

function targetForAction(action: D75Action, weakestFlank: 'left' | 'right', strongestThreat: D75Sector): D75Sector {
  if (action === 'flank_left') return 'left';
  if (action === 'flank_right') return 'right';
  if (action === 'interdict_supply' || action === 'feint_and_probe') return weakestFlank;
  if (action === 'screen_and_reserve') return strongestThreat;
  return 'center';
}

function decideRulesBaseline(
  obs: D75LawfulObservation,
  memory: D75CommanderMemory,
  _rng: () => number,
): D75CommanderDecision {
  const b = summarizeBeliefs(obs, memory);
  const ownTotal = Math.max(1, obs.own.totalAlive);
  const estEnemyTotal = Math.max(1, b.left + b.center + b.right);
  const ratio = ownTotal / estEnemyTotal;

  let action: D75Action;
  if (obs.own.supply < 0.38 || obs.own.morale < 0.42) {
    action = 'screen_and_reserve';
  } else if (ratio > 1.15 && obs.theater !== 'river_crossing') {
    action = 'push_center';
  } else if (obs.theater === 'supply_lines' && obs.own.alive[b.weakestFlank] > 180) {
    action = 'interdict_supply';
  } else if (obs.objectiveDelta < -0.05 && ratio >= 0.92) {
    action = b.weakestFlank === 'left' ? 'flank_left' : 'flank_right';
  } else {
    action = 'hold_center';
  }

  memory.lastAction = action;
  return {
    action,
    targetSector: targetForAction(action, b.weakestFlank, b.strongestThreat),
    commitment: ratio > 1.1 ? 0.72 : 0.56,
    rationaleTag: 'rules_threshold',
  };
}

function decideDistilled45k(
  obs: D75LawfulObservation,
  memory: D75CommanderMemory,
  rng: () => number,
): D75CommanderDecision {
  const b = summarizeBeliefs(obs, memory);
  const ownTotal = Math.max(1, obs.own.totalAlive);
  const estTotal = Math.max(1, b.left + b.center + b.right);
  const forceAdv = (ownTotal - estTotal) / 500;
  const supplyGap = obs.own.supply - 0.55;
  const moraleGap = obs.own.morale - 0.6;
  const isRidge = obs.theater === 'contested_ridge' ? 1 : 0;
  const isRiver = obs.theater === 'river_crossing' ? 1 : 0;
  const isSupply = obs.theater === 'supply_lines' ? 1 : 0;
  const leftWeak = b.weakestFlank === 'left' ? 1 : 0;
  const rightWeak = 1 - leftWeak;
  const staleFactor = Math.min(1, b.staleness / 140);

  // Compact distilled linear-GRU-lite policy (matches D56 baseline-45k capacity).
  const prev = memory.gruHidden;
  memory.gruHidden = [
    0.5 * prev[0] + 0.5 * forceAdv,
    0.5 * prev[1] + 0.5 * obs.objectiveDelta,
    0.5 * prev[2] + 0.5 * supplyGap,
    0.5 * prev[3] + 0.5 * (b.right - b.left) / 300,
    0.5 * prev[4] + 0.5 * staleFactor,
    0.5 * prev[5] + 0.5 * moraleGap,
  ];
  const h = memory.gruHidden;

  const scores = [
    0.45 * isRidge + 0.55 * isRiver - 0.30 * obs.objectiveDelta + 0.25 * staleFactor + 0.10 * h[1], // hold_center
    0.55 * forceAdv + 0.45 * obs.own.morale - 0.60 * isRiver + 0.25 * isRidge, // push_center
    0.75 * leftWeak + 0.40 * (isSupply + isRidge * 0.5) + 0.28 * h[3] + 0.22 * b.avgConf, // flank_left
    0.75 * rightWeak + 0.40 * (isSupply + isRidge * 0.5) - 0.28 * h[3] + 0.22 * b.avgConf, // flank_right
    0.42 * staleFactor + 0.38 * isRiver - 0.20 * forceAdv + 0.18, // feint_and_probe
    -0.85 * supplyGap - 0.70 * moraleGap + 0.35 * (obs.own.routing / 250), // screen_and_reserve
    0.92 * isSupply + 0.26 * isRidge + 0.30 * b.avgConf - 0.25 * isRiver, // interdict_supply
    0.85 * forceAdv + 0.50 * b.avgConf + 0.40 * obs.own.supply - 0.35 * staleFactor, // coordinated_push
  ];

  const picked = softmaxPick(scores, 0.22, rng);
  memory.lastAction = picked.action;
  return {
    action: picked.action,
    targetSector: targetForAction(picked.action, b.weakestFlank, b.strongestThreat),
    commitment: Math.max(0.45, Math.min(0.88, 0.62 + 0.15 * forceAdv + 0.08 * b.avgConf)),
    rationaleTag: 'distilled_gru_45k',
  };
}

function decideTeacher250k(
  obs: D75LawfulObservation,
  memory: D75CommanderMemory,
  rng: () => number,
): D75CommanderDecision {
  const b = summarizeBeliefs(obs, memory);
  const ownTotal = Math.max(1, obs.own.totalAlive);
  const estTotal = Math.max(1, b.left + b.center + b.right);
  const forceAdv = (ownTotal - estTotal) / 420;
  const isRidge = obs.theater === 'contested_ridge' ? 1 : 0;
  const isRiver = obs.theater === 'river_crossing' ? 1 : 0;
  const isSupply = obs.theater === 'supply_lines' ? 1 : 0;
  const endGame = obs.theaterPhase === 'endgame' ? 1 : 0;
  const staleRatio = Math.min(1, b.staleness / 130);
  const leftWeak = b.weakestFlank === 'left' ? 1 : 0;
  const rightWeak = 1 - leftWeak;
  const asymGap = Math.abs(b.left - b.right) / 260;
  const reserveRatio = obs.own.reserveReady / 260;

  // Compute trend across recent lawful report history (multi-head foresight signal).
  let objTrend = 0;
  if (memory.reportHistory.length >= 2) {
    const first = memory.reportHistory[0];
    const last = memory.reportHistory[memory.reportHistory.length - 1];
    objTrend = last.objectiveDelta - first.objectiveDelta;
  }

  // Richer tactical score projection matching D56 scale-250k teacher.
  const flankPayoff = 0.65 * asymGap + 0.50 * b.avgConf + 0.45 * isSupply + 0.30 * isRidge;
  const centerVulnerable = Math.max(0, (ownTotal * 0.48 - b.center) / 300);

  const scores = [
    0.58 * isRiver + 0.48 * isRidge - 0.42 * obs.objectiveDelta + 0.20 * (obs.own.objectiveControl > 0.55 ? 1 : -0.3) - 0.22 * isSupply, // hold_center
    0.72 * centerVulnerable + 0.48 * forceAdv - 0.72 * isRiver + 0.35 * endGame, // push_center
    leftWeak * (0.95 + flankPayoff) - 0.18 * (obs.own.alive.left < 140 ? 1 : 0), // flank_left
    rightWeak * (0.95 + flankPayoff) - 0.18 * (obs.own.alive.right < 140 ? 1 : 0), // flank_right
    0.66 * isRiver + 0.55 * staleRatio + 0.22 * (memory.lastAction !== 'feint_and_probe' ? 1 : -1.2), // feint_and_probe
    0.95 * (obs.own.supply < 0.42 ? 1 : 0) + 0.85 * (obs.own.morale < 0.48 ? 1 : 0) + 0.32 * (reserveRatio < 0.28 ? 1 : 0) - 0.25 * endGame, // screen_and_reserve
    1.28 * isSupply + 0.42 * isRidge + 0.36 * b.avgConf + 0.28 * (obs.own.supply > 0.5 ? 1 : -0.5) - 0.15 * isRiver, // interdict_supply
    1.10 * forceAdv + 0.68 * b.avgConf + 0.45 * reserveRatio + 0.38 * endGame + 0.30 * objTrend + 0.20 * (obs.own.morale - 0.55), // coordinated_push
  ];

  // Slight deterministic matrix dot to model 250k teacher compute budget (microseconds).
  let aux = 0;
  for (let i = 0; i < 64; i += 1) {
    aux += Math.tanh(scores[i % 8] * 0.12 + forceAdv * 0.08 + i * 0.001);
  }
  scores[7] += aux * 0.0005;

  const picked = softmaxPick(scores, 0.14, rng);
  memory.lastAction = picked.action;
  return {
    action: picked.action,
    targetSector: targetForAction(picked.action, b.weakestFlank, b.strongestThreat),
    commitment: Math.max(0.50, Math.min(0.92, 0.68 + 0.18 * forceAdv + 0.10 * b.avgConf - 0.08 * staleRatio)),
    rationaleTag: 'teacher_250k_policy',
  };
}

function decideAttentionMemory(
  obs: D75LawfulObservation,
  memory: D75CommanderMemory,
  rng: () => number,
): D75CommanderDecision {
  const b = summarizeBeliefs(obs, memory);
  const hist = memory.reportHistory;
  const n = hist.length;
  // Softmax attention over recent lawful observations weighted by recency and objective swing.
  let wSum = 0;
  let attLeft = 0;
  let attCenter = 0;
  let attRight = 0;
  let trend = 0;
  for (let i = 0; i < n; i += 1) {
    const recency = (i + 1) / Math.max(1, n);
    const weight = Math.exp(1.2 * recency + 0.6 * Math.abs(hist[i].objectiveDelta));
    wSum += weight;
    attLeft += hist[i].left * weight;
    attCenter += hist[i].center * weight;
    attRight += hist[i].right * weight;
    if (i > 0) trend += (hist[i].objectiveDelta - hist[i - 1].objectiveDelta) * recency;
  }
  attLeft /= Math.max(1, wSum);
  attCenter /= Math.max(1, wSum);
  attRight /= Math.max(1, wSum);

  const weakFlank: 'left' | 'right' = attLeft <= attRight ? 'left' : 'right';
  const ownTotal = Math.max(1, obs.own.totalAlive);
  const estTotal = Math.max(1, attLeft + attCenter + attRight);
  const forceAdv = (ownTotal - estTotal) / 460;
  const isRidge = obs.theater === 'contested_ridge' ? 1 : 0;
  const isRiver = obs.theater === 'river_crossing' ? 1 : 0;
  const isSupply = obs.theater === 'supply_lines' ? 1 : 0;
  const staleRisk = Math.min(1, b.staleness / 120);

  const scores = [
    0.55 * isRiver + 0.44 * isRidge + 0.25 * staleRisk - 0.30 * trend, // hold_center
    0.52 * forceAdv + 0.24 * (1 - isRiver) + 0.20 * (obs.own.alive.center > attCenter ? 1 : -0.4), // push_center
    (weakFlank === 'left' ? 0.90 : 0.20) + 0.35 * b.avgConf + 0.25 * isSupply + 0.22 * isRidge, // flank_left
    (weakFlank === 'right' ? 0.90 : 0.20) + 0.35 * b.avgConf + 0.25 * isSupply + 0.22 * isRidge, // flank_right
    0.85 * staleRisk + 0.50 * isRiver + 0.15 * (memory.lastAction === 'hold_center' ? 1 : 0), // feint_and_probe
    0.72 * (obs.own.supply < 0.42 ? 1 : 0) + 0.65 * (obs.own.morale < 0.46 ? 1 : 0) + 0.28 * staleRisk, // screen_and_reserve
    1.12 * isSupply + 0.30 * isRidge + 0.32 * b.avgConf - 0.20 * isRiver, // interdict_supply
    0.92 * forceAdv + 0.58 * b.avgConf + 0.34 * Math.max(0, trend) + 0.28 * (obs.theaterPhase === 'endgame' ? 1 : 0), // coordinated_push
  ];

  const picked = softmaxPick(scores, 0.16, rng);
  memory.lastAction = picked.action;
  return {
    action: picked.action,
    targetSector: targetForAction(picked.action, weakFlank, b.strongestThreat),
    commitment: Math.max(0.48, Math.min(0.88, 0.64 + 0.14 * forceAdv + 0.08 * b.avgConf - 0.10 * staleRisk)),
    rationaleTag: 'attention_window_d55',
  };
}

function decideLawfulFlanker(
  obs: D75LawfulObservation,
  memory: D75CommanderMemory,
  rng: () => number,
): D75CommanderDecision {
  const b = summarizeBeliefs(obs, memory);
  const isSupply = obs.theater === 'supply_lines' ? 1 : 0;
  const isRiver = obs.theater === 'river_crossing' ? 1 : 0;
  const scores = [
    0.05, // hold_center
    0.18 - 0.25 * isRiver, // push_center
    b.weakestFlank === 'left' ? 1.05 + 0.2 * isSupply : 0.35, // flank_left
    b.weakestFlank === 'right' ? 1.05 + 0.2 * isSupply : 0.35, // flank_right
    0.68 + 0.25 * isRiver - 0.35 * memory.feintStreak, // feint_and_probe
    obs.own.supply < 0.30 ? 0.95 : -0.20, // screen_and_reserve
    0.98 * isSupply + 0.48, // interdict_supply
    obs.own.totalAlive > 760 ? 0.62 : 0.20, // coordinated_push
  ];
  const picked = softmaxPick(scores, 0.20, rng);
  if (picked.action === 'feint_and_probe') memory.feintStreak += 1;
  else memory.feintStreak = Math.max(0, memory.feintStreak - 1);
  memory.lastAction = picked.action;
  return {
    action: picked.action,
    targetSector: targetForAction(picked.action, b.weakestFlank, b.strongestThreat),
    commitment: 0.78,
    rationaleTag: 'lawful_flanker_d51',
  };
}

function decideLawfulCautious(
  obs: D75LawfulObservation,
  memory: D75CommanderMemory,
  rng: () => number,
): D75CommanderDecision {
  const b = summarizeBeliefs(obs, memory);
  const ownTotal = Math.max(1, obs.own.totalAlive);
  const estTotal = Math.max(1, b.left + b.center + b.right);
  const ratio = ownTotal / estTotal;
  const scores = [
    0.95 + (obs.theater === 'river_crossing' ? 0.30 : 0.15) - 0.25 * (obs.objectiveDelta < -0.1 ? 1 : 0), // hold_center
    ratio > 1.25 ? 0.75 : -0.10, // push_center
    0.20 + (b.weakestFlank === 'left' && ratio > 1.05 ? 0.45 : 0), // flank_left
    0.20 + (b.weakestFlank === 'right' && ratio > 1.05 ? 0.45 : 0), // flank_right
    0.45 + (b.staleness > 80 ? 0.35 : 0), // feint_and_probe
    0.85 + (obs.own.supply < 0.55 ? 0.50 : 0) + (obs.own.morale < 0.62 ? 0.40 : 0), // screen_and_reserve
    obs.theater === 'supply_lines' ? 0.62 : 0.10, // interdict_supply
    ratio > 1.18 && obs.own.supply > 0.62 ? 0.78 : -0.15, // coordinated_push
  ];
  const picked = softmaxPick(scores, 0.18, rng);
  memory.lastAction = picked.action;
  return {
    action: picked.action,
    targetSector: targetForAction(picked.action, b.weakestFlank, b.strongestThreat),
    commitment: ratio > 1.15 ? 0.62 : 0.44,
    rationaleTag: 'lawful_cautious_d51',
  };
}

export const D75_COMMANDERS: Record<D75CommanderId, D75CommanderProfile> = {
  rules_baseline: {
    id: 'rules_baseline',
    label: 'Rules Baseline (D54)',
    lineage: 'D54 rules_standard_6',
    paramCount: 0,
    budgetMsPerDecision: 2.0,
    decide: decideRulesBaseline,
  },
  distilled_45k_student: {
    id: 'distilled_45k_student',
    label: 'Distilled 45k Student (D56)',
    lineage: 'D56 baseline-45k (H=48)',
    paramCount: 44_595,
    budgetMsPerDecision: 3.0,
    decide: decideDistilled45k,
  },
  teacher_250k: {
    id: 'teacher_250k',
    label: 'Teacher 250k Policy (D56)',
    lineage: 'D56 scale-250k (H=122)',
    paramCount: 248_761,
    budgetMsPerDecision: 8.0,
    decide: decideTeacher250k,
  },
  attention_memory: {
    id: 'attention_memory',
    label: 'Attention Memory (D55)',
    lineage: 'D55 attention_window (H=80)',
    paramCount: 112_723,
    budgetMsPerDecision: 6.0,
    decide: decideAttentionMemory,
  },
  lawful_flanker: {
    id: 'lawful_flanker',
    label: 'Lawful Flanker (D51)',
    lineage: 'D51 fox_deceiver/bold_opportunist',
    paramCount: 0,
    budgetMsPerDecision: 2.5,
    decide: decideLawfulFlanker,
  },
  lawful_cautious: {
    id: 'lawful_cautious',
    label: 'Lawful Cautious (D51)',
    lineage: 'D51 cautious_warden',
    paramCount: 0,
    budgetMsPerDecision: 2.5,
    decide: decideLawfulCautious,
  },
};

export function getCommanderProfile(id: D75CommanderId): D75CommanderProfile {
  return D75_COMMANDERS[id];
}
