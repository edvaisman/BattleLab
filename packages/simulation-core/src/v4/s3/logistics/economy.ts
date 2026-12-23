/**
 * Unified carried-stock economy wired directly to BattleSimulation.ammo (Uint16Array).
 *
 * Guarantees:
 * 1. Ammo resupply competes for crossing space against active traffic/yields.
 * 2. Interrupted or cancelled transfers refund staged rounds back to the depot cleanly.
 * 3. Phantom ammo delta is strictly 0 across every transfer, interruption, and cancellation.
 */

import type { ArmyId } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../../../BattleSimulation.js';
import { LifecycleState, unpackLifecycle } from '../../../types.js';
import { pushLogisticsEvent, type ResupplyTransfer, type SupplyDepot, type V4LogisticsState } from './types.js';

export function sumFormationCarriedAmmo(
  sim: BattleSimulation,
  formationIdx: number,
  includeDead = false,
): { alive: number; routing: number; dead: number; total: number } {
  const f = sim.formations[formationIdx];
  if (!f) return { alive: 0, routing: 0, dead: 0, total: 0 };
  let alive = 0;
  let routing = 0;
  let dead = 0;
  const end = f.startAgentIdx + f.initialCount;
  for (let i = f.startAgentIdx; i < end; i++) {
    const life = unpackLifecycle(sim.identityPacked[i]);
    const a = sim.ammo[i];
    if (life === LifecycleState.ALIVE) alive += a;
    else if (life === LifecycleState.ROUTING) routing += a;
    else dead += a;
  }
  const total = includeDead ? alive + routing + dead : alive + routing;
  return { alive, routing, dead, total };
}

export function sumAllAgentAmmo(sim: BattleSimulation): number {
  let total = 0;
  for (let i = 0; i < sim.agentCount; i++) total += sim.ammo[i];
  return total;
}

export function sumDepotAmmo(state: V4LogisticsState, armyId?: ArmyId): number {
  let total = 0;
  for (const d of state.depots) {
    if (armyId === undefined || d.armyId === armyId) total += d.stockRounds;
  }
  return total;
}

export function sumStagedAmmo(state: V4LogisticsState): number {
  let total = 0;
  for (const t of state.transfers) {
    if (t.status === 'ACTIVE' || t.status === 'QUEUED') total += t.stagedRounds;
  }
  return total;
}

/** Records a supply depot (or ammo wagon reserve) inside the unified economy. */
export function registerSupplyDepot(
  state: V4LogisticsState,
  depot: Omit<SupplyDepot, 'initialRounds'> & { initialRounds?: number },
): SupplyDepot {
  const entry: SupplyDepot = {
    ...depot,
    initialRounds: depot.initialRounds ?? depot.stockRounds,
  };
  const idx = state.depots.findIndex((d) => d.depotId === entry.depotId);
  if (idx >= 0) state.depots[idx] = entry;
  else state.depots.push(entry);
  return entry;
}

/** Syncs combat ammo expenditure into cumulativeSpentAmmo without mutating sim.ammo. */
export function trackAmmoExpenditure(sim: BattleSimulation, state: V4LogisticsState): void {
  const nowTotal = sumAllAgentAmmo(sim);
  // Transferred rounds increased agent ammo since last check, so subtract them out.
  const expectedBeforeSpend = state.lastObservedAgentAmmo;
  if (nowTotal < expectedBeforeSpend) {
    state.cumulativeSpentAmmo += expectedBeforeSpend - nowTotal;
  }
  state.lastObservedAgentAmmo = nowTotal;
}

/** Counts active crossing occupancy for a given crossingId (transfers + v4Movement yields). */
export function getCrossingOccupancy(
  sim: BattleSimulation,
  state: V4LogisticsState,
  crossingId: string | null,
): { activeTransfers: number; movementYields: number; contestedByEnemy: boolean } {
  if (!crossingId) return { activeTransfers: 0, movementYields: 0, contestedByEnemy: false };
  let activeTransfers = 0;
  for (const t of state.transfers) {
    if (t.status === 'ACTIVE' && t.crossingId === crossingId) activeTransfers++;
  }
  let movementYields = 0;
  if (sim.v4Movement?.config.enabled) {
    for (const y of Object.values(sim.v4Movement.yields)) {
      if (y.crossingId === crossingId) movementYields++;
    }
  }
  const cr = sim.terrain.crossings.find((c) => c.id === crossingId);
  let contestedByEnemy = false;
  if (cr) {
    const hasArmy0 = sim.formations.some(
      (f) => f.armyId === 0 && f.aliveCount > 0 && Math.hypot(f.centroidX - cr.x, f.centroidZ - cr.z) <= 28,
    );
    const hasArmy1 = sim.formations.some(
      (f) => f.armyId === 1 && f.aliveCount > 0 && Math.hypot(f.centroidX - cr.x, f.centroidZ - cr.z) <= 28,
    );
    contestedByEnemy = hasArmy0 && hasArmy1;
  }
  return { activeTransfers, movementYields, contestedByEnemy };
}

/** Nearest enemy distance to a formation centroid. */
export function nearestEnemyDistance(sim: BattleSimulation, formationIdx: number): number {
  const f = sim.formations[formationIdx];
  if (!f) return Infinity;
  let best = Infinity;
  for (const other of sim.formations) {
    if (other.armyId === f.armyId || other.aliveCount === 0) continue;
    const d = Math.hypot(other.centroidX - f.centroidX, other.centroidZ - f.centroidZ);
    if (d < best) best = d;
  }
  return best;
}

/** Requests a multi-tick ammo resupply from a depot to a formation's carried Uint16Array stock. */
export function requestResupplyTransfer(
  sim: BattleSimulation,
  state: V4LogisticsState,
  depotId: string,
  formationIdx: number,
  requestedRounds: number,
  crossingId: string | null = null,
): ResupplyTransfer | null {
  const depot = state.depots.find((d) => d.depotId === depotId);
  const f = sim.formations[formationIdx];
  if (!depot || !f || requestedRounds <= 0 || f.aliveCount <= 0) return null;
  if (depot.armyId !== f.armyId) return null;

  const grantable = Math.min(Math.floor(requestedRounds), depot.stockRounds);
  if (grantable <= 0) return null;

  const transfer: ResupplyTransfer = {
    transferId: `xfer-${++state.transferSeq}`,
    depotId,
    formationIdx,
    formationId: f.id,
    armyId: f.armyId,
    crossingId: crossingId ?? depot.crossingId,
    requestedRounds: grantable,
    transferredRounds: 0,
    stagedRounds: 0,
    status: 'QUEUED',
    startedTick: sim.tick,
    updatedTick: sim.tick,
    reason: 'Queued awaiting crossing space',
  };
  state.transfers.push(transfer);
  state.metrics.resupplyQueued++;
  pushLogisticsEvent(
    state,
    sim.tick,
    'RESUPPLY_QUEUED',
    `Queued ${grantable} rounds from ${depotId} to ${f.id}` + (transfer.crossingId ? ` via ${transfer.crossingId}` : ''),
    f.id,
  );
  return transfer;
}

/** Credits exact rounds into alive agents in a formation (round-robin from lowest ammo). */
function creditRoundsToFormation(sim: BattleSimulation, formationIdx: number, rounds: number): number {
  const f = sim.formations[formationIdx];
  if (!f || rounds <= 0) return 0;
  const end = f.startAgentIdx + f.initialCount;
  const eligible: number[] = [];
  for (let i = f.startAgentIdx; i < end; i++) {
    if (unpackLifecycle(sim.identityPacked[i]) === LifecycleState.ALIVE) {
      eligible.push(i);
    }
  }
  if (eligible.length === 0) return 0;

  let remaining = rounds;
  let credited = 0;
  // Distribute deterministically starting at the lowest-ammo alive agent.
  eligible.sort((a, b) => sim.ammo[a] - sim.ammo[b] || a - b);
  let cursor = 0;
  while (remaining > 0) {
    const idx = eligible[cursor % eligible.length];
    if (sim.ammo[idx] < 65535) {
      sim.ammo[idx]++;
      credited++;
    }
    remaining--;
    cursor++;
    if (cursor > rounds + eligible.length && credited === 0) break;
  }
  return credited;
}

/** Cleanly interrupts or cancels a transfer, refunding any staged rounds back to its depot (delta === 0). */
export function abortResupplyTransfer(
  sim: BattleSimulation,
  state: V4LogisticsState,
  transferId: string,
  reason: string,
  kind: 'INTERRUPTED' | 'CANCELLED' = 'INTERRUPTED',
): { refundedRounds: number; phantomDelta: number } {
  const t = state.transfers.find((x) => x.transferId === transferId);
  if (!t || (t.status !== 'ACTIVE' && t.status !== 'QUEUED')) {
    return { refundedRounds: 0, phantomDelta: 0 };
  }
  const depot = state.depots.find((d) => d.depotId === t.depotId);
  const refunded = t.stagedRounds;
  if (depot && refunded > 0) {
    depot.stockRounds += refunded;
  }
  t.stagedRounds = 0;
  t.status = kind;
  t.updatedTick = sim.tick;
  t.reason = reason;
  state.metrics.roundsRefundedOnInterrupt += refunded;
  if (kind === 'INTERRUPTED') state.metrics.resupplyInterrupted++;
  else state.metrics.resupplyCancelled++;

  // Exact conservation check: staged must be 0 and no phantom rounds created.
  const phantomDelta = computeEconomyPhantomDelta(sim, state);
  state.metrics.phantomAmmoDeltaTotal += Math.abs(phantomDelta);

  pushLogisticsEvent(
    state,
    sim.tick,
    kind === 'INTERRUPTED' ? 'RESUPPLY_INTERRUPTED' : 'RESUPPLY_CANCELLED',
    `${t.transferId} ${kind.toLowerCase()} (${reason}); refunded ${refunded} rounds; phantomDelta=${phantomDelta}`,
    t.formationId,
  );
  return { refundedRounds: refunded, phantomDelta };
}

/** Computes economy-wide phantom ammo delta: (initialAgents + initialDepots) - (nowAgents + nowDepots + staged + spent). */
export function computeEconomyPhantomDelta(sim: BattleSimulation, state: V4LogisticsState): number {
  const initialAgents = state.initialFormationAmmo.reduce((a, b) => a + b, 0);
  const initialDepots = state.depots.reduce((a, d) => a + d.initialRounds, 0);
  const nowAgents = sumAllAgentAmmo(sim);
  const nowDepots = sumDepotAmmo(state);
  const nowStaged = sumStagedAmmo(state);
  return nowAgents + nowDepots + nowStaged + state.cumulativeSpentAmmo - (initialAgents + initialDepots);
}

/** Steps all queued and active resupply transfers with crossing contention and threat interruption. */
export function stepResupplyEconomy(sim: BattleSimulation, state: V4LogisticsState): void {
  trackAmmoExpenditure(sim, state);
  const cfg = state.config;

  for (const t of state.transfers) {
    if (t.status !== 'QUEUED' && t.status !== 'ACTIVE') continue;

    const depot = state.depots.find((d) => d.depotId === t.depotId);
    const f = sim.formations[t.formationIdx];
    if (!depot || !f || f.aliveCount <= 0 || f.isRouting) {
      abortResupplyTransfer(sim, state, t.transferId, 'Recipient unavailable or routing', 'INTERRUPTED');
      continue;
    }

    // Check enemy threat interruption
    const enemyDist = nearestEnemyDistance(sim, t.formationIdx);
    const occ = getCrossingOccupancy(sim, state, t.crossingId);
    if (occ.contestedByEnemy) {
      abortResupplyTransfer(sim, state, t.transferId, `Crossing ${t.crossingId} contested by enemy`, 'INTERRUPTED');
      continue;
    }
    if (t.status === 'ACTIVE' && enemyDist < cfg.interruptionThreatRadius) {
      abortResupplyTransfer(
        sim,
        state,
        t.transferId,
        `Enemy within threat radius (${enemyDist.toFixed(1)}m < ${cfg.interruptionThreatRadius}m)`,
        'INTERRUPTED',
      );
      continue;
    }

    // Crossing-space contention check before activating a queued transfer
    if (t.status === 'QUEUED') {
      if (t.crossingId && occ.activeTransfers + occ.movementYields >= cfg.crossingCapacity) {
        t.reason = `Waiting for crossing space at ${t.crossingId} (active=${occ.activeTransfers}, yields=${occ.movementYields})`;
        t.updatedTick = sim.tick;
        continue;
      }
      t.status = 'ACTIVE';
      t.updatedTick = sim.tick;
      t.reason = t.crossingId ? `Using crossing ${t.crossingId}` : 'Active transfer';
      pushLogisticsEvent(state, sim.tick, 'RESUPPLY_ACTIVE', `${t.transferId} active (${t.reason})`, t.formationId);
    }

    // Stage one chunk from depot -> staged -> credit into sim.ammo
    const remainingToSend = t.requestedRounds - t.transferredRounds;
    const chunk = Math.min(cfg.resupplyRatePerTick, remainingToSend, depot.stockRounds + t.stagedRounds);
    if (chunk <= 0) {
      t.status = 'COMPLETED';
      t.updatedTick = sim.tick;
      t.reason = 'Depot depleted or request satisfied';
      state.metrics.resupplyCompleted++;
      continue;
    }

    const pullFromDepot = Math.max(0, chunk - t.stagedRounds);
    depot.stockRounds -= pullFromDepot;
    t.stagedRounds += pullFromDepot;

    const credited = creditRoundsToFormation(sim, t.formationIdx, t.stagedRounds);
    const uncredited = t.stagedRounds - credited;
    t.stagedRounds = uncredited;
    t.transferredRounds += credited;
    state.cumulativeTransferredFromDepot += credited;
    state.lastObservedAgentAmmo += credited;
    state.metrics.roundsTransferred += credited;
    t.updatedTick = sim.tick;

    if (t.transferredRounds >= t.requestedRounds || (depot.stockRounds === 0 && t.stagedRounds === 0)) {
      if (t.stagedRounds > 0) {
        depot.stockRounds += t.stagedRounds;
        t.stagedRounds = 0;
      }
      t.status = 'COMPLETED';
      t.reason = `Delivered ${t.transferredRounds} rounds`;
      state.metrics.resupplyCompleted++;
      pushLogisticsEvent(
        state,
        sim.tick,
        'RESUPPLY_COMPLETED',
        `${t.transferId} delivered ${t.transferredRounds} rounds to ${t.formationId}`,
        t.formationId,
      );
    }
  }
}
