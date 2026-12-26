/**
 * Ch2 Logistics Operations — exact integer accounting, real simulation time,
 * ownership changes, late-convoy order changes, and player choices.
 */

import { assertConservationInvariant, checkConservationInvariant } from './conservation.js';
import type {
  Ch2ActiveOrder,
  Ch2ChoiceOption,
  Ch2DepotState,
  Ch2FormationState,
  Ch2LogisticsState,
  Ch2NextBattleState,
  Ch2OrderChangeReason,
  SideId,
} from './types.js';

function requireFormation(state: Ch2LogisticsState, id: string): Ch2FormationState {
  const f = state.formations.find((item) => item.id === id);
  if (!f) throw new Error(`Formation not found: ${id}`);
  return f;
}

function requireDepot(state: Ch2LogisticsState, id: string): Ch2DepotState {
  const d = state.depots.find((item) => item.id === id);
  if (!d) throw new Error(`Depot not found: ${id}`);
  return d;
}

function requireNonNegInt(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`Expected non-negative integer for ${label}, got ${value}`);
  }
  return value;
}

function clampExhaustion(value: number): number {
  return Math.max(0, Math.min(1000, Math.round(value)));
}

function setFormationOrder(
  state: Ch2LogisticsState,
  formation: Ch2FormationState,
  toOrder: Ch2ActiveOrder,
  reason: Ch2OrderChangeReason,
  detail: string,
): void {
  if (formation.activeOrder === toOrder) return;
  const fromOrder = formation.activeOrder;
  formation.activeOrder = toOrder;
  state.orderChanges.push({
    tick: state.tick,
    formationId: formation.id,
    fromOrder,
    toOrder,
    reason,
    detail,
  });
  state.events.push({
    tick: state.tick,
    kind: 'ORDER_CHANGED',
    detail: `${formation.id}: ${fromOrder} -> ${toOrder} (${reason}: ${detail})`,
  });
}

export interface SplitAllocation {
  effectives: number;
  engineers: number;
  wounded: number;
  rescueCapacity: number;
  ammunition: number;
  mounts: number;
  stock: number;
}

/** Exact integer split of a formation into two formations. Zero rounding loss. */
export function splitFormation(
  state: Ch2LogisticsState,
  sourceId: string,
  newId: string,
  newName: string,
  alloc: SplitAllocation,
  isReserve = false,
): Ch2FormationState {
  const src = requireFormation(state, sourceId);
  if (state.formations.some((f) => f.id === newId)) {
    throw new Error(`Formation ID already exists: ${newId}`);
  }

  const eff = requireNonNegInt(alloc.effectives, 'split.effectives');
  const eng = requireNonNegInt(alloc.engineers, 'split.engineers');
  const wnd = requireNonNegInt(alloc.wounded, 'split.wounded');
  const resc = requireNonNegInt(alloc.rescueCapacity, 'split.rescueCapacity');
  const ammo = requireNonNegInt(alloc.ammunition, 'split.ammunition');
  const mounts = requireNonNegInt(alloc.mounts, 'split.mounts');
  const stock = requireNonNegInt(alloc.stock, 'split.stock');

  if (eff > src.personnel.effectives) throw new Error('Insufficient effectives to split');
  if (eng > src.personnel.engineers) throw new Error('Insufficient engineers to split');
  if (wnd > src.personnel.wounded) throw new Error('Insufficient wounded to split');
  if (resc > src.personnel.rescueCapacity) throw new Error('Insufficient rescueCapacity to split');
  if (ammo > src.resources.ammunition) throw new Error('Insufficient ammunition to split');
  if (mounts > src.resources.mounts) throw new Error('Insufficient mounts to split');
  if (stock > src.resources.stock) throw new Error('Insufficient stock to split');

  src.personnel.effectives -= eff;
  src.personnel.engineers -= eng;
  src.personnel.wounded -= wnd;
  src.personnel.rescueCapacity -= resc;
  src.resources.ammunition -= ammo;
  src.resources.mounts -= mounts;
  src.resources.stock -= stock;

  const created: Ch2FormationState = {
    id: newId,
    name: newName,
    owner: src.owner,
    isReserve,
    x: src.x,
    z: src.z,
    activeOrder: src.activeOrder,
    exhaustion: src.exhaustion,
    personnel: {
      effectives: eff,
      engineers: eng,
      wounded: wnd,
      casualties: 0,
      rescueCapacity: resc,
    },
    resources: {
      ammunition: ammo,
      mounts,
      stock,
    },
    recoveryJob: null,
  };

  state.formations.push(created);
  state.events.push({
    tick: state.tick,
    kind: 'SPLIT',
    detail: `Split ${sourceId} -> ${newId}: eff=${eff}, eng=${eng}, wnd=${wnd}, ammo=${ammo}, mounts=${mounts}, stock=${stock}`,
  });
  assertConservationInvariant(state);
  return created;
}

export interface TransferPayload {
  effectives?: number;
  engineers?: number;
  wounded?: number;
  rescueCapacity?: number;
  ammunition?: number;
  mounts?: number;
  stock?: number;
}

/** Exact integer transfer between two formations. */
export function transferFormationToFormation(
  state: Ch2LogisticsState,
  fromId: string,
  toId: string,
  payload: TransferPayload,
): void {
  if (fromId === toId) throw new Error('Cannot transfer formation to itself');
  const from = requireFormation(state, fromId);
  const to = requireFormation(state, toId);

  const eff = requireNonNegInt(payload.effectives ?? 0, 'transfer.effectives');
  const eng = requireNonNegInt(payload.engineers ?? 0, 'transfer.engineers');
  const wnd = requireNonNegInt(payload.wounded ?? 0, 'transfer.wounded');
  const resc = requireNonNegInt(payload.rescueCapacity ?? 0, 'transfer.rescueCapacity');
  const ammo = requireNonNegInt(payload.ammunition ?? 0, 'transfer.ammunition');
  const mounts = requireNonNegInt(payload.mounts ?? 0, 'transfer.mounts');
  const stock = requireNonNegInt(payload.stock ?? 0, 'transfer.stock');

  if (eff > from.personnel.effectives) throw new Error('Insufficient effectives to transfer');
  if (eng > from.personnel.engineers) throw new Error('Insufficient engineers to transfer');
  if (wnd > from.personnel.wounded) throw new Error('Insufficient wounded to transfer');
  if (resc > from.personnel.rescueCapacity) throw new Error('Insufficient rescueCapacity to transfer');
  if (ammo > from.resources.ammunition) throw new Error('Insufficient ammunition to transfer');
  if (mounts > from.resources.mounts) throw new Error('Insufficient mounts to transfer');
  if (stock > from.resources.stock) throw new Error('Insufficient stock to transfer');

  from.personnel.effectives -= eff;
  from.personnel.engineers -= eng;
  from.personnel.wounded -= wnd;
  from.personnel.rescueCapacity -= resc;
  from.resources.ammunition -= ammo;
  from.resources.mounts -= mounts;
  from.resources.stock -= stock;

  to.personnel.effectives += eff;
  to.personnel.engineers += eng;
  to.personnel.wounded += wnd;
  to.personnel.rescueCapacity += resc;
  to.resources.ammunition += ammo;
  to.resources.mounts += mounts;
  to.resources.stock += stock;

  state.events.push({
    tick: state.tick,
    kind: 'TRANSFER',
    detail: `Transfer ${fromId} -> ${toId}: eff=${eff}, eng=${eng}, wnd=${wnd}, ammo=${ammo}, mounts=${mounts}, stock=${stock}`,
  });
  assertConservationInvariant(state);
}

/** Exact integer resupply transfer from a depot to a formation. */
export function transferDepotToFormation(
  state: Ch2LogisticsState,
  depotId: string,
  formationId: string,
  payload: Omit<TransferPayload, 'effectives'>,
): void {
  const depot = requireDepot(state, depotId);
  const form = requireFormation(state, formationId);

  const eng = requireNonNegInt(payload.engineers ?? 0, 'depotTransfer.engineers');
  const wnd = requireNonNegInt(payload.wounded ?? 0, 'depotTransfer.wounded');
  const resc = requireNonNegInt(payload.rescueCapacity ?? 0, 'depotTransfer.rescueCapacity');
  const ammo = requireNonNegInt(payload.ammunition ?? 0, 'depotTransfer.ammunition');
  const mounts = requireNonNegInt(payload.mounts ?? 0, 'depotTransfer.mounts');
  const stock = requireNonNegInt(payload.stock ?? 0, 'depotTransfer.stock');

  if (eng > depot.engineersAssigned) throw new Error('Insufficient depot engineers');
  if (wnd > depot.woundedHeld) throw new Error('Insufficient depot wounded');
  if (resc > depot.rescueCapacity) throw new Error('Insufficient depot rescueCapacity');
  if (ammo > depot.resources.ammunition) throw new Error('Insufficient depot ammunition');
  if (mounts > depot.resources.mounts) throw new Error('Insufficient depot mounts');
  if (stock > depot.resources.stock) throw new Error('Insufficient depot stock');

  depot.engineersAssigned -= eng;
  depot.woundedHeld -= wnd;
  depot.rescueCapacity -= resc;
  depot.resources.ammunition -= ammo;
  depot.resources.mounts -= mounts;
  depot.resources.stock -= stock;

  form.personnel.engineers += eng;
  form.personnel.wounded += wnd;
  form.personnel.rescueCapacity += resc;
  form.resources.ammunition += ammo;
  form.resources.mounts += mounts;
  form.resources.stock += stock;

  state.events.push({
    tick: state.tick,
    kind: 'TRANSFER',
    detail: `Depot resupply ${depotId} -> ${formationId}: eng=${eng}, wnd=${wnd}, ammo=${ammo}, mounts=${mounts}, stock=${stock}`,
  });
  assertConservationInvariant(state);
}

/**
 * Ownership change of a depot. Carries ammunition, mounts, engineers,
 * wounded, rescue capacity, and stock strictly through ownership change.
 */
export function changeDepotOwnership(
  state: Ch2LogisticsState,
  depotId: string,
  newOwner: SideId,
  reasonDetail = 'captured',
): void {
  const depot = requireDepot(state, depotId);
  const fromOwner = depot.owner;
  if (fromOwner === newOwner) return;

  depot.owner = newOwner;
  // Active repair job pauses on ownership change; remaining ticks preserved.
  state.ownershipChanges.push({
    tick: state.tick,
    depotId: depot.id,
    fromOwner,
    toOwner: newOwner,
    carriedAmmunition: depot.resources.ammunition,
    carriedMounts: depot.resources.mounts,
    carriedStock: depot.resources.stock,
    carriedEngineers: depot.engineersAssigned,
    carriedWounded: depot.woundedHeld,
    carriedRescueCapacity: depot.rescueCapacity,
  });
  state.events.push({
    tick: state.tick,
    kind: 'OWNERSHIP_CHANGE',
    detail: `Depot ${depotId} owner ${fromOwner} -> ${newOwner} (${reasonDetail}), carried ammo=${depot.resources.ammunition}, mounts=${depot.resources.mounts}, stock=${depot.resources.stock}, eng=${depot.engineersAssigned}, wnd=${depot.woundedHeld}, resc=${depot.rescueCapacity}`,
  });
  assertConservationInvariant(state);
}

export interface DefeatRecordInput {
  effectivesKilled: number;
  effectivesWounded: number;
  engineersKilled: number;
  engineersWounded: number;
  ammoSpent: number;
  ammoDestroyed: number;
  mountsLost: number;
  stockDestroyed: number;
  exhaustionIncrease: number;
}

/**
 * Accounts for every person and resource during a defeat event.
 * Killed -> casualties, wounded -> wounded pool, lost resources -> explicit sinks.
 */
export function recordDefeat(
  state: Ch2LogisticsState,
  formationId: string,
  input: DefeatRecordInput,
): void {
  const f = requireFormation(state, formationId);
  const effK = requireNonNegInt(input.effectivesKilled, 'defeat.effectivesKilled');
  const effW = requireNonNegInt(input.effectivesWounded, 'defeat.effectivesWounded');
  const engK = requireNonNegInt(input.engineersKilled, 'defeat.engineersKilled');
  const engW = requireNonNegInt(input.engineersWounded, 'defeat.engineersWounded');
  const ammoSpent = requireNonNegInt(input.ammoSpent, 'defeat.ammoSpent');
  const ammoDest = requireNonNegInt(input.ammoDestroyed, 'defeat.ammoDestroyed');
  const mountsLost = requireNonNegInt(input.mountsLost, 'defeat.mountsLost');
  const stockDest = requireNonNegInt(input.stockDestroyed, 'defeat.stockDestroyed');
  const exhInc = requireNonNegInt(input.exhaustionIncrease, 'defeat.exhaustionIncrease');

  if (effK + effW > f.personnel.effectives) {
    throw new Error(`Defeat exceeds effectives in ${formationId}`);
  }
  if (engK + engW > f.personnel.engineers) {
    throw new Error(`Defeat exceeds engineers in ${formationId}`);
  }
  if (ammoSpent + ammoDest > f.resources.ammunition) {
    throw new Error(`Defeat exceeds ammunition in ${formationId}`);
  }
  if (mountsLost > f.resources.mounts) {
    throw new Error(`Defeat exceeds mounts in ${formationId}`);
  }
  if (stockDest > f.resources.stock) {
    throw new Error(`Defeat exceeds stock in ${formationId}`);
  }

  f.personnel.effectives -= effK + effW;
  f.personnel.engineers -= engK + engW;
  f.personnel.wounded += effW + engW;
  f.personnel.casualties += effK + engK;

  f.resources.ammunition -= ammoSpent + ammoDest;
  f.resources.mounts -= mountsLost;
  f.resources.stock -= stockDest;

  state.sinks.spentAmmo += ammoSpent;
  state.sinks.destroyedAmmo += ammoDest;
  state.sinks.lostMounts += mountsLost;
  state.sinks.destroyedStock += stockDest;

  f.exhaustion = clampExhaustion(f.exhaustion + exhInc);

  state.events.push({
    tick: state.tick,
    kind: 'DEFEAT',
    detail: `${formationId}: kia=${effK + engK}, wia=${effW + engW}, ammoSpent=${ammoSpent}, ammoLost=${ammoDest}, mountsLost=${mountsLost}, stockLost=${stockDest}, exh=${f.exhaustion}`,
  });
  assertConservationInvariant(state);
}

/** Schedules depot repair over real simulation ticks (never instant). */
export function scheduleRepair(
  state: Ch2LogisticsState,
  depotId: string,
  durationTicks: number,
  targetIntegrity: number,
): void {
  if (!Number.isInteger(durationTicks) || durationTicks <= 0) {
    throw new Error(`Repair must take positive integer ticks (no instant repair); got ${durationTicks}`);
  }
  const target = requireNonNegInt(targetIntegrity, 'repair.targetIntegrity');
  if (target > 1000) throw new Error(`Target integrity exceeds 1000: ${target}`);

  const depot = requireDepot(state, depotId);
  depot.repairJob = {
    targetIntegrity: Math.max(depot.integrity, target),
    totalDurationTicks: durationTicks,
    remainingTicks: durationTicks,
    engineersAssigned: depot.engineersAssigned,
  };
  state.events.push({
    tick: state.tick,
    kind: 'REPAIR_STARTED',
    detail: `Depot ${depotId}: ${depot.integrity} -> ${depot.repairJob.targetIntegrity} over ${durationTicks} ticks`,
  });
}

/** Schedules wounded recovery over real simulation ticks (never instant). */
export function scheduleRecovery(
  state: Ch2LogisticsState,
  formationId: string,
  woundedCount: number,
  durationTicks: number,
): void {
  if (!Number.isInteger(durationTicks) || durationTicks <= 0) {
    throw new Error(`Recovery must take positive integer ticks (no instant recovery); got ${durationTicks}`);
  }
  const count = requireNonNegInt(woundedCount, 'recovery.woundedCount');
  const f = requireFormation(state, formationId);
  if (count > f.personnel.wounded) {
    throw new Error(`Cannot recover ${count} wounded; only ${f.personnel.wounded} wounded in ${formationId}`);
  }
  f.recoveryJob = {
    woundedCount: count,
    totalDurationTicks: durationTicks,
    remainingTicks: durationTicks,
  };
  state.events.push({
    tick: state.tick,
    kind: 'RECOVERY_STARTED',
    detail: `${formationId}: recovering ${count} wounded over ${durationTicks} ticks`,
  });
}

/** Guard enforcing no instant refills/teleports — always throws loudly and logs. */
export function enforceNoInstantRefill(
  state: Ch2LogisticsState,
  targetId: string,
  requestedAmmo: number,
): never {
  const msg = `Instant refill rejected for ${targetId} (+${requestedAmmo} ammo); supplies must arrive via real-time convoy or transfer.`;
  state.events.push({
    tick: state.tick,
    kind: 'INSTANT_REFILL_REJECTED',
    detail: msg,
  });
  throw new Error(msg);
}

/**
 * Applies one of the two Delivery 50 player choices:
 * - ABANDON_SUPPLIES_SAVE_PEOPLE: evacuate wounded/engineers/effectives up to rescueCapacity,
 *   abandon uncarried depot stock/ammo/mounts to enemy capture/abandoned sinks, withdraw.
 * - SPEND_RESERVE_HOLD_DEPOT: commit reserve formation to hold the depot, spend stock/ammo,
 *   increase exhaustion & casualties, retain friendly depot ownership.
 */
export function applyPlayerChoice(
  state: Ch2LogisticsState,
  choice: Ch2ChoiceOption,
  depotId: string,
  reserveFormationId: string,
  vanguardFormationId: string,
): void {
  const depot = requireDepot(state, depotId);
  const reserve = requireFormation(state, reserveFormationId);
  const vanguard = requireFormation(state, vanguardFormationId);

  if (choice === 'ABANDON_SUPPLIES_SAVE_PEOPLE') {
    const totalRescueSlots =
      vanguard.personnel.rescueCapacity + depot.rescueCapacity;
    let remainingSlots = totalRescueSlots;

    // Prioritize evacuating wounded, then engineers, then vanguard effectives
    const evacDepotWounded = Math.min(depot.woundedHeld, remainingSlots);
    depot.woundedHeld -= evacDepotWounded;
    state.sinks.evacuatedWounded += evacDepotWounded;
    remainingSlots -= evacDepotWounded;

    const evacFormWounded = Math.min(vanguard.personnel.wounded, remainingSlots);
    vanguard.personnel.wounded -= evacFormWounded;
    state.sinks.evacuatedWounded += evacFormWounded;
    remainingSlots -= evacFormWounded;

    const evacDepotEng = Math.min(depot.engineersAssigned, remainingSlots);
    depot.engineersAssigned -= evacDepotEng;
    state.sinks.evacuatedEngineers += evacDepotEng;
    remainingSlots -= evacDepotEng;

    const evacFormEff = Math.min(vanguard.personnel.effectives, remainingSlots);
    vanguard.personnel.effectives -= evacFormEff;
    state.sinks.evacuatedEffectives += evacFormEff;
    remainingSlots -= evacFormEff;

    const savedPeople = evacDepotWounded + evacFormWounded + evacDepotEng + evacFormEff;

    // Abandon uncarried depot supplies to explicit abandoned sinks
    const abandonedStock = depot.resources.stock;
    const abandonedAmmo = depot.resources.ammunition;
    const abandonedMounts = depot.resources.mounts;

    depot.resources.stock = 0;
    depot.resources.ammunition = 0;
    depot.resources.mounts = 0;
    state.sinks.abandonedStock += abandonedStock;
    state.sinks.abandonedAmmo += abandonedAmmo;
    state.sinks.abandonedMounts += abandonedMounts;

    // Depot falls to enemy (side 1)
    changeDepotOwnership(state, depotId, 1, 'abandoned_to_save_people');

    setFormationOrder(
      state,
      vanguard,
      'WITHDRAW_SAVE_PEOPLE',
      'DEPOT_ABANDONED',
      `Saved ${savedPeople} people using ${totalRescueSlots} rescue slots; abandoned ${abandonedStock} stock`,
    );
    vanguard.exhaustion = clampExhaustion(vanguard.exhaustion + 60);

    state.choices.push({
      tick: state.tick,
      choice,
      depotId,
      reserveFormationId,
      savedPeople,
      abandonedStock,
      abandonedAmmo,
      abandonedMounts,
      reserveExhaustionDelta: 0,
      depotOwnerAfter: depot.owner,
    });
    state.events.push({
      tick: state.tick,
      kind: 'CHOICE_APPLIED',
      detail: `ABANDON_SUPPLIES_SAVE_PEOPLE: saved=${savedPeople}, abandonedStock=${abandonedStock}, abandonedAmmo=${abandonedAmmo}, abandonedMounts=${abandonedMounts}`,
    });
  } else {
    // SPEND_RESERVE_HOLD_DEPOT
    const ammoSpend = Math.min(reserve.resources.ammunition, 120);
    const stockSpend = Math.min(depot.resources.stock, 40);
    const effWounded = Math.min(reserve.personnel.effectives, 8);
    const effKilled = Math.min(reserve.personnel.effectives - effWounded, 3);
    const mountsLost = Math.min(reserve.resources.mounts, 2);

    reserve.resources.ammunition -= ammoSpend;
    state.sinks.spentAmmo += ammoSpend;
    depot.resources.stock -= stockSpend;
    state.sinks.consumedStock += stockSpend;

    reserve.personnel.effectives -= effWounded + effKilled;
    reserve.personnel.wounded += effWounded;
    reserve.personnel.casualties += effKilled;

    reserve.resources.mounts -= mountsLost;
    state.sinks.lostMounts += mountsLost;

    const exhDelta = 260;
    reserve.exhaustion = clampExhaustion(reserve.exhaustion + exhDelta);

    // Depot remains in friendly hands (owner 0)
    setFormationOrder(
      state,
      reserve,
      'HOLD_DEPOT',
      'RESERVE_COMMITTED',
      `Spent reserve (${ammoSpend} ammo, ${stockSpend} stock, ${effKilled} KIA, ${effWounded} WIA) to hold depot`,
    );
    setFormationOrder(
      state,
      vanguard,
      'HOLD_DEPOT',
      'RESERVE_COMMITTED',
      'Vanguard holds line with reserve reinforcement',
    );

    state.choices.push({
      tick: state.tick,
      choice,
      depotId,
      reserveFormationId,
      savedPeople: 0,
      abandonedStock: 0,
      abandonedAmmo: 0,
      abandonedMounts: 0,
      reserveExhaustionDelta: exhDelta,
      depotOwnerAfter: depot.owner,
    });
    state.events.push({
      tick: state.tick,
      kind: 'CHOICE_APPLIED',
      detail: `SPEND_RESERVE_HOLD_DEPOT: ammoSpent=${ammoSpend}, stockSpent=${stockSpend}, kia=${effKilled}, wia=${effWounded}, mountsLost=${mountsLost}, reserveExh=${reserve.exhaustion}`,
    });
  }

  assertConservationInvariant(state);
}

/**
 * Advances simulation by exact integer ticks.
 * Every travel, repair, and recovery takes real simulation time.
 */
export function stepCh2Logistics(state: Ch2LogisticsState, ticks = 1): void {
  if (!Number.isInteger(ticks) || ticks <= 0) {
    throw new Error(`ticks must be a positive integer; got ${ticks}`);
  }

  for (let step = 0; step < ticks; step++) {
    state.tick += 1;

    // 1. Advance convoys in real simulation time
    for (const c of state.convoys) {
      if (c.status === 'ARRIVED' || c.status === 'CAPTURED') continue;

      // Delayed convoy waits until dispatchedAtTick + delayTicks before progressing
      const effectiveStartTick = c.dispatchedAtTick + c.delayTicks;
      if (state.tick <= effectiveStartTick) {
        if (c.status !== 'DELAYED') {
          c.status = 'DELAYED';
          state.events.push({
            tick: state.tick,
            kind: 'CONVOY_DELAYED',
            detail: `Convoy ${c.id} delayed (delayTicks=${c.delayTicks}, expected start=${effectiveStartTick})`,
          });
        }
        // Delay raises exhaustion on waiting formation
        if (!state.controlMode) {
          const waiting = state.formations.find((f) => f.id === c.targetFormationId);
          if (waiting) {
            waiting.exhaustion = clampExhaustion(waiting.exhaustion + 4);
            if (state.tick === c.scheduledArrivalTick) {
              // Late convoy misses scheduled window -> changes ACTIVE ORDER immediately
              state.lateConvoyImpacted = true;
              setFormationOrder(
                state,
                waiting,
                'RESUPPLY_WAIT',
                'LATE_CONVOY',
                `Convoy ${c.id} missed scheduled tick ${c.scheduledArrivalTick} (delay=${c.delayTicks})`,
              );
            }
          }
        }
        continue;
      }

      c.status = 'EN_ROUTE';
      c.distanceTraveled = Math.min(c.totalDistance, c.distanceTraveled + c.speedPerTick);
      const frac = c.totalDistance > 0 ? c.distanceTraveled / c.totalDistance : 1;
      c.x = c.fromX + (c.toX - c.fromX) * frac;
      c.z = c.fromZ + (c.toZ - c.fromZ) * frac;

      if (c.distanceTraveled >= c.totalDistance) {
        c.status = 'ARRIVED';
        c.actualArrivalTick = state.tick;
        const targetForm = state.formations.find((f) => f.id === c.targetFormationId);
        const targetDepot = state.depots.find((d) => d.id === c.targetDepotId);

        // Transfer convoy cargo cleanly (zero leak, exact integer)
        const ammo = c.resources.ammunition;
        const mounts = c.resources.mounts;
        const stock = c.resources.stock;
        const eng = c.personnel.engineers;
        const eff = c.personnel.effectives;
        const wnd = c.personnel.wounded;
        const resc = c.personnel.rescueCapacity;

        c.resources.ammunition = 0;
        c.resources.mounts = 0;
        c.resources.stock = 0;
        c.personnel.engineers = 0;
        c.personnel.effectives = 0;
        c.personnel.wounded = 0;
        c.personnel.rescueCapacity = 0;

        if (targetDepot && targetDepot.owner === c.owner) {
          targetDepot.resources.ammunition += ammo;
          targetDepot.resources.mounts += mounts;
          targetDepot.resources.stock += stock;
          targetDepot.engineersAssigned += eng;
          targetDepot.woundedHeld += wnd;
          targetDepot.rescueCapacity += resc;
          if (targetForm) {
            targetForm.personnel.effectives += eff;
          } else {
            state.sinks.evacuatedEffectives += eff;
          }
        } else if (targetForm) {
          targetForm.resources.ammunition += ammo;
          targetForm.resources.mounts += mounts;
          targetForm.resources.stock += stock;
          targetForm.personnel.engineers += eng;
          targetForm.personnel.effectives += eff;
          targetForm.personnel.wounded += wnd;
          targetForm.personnel.rescueCapacity += resc;
        }

        const isLate = state.tick > c.scheduledArrivalTick;
        state.events.push({
          tick: state.tick,
          kind: 'CONVOY_ARRIVED',
          detail: `Convoy ${c.id} arrived at tick ${state.tick} (scheduled=${c.scheduledArrivalTick}, late=${isLate}) delivering ammo=${ammo}, mounts=${mounts}, stock=${stock}, eng=${eng}`,
        });

        if (targetForm && !state.controlMode) {
          if (isLate) {
            state.lateConvoyImpacted = true;
            // Late arrival changes active order & consumes buffer stock in next phase
            const bufferBurn = Math.min(targetForm.resources.stock, 10);
            if (bufferBurn > 0) {
              targetForm.resources.stock -= bufferBurn;
              state.sinks.consumedStock += bufferBurn;
            }
            targetForm.exhaustion = clampExhaustion(targetForm.exhaustion + 80);
            setFormationOrder(
              state,
              targetForm,
              'RALLY',
              'LATE_CONVOY',
              `Convoy ${c.id} arrived ${state.tick - c.scheduledArrivalTick} ticks late; cannot execute ADVANCE`,
            );
          } else {
            setFormationOrder(
              state,
              targetForm,
              'ADVANCE',
              'CONVOY_ARRIVED_ON_TIME',
              `Convoy ${c.id} arrived on time at tick ${state.tick}; ADVANCE cleared`,
            );
          }
        }
      }
    }

    // 2. Advance depot repairs over real simulation ticks
    for (const d of state.depots) {
      if (!d.repairJob) continue;
      d.repairJob.remainingTicks = Math.max(0, d.repairJob.remainingTicks - 1);
      const elapsed = d.repairJob.totalDurationTicks - d.repairJob.remainingTicks;
      const ratio = elapsed / d.repairJob.totalDurationTicks;
      if (d.repairJob.remainingTicks === 0) {
        d.integrity = d.repairJob.targetIntegrity;
        state.events.push({
          tick: state.tick,
          kind: 'REPAIR_COMPLETE',
          detail: `Depot ${d.id} repair complete at tick ${state.tick}, integrity=${d.integrity}`,
        });
        d.repairJob = null;
      } else {
        const gain = Math.floor((d.repairJob.targetIntegrity - d.integrity) * (ratio / Math.max(ratio, 1)));
        if (gain > 0) {
          d.integrity = Math.min(d.repairJob.targetIntegrity, d.integrity + 1);
        }
      }
    }

    // 3. Advance wounded recovery over real simulation ticks
    for (const f of state.formations) {
      if (!f.recoveryJob) continue;
      f.recoveryJob.remainingTicks = Math.max(0, f.recoveryJob.remainingTicks - 1);
      if (f.recoveryJob.remainingTicks === 0) {
        const count = Math.min(f.recoveryJob.woundedCount, f.personnel.wounded);
        f.personnel.wounded -= count;
        f.personnel.effectives += count;
        f.exhaustion = clampExhaustion(f.exhaustion - 30);
        state.events.push({
          tick: state.tick,
          kind: 'RECOVERY_COMPLETE',
          detail: `${f.id} recovered ${count} wounded to effectives at tick ${state.tick}`,
        });
        f.recoveryJob = null;
      }
    }
  }

  assertConservationInvariant(state);
}

/** Builds the carryover starting state for the next battle. */
export function buildNextBattleState(state: Ch2LogisticsState): Ch2NextBattleState {
  const report = checkConservationInvariant(state);
  return {
    seed: state.seed,
    capturedAtTick: state.tick,
    formations: state.formations.map((f) => ({
      id: f.id,
      owner: f.owner,
      isReserve: f.isReserve,
      activeOrder: f.activeOrder,
      exhaustion: f.exhaustion,
      effectives: f.personnel.effectives,
      engineers: f.personnel.engineers,
      wounded: f.personnel.wounded,
      casualties: f.personnel.casualties,
      rescueCapacity: f.personnel.rescueCapacity,
      ammunition: f.resources.ammunition,
      mounts: f.resources.mounts,
      stock: f.resources.stock,
    })),
    depots: state.depots.map((d) => ({
      id: d.id,
      owner: d.owner,
      integrity: d.integrity,
      ammunition: d.resources.ammunition,
      mounts: d.resources.mounts,
      stock: d.resources.stock,
      engineersAssigned: d.engineersAssigned,
      woundedHeld: d.woundedHeld,
      rescueCapacity: d.rescueCapacity,
    })),
    evacuatedPeople:
      state.sinks.evacuatedEffectives +
      state.sinks.evacuatedEngineers +
      state.sinks.evacuatedWounded,
    abandonedTotalResources: {
      ammunition: state.sinks.abandonedAmmo,
      mounts: state.sinks.abandonedMounts,
      stock: state.sinks.abandonedStock,
    },
    spentAmmo: state.sinks.spentAmmo,
    consumedStock: state.sinks.consumedStock,
    lostMounts: state.sinks.lostMounts,
    lateConvoyImpacted: state.lateConvoyImpacted,
    choiceApplied: state.choices.length > 0 ? state.choices[state.choices.length - 1].choice : null,
    conservationOk: report.ok,
    totals: report.currentTotals,
  };
}
