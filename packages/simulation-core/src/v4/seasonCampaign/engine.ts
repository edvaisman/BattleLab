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
import { BattleSimulation } from '../../BattleSimulation.js';
import { FIXED_DT, LifecycleState, unpackFormationIdx, unpackLifecycle } from '../../types.js';
import { enableV4Movement, setCrossingDamaged } from '../movement/index.js';
import {
  EXHAUSTION_FATIGUE_THRESHOLD,
  getBestSupplyThroughput,
  getTotalCommittedTroops,
} from './carryover.js';
import { getSectorSpec } from './theater.js';
import type {
  EnemySighting,
  EngagementHistoryRecord,
  EngagementSpec,
  OfficerState,
  SeasonCampaignState,
  SeasonRunOptions,
  SeasonUnitState,
  TerritoryControl,
} from './types.js';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function buildTheaterScenario(spec: EngagementSpec, seed: number): ScenarioV1 {
  let sc: ScenarioV1;
  switch (spec.theaterTemplate) {
    case 'v4_wooded_ridge_hidden':
      sc = spec.variant === 'assault' ? woodedRidgeHiddenAmbush(seed) : woodedRidgeHidden(seed);
      break;
    case 'v4_river_valley':
      sc = spec.variant === 'assault' ? riverValleyAssault(seed) : riverValley(seed);
      break;
    case 'v4_compact_town':
      sc = spec.variant === 'assault' ? compactTownAssault(seed) : compactTown(seed);
      break;
    case 'v3_contested_ridge':
    default:
      sc = contestedRidge(seed);
      break;
  }
  return structuredClone(sc);
}

/**
 * Initialize named friendly formations for Day 1 from the theater base roster.
 */
export function initSeasonUnits(seed: number): SeasonUnitState[] {
  const sc = woodedRidgeHidden(seed);
  return sc.formations
    .filter((f) => f.armyId === 0)
    .map((f) => {
      const def = UNIT_CATALOG[f.unitType];
      const ammoInitial = f.count * def.ammo;
      const roleHint: SeasonUnitState['roleHint'] =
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
        fatigue: 0.06,
        exhausted: false,
        restCooldownDays: 0,
        morale: 10,
        destroyed: false,
      };
    });
}

function applyCarryoverToScenario(
  scenario: ScenarioV1,
  state: SeasonCampaignState,
  spec: EngagementSpec,
  runOpts?: SeasonRunOptions,
): ScenarioV1 {
  const unitMap = new Map(state.units.map((u) => [u.groupId, u]));
  const committedTotal = getTotalCommittedTroops(state.commitments, state.day);
  let committedRemaining = committedTotal;
  const enemyMult = runOpts?.enemyCountMultiplier ?? 1.0;

  // Sighting intel reduces enemy ambush advantage slightly when sector/route is scouted.
  const hasIntel = state.sightings.some(
    (s) => s.expiresOnDay >= state.day && (s.sectorId === spec.sectorId || s.revealedRouteTag !== null),
  );

  const formations: FormationPlacement[] = [];
  for (const f of scenario.formations) {
    if (f.armyId === 0) {
      const carried = unitMap.get(f.id);
      let alive = carried ? carried.aliveCount : f.count;
      // Reserve commitments withhold troops stationed at earlier held sectors.
      if (committedRemaining > 0 && alive > 12) {
        const deduct = Math.min(committedRemaining, Math.floor(alive * 0.2));
        alive -= deduct;
        committedRemaining -= deduct;
      }
      if (alive <= 0) continue;
      formations.push({
        ...f,
        count: alive,
      });
    } else {
      const scaledEnemy = Math.max(
        1,
        Math.round(f.count * enemyMult * (hasIntel ? 0.96 : 1.0)),
      );
      formations.push({
        ...f,
        count: scaledEnemy,
        stance:
          runOpts?.enemyAssaultPressure && f.unitType !== 'archers' && f.unitType !== 'han_archers'
            ? 'charge'
            : f.stance,
      });
    }
  }

  // Fallback: ensure army 0 still has at least one formation if all were committed or missing by id
  if (!formations.some((f) => f.armyId === 0)) {
    const aliveFallback = state.units.find((u) => !u.destroyed && u.aliveCount > 0);
    const baseFriendly = scenario.formations.find((f) => f.armyId === 0);
    if (aliveFallback && baseFriendly) {
      formations.push({
        ...baseFriendly,
        id: aliveFallback.groupId,
        name: aliveFallback.name,
        unitType: aliveFallback.unitType,
        count: Math.max(1, aliveFallback.aliveCount),
      });
    }
  }

  const nextScenario: ScenarioV1 = {
    ...scenario,
    id: `season_${spec.id}_${scenario.seed}`,
    name: spec.label,
    formations,
  };

  const validated = validateScenario(nextScenario);
  if (!validated.ok) {
    throw new Error(`Invalid season scenario for ${spec.id}: ${validated.errors.join('; ')}`);
  }
  return validated.value!;
}

function applyCarryoverToLiveSim(
  sim: BattleSimulation,
  state: SeasonCampaignState,
  spec: EngagementSpec,
  leadOfficer: OfficerState | null,
): { supplyUsed: number } {
  const unitMap = new Map(state.units.map((u) => [u.groupId, u]));
  const sector = getSectorSpec(spec.sectorId);
  const throughput = getBestSupplyThroughput(state.supplyRoutes);
  const friendlyControlled = state.territory[spec.sectorId] === 'friendly';
  const sectorBonus = friendlyControlled ? sector.defenseBonus * 8 : 0;
  const officerBonus = leadOfficer ? leadOfficer.moraleBonus : -2.5;
  const sightBonus = state.sightings.some((s) => s.expiresOnDay >= state.day) ? 0.6 : 0;

  let supplyBudget = Math.max(0, Math.min(state.suppliesRemaining, Math.round(state.suppliesRemaining * 0.25)));
  const supplyFactor = clamp(throughput, 0.15, 1.0);
  let supplyUsed = 0;

  for (let i = 0; i < sim.agentCount; i++) {
    const fIdx = unpackFormationIdx(sim.identityPacked[i]);
    const form = sim.formations[fIdx];
    if (!form || form.armyId !== 0) continue;
    const carried = unitMap.get(form.id);
    if (!carried) continue;

    const def = UNIT_CATALOG[form.unitType];
    if (def.ammo > 0 && carried.ammoInitial > 0) {
      const recoveredRaw = Math.round(carried.ammoInitial * spec.baseResupplyRatio * supplyFactor);
      const recovered = Math.min(recoveredRaw, Math.max(0, supplyBudget));
      const pool = Math.min(carried.ammoInitial, carried.ammoRemaining + recovered);
      const perSoldier = carried.aliveCount > 0 ? Math.floor(pool / carried.aliveCount) : 0;
      sim.ammo[i] = clamp(perSoldier, 0, def.ammo);
      if (recovered > 0) {
        supplyBudget -= Math.min(supplyBudget, Math.max(1, Math.round(recovered / Math.max(1, carried.aliveCount))));
        supplyUsed += Math.min(state.suppliesRemaining - supplyUsed, 1);
      }
    }

    const restedFatigue = clamp(carried.fatigue - spec.restRecovery, 0, 0.92);
    const exhaustedCap = carried.exhausted ? 0.62 : 1.0;
    const stamina = clamp(1 - restedFatigue, 0.15, exhaustedCap);
    sim.stamina[i] = stamina;
  }

  for (const form of sim.formations) {
    if (form.armyId !== 0) continue;
    const carried = unitMap.get(form.id);
    if (!carried) continue;
    const restedFatigue = clamp(carried.fatigue - spec.restRecovery, 0, 0.92);
    const exhaustedCap = carried.exhausted ? 0.62 : 1.0;
    form.avgStamina = clamp(1 - restedFatigue, 0.15, exhaustedCap);
    form.morale = clamp(carried.morale + officerBonus + sectorBonus + sightBonus, -10, 22);
  }

  return { supplyUsed: Math.min(state.suppliesRemaining, supplyUsed) };
}

export interface ExecuteEngagementResult {
  record: EngagementHistoryRecord;
  nextUnits: SeasonUnitState[];
  nextTerritory: TerritoryControl;
  nextBridgeState: 'intact' | 'damaged' | 'destroyed';
  nextSuppliesRemaining: number;
  newSighting: EnemySighting | null;
}

export function executeSeasonEngagement(
  state: SeasonCampaignState,
  spec: EngagementSpec,
  seed: number,
  leadOfficer: OfficerState | null,
  runOpts?: SeasonRunOptions,
): ExecuteEngagementResult {
  const baseScenario = buildTheaterScenario(spec, seed);
  const scenario = applyCarryoverToScenario(baseScenario, state, spec, runOpts);
  const sim = BattleSimulation.forV4(scenario);

  if (sim.terrain.hasRiver && sim.terrain.crossings.length > 0) {
    const v4State = enableV4Movement(sim);
    if (state.bridgeState !== 'intact') {
      const bridge = sim.terrain.crossings.find((c) => c.isBridge);
      if (bridge) {
        setCrossingDamaged(v4State, bridge.id, true);
      }
    }
  }

  const { supplyUsed } = applyCarryoverToLiveSim(sim, state, spec, leadOfficer);

  const avgFatigueBefore =
    state.units.filter((u) => !u.destroyed).length > 0
      ? state.units
          .filter((u) => !u.destroyed)
          .reduce((s, u) => s + u.fatigue, 0) /
        state.units.filter((u) => !u.destroyed).length
      : 1;

  const maxTicks = runOpts?.maxTicksPerEngagement ?? 180;
  let ticks = 0;
  while (ticks < maxTicks && sim.winnerArmyId < 0) {
    sim.step(FIXED_DT, false);
    ticks += 1;
  }

  const simDigest = sim.getStateDigest();
  const winnerArmyId = sim.winnerArmyId as -1 | 0 | 1 | 2;
  const engineReason = sim.mission?.current.score.reason ?? (winnerArmyId < 0 ? 'deadline' : 'unknown');

  // Extract surviving counts, ammo, stamina from real BattleSimulation arrays.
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

  const prevMap = new Map(state.units.map((u) => [u.groupId, u]));
  let friendlyStartAlive = 0;
  let friendlyEndAlive = 0;
  let ammoRemainingTotal = 0;
  let ammoSpentThisBattle = 0;

  const nextUnits: SeasonUnitState[] = state.units.map((prev) => {
    friendlyStartAlive += prev.aliveCount;
    const inSim = aliveByForm.has(prev.groupId);
    if (!inSim) {
      // Unit not spawned (destroyed earlier or held out). Keep exact carried state.
      friendlyEndAlive += prev.aliveCount;
      ammoRemainingTotal += prev.ammoRemaining;
      return { ...prev };
    }
    const simAlive = aliveByForm.get(prev.groupId) ?? 0;
    const simAmmo = ammoByForm.get(prev.groupId) ?? 0;
    const simStamSum = staminaSumByForm.get(prev.groupId) ?? 0;
    const committedDiff = Math.max(0, prev.aliveCount - (sim.formations.find((f) => f.id === prev.groupId)?.initialCount ?? prev.aliveCount));
    const endAlive = clamp(simAlive + committedDiff, 0, prev.aliveCount);
    const lossesThisBattle = Math.max(0, prev.aliveCount - endAlive);
    const spent = Math.max(0, prev.ammoRemaining - simAmmo);
    const avgStam = simAlive > 0 ? simStamSum / simAlive : 0.2;
    const nextFatigue = clamp(
      1 - avgStam + spec.fatigueDelta * (winnerArmyId === 1 ? 1.25 : 1.0) - spec.restRecovery * 0.5,
      0.04,
      0.98,
    );
    const exhausted = nextFatigue >= EXHAUSTION_FATIGUE_THRESHOLD;
    const destroyed = endAlive <= 0;

    friendlyEndAlive += endAlive;
    ammoRemainingTotal += Math.min(prev.ammoInitial, simAmmo);
    ammoSpentThisBattle += spent;

    const prevMorale = prevMap.get(prev.groupId)?.morale ?? prev.morale;
    const moraleDelta = winnerArmyId === 0 ? 1.2 : winnerArmyId === 1 ? -2.2 : -0.4;

    return {
      ...prev,
      aliveCount: endAlive,
      losses: prev.losses + lossesThisBattle,
      ammoRemaining: Math.min(prev.ammoInitial, simAmmo),
      ammoSpent: prev.ammoSpent + spent,
      fatigue: Number(nextFatigue.toFixed(4)),
      exhausted,
      restCooldownDays: exhausted ? Math.max(1, prev.restCooldownDays) : Math.max(0, prev.restCooldownDays - 1),
      morale: Number(clamp(prevMorale + moraleDelta, -10, 22).toFixed(2)),
      destroyed,
    };
  });

  const friendlyLosses = Math.max(0, friendlyStartAlive - friendlyEndAlive);
  const enemyLosses = Math.max(0, enemyStartAlive - enemyEndAlive);
  const fLossRatio = friendlyStartAlive > 0 ? friendlyLosses / friendlyStartAlive : 1;
  const eLossRatio = enemyStartAlive > 0 ? enemyLosses / enemyStartAlive : 1;

  // Authoritative engine winner whenever resolved; on deadline, adjudicate strictly
  // from real BattleSimulation casualty and force-balance telemetry.
  let effectiveWinnerArmyId: -1 | 0 | 1 | 2 = winnerArmyId;
  if (effectiveWinnerArmyId < 0) {
    if (enemyEndAlive >= Math.max(1, friendlyEndAlive) * 1.9 || fLossRatio - eLossRatio >= 0.04) {
      effectiveWinnerArmyId = 1;
    } else if (friendlyEndAlive >= Math.max(1, enemyEndAlive) * 1.5 || eLossRatio - fLossRatio >= 0.04) {
      effectiveWinnerArmyId = 0;
    }
  }

  const costlyWin =
    effectiveWinnerArmyId === 0 &&
    friendlyStartAlive > 0 &&
    friendlyLosses / friendlyStartAlive >= 0.18;

  const territoryBefore = state.territory[spec.sectorId];
  let nextTerritory: TerritoryControl = territoryBefore;
  if (effectiveWinnerArmyId === 0) nextTerritory = 'friendly';
  else if (effectiveWinnerArmyId === 1) nextTerritory = spec.isRecoveryPath ? 'contested' : 'enemy';
  else nextTerritory = 'contested';

  const bridgeStateBefore = state.bridgeState;
  let nextBridgeState = bridgeStateBefore;
  if (effectiveWinnerArmyId === 1 && spec.bridgeImpactOnDefeat) {
    nextBridgeState = spec.bridgeImpactOnDefeat;
  } else if (costlyWin && spec.bridgeImpactOnCostlyWin) {
    nextBridgeState = spec.bridgeImpactOnCostlyWin;
  }

  const nextSuppliesRemaining = Math.max(
    0,
    state.suppliesRemaining - supplyUsed - Math.min(20, Math.round(friendlyLosses * 0.15)),
  );

  const avgFatigueAfter =
    nextUnits.filter((u) => !u.destroyed).length > 0
      ? nextUnits.filter((u) => !u.destroyed).reduce((s, u) => s + u.fatigue, 0) /
        nextUnits.filter((u) => !u.destroyed).length
      : 1;

  const newSighting: EnemySighting | null = spec.grantsSightingTag
    ? {
        id: `sight_${spec.id}_d${state.day}`,
        sectorId: spec.sectorId,
        discoveredOnDay: state.day,
        sourceEngagementId: spec.id,
        estimatedEnemyStrength: enemyEndAlive,
        confidence: effectiveWinnerArmyId === 0 ? 0.88 : 0.56,
        ambushRisk: effectiveWinnerArmyId === 0 ? 'low' : 'high',
        revealedRouteTag: spec.grantsSightingTag,
        expiresOnDay: state.day + 4,
      }
    : null;

  const record: EngagementHistoryRecord = {
    index: state.history.length,
    day: state.day,
    engagementId: spec.id,
    label: spec.label,
    sectorId: spec.sectorId,
    scenarioId: scenario.id,
    seed,
    ticksExecuted: ticks,
    winnerArmyId: effectiveWinnerArmyId,
    engineReason,
    costlyWin,
    simDigest,
    leadOfficerId: leadOfficer?.officerId ?? null,
    friendlyStartAlive,
    friendlyEndAlive,
    friendlyLosses,
    enemyStartAlive,
    enemyEndAlive,
    enemyLosses,
    ammoSpent: ammoSpentThisBattle,
    ammoRemaining: ammoRemainingTotal,
    suppliesConsumed: Math.max(0, state.suppliesRemaining - nextSuppliesRemaining),
    suppliesRemaining: nextSuppliesRemaining,
    avgFatigueBefore: Number(avgFatigueBefore.toFixed(4)),
    avgFatigueAfter: Number(avgFatigueAfter.toFixed(4)),
    exhaustedCountAfter: nextUnits.filter((u) => !u.destroyed && u.exhausted).length,
    territoryBefore,
    territoryAfter: nextTerritory,
    bridgeStateBefore,
    bridgeStateAfter: nextBridgeState,
    supplyThroughputAfter: 0, // populated by campaign orchestrator after route recompute
    newSighting,
    woundedOfficerId: null, // populated by campaign orchestrator after officer update
    nextOptions: [], // populated by campaign orchestrator
  };

  return {
    record,
    nextUnits,
    nextTerritory,
    nextBridgeState,
    nextSuppliesRemaining,
    newSighting,
  };
}
