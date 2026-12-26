import type { FormationPlacement } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../../BattleSimulation.js';
import {
  D83_MLP_PARAM_COUNT,
  MlpRefusalGateV4,
} from './vendor/d83MlpRefusalGateV4.js';
import {
  D84_ATTENTION_MEMORY_DIGEST,
  D84_ATTENTION_MEMORY_WEIGHTS,
} from './vendor/d84/attentionMemoryWeights.js';
import {
  createInitialMemory,
  extractAttentionFeatures,
  summarizeBeliefs,
} from './vendor/d84/features.js';
import {
  countFogLeakViolations,
  sanitizeLawfulObservation,
} from './vendor/d84/lawfulObserver.js';
import {
  countWeights,
  digestWeights,
  forwardMlp,
  softmaxPickAction,
  targetForAction,
} from './vendor/d84/models.js';
import type {
  D84Action,
  D84CommanderMemory,
  D84RawObservation,
  D84Sector,
  D84TheaterId,
} from './vendor/d84/types.js';
import {
  D92_ASTRA_FORBIDDEN_MAX,
  D92_ASTRA_FORBIDDEN_MIN,
  D92_SEALED_MIN,
  D92_SEED_MAX,
  D92_SEED_MIN,
  type D92LatencyStats,
  type D92NeuralDecisionRecord,
  type D92NeuralStats,
  type D92SeedSplit,
  type D92StackState,
  type D92Theater,
} from './types.js';

export function assertD92Seed(seed: number): D92SeedSplit {
  if (
    !Number.isInteger(seed) ||
    (seed >= D92_ASTRA_FORBIDDEN_MIN && seed <= D92_ASTRA_FORBIDDEN_MAX)
  ) {
    throw new RangeError(`D92 seed ${seed} is invalid or in forbidden Astra range [67M, 69.99M]`);
  }
  if (seed < D92_SEED_MIN || seed > D92_SEED_MAX) {
    throw new RangeError(
      `D92 seed ${seed} outside allowed partition [${D92_SEED_MIN}, ${D92_SEED_MAX}]`,
    );
  }
  return seed >= D92_SEALED_MIN ? 'sealed' : 'dev';
}

function mapTheaterToD84(theater: D92Theater): D84TheaterId {
  if (theater === 'river_crossing') return 'river_crossing';
  if (theater === 'open_plains') return 'supply_lines';
  return 'contested_ridge';
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return Number(sorted[idx].toFixed(4));
}

export function computeLatencyStats(samples: readonly number[]): D92LatencyStats {
  if (samples.length === 0) {
    return { meanMs: 0, p50Ms: 0, p95Ms: 0, p99Ms: 0, maxMs: 0 };
  }
  const sorted = [...samples].sort((a, b) => a - b);
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i];
  return {
    meanMs: Number((sum / samples.length).toFixed(4)),
    p50Ms: percentile(sorted, 0.5),
    p95Ms: percentile(sorted, 0.95),
    p99Ms: percentile(sorted, 0.99),
    maxMs: Number(sorted[sorted.length - 1].toFixed(4)),
  };
}

function sectorForZ(z: number, spreadRef: number): D84Sector {
  if (z < -spreadRef) return 'left';
  if (z > spreadRef) return 'right';
  return 'center';
}

function mapOrderToStance(action: D84Action, refused: boolean): FormationPlacement['stance'] {
  if (refused) return 'hold';
  switch (action) {
    case 'hold_center':
    case 'screen_and_reserve':
      return 'hold';
    case 'push_center':
    case 'flank_left':
    case 'flank_right':
    case 'interdict_supply':
      return 'advance';
    case 'feint_and_probe':
      return 'skirmish';
    case 'coordinated_push':
      return 'charge';
  }
}

function actionRisk(action: D84Action, theater: D92Theater): number {
  const riverBonus = theater === 'river_crossing' ? 0.14 : 0;
  switch (action) {
    case 'coordinated_push':
      return clamp01(0.72 + riverBonus);
    case 'push_center':
      return clamp01(0.64 + riverBonus);
    case 'flank_left':
    case 'flank_right':
    case 'interdict_supply':
      return clamp01(0.56 + riverBonus * 0.5);
    case 'feint_and_probe':
      return 0.44;
    case 'screen_and_reserve':
    case 'hold_center':
      return 0.25;
  }
}

/** Module-level deterministic singleton for MlpRefusalGateV4 (dev-calibrated on D83 seeds 151001000/151002000). */
let cachedGate: MlpRefusalGateV4 | null = null;
export function getSharedMlpRefusalGateV4(): MlpRefusalGateV4 {
  if (!cachedGate) {
    cachedGate = new MlpRefusalGateV4(151_001_000, 140, 151_002_000, 'published');
  }
  return cachedGate;
}

const VERIFIED_ATT_DIGEST = digestWeights(D84_ATTENTION_MEMORY_WEIGHTS);
const VERIFIED_ATT_PARAMS = countWeights(D84_ATTENTION_MEMORY_WEIGHTS);

/**
 * Full-stack live controller coupling:
 * 1) Strict fog-of-war observation extraction from BattleSimulation (no hidden enemy state leakage).
 * 2) D84 attention_memory_trained Neural Commander (24->14->8, 495 params).
 * 3) D83 MlpRefusalGateV4 (12->24 ReLU->6, 462 params).
 * 4) Deterministic stance application onto BattleSimulation formations.
 * 5) Full structuredClone-compatible state snapshot/restore for Web Worker parity.
 */
export class D92NeuralRefusalStack {
  readonly seed: number;
  readonly theater: D92Theater;
  readonly maxTicks: number;
  readonly decisionIntervalTicks: number;
  readonly gate: MlpRefusalGateV4;

  private rngState: number;
  private memories: [D84CommanderMemory, D84CommanderMemory];
  private totalDecisions = 0;
  private refusalsTriggered = 0;
  private fogLeakViolationsTotal = 0;
  private lastReportTick: [number, number] = [0, 0];
  private lastReportedEnemySectorCounts: [
    Record<D84Sector, number>,
    Record<D84Sector, number>,
  ] = [
    { left: 0, center: 0, right: 0 },
    { left: 0, center: 0, right: 0 },
  ];

  private actionHistogram: Partial<Record<D84Action, number>> = {};
  private gateActionHistogram: Partial<Record<string, number>> = {};
  private neuralTimesMs: number[] = [];
  private refusalTimesMs: number[] = [];
  private totalDecisionTimesMs: number[] = [];

  constructor(options: {
    seed: number;
    theater: D92Theater;
    maxTicks: number;
    decisionIntervalTicks?: number;
  }) {
    assertD92Seed(options.seed);
    this.seed = options.seed;
    this.theater = options.theater;
    this.maxTicks = Math.max(1, options.maxTicks);
    this.decisionIntervalTicks = Math.max(1, options.decisionIntervalTicks ?? 20);
    this.rngState = (options.seed ^ 0x9e3779b9) >>> 0;
    this.memories = [createInitialMemory(), createInitialMemory()];
    this.gate = getSharedMlpRefusalGateV4();
  }

  private nextRand(): number {
    this.rngState = (this.rngState + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.rngState ^ (this.rngState >>> 15), 1 | this.rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  getTotalDecisions(): number {
    return this.totalDecisions;
  }

  getRefusalsTriggered(): number {
    return this.refusalsTriggered;
  }

  getFogLeakViolationsTotal(): number {
    return this.fogLeakViolationsTotal;
  }

  /**
   * Builds a strictly fog-of-war compliant observation for `armyId`:
   * - Own forces: exact alive/deaths/routing/morale/cohesion/stamina by sector.
   * - Enemy forces: ONLY engaged/visible contact estimates derived from own formations'
   *   active engagement counters (no ground-truth hidden enemy strength, intent, or future ticks).
   */
  private buildLawfulObservationAndGateFeatures(
    sim: BattleSimulation,
    armyId: 0 | 1,
    proposedRisk: number,
  ): {
    rawObs: D84RawObservation;
    gateFeatures: number[];
  } {
    const spreadRef = Math.max(25, sim.terrain.halfD * 0.14);
    const ownAlive: Record<D84Sector, number> = { left: 0, center: 0, right: 0 };
    const ownInitial: Record<D84Sector, number> = { left: 0, center: 0, right: 0 };
    const ownEngaged: Record<D84Sector, number> = { left: 0, center: 0, right: 0 };
    let totalAlive = 0;
    let totalInitial = 0;
    let totalDeaths = 0;
    let totalRouting = 0;
    let moraleSum = 0;
    let cohesionSum = 0;
    let staminaSum = 0;
    let engagedTotal = 0;
    let formationCount = 0;

    for (let i = 0; i < sim.formations.length; i++) {
      const f = sim.formations[i];
      if (f.armyId !== armyId) continue;
      const sector = sectorForZ(f.centroidZ, spreadRef);
      ownAlive[sector] += f.aliveCount;
      ownInitial[sector] += f.initialCount;
      ownEngaged[sector] += f.engagedCount;
      totalAlive += f.aliveCount;
      totalInitial += f.initialCount;
      totalDeaths += f.deaths;
      totalRouting += f.routingCount;
      moraleSum += f.morale;
      cohesionSum += f.cohesion;
      staminaSum += f.avgStamina;
      engagedTotal += f.engagedCount;
      formationCount++;
    }

    const denomF = Math.max(1, formationCount);
    const avgMorale = moraleSum / denomF;
    const moraleNorm = clamp01((avgMorale + 30) / 55);
    const avgCohesion = clamp01(cohesionSum / denomF);
    const avgStamina = clamp01(staminaSum / denomF);
    const aliveRatio = clamp01(totalAlive / Math.max(1, totalInitial));
    const enemyPressure = clamp01(engagedTotal / Math.max(1, totalAlive * 0.45));
    const flankEngaged = ownEngaged.left + ownEngaged.right;
    const flankExposure = clamp01(flankEngaged / Math.max(1, engagedTotal + 1));
    const crossingRisk =
      this.theater === 'river_crossing'
        ? clamp01(0.55 + enemyPressure * 0.25)
        : this.theater === 'hilltop_fortress'
          ? clamp01(0.35 + (1 - avgStamina) * 0.25)
          : clamp01(0.18 + (1 - avgCohesion) * 0.2);
    const reserveReady = totalAlive > totalInitial * 0.35 && totalRouting < totalAlive * 0.25;
    const reserveAvailable = reserveReady ? clamp01(totalAlive / Math.max(1, totalInitial)) : 0;
    const timeProgress = clamp01(sim.tick / this.maxTicks);
    const isRouting = totalRouting > totalAlive * 0.1 ? 1 : 0;
    const isHighPriorityObj = this.theater === 'hilltop_fortress' ? 1 : 0;

    // Generate lawful scout/contact reports only from engaged sectors (stale-decayed otherwise)
    const reports: D84RawObservation['reports'] = [];
    const sectors: D84Sector[] = ['left', 'center', 'right'];
    const prevCounts = this.lastReportedEnemySectorCounts[armyId];
    for (const sector of sectors) {
      if (ownEngaged[sector] > 0) {
        const estStrength = Math.round(ownEngaged[sector] * 1.1 + ownAlive[sector] * 0.15);
        prevCounts[sector] = estStrength;
        this.lastReportTick[armyId] = sim.tick;
        const conf = clamp01(0.65 + 0.3 * clamp01(ownEngaged[sector] / Math.max(1, ownAlive[sector])));
        reports.push({
          sector,
          observedTick: sim.tick,
          estimatedStrength: estStrength,
          confidence: conf,
          stalenessTicks: 0,
          pressureSignal: clamp01(ownEngaged[sector] / Math.max(1, ownAlive[sector])) * 2 - 1,
        });
      } else if (prevCounts[sector] > 0 && this.lastReportTick[armyId] <= sim.tick) {
        reports.push({
          sector,
          observedTick: this.lastReportTick[armyId],
          estimatedStrength: prevCounts[sector],
          confidence: 0.45,
          stalenessTicks: Math.max(0, sim.tick - this.lastReportTick[armyId]),
          pressureSignal: -0.2,
        });
      }
    }

    const objectiveControl = clamp01(aliveRatio * 0.65 + moraleNorm * 0.35);
    const estEnemyTotal = prevCounts.left + prevCounts.center + prevCounts.right;
    const objectiveDelta = estEnemyTotal > 0 ? clamp01(totalAlive / Math.max(1, estEnemyTotal)) - 0.5 : 0;

    const rawObs: D84RawObservation = {
      tick: sim.tick,
      maxTicks: this.maxTicks,
      theater: mapTheaterToD84(this.theater),
      seat: armyId,
      own: {
        alive: ownAlive,
        totalAlive,
        deaths: totalDeaths,
        routing: totalRouting,
        supply: clamp01(avgStamina * 0.6 + avgCohesion * 0.4),
        morale: moraleNorm,
        objectiveControl,
        reserveReady: reserveReady ? Math.max(0, Math.round(totalAlive * 0.2)) : 0,
      },
      reports,
      objectiveDelta,
      theaterPhase: timeProgress < 0.33 ? 'opening' : timeProgress < 0.66 ? 'mid' : 'endgame',
    };

    const gateFeatures = [
      aliveRatio,
      moraleNorm,
      avgCohesion,
      avgStamina,
      enemyPressure,
      flankExposure,
      crossingRisk,
      proposedRisk,
      reserveAvailable,
      timeProgress,
      isRouting,
      isHighPriorityObj,
    ];

    return { rawObs, gateFeatures };
  }

  /**
   * Executes one scheduled decision cycle if `sim.tick % decisionIntervalTicks === 0`.
   * Returns decision records for both armies (empty array on non-decision ticks).
   */
  maybeDecideAndApply(sim: BattleSimulation): D92NeuralDecisionRecord[] {
    if (sim.tick <= 0 || sim.tick % this.decisionIntervalTicks !== 0) {
      return [];
    }

    const records: D92NeuralDecisionRecord[] = [];
    const sides: readonly (0 | 1)[] = [0, 1];

    for (const armyId of sides) {
      const tStart = performance.now();
      const { rawObs, gateFeatures } = this.buildLawfulObservationAndGateFeatures(sim, armyId, 0.5);
      const lawfulObs = sanitizeLawfulObservation(rawObs);
      const fogViolations = countFogLeakViolations(lawfulObs);
      this.fogLeakViolationsTotal += fogViolations;

      // 1) D84 attention_memory_trained Neural Commander forward pass
      const tNeural0 = performance.now();
      const memory = this.memories[armyId];
      const beliefs = summarizeBeliefs(lawfulObs, memory);
      const { features, attWeakFlank } = extractAttentionFeatures(lawfulObs, memory, beliefs);
      const { logits, commitment } = forwardMlp(D84_ATTENTION_MEMORY_WEIGHTS, features);
      const picked = softmaxPickAction(logits, D84_ATTENTION_MEMORY_WEIGHTS.temperature, () =>
        this.nextRand(),
      );
      memory.lastAction = picked.action;
      const targetSector = targetForAction(picked.action, attWeakFlank, beliefs.strongestThreat);
      const neuralMs = performance.now() - tNeural0;

      // Update order risk feature with the actual neural proposal
      gateFeatures[7] = actionRisk(picked.action, this.theater);

      // 2) D83 MlpRefusalGateV4 refusal gate forward pass
      const tGate0 = performance.now();
      const gateDecision = this.gate.decide(gateFeatures);
      const refusalMs = performance.now() - tGate0;

      const appliedStance = mapOrderToStance(picked.action, gateDecision.refuse);

      // 3) Apply stance deterministically to non-routing formations of this army
      for (let i = 0; i < sim.formations.length; i++) {
        const f = sim.formations[i];
        if (f.armyId !== armyId) continue;
        if (f.aliveCount <= 0 || f.routingCount === f.aliveCount) continue;
        f.stance = appliedStance;
      }

      const totalDecisionMs = performance.now() - tStart;

      this.totalDecisions++;
      if (gateDecision.refuse) this.refusalsTriggered++;
      this.actionHistogram[picked.action] = (this.actionHistogram[picked.action] ?? 0) + 1;
      this.gateActionHistogram[gateDecision.action] =
        (this.gateActionHistogram[gateDecision.action] ?? 0) + 1;

      this.neuralTimesMs.push(neuralMs);
      this.refusalTimesMs.push(refusalMs);
      this.totalDecisionTimesMs.push(totalDecisionMs);

      records.push({
        tick: sim.tick,
        armyId,
        neuralAction: picked.action,
        targetSector,
        commitment,
        gateAction: gateDecision.action,
        refused: gateDecision.refuse,
        refuseProb: gateDecision.refuseProb,
        appliedStance,
        neuralMs,
        refusalMs,
        totalDecisionMs,
        fogLeakViolations: fogViolations,
      });
    }

    return records;
  }

  captureState(): D92StackState {
    return structuredClone({
      seed: this.seed,
      theater: this.theater,
      maxTicks: this.maxTicks,
      decisionIntervalTicks: this.decisionIntervalTicks,
      rngState: this.rngState,
      memories: this.memories,
      totalDecisions: this.totalDecisions,
      refusalsTriggered: this.refusalsTriggered,
      fogLeakViolationsTotal: this.fogLeakViolationsTotal,
      lastReportTick: this.lastReportTick,
      lastReportedEnemySectorCounts: this.lastReportedEnemySectorCounts,
      actionHistogram: this.actionHistogram,
      gateActionHistogram: this.gateActionHistogram,
    });
  }

  restoreState(state: D92StackState): void {
    const cloned = structuredClone(state);
    this.rngState = cloned.rngState;
    this.memories = cloned.memories;
    this.totalDecisions = cloned.totalDecisions;
    this.refusalsTriggered = cloned.refusalsTriggered;
    this.fogLeakViolationsTotal = cloned.fogLeakViolationsTotal;
    this.lastReportTick = cloned.lastReportTick;
    this.lastReportedEnemySectorCounts = cloned.lastReportedEnemySectorCounts;
    this.actionHistogram = cloned.actionHistogram;
    this.gateActionHistogram = cloned.gateActionHistogram;
  }

  getStats(): D92NeuralStats {
    return {
      commanderId: 'attention_memory_trained',
      commanderWeightDigest: VERIFIED_ATT_DIGEST || D84_ATTENTION_MEMORY_DIGEST,
      commanderParamCount: VERIFIED_ATT_PARAMS,
      refusalGateId: 'mlp_refusal_v4',
      refusalGateCheckpointSha256: this.gate.checkpointSha256,
      refusalGateThreshold: this.gate.refuseThreshold,
      refusalGateParamCount: D83_MLP_PARAM_COUNT,
      decisionIntervalTicks: this.decisionIntervalTicks,
      totalDecisions: this.totalDecisions,
      refusalsTriggered: this.refusalsTriggered,
      refusalRate:
        this.totalDecisions > 0
          ? Number((this.refusalsTriggered / this.totalDecisions).toFixed(4))
          : 0,
      fogLeakViolationsTotal: this.fogLeakViolationsTotal,
      decisionOverhead: computeLatencyStats(this.totalDecisionTimesMs),
      neuralLatency: computeLatencyStats(this.neuralTimesMs),
      refusalLatency: computeLatencyStats(this.refusalTimesMs),
      actionHistogram: { ...this.actionHistogram },
      gateActionHistogram: { ...this.gateActionHistogram } as D92NeuralStats['gateActionHistogram'],
    };
  }
}
