import {
  UNIT_CATALOG,
  compactTown,
  compactTownAssault,
  contestedRidge,
  riverValley,
  riverValleyAssault,
  validateScenario,
  woodedRidgeHidden,
  woodedRidgeHiddenAmbush,
  type FormationPlacement,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../../BattleSimulation.js';
import { FIXED_DT, LifecycleState, unpackFormationIdx, unpackLifecycle } from '../../../types.js';
import { enableV4Movement, setCrossingDamaged } from '../../movement/index.js';
import { buildObjectivePlan } from './planner.js';
import type {
  BattleOutcomeRecord,
  BridgeState,
  NamedGroupState,
  OptionEligibility,
  OperationOptionSpec,
  OperationRunOptions,
  OperationState,
  ScoutReport,
  SideObjectivePlan,
} from './types.js';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function buildBaseScenario(option: OperationOptionSpec, seed: number): ScenarioV1 {
  let sc: ScenarioV1;
  switch (option.theater) {
    case 'v4_wooded_ridge_hidden':
      sc = option.variant === 'assault' ? woodedRidgeHiddenAmbush(seed) : woodedRidgeHidden(seed);
      break;
    case 'v4_river_valley':
      sc = option.variant === 'assault' ? riverValleyAssault(seed) : riverValley(seed);
      break;
    case 'v4_compact_town':
      sc = option.variant === 'assault' ? compactTownAssault(seed) : compactTown(seed);
      break;
    case 'v3_contested_ridge':
    default:
      sc = contestedRidge(seed);
      break;
  }
  return structuredClone(sc);
}

/**
 * Initialize named friendly groups from the canonical starting roster of Stage 1.
 */
export function initNamedGroupsFromScenario(seed: number): NamedGroupState[] {
  const sc = woodedRidgeHidden(seed);
  return sc.formations
    .filter((f) => f.armyId === 0)
    .map((f) => {
      const def = UNIT_CATALOG[f.unitType];
      const ammoInitial = f.count * def.ammo;
      const roleHint: NamedGroupState['roleHint'] =
        f.duty === 'wing' || f.unitType === 'cavalry'
          ? 'wing'
          : f.unitType === 'archers' || f.unitType === 'han_archers'
            ? 'ranged'
            : f.duty === 'reserve'
              ? 'reserve'
              : 'line';
      return {
        groupId: f.id,
        name: f.name,
        armyId: 0,
        unitType: f.unitType,
        roleHint,
        initialCount: f.count,
        aliveCount: f.count,
        losses: 0,
        ammoInitial,
        ammoRemaining: ammoInitial,
        ammoSpent: 0,
        fatigue: 0.08,
        morale: 10,
        destroyed: false,
      };
    });
}

function applyPlansAndCarryoverToScenario(
  scenario: ScenarioV1,
  state: OperationState,
  option: OperationOptionSpec,
  friendlyPlan: SideObjectivePlan,
  enemyPlan: SideObjectivePlan,
  runOpts?: OperationRunOptions,
): ScenarioV1 {
  const groupMap = new Map(state.groups.map((g) => [g.groupId, g]));
  const fPlanMap = new Map(friendlyPlan.assignments.map((a) => [a.groupId, a]));
  const ePlanMap = new Map(enemyPlan.assignments.map((a) => [a.groupId, a]));
  const enemyMult = runOpts?.enemyCountMultiplier ?? 1.0;

  const updatedFormations: FormationPlacement[] = [];

  for (const f of scenario.formations) {
    if (f.armyId === 0) {
      const carried = groupMap.get(f.id);
      const alive = carried ? carried.aliveCount : f.count;
      if (alive <= 0) {
        // Destroyed named group does not spawn in subsequent battles.
        continue;
      }
      const plan = fPlanMap.get(f.id);
      updatedFormations.push({
        ...f,
        count: alive,
        x: plan ? plan.startX : f.x,
        z: plan ? plan.startZ : f.z,
        stance: plan ? plan.stance : f.stance,
      });
    } else {
      const plan = ePlanMap.get(f.id);
      const scaledCount = Math.max(1, Math.round(f.count * enemyMult));
      updatedFormations.push({
        ...f,
        count: scaledCount,
        x: plan ? plan.startX : f.x,
        z: plan ? plan.startZ : f.z,
        stance:
          runOpts?.enemyAssaultPressure && f.unitType !== 'archers' && f.unitType !== 'han_archers'
            ? 'charge'
            : plan
              ? plan.stance
              : f.stance,
      });
    }
  }

  // Align mission objective coordinates to the stage's primary objective.
  const primary = [...option.objectives].sort((a, b) => b.friendlyValue - a.friendlyValue)[0];
  const nextScenario: ScenarioV1 = {
    ...scenario,
    id: `op_${option.id}_${scenario.seed}`,
    name: option.label,
    formations: updatedFormations,
    mission: scenario.mission
      ? {
          ...scenario.mission,
          x: primary.x,
          z: primary.z,
          radius: primary.radius,
        }
      : undefined,
  };

  const validated = validateScenario(nextScenario);
  if (!validated.ok) {
    throw new Error(`Invalid operation scenario for ${option.id}: ${validated.errors.join('; ')}`);
  }
  return validated.value!;
}

function applyCarryoverToLiveSim(
  sim: BattleSimulation,
  state: OperationState,
  option: OperationOptionSpec,
): void {
  const groupMap = new Map(state.groups.map((g) => [g.groupId, g]));

  // Map carryover ammo, stamina (1 - fatigue), and morale into BattleSimulation startup arrays.
  for (let i = 0; i < sim.agentCount; i++) {
    const fIdx = unpackFormationIdx(sim.identityPacked[i]);
    const form = sim.formations[fIdx];
    if (!form || form.armyId !== 0) continue;

    const carried = groupMap.get(form.id);
    if (!carried) continue;

    const def = UNIT_CATALOG[form.unitType];
    if (def.ammo > 0 && carried.ammoInitial > 0) {
      const recovered = Math.round(carried.ammoInitial * option.resupplyRatio);
      const effectivePool = Math.min(carried.ammoInitial, carried.ammoRemaining + recovered);
      const perSoldier = carried.aliveCount > 0 ? Math.floor(effectivePool / carried.aliveCount) : 0;
      sim.ammo[i] = clamp(perSoldier, 0, def.ammo);
    }

    const restedFatigue = clamp(carried.fatigue - option.restRecovery, 0, 0.9);
    const stamina = clamp(1 - restedFatigue, 0.15, 1.0);
    sim.stamina[i] = stamina;
  }

  for (const form of sim.formations) {
    if (form.armyId !== 0) continue;
    const carried = groupMap.get(form.id);
    if (!carried) continue;
    const restedFatigue = clamp(carried.fatigue - option.restRecovery, 0, 0.9);
    form.avgStamina = clamp(1 - restedFatigue, 0.15, 1.0);
    form.morale = clamp(carried.morale, -10, 22);
  }
}

function extractPostBattleGroups(
  sim: BattleSimulation,
  previousGroups: NamedGroupState[],
): {
  groups: NamedGroupState[];
  friendlyStartAlive: number;
  friendlyEndAlive: number;
  friendlyLosses: number;
  enemyStartAlive: number;
  enemyEndAlive: number;
  enemyLosses: number;
  friendlyAmmoSpent: number;
  friendlyAmmoRemaining: number;
  friendlyAvgFatigueAfter: number;
} {
  const prevMap = new Map(previousGroups.map((g) => [g.groupId, g]));
  const aliveByForm = new Map<string, number>();
  const ammoByForm = new Map<string, number>();
  const staminaSumByForm = new Map<string, number>();

  let enemyStartAlive = 0;
  let enemyEndAlive = 0;

  for (const f of sim.formations) {
    if (f.armyId === 1) {
      enemyStartAlive += f.initialCount;
      enemyEndAlive += f.aliveCount;
    } else {
      aliveByForm.set(f.id, 0);
      ammoByForm.set(f.id, 0);
      staminaSumByForm.set(f.id, 0);
    }
  }

  for (let i = 0; i < sim.agentCount; i++) {
    const lc = unpackLifecycle(sim.identityPacked[i]);
    if (lc === LifecycleState.DEAD || lc === LifecycleState.DYING) continue;
    const fIdx = unpackFormationIdx(sim.identityPacked[i]);
    const form = sim.formations[fIdx];
    if (!form || form.armyId !== 0) continue;
    aliveByForm.set(form.id, (aliveByForm.get(form.id) ?? 0) + 1);
    ammoByForm.set(form.id, (ammoByForm.get(form.id) ?? 0) + sim.ammo[i]);
    staminaSumByForm.set(form.id, (staminaSumByForm.get(form.id) ?? 0) + sim.stamina[i]);
  }

  let friendlyStartAlive = 0;
  let friendlyEndAlive = 0;
  let friendlyAmmoSpent = 0;
  let friendlyAmmoRemaining = 0;
  let fatigueWeightedSum = 0;

  const updatedGroups: NamedGroupState[] = previousGroups.map((prev) => {
    const f = sim.formations.find((x) => x.id === prev.groupId);
    friendlyStartAlive += prev.aliveCount;

    if (!f) {
      // Previously destroyed group remains destroyed.
      return { ...prev, destroyed: true, aliveCount: 0 };
    }

    const endAlive = aliveByForm.get(prev.groupId) ?? 0;
    const battleLosses = Math.max(0, prev.aliveCount - endAlive);
    const ammoNow = ammoByForm.get(prev.groupId) ?? 0;
    const ammoSpentDelta = Math.max(0, prev.ammoRemaining - ammoNow);
    const avgStamina = endAlive > 0 ? (staminaSumByForm.get(prev.groupId) ?? 0) / endAlive : 0;
    const fatigueAfter = endAlive > 0 ? clamp(1 - avgStamina, 0, 1) : 1;

    friendlyEndAlive += endAlive;
    friendlyAmmoSpent += ammoSpentDelta;
    friendlyAmmoRemaining += ammoNow;
    fatigueWeightedSum += fatigueAfter * Math.max(1, endAlive);

    const base = prevMap.get(prev.groupId)!;
    return {
      ...base,
      aliveCount: endAlive,
      losses: base.losses + battleLosses,
      ammoRemaining: ammoNow,
      ammoSpent: base.ammoSpent + ammoSpentDelta,
      fatigue: Number(fatigueAfter.toFixed(4)),
      morale: Number(f.morale.toFixed(2)),
      destroyed: endAlive === 0,
    };
  });

  const denom = Math.max(1, friendlyEndAlive);
  const friendlyAvgFatigueAfter = Number((fatigueWeightedSum / denom).toFixed(4));

  return {
    groups: updatedGroups,
    friendlyStartAlive,
    friendlyEndAlive,
    friendlyLosses: Math.max(0, friendlyStartAlive - friendlyEndAlive),
    enemyStartAlive,
    enemyEndAlive,
    enemyLosses: Math.max(0, enemyStartAlive - enemyEndAlive),
    friendlyAmmoSpent,
    friendlyAmmoRemaining,
    friendlyAvgFatigueAfter,
  };
}

function buildScoutReport(
  option: OperationOptionSpec,
  sim: BattleSimulation,
  costlyWin: boolean,
): ScoutReport | null {
  if (!option.grantsScoutRoute && option.stageId !== 'stage-1-scout-dusk') {
    return null;
  }
  const primary = option.objectives[0];
  const crossings = sim.terrain.crossings.map((c) => c.id);
  const ambushRisk: ScoutReport['ambushRisk'] =
    option.theater === 'v4_wooded_ridge_hidden'
      ? costlyWin
        ? 'high'
        : 'moderate'
      : 'low';
  const visibilityConfidence = costlyWin ? 0.58 : 0.88;
  return {
    id: `scout_${option.id}_${sim.scenario.seed}`,
    stageId: option.stageId,
    optionId: option.id,
    tick: sim.tick,
    routeId: option.grantsScoutRoute ?? option.routeTag,
    summary: costlyWin
      ? `Partial recon on ${option.label}; heavy contact degraded visibility and left bridge approach exposed.`
      : `Clear recon on ${option.label}; crossings mapped and enemy flank posture estimated.`,
    confirmedCrossingIds: crossings,
    ambushRisk,
    visibilityConfidence,
    enemyObjectiveEstimate: { x: primary.x, z: primary.z, label: primary.label },
  };
}

/**
 * Execute one real BattleSimulation stage for the Living Operation.
 * Never reverses or overrides BattleSimulation's winnerArmyId!
 */
export function executeOperationBattle(
  state: OperationState,
  option: OperationOptionSpec,
  stageSeed: number,
  computeViableAfter: (nextState: OperationState) => OptionEligibility[],
  runOpts?: OperationRunOptions,
): { record: BattleOutcomeRecord; nextGroups: NamedGroupState[]; nextBridge: BridgeState; nextReliefEta: number; scoutReport: ScoutReport | null } {
  const rawScenario = buildBaseScenario(option, stageSeed);
  const friendlyPlan = buildObjectivePlan(option, state, 0, rawScenario);
  const enemyPlan = buildObjectivePlan(option, state, 1, rawScenario);
  const finalScenario = applyPlansAndCarryoverToScenario(
    rawScenario,
    state,
    option,
    friendlyPlan,
    enemyPlan,
    runOpts,
  );

  const sim = BattleSimulation.forV4(finalScenario, false);
  applyCarryoverToLiveSim(sim, state, option);

  // Enable V4 movement physics on river-valley crossings and propagate bridge state!
  if (sim.terrain.hasRiver && sim.terrain.crossings.length > 0) {
    const v4State = enableV4Movement(sim);
    if (state.bridgeState === 'damaged' || state.bridgeState === 'destroyed') {
      const bridge = sim.terrain.crossings.find((c) => c.isBridge);
      if (bridge) {
        setCrossingDamaged(v4State, bridge.id, true);
      }
    }
  }

  const maxTicks =
    runOpts?.maxTicksPerStage ?? (finalScenario.mission ? finalScenario.mission.seconds * 20 : 3600);

  const friendlyAvgFatigueBefore =
    state.groups.filter((g) => !g.destroyed).reduce((acc, g) => acc + g.fatigue, 0) /
    Math.max(1, state.groups.filter((g) => !g.destroyed).length);

  while (sim.tick < maxTicks && sim.winnerArmyId < 0) {
    sim.step(undefined, false);
  }

  const engineWinner = sim.winnerArmyId as -1 | 0 | 1 | 2;
  const engineReason = sim.mission?.current.score.reason ?? (engineWinner < 0 ? 'deadline' : 'unknown');
  const simDigest = sim.getStateDigest();

  const post = extractPostBattleGroups(sim, state.groups);
  const lossRatio =
    post.friendlyStartAlive > 0 ? post.friendlyLosses / post.friendlyStartAlive : 1;
  const ammoInitialTotal = post.groups.reduce((s, g) => s + g.ammoInitial, 0);
  const ammoRemainingRatio = ammoInitialTotal > 0 ? post.friendlyAmmoRemaining / ammoInitialTotal : 1;

  // A "costly win" occurs when friendly losses >= 28%, fatigue >= 0.65, or ammo remaining < 45%.
  const costlyWin =
    engineWinner !== 1 &&
    (lossRatio >= 0.28 || post.friendlyAvgFatigueAfter >= 0.65 || ammoRemainingRatio < 0.45);

  const nextBridge: BridgeState = costlyWin
    ? option.bridgeImpactOnCostlyWin ?? (state.bridgeState === 'unknown' ? 'damaged' : state.bridgeState)
    : option.bridgeImpactOnCleanWin ?? (state.bridgeState === 'unknown' ? 'intact' : state.bridgeState);

  const durationSeconds = Number((sim.tick * FIXED_DT).toFixed(2));
  const durationMinutes = Math.ceil(durationSeconds / 60);
  const nextReliefEta = Math.max(0, state.reliefEtaMinutes + option.travelMinutes + durationMinutes);

  const scoutReport = buildScoutReport(option, sim, costlyWin);
  const discoveredRoutes = scoutReport
    ? Array.from(new Set([...state.discoveredRoutes, scoutReport.routeId]))
    : state.discoveredRoutes;

  const previewState: OperationState = {
    ...state,
    currentStageId: option.nextStageId,
    groups: post.groups,
    totalFriendlyLosses: state.totalFriendlyLosses + post.friendlyLosses,
    totalEnemyLosses: state.totalEnemyLosses + post.enemyLosses,
    bridgeState: nextBridge,
    reliefEtaMinutes: nextReliefEta,
    scoutsReports: scoutReport ? [...state.scoutsReports, scoutReport] : state.scoutsReports,
    discoveredRoutes,
  };

  const viableOptionsAfter = option.nextStageId ? computeViableAfter(previewState) : [];

  const record: BattleOutcomeRecord = {
    stageId: option.stageId,
    optionId: option.id,
    optionLabel: option.label,
    scenarioId: finalScenario.id,
    seed: stageSeed,
    ticksExecuted: sim.tick,
    durationSeconds,
    winnerArmyId: engineWinner,
    engineReason,
    costlyWin,
    simDigest,
    friendlyStartAlive: post.friendlyStartAlive,
    friendlyEndAlive: post.friendlyEndAlive,
    friendlyLosses: post.friendlyLosses,
    enemyStartAlive: post.enemyStartAlive,
    enemyEndAlive: post.enemyEndAlive,
    enemyLosses: post.enemyLosses,
    friendlyAmmoSpent: post.friendlyAmmoSpent,
    friendlyAmmoRemaining: post.friendlyAmmoRemaining,
    friendlyAvgFatigueBefore: Number(friendlyAvgFatigueBefore.toFixed(4)),
    friendlyAvgFatigueAfter: post.friendlyAvgFatigueAfter,
    bridgeStateBefore: state.bridgeState,
    bridgeStateAfter: nextBridge,
    reliefEtaBefore: state.reliefEtaMinutes,
    reliefEtaAfter: nextReliefEta,
    friendlyPlan,
    enemyPlan,
    newScoutReport: scoutReport,
    viableOptionsAfter,
  };

  return {
    record,
    nextGroups: post.groups,
    nextBridge,
    nextReliefEta,
    scoutReport,
  };
}
