import type { FormationPlacement } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../../BattleSimulation.js';
import { D97_ATTENTION_V2_BUNDLE } from './vendor/d113/attentionV2Weights.js';
import { D113_ATTENTION_V3_BUNDLE } from './vendor/d113/attentionV3Weights.js';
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
} from './vendor/d84/models.js';
import type {
  D84Action,
  D84CommanderMemory,
  D84RawObservation,
  D84Sector,
  D84TheaterId,
} from './vendor/d84/types.js';
import {
  D124_ASTRA_FORBIDDEN_MAX,
  D124_ASTRA_FORBIDDEN_MIN,
  D124_SEALED_MIN,
  D124_SEED_MAX,
  D124_SEED_MIN,
  D124_V1_EXPECTED_DIGEST,
  D124_V1_EXPECTED_PARAMS,
  D124_V2_EXPECTED_DIGEST,
  D124_V2_EXPECTED_PARAMS,
  D124_V3_NEMESIS_EXPECTED_DIGEST,
  D124_V3_NEMESIS_EXPECTED_PARAMS,
  type D124DaySpec,
  type D124FriendlyOpsMode,
  type D124OpponentMode,
  type D124RefusalEvent,
  type D124SeedSplit,
} from './types.js';

export function assertD124Seed(seed: number): D124SeedSplit {
  if (
    !Number.isInteger(seed) ||
    (seed >= D124_ASTRA_FORBIDDEN_MIN && seed <= D124_ASTRA_FORBIDDEN_MAX)
  ) {
    throw new RangeError(`D124 seed ${seed} is invalid or in forbidden Astra range [67M, 69.99M]`);
  }
  if (seed < D124_SEED_MIN || seed > D124_SEED_MAX) {
    throw new RangeError(
      `D124 seed ${seed} outside allowed partition [${D124_SEED_MIN}, ${D124_SEED_MAX}]`,
    );
  }
  return seed >= D124_SEALED_MIN ? 'sealed' : 'dev';
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function mapDayToD84Theater(day: D124DaySpec): D84TheaterId {
  if (day.terrainPreset === 'river_crossing') return 'river_crossing';
  if (day.terrainPreset === 'open_plains') return 'supply_lines';
  return 'contested_ridge';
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

function actionRisk(action: D84Action, day: D124DaySpec): number {
  const pressureBonus =
    day.terrainPreset === 'river_crossing'
      ? 0.16
      : day.terrainPreset === 'hilltop_fortress'
        ? 0.14
        : 0.12;
  switch (action) {
    case 'coordinated_push':
      return clamp01(0.76 + pressureBonus);
    case 'push_center':
      return clamp01(0.72 + pressureBonus);
    case 'flank_left':
    case 'flank_right':
    case 'interdict_supply':
      return clamp01(0.68 + pressureBonus * 0.7);
    case 'feint_and_probe':
      return clamp01(0.6 + pressureBonus * 0.5);
    case 'screen_and_reserve':
    case 'hold_center':
      return clamp01(0.58 + pressureBonus * 0.6);
  }
}

let cachedGate: MlpRefusalGateV4 | null = null;
export function getSharedMlpRefusalGateV4(): MlpRefusalGateV4 {
  if (!cachedGate) {
    cachedGate = new MlpRefusalGateV4();
  }
  return cachedGate;
}

const VERIFIED_FRIENDLY_DIGEST = digestWeights(D84_ATTENTION_MEMORY_WEIGHTS);
const VERIFIED_V1_PARAMS = countWeights(D84_ATTENTION_MEMORY_WEIGHTS);
const VERIFIED_V2_PARAMS = countWeights(D97_ATTENTION_V2_BUNDLE.weights);
const VERIFIED_V2_DIGEST = digestWeights(D97_ATTENTION_V2_BUNDLE.weights);
const VERIFIED_V3_PARAMS = countWeights(D113_ATTENTION_V3_BUNDLE.weights);
const VERIFIED_V3_DIGEST = digestWeights(D113_ATTENTION_V3_BUNDLE.weights);

export interface D124DoctrineMetadata {
  readonly modelId: D124OpponentMode;
  readonly paramCount: number;
  readonly weightDigest: string;
  readonly bundleWeightDigest: string;
  readonly isNeuralTrained: boolean;
}

export const D124_DOCTRINE_METADATA: Record<D124OpponentMode, D124DoctrineMetadata> = {
  rules_baseline: {
    modelId: 'rules_baseline',
    paramCount: 0,
    weightDigest: 'rules_threshold_d54',
    bundleWeightDigest: 'rules_threshold_d54',
    isNeuralTrained: false,
  },
  attention_memory_trained: {
    modelId: 'attention_memory_trained',
    paramCount: VERIFIED_V1_PARAMS,
    weightDigest: VERIFIED_FRIENDLY_DIGEST,
    bundleWeightDigest: D84_ATTENTION_MEMORY_DIGEST,
    isNeuralTrained: true,
  },
  attention_memory_v2: {
    modelId: 'attention_memory_v2',
    paramCount: VERIFIED_V2_PARAMS,
    weightDigest: VERIFIED_V2_DIGEST,
    bundleWeightDigest: D97_ATTENTION_V2_BUNDLE.weightDigest,
    isNeuralTrained: true,
  },
  attention_memory_v3: {
    modelId: 'attention_memory_v3',
    paramCount: VERIFIED_V3_PARAMS,
    weightDigest: VERIFIED_V3_DIGEST,
    bundleWeightDigest: D113_ATTENTION_V3_BUNDLE.weightDigest,
    isNeuralTrained: true,
  },
};

export const D124_NEMESIS_METADATA = D124_DOCTRINE_METADATA.attention_memory_v3;

function decideRulesBaseline(
  obs: ReturnType<typeof sanitizeLawfulObservation>,
  memory: D84CommanderMemory,
): D84Action {
  const b = summarizeBeliefs(obs, memory);
  const ownTotal = Math.max(1, obs.own.totalAlive);
  const estEnemyTotal = Math.max(1, b.left + b.center + b.right);
  const ratio = ownTotal / estEnemyTotal;

  let action: D84Action;
  if (obs.own.supply < 0.38 || obs.own.morale < 0.42) {
    action = 'screen_and_reserve';
  } else if (ratio > 1.15 && obs.theater !== 'river_crossing') {
    action = 'push_center';
  } else if (obs.theater === 'supply_lines' && obs.own.alive[b.weakestFlank] > 90) {
    action = 'interdict_supply';
  } else if (obs.objectiveDelta < -0.05 && ratio >= 0.92) {
    action = b.weakestFlank === 'left' ? 'flank_left' : 'flank_right';
  } else {
    action = 'hold_center';
  }
  memory.lastAction = action;
  return action;
}

export interface D124DecisionCycleOutcome {
  decisions: number;
  refusals: number;
  fogLeakViolations: number;
  enemyStanceChosen: string | null;
  refusalEvents: D124RefusalEvent[];
}

export class D124CampaignNeuralController {
  readonly seed: number;
  readonly opponentMode: D124OpponentMode;
  readonly friendlyOpsMode: D124FriendlyOpsMode;
  readonly gate: MlpRefusalGateV4;

  private rngState: number;
  private memories: [D84CommanderMemory, D84CommanderMemory];
  private lastReportTick: [number, number] = [0, 0];
  private lastReportedEnemySectorCounts: [
    Record<D84Sector, number>,
    Record<D84Sector, number>,
  ] = [
    { left: 0, center: 0, right: 0 },
    { left: 0, center: 0, right: 0 },
  ];

  constructor(options: {
    seed: number;
    opponentMode: D124OpponentMode;
    friendlyOpsMode: D124FriendlyOpsMode;
  }) {
    assertD124Seed(options.seed);
    if (VERIFIED_V1_PARAMS !== D124_V1_EXPECTED_PARAMS || D84_ATTENTION_MEMORY_DIGEST !== D124_V1_EXPECTED_DIGEST) {
      throw new Error(`D124 v1 bundle mismatch: params=${VERIFIED_V1_PARAMS}, digest=${D84_ATTENTION_MEMORY_DIGEST}`);
    }
    if (VERIFIED_V2_PARAMS !== D124_V2_EXPECTED_PARAMS || D97_ATTENTION_V2_BUNDLE.weightDigest !== D124_V2_EXPECTED_DIGEST) {
      throw new Error(`D124 v2 bundle mismatch: params=${VERIFIED_V2_PARAMS}, digest=${D97_ATTENTION_V2_BUNDLE.weightDigest}`);
    }
    if (VERIFIED_V3_PARAMS !== D124_V3_NEMESIS_EXPECTED_PARAMS || D113_ATTENTION_V3_BUNDLE.weightDigest !== D124_V3_NEMESIS_EXPECTED_DIGEST) {
      throw new Error(`D124 v3 bundle mismatch: params=${VERIFIED_V3_PARAMS}, digest=${D113_ATTENTION_V3_BUNDLE.weightDigest}`);
    }
    this.seed = options.seed;
    this.opponentMode = options.opponentMode;
    this.friendlyOpsMode = options.friendlyOpsMode;
    this.rngState = (options.seed ^ 0x9e3779b9) >>> 0;
    this.memories = [createInitialMemory(), createInitialMemory()];
    this.gate = getSharedMlpRefusalGateV4();
  }

  getMetadata(): {
    friendlyWeightDigest: string;
    nemesisWeightDigest: string;
    nemesisParamCount: number;
    refusalGateCheckpointSha256: string;
    refusalGateParamCount: number;
    refusalGateThreshold: number;
  } {
    return {
      friendlyWeightDigest: VERIFIED_FRIENDLY_DIGEST || D84_ATTENTION_MEMORY_DIGEST,
      nemesisWeightDigest: D124_DOCTRINE_METADATA[this.opponentMode].bundleWeightDigest,
      nemesisParamCount: D124_DOCTRINE_METADATA[this.opponentMode].paramCount,
      refusalGateCheckpointSha256: this.gate.checkpointSha256,
      refusalGateParamCount: D83_MLP_PARAM_COUNT,
      refusalGateThreshold: this.gate.refuseThreshold,
    };
  }

  private nextRand(): number {
    this.rngState = (this.rngState + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.rngState ^ (this.rngState >>> 15), 1 | this.rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private buildLawfulObservationAndGateFeatures(
    sim: BattleSimulation,
    day: D124DaySpec,
    armyId: 0 | 1,
    proposedRisk: number,
  ): {
    rawObs: D84RawObservation;
    gateFeatures: number[];
    aliveRatio: number;
  } {
    const spreadRef = Math.max(25, sim.terrain.halfD * 0.14);
    const ownAlive: Record<D84Sector, number> = { left: 0, center: 0, right: 0 };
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
    const enemyPressure = clamp01(
      engagedTotal / Math.max(1, totalAlive * 0.45) + day.crossingPressureBonus * 0.45,
    );
    const flankEngaged = ownEngaged.left + ownEngaged.right;
    const flankExposure = clamp01(flankEngaged / Math.max(1, engagedTotal + 1));
    const crossingRisk =
      day.terrainPreset === 'river_crossing'
        ? clamp01(0.58 + enemyPressure * 0.25 + day.crossingPressureBonus * 0.35)
        : day.terrainPreset === 'hilltop_fortress'
          ? clamp01(0.46 + (1 - avgStamina) * 0.28 + day.crossingPressureBonus * 0.25)
          : clamp01(0.32 + (1 - avgCohesion) * 0.25 + day.crossingPressureBonus * 0.25);
    const reserveReady = totalAlive > totalInitial * 0.35 && totalRouting < totalAlive * 0.25;
    const reserveAvailable = reserveReady ? clamp01(totalAlive / Math.max(1, totalInitial)) : 0;
    const timeProgress = clamp01(sim.tick / Math.max(1, day.ticks));
    const isRouting = totalRouting > totalAlive * 0.1 ? 1 : 0;
    const isHighPriorityObj = day.terrainPreset === 'hilltop_fortress' ? 1 : 0;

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
      maxTicks: day.ticks,
      theater: mapDayToD84Theater(day),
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

    return { rawObs, gateFeatures, aliveRatio };
  }

  maybeDecideAndApply(sim: BattleSimulation, day: D124DaySpec): D124DecisionCycleOutcome {
    if (sim.tick <= 0 || sim.tick % day.decisionIntervalTicks !== 0) {
      return {
        decisions: 0,
        refusals: 0,
        fogLeakViolations: 0,
        enemyStanceChosen: null,
        refusalEvents: [],
      };
    }

    let decisions = 0;
    let refusals = 0;
    let fogLeakViolations = 0;
    let enemyStanceChosen: string | null = null;
    const refusalEvents: D124RefusalEvent[] = [];
    const maxAnchorX = Math.max(30, sim.terrain.halfW - 25);

    const sides: readonly (0 | 1)[] = [0, 1];
    for (const armyId of sides) {
      const { rawObs, gateFeatures, aliveRatio } = this.buildLawfulObservationAndGateFeatures(
        sim,
        day,
        armyId,
        0.74,
      );
      const lawfulObs = sanitizeLawfulObservation(rawObs);
      fogLeakViolations += countFogLeakViolations(lawfulObs);

      let chosenAction: D84Action;
      let refused = false;
      let gateAction = 'execute';
      let refuseProb = 0;
      let appliedStance: FormationPlacement['stance'];
      let pullbackAppliedMeters = 0;

      if (armyId === 0) {
        const memory = this.memories[0];
        const beliefs = summarizeBeliefs(lawfulObs, memory);
        const { features } = extractAttentionFeatures(lawfulObs, memory, beliefs);
        const { logits } = forwardMlp(D84_ATTENTION_MEMORY_WEIGHTS, features);
        const picked = softmaxPickAction(logits, D84_ATTENTION_MEMORY_WEIGHTS.temperature, () =>
          this.nextRand(),
        );
        memory.lastAction = picked.action;
        chosenAction = picked.action;
        gateFeatures[7] = actionRisk(chosenAction, day);

        if (this.friendlyOpsMode === 'mlp_v4_plus_rescue_logistics') {
          const gd = this.gate.decide(gateFeatures);
          refused = gd.refuse;
          gateAction = gd.action;
          refuseProb = gd.refuseProb;
          appliedStance = mapOrderToStance(chosenAction, refused);
          pullbackAppliedMeters = refused ? day.refusalPullbackMeters : 0;
        } else {
          refused = aliveRatio < 0.22;
          gateAction = refused ? 'depleted_or_routing' : 'execute';
          refuseProb = refused ? 1 : 0;
          appliedStance = refused ? 'hold' : 'charge';
          pullbackAppliedMeters = refused ? 4 : 0;
        }
      } else {
        const memory = this.memories[1];
        if (this.opponentMode === 'rules_baseline') {
          chosenAction = decideRulesBaseline(lawfulObs, memory);
        } else {
          const beliefs = summarizeBeliefs(lawfulObs, memory);
          const { features } = extractAttentionFeatures(lawfulObs, memory, beliefs);
          const enemyWeights =
            this.opponentMode === 'attention_memory_trained'
              ? D84_ATTENTION_MEMORY_WEIGHTS
              : this.opponentMode === 'attention_memory_v2'
                ? D97_ATTENTION_V2_BUNDLE.weights
                : D113_ATTENTION_V3_BUNDLE.weights;
          const { logits } = forwardMlp(enemyWeights, features);
          const picked = softmaxPickAction(logits, enemyWeights.temperature, () =>
            this.nextRand(),
          );
          memory.lastAction = picked.action;
          chosenAction = picked.action;
        }
        appliedStance = mapOrderToStance(chosenAction, false);
        enemyStanceChosen = appliedStance;
      }

      const retreatDir = armyId === 0 ? -1 : 1;
      for (let i = 0; i < sim.formations.length; i++) {
        const f = sim.formations[i];
        if (f.armyId !== armyId) continue;
        if (f.aliveCount <= 0 || f.routingCount === f.aliveCount) continue;
        f.stance = appliedStance;
        if (refused) {
          const nextAnchor = f.anchorX + retreatDir * pullbackAppliedMeters;
          f.anchorX = Math.max(-maxAnchorX, Math.min(maxAnchorX, nextAnchor));
        }
      }

      decisions++;
      if (refused) {
        refusals++;
        refusalEvents.push({
          dayNumber: day.dayNumber,
          tick: sim.tick,
          armyId,
          neuralAction: chosenAction,
          gateAction,
          refuseProb,
          appliedStance,
          pullbackAppliedMeters,
        });
      }
    }

    return { decisions, refusals, fogLeakViolations, enemyStanceChosen, refusalEvents };
  }
}
