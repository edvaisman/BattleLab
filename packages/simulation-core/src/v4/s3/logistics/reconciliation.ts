/**
 * Mission-Boundary Reconciliation:
 * Reconciles every round of ammo, every surviving person, and new marching strength
 * across a mission boundary. Returns reconciled === true iff all deltas equal zero.
 */

import type { BattleSimulation } from '../../../BattleSimulation.js';
import { LifecycleState, unpackLifecycle } from '../../../types.js';
import { sumDepotAmmo, sumFormationCarriedAmmo, sumStagedAmmo } from './economy.js';
import {
  pushLogisticsEvent,
  type BoundaryPreState,
  type FormationBoundaryEntry,
  type MissionBoundaryLedger,
  type V4LogisticsState,
} from './types.js';

export function captureBoundaryPreState(
  sim: BattleSimulation,
  state: V4LogisticsState,
): BoundaryPreState {
  const perFormationInitialCount = state.initialFormationCount.length === sim.formations.length
    ? state.initialFormationCount.slice()
    : sim.formations.map((f) => f.initialCount);
  const perFormationInitialAmmo = state.initialFormationAmmo.length === sim.formations.length
    ? state.initialFormationAmmo.slice()
    : sim.formations.map((_f, i) => sumFormationCarriedAmmo(sim, i, true).total);

  return {
    capturedAtTick: sim.tick,
    initialTotalPeople: perFormationInitialCount.reduce((a, b) => a + b, 0),
    initialTotalAmmo: perFormationInitialAmmo.reduce((a, b) => a + b, 0),
    initialDepotAmmo: state.depots.reduce((a, d) => a + d.initialRounds, 0),
    perFormationInitialCount,
    perFormationInitialAmmo,
  };
}

export function reconcileMissionBoundary(
  sim: BattleSimulation,
  state: V4LogisticsState,
  pre: BoundaryPreState,
): MissionBoundaryLedger {
  const formations: FormationBoundaryEntry[] = [];
  let alivePeople = 0;
  let routingPeople = 0;
  let deadPeople = 0;
  let evacuatedPeople = 0;
  let carriedBySurvivorsAmmo = 0;
  let lostWithDeadAmmo = 0;
  let newMarchingStrength = 0;

  for (let i = 0; i < sim.formations.length; i++) {
    const f = sim.formations[i];
    let alive = 0;
    let routing = 0;
    let dead = 0;
    const end = f.startAgentIdx + f.initialCount;
    for (let j = f.startAgentIdx; j < end; j++) {
      const life = unpackLifecycle(sim.identityPacked[j]);
      if (life === LifecycleState.ALIVE) alive++;
      else if (life === LifecycleState.ROUTING) routing++;
      else dead++;
    }

    const ammo = sumFormationCarriedAmmo(sim, i, true);
    const evacRec = state.evacuations.find((e) => e.formationIdx === i);
    const evacuated = evacRec?.evacuatedCount ?? 0;

    alivePeople += alive;
    routingPeople += routing;
    deadPeople += dead;
    evacuatedPeople += evacuated;
    carriedBySurvivorsAmmo += ammo.alive + ammo.routing;
    lostWithDeadAmmo += ammo.dead;
    newMarchingStrength += alive + routing;

    formations.push({
      formationIdx: i,
      formationId: f.id,
      armyId: f.armyId,
      initialCount: pre.perFormationInitialCount[i] ?? f.initialCount,
      aliveCount: alive,
      routingCount: routing,
      deadCount: dead,
      evacuatedCount: evacuated,
      initialAmmo: pre.perFormationInitialAmmo[i] ?? ammo.total,
      carriedBySurvivors: ammo.alive + ammo.routing,
      lostWithDead: ammo.dead,
      spentAmmo: 0, // Filled globally via state.cumulativeSpentAmmo
      newMarchingStrength: alive + routing,
    });
  }

  const depotRemainingAmmo = sumDepotAmmo(state);
  const inTransitStagedAmmo = sumStagedAmmo(state);
  const initialAmmoTotal = pre.initialTotalAmmo + pre.initialDepotAmmo;
  const accountedAmmo =
    depotRemainingAmmo +
    carriedBySurvivorsAmmo +
    lostWithDeadAmmo +
    state.cumulativeSpentAmmo +
    inTransitStagedAmmo;
  const phantomAmmoDelta = accountedAmmo - initialAmmoTotal;

  // Evacuated personnel are subset of casualties/fallen unless tracked externally; check alive+routing+dead === initial.
  const peopleDelta = alivePeople + routingPeople + deadPeople - pre.initialTotalPeople;

  const discrepancies: string[] = [];
  if (peopleDelta !== 0) {
    discrepancies.push(`People delta mismatch: accounted=${alivePeople + routingPeople + deadPeople}, initial=${pre.initialTotalPeople}`);
  }
  if (phantomAmmoDelta !== 0) {
    discrepancies.push(`Ammo delta mismatch: accounted=${accountedAmmo}, initial=${initialAmmoTotal}`);
  }
  if (newMarchingStrength !== alivePeople + routingPeople) {
    discrepancies.push(`Marching strength mismatch: ${newMarchingStrength} !== ${alivePeople + routingPeople}`);
  }

  const ledger: MissionBoundaryLedger = {
    tick: sim.tick,
    initialPeople: pre.initialTotalPeople,
    alivePeople,
    routingPeople,
    deadPeople,
    evacuatedPeople,
    peopleDelta,
    initialAmmo: initialAmmoTotal,
    depotRemainingAmmo,
    carriedBySurvivorsAmmo,
    lostWithDeadAmmo,
    spentAmmo: state.cumulativeSpentAmmo,
    inTransitStagedAmmo,
    phantomAmmoDelta,
    newMarchingStrength,
    formations,
    reconciled: discrepancies.length === 0,
    discrepancies,
  };

  state.lastLedger = ledger;
  pushLogisticsEvent(
    state,
    sim.tick,
    'BOUNDARY_RECONCILED',
    `reconciled=${ledger.reconciled} peopleDelta=${peopleDelta} phantomAmmoDelta=${phantomAmmoDelta} marchingStrength=${newMarchingStrength}`,
  );
  return ledger;
}
