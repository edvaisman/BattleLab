import type { FormationPlacement } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../../BattleSimulation.js';
import { D113_ATTENTION_V3_BUNDLE } from '../d113_attention_memory_v3/attentionV3Weights.js';
import {
  createInitialMemory,
  extractAttentionFeatures,
  summarizeBeliefs,
} from '../d113_attention_memory_v3/features.js';
import {
  countFogLeakViolations,
  sanitizeLawfulObservation,
} from '../d112_stochastic_division_stress/vendor/d84/lawfulObserver.js';
import {
  countWeights,
  digestWeights,
  forwardMlp,
  softmaxPickAction,
} from '../d113_attention_memory_v3/models.js';
import type {
  D84Action,
  D84CommanderMemory,
  D84Sector,
  D84TheaterId,
} from '../d113_attention_memory_v3/types.js';
import type { D84RawObservation } from '../d112_stochastic_division_stress/vendor/d84/types.js';
import { getSharedMlpRefusalGateV4 } from '../d112_stochastic_division_stress/neuralController.js';
import { D83_MLP_PARAM_COUNT, type MlpRefusalGateV4 } from '../d112_stochastic_division_stress/vendor/d83MlpRefusalGateV4.js';
import type {
  D112DaySpec,
  D112FriendlyOpsMode,
  D112OpponentMode,
  D112RefusalEvent,
} from '../d112_stochastic_division_stress/types.js';
import {
  D120_ASTRA_FORBIDDEN_MAX,
  D120_ASTRA_FORBIDDEN_MIN,
  D120_EXPECTED_ATTENTION_V3_DIGEST,
  D120_SEALED_MIN,
  D120_SEED_MAX,
  D120_SEED_MIN,
  type D120ControllerSnapshot,
  type D120SeedSplit,
} from './types.js';

export function assertD120Seed(seed: number): D120SeedSplit {
  if (
    !Number.isInteger(seed) ||
    (seed >= D120_ASTRA_FORBIDDEN_MIN && seed <= D120_ASTRA_FORBIDDEN_MAX)
  ) {
    throw new RangeError(`D120 seed ${seed} is invalid or in forbidden Astra range [67M, 69.99M]`);
  }
  if (seed < D120_SEED_MIN || seed > D120_SEED_MAX) {
    throw new RangeError(
      `D120 seed ${seed} outside allowed partition [${D120_SEED_MIN}, ${D120_SEED_MAX}]`,
    );
  }
  return seed >= D120_SEALED_MIN ? 'sealed' : 'dev';
}

const ATTENTION_V3_WEIGHTS = D113_ATTENTION_V3_BUNDLE.weights;
const VERIFIED_V3_DIGEST = digestWeights(ATTENTION_V3_WEIGHTS);
const VERIFIED_V3_PARAMS = countWeights(ATTENTION_V3_WEIGHTS);

if (VERIFIED_V3_DIGEST !== D120_EXPECTED_ATTENTION_V3_DIGEST) {
  throw new Error(
    `D120 attention_memory_v3 digest mismatch: got ${VERIFIED_V3_DIGEST}, expected ${D120_EXPECTED_ATTENTION_V3_DIGEST}`,
  );
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function mapDayToTheater(day: D112DaySpec): D84TheaterId {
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

function actionRisk(action: D84Action, day: D112DaySpec): number {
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

export interface D120DecisionCycleOutcome {
  decisions: number;
  refusals: number;
  fogLeakViolations: number;
  refusalEvents: D112RefusalEvent[];
}

/**
 * Full-stack D120 neural controller combining frozen D113 attention_memory_v3
 * (digest 92ebc3f5edb62f6b) with the D83 MLP v4 refusal gate and full
 * deterministic checkpoint export/import support for 10,000-soldier division scale.
 */
export class D120CampaignNeuralController {
  readonly seed: number;
  readonly opponentMode: D112OpponentMode;
  readonly friendlyOpsMode: D112FriendlyOpsMode;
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
    opponentMode: D112OpponentMode;
    friendlyOpsMode: D112FriendlyOpsMode;
  }) {
    assertD120Seed(options.seed);
    this.seed = options.seed;
    this.opponentMode = options.opponentMode;
    this.friendlyOpsMode = options.friendlyOpsMode;
    this.rngState = (options.seed ^ 0x9e3779b9) >>> 0;
    this.memories = [createInitialMemory(), createInitialMemory()];
    this.gate = getSharedMlpRefusalGateV4();
  }

  getMetadata(): {
    commanderWeightDigest: string;
    commanderParamCount: number;
    refusalGateCheckpointSha256: string;
    refusalGateParamCount: number;
    refusalGateThreshold: number;
  } {
    return {
      commanderWeightDigest: VERIFIED_V3_DIGEST,
      commanderParamCount: VERIFIED_V3_PARAMS,
      refusalGateCheckpointSha256: this.gate.checkpointSha256,
      refusalGateParamCount: D83_MLP_PARAM_COUNT,
      refusalGateThreshold: this.gate.refuseThreshold,
    };
  }

  exportState(): D120ControllerSnapshot {
    return structuredClone({
      rngState: this.rngState,
      memories: this.memories,
      lastReportTick: this.lastReportTick,
      lastReportedEnemySectorCounts: this.lastReportedEnemySectorCounts,
    });
  }

  importState(snapshot: D120ControllerSnapshot): void {
    const cloned = structuredClone(snapshot);
    this.rngState = cloned.rngState >>> 0;
    this.memories = cloned.memories;
    this.lastReportTick = cloned.lastReportTick;
    this.lastReportedEnemySectorCounts = cloned.lastReportedEnemySectorCounts;
  }

  private nextRand(): number {
    this.rngState = (this.rngState + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.rngState ^ (this.rngState >>> 15), 1 | this.rngState);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }

  private buildLawfulObservationAndGateFeatures(
    sim: BattleSimulation,
    day: D112DaySpec,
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
        const conf = clamp01(
          0.65 + 0.3 * clamp01(ownEngaged[sector] / Math.max(1, ownAlive[sector])),
        );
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
    const objectiveDelta =
      estEnemyTotal > 0 ? clamp01(totalAlive / Math.max(1, estEnemyTotal)) - 0.5 : 0;

    const rawObs: D84RawObservation = {
      tick: sim.tick,
      maxTicks: day.ticks,
      theater: mapDayToTheater(day),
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

  maybeDecideAndApply(sim: BattleSimulation, day: D112DaySpec): D120DecisionCycleOutcome {
    if (sim.tick <= 0 || sim.tick % day.decisionIntervalTicks !== 0) {
      return { decisions: 0, refusals: 0, fogLeakViolations: 0, refusalEvents: [] };
    }

    let decisions = 0;
    let refusals = 0;
    let fogLeakViolations = 0;
    const refusalEvents: D112RefusalEvent[] = [];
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
        const { logits } = forwardMlp(ATTENTION_V3_WEIGHTS, features);
        const picked = softmaxPickAction(logits, ATTENTION_V3_WEIGHTS.temperature, () =>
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
      } else if (this.opponentMode === 'neural_nemesis') {
        const memory = this.memories[1];
        const beliefs = summarizeBeliefs(lawfulObs, memory);
        const { features } = extractAttentionFeatures(lawfulObs, memory, beliefs);
        const { logits } = forwardMlp(ATTENTION_V3_WEIGHTS, features);
        const picked = softmaxPickAction(logits, ATTENTION_V3_WEIGHTS.temperature, () =>
          this.nextRand(),
        );
        memory.lastAction = picked.action;
        chosenAction = picked.action;
        appliedStance =
          picked.action === 'hold_center' || picked.action === 'screen_and_reserve'
            ? 'advance'
            : mapOrderToStance(picked.action, false);
      } else {
        chosenAction = 'push_center';
        appliedStance = sim.tick % 30 === 0 ? 'charge' : 'advance';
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

    return { decisions, refusals, fogLeakViolations, refusalEvents };
  }
}
