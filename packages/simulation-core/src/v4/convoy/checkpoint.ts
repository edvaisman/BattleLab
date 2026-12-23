import { measureConvoyGroup } from './liveConvoyRules.js';
import type { BattleSimulation } from '../../BattleSimulation.js';
import type { SimSnapshot } from '../../types.js';

const count = (x: number, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(x) && x >= 0 && x <= max;
const pair = (p: number[]) =>
  Array.isArray(p) && p.length === 2 && p.every((x) => Number.isFinite(x) && x >= 0);
const ids = (a: string[], pool: string[]) =>
  Array.isArray(a) && new Set(a).size === a.length && a.every((id) => pool.includes(id));

/** Check that a saved convoy belongs to this mission, player history and
 * physical roster. Historical crossings cannot be inferred from one pose. */
export function compatibleConvoy(w: BattleSimulation, snap: SimSnapshot) {
  const s = snap.convoy,
    c = w.convoy?.config;
  if (!c) return s === undefined;
  const m = snap.mission;
  if (
    !s ||
    !m ||
    m.score.reason ||
    m.score.winner !== -1 ||
    s.version !== c.version ||
    s.tick !== snap.tick ||
    s.outcome !== 'PENDING' ||
    s.outcomeReason !== '' ||
    !['KEEP_ROAD_OPEN', 'REAR_GUARD_HOLD', 'WITHDRAW_EVAC'].includes(s.phase) ||
    !count(s.phaseChangedTick, s.tick) ||
    !count(s.rearGuardHoldTicks, c.rearGuardHoldMinTicks) ||
    !Array.isArray(s.groups) ||
    s.groups.length !== w.formations.length ||
    !Array.isArray(s.prevCentroids) ||
    s.prevCentroids.length !== s.groups.length ||
    ![
      s.totalDistanceMoved,
      s.totalAmmoInitial,
      s.totalAmmoRemaining,
      s.totalAmmoSpent,
      s.totalCasualties,
    ].every(pair) ||
    !ids(s.clearedGroupIds, c.wagonGroupIds) ||
    !ids(s.lostGroupIds, c.wagonGroupIds) ||
    s.clearedGroupIds.some((id) => s.lostGroupIds.includes(id)) ||
    !ids(
      s.evacuatedGroupIds,
      w.formations.filter((f) => f.armyId === c.escortArmyId).map((f) => f.id),
    ) ||
    !Array.isArray(s.signals) ||
    s.signals.length > 128 ||
    !s.signals.every(
      (e) => e && count(e.tick, s.tick) && typeof e.message === 'string' && e.message.length <= 512,
    ) ||
    !Array.isArray(s.playerOverrides) ||
    s.playerOverrides.length !== m.delivered ||
    s.lastSyncedOrderCount !== m.delivered ||
    s.ordersReceived !== m.delivered
  )
    return false;
  const orders = w.mission!.spec.orders;
  if (
    orders.filter((o) => o.tick <= s.tick).length !== m.delivered ||
    !s.playerOverrides.every((p, i) => {
      const o = orders[i];
      return (
        p &&
        p.groupId === o.group &&
        p.order === o.order &&
        p.tick === o.tick &&
        p.seat === w.formations.find((f) => f.id === o.group)?.armyId
      );
    })
  )
    return false;
  const passed = s.clearedGroupIds.length >= c.requiredClearedGroups;
  if (
    passed !== (s.phase !== 'KEEP_ROAD_OPEN') ||
    (s.phase === 'KEEP_ROAD_OPEN' && (s.rearGuardHoldTicks || s.phaseChangedTick)) ||
    (s.phase === 'WITHDRAW_EVAC') !== (s.rearGuardHoldTicks === c.rearGuardHoldMinTicks) ||
    (s.phase !== 'WITHDRAW_EVAC' && s.evacuatedGroupIds.length) ||
    (s.lastWagonClearedTick === null
      ? s.clearedGroupIds.length
      : !s.clearedGroupIds.length || !count(s.lastWagonClearedTick, s.tick)) ||
    (s.rearGuardHoldStartTick === null
      ? s.rearGuardHoldTicks
      : !s.rearGuardHoldTicks ||
        !count(s.rearGuardHoldStartTick, s.tick) ||
        s.rearGuardHoldStartTick + s.rearGuardHoldTicks - 1 !==
          (s.phase === 'WITHDRAW_EVAC' ? s.phaseChangedTick : s.tick))
  )
    return false;
  const totals = [
    { moved: 0, spent: 0, initial: 0, remaining: 0, casualties: 0 },
    { moved: 0, spent: 0, initial: 0, remaining: 0, casualties: 0 },
  ];
  if (
    s.tick &&
    s.rearGuardHoldStartTick !== null &&
    s.rearGuardHoldStartTick < (s.lastWagonClearedTick ?? 0) &&
    c.requiredClearedGroups === c.wagonGroupIds.length
  )
    return false;
  if (
    !(snap.identityPacked instanceof Uint32Array) ||
    snap.identityPacked.length !== w.agentCount ||
    !(snap.kinematicsA instanceof Float32Array) ||
    snap.kinematicsA.length !== 4 * w.agentCount ||
    !(snap.ammo instanceof Uint16Array) ||
    snap.ammo.length !== w.agentCount
  )
    return false;
  const valid = s.groups.every((g, i) => {
    const live = w.formations[i],
      base = w.convoy!.current.groups[i],
      prev = s.prevCentroids[i];
    if (
      !g ||
      !prev ||
      g.formationId !== live.id ||
      g.armyId !== live.armyId ||
      g.role !== base.role ||
      g.initialCount !== live.initialCount ||
      g.ammoInitial !== base.ammoInitial ||
      ![prev.x, prev.z, g.centroidX, g.centroidZ, g.distanceMoved].every(Number.isFinite) ||
      g.distanceMoved < 0 ||
      !count(g.aliveCount, g.initialCount) ||
      !count(g.casualties, g.initialCount - g.aliveCount) ||
      ![g.beyondGate, g.beyondExit, g.guarding].every((v) => count(v, g.aliveCount)) ||
      g.clearedCorridor !== s.clearedGroupIds.includes(live.id) ||
      g.evacuated !== s.evacuatedGroupIds.includes(live.id)
    )
      return false;
    const physical = snap.formations[i];
    if (
      !physical ||
      g.centroidX !== physical.centroidX ||
      g.centroidZ !== physical.centroidZ ||
      (g.aliveCount && (prev.x !== g.centroidX || prev.z !== g.centroidZ))
    )
      return false;
    const observed = measureConvoyGroup(w, snap, i, physical.isRouting, c);
    if (
      g.aliveCount !== observed.alive ||
      g.casualties !== observed.dead ||
      g.ammoRemaining !== observed.ammoNow ||
      g.ammoSpent !== Math.max(0, g.ammoInitial - observed.unspent) ||
      g.beyondGate !== (s.tick ? observed.beyondGate : 0) ||
      g.beyondExit !== (s.tick ? observed.beyondExit : 0) ||
      g.guarding !== (s.tick ? observed.guarding : 0) ||
      g.evacuated !==
        (s.phase === 'WITHDRAW_EVAC' &&
          s.tick > s.phaseChangedTick &&
          g.armyId === c.escortArmyId &&
          g.beyondExit > g.aliveCount / 2)
    )
      return false;
    const a = totals[g.armyId];
    a.moved += g.distanceMoved;
    a.initial += g.ammoInitial;
    a.spent += g.ammoSpent;
    a.remaining += g.ammoRemaining;
    a.casualties += g.casualties;
    const last = [...s.playerOverrides].reverse().find((o) => o.groupId === g.formationId);
    return (last?.order ?? null) === g.currentOrder && (last?.tick ?? null) === g.lastOrderTick;
  });
  if (
    !valid ||
    !totals.every(
      (a, i) =>
        a.casualties === s.totalCasualties[i] &&
        a.spent === s.totalAmmoSpent[i] &&
        a.initial === s.totalAmmoInitial[i] &&
        a.remaining === s.totalAmmoRemaining[i] &&
        a.moved === s.totalDistanceMoved[i],
    )
  )
    return false;
  const hasCover = s.groups.some(
    (g) =>
      g.role === 'rearguard' &&
      g.aliveCount >= Math.ceil(g.initialCount * c.minSurvivingToClear) &&
      g.guarding > g.aliveCount / 2,
  );
  return !(s.phase === 'REAR_GUARD_HOLD' && hasCover !== s.rearGuardHoldTicks > 0);
}
