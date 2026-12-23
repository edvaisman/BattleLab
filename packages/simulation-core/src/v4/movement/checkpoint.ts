import { coverInstruction, isCoverOrder, isCrossingOrder } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../../BattleSimulation.js';
import type { SimSnapshot } from '../../types.js';
import { DEFAULT_V4_MOVEMENT_CONFIG, createV4MovementMetrics } from './types.js';

const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
const record = (o: unknown) => o !== null && typeof o === 'object' && !Array.isArray(o);
const keys = (a: object, b: object) =>
  record(a) &&
  Object.keys(a).length === Object.keys(b).length &&
  Object.keys(b).every((k) => Object.hasOwn(a, k));

/** Restored traffic must have the rules selected by the setup and cannot
 * assign a right of way across armies or refer to a non-existent lane.
 * The raw in-memory restore API is also used by offline intervention tests. */
export function compatibleTraffic(w: BattleSimulation, snap: SimSnapshot) {
  const s = snap.v4Movement;
  // Routing or a later rejected instruction does not cancel an earlier
  // accepted player lock. Anchor each route to its delivery tick.
  if (snap.mission) {
    const spec = w.scenario.mission;
    const groups = snap.mission.groups;
    if (!Array.isArray(groups) || groups.length !== w.formations.length) return false;
    for (const [i, g] of groups.entries()) {
      if (!g || isCoverOrder(g.lock)) return false;
      if (!isCrossingOrder(g.lock)) continue;
      const afterCover =
        spec &&
        snap.convoy?.phase === 'WITHDRAW_EVAC' &&
        g.since === snap.convoy.phaseChangedTick + 1 &&
        coverInstruction(spec, w.formations[i].id, snap.mission.delivered, g.since) === g.lock;
      if (
        !spec?.traffic ||
        g.intent !== 'join' ||
        g.since > snap.tick ||
        (!afterCover &&
          !spec.orders.some(
            (o, j) =>
              j < snap.mission!.delivered &&
              o.tick === g.since &&
              o.group === w.formations[i].id &&
              o.order === g.lock,
          ))
      )
        return false;
    }
  }
  if (!w.scenario.mission?.traffic) return s === undefined;
  return validTrafficState(w, snap);
}

/** In-memory replays can include an explicitly enabled experiment even on a
 * legacy map. An external save still needs the setup's exact, declared rules
 * in compatibleTraffic above. Both routes must validate the payload. */
export function validTrafficState(w: BattleSimulation, snap: SimSnapshot) {
  const s = snap.v4Movement;
  const declared = !!w.scenario.mission?.traffic;
  if (!s) return !declared && s === undefined;
  const defaults = { ...DEFAULT_V4_MOVEMENT_CONFIG, enabled: true };
  const cfg = s.config;
  if (
    !keys(cfg, defaults) ||
    cfg.enabled !== true ||
    Object.entries(defaults).some(([key, expected]) => {
      const actual = cfg[key as keyof typeof cfg];
      if (declared) return actual !== expected;
      if (typeof expected === 'boolean') return typeof actual !== 'boolean';
      return typeof actual !== 'number' || !Number.isFinite(actual) || actual < 0;
    }) ||
    ![cfg.retreatArcs, cfg.maxYieldTicks, cfg.silentStallTicks, cfg.crossingCommitTicks].every(count)
  )
    return false;
  if (
    (declared
      ? s.lastTrafficTick !== (snap.tick || -1)
      : s.lastTrafficTick !== -1 && (!count(s.lastTrafficTick) || s.lastTrafficTick > snap.tick)) ||
    !record(s.queues) ||
    !record(s.yields) ||
    !record(s.stalls) ||
    !record(s.crossings)
  )
    return false;
  if (!keys(s.metrics, createV4MovementMetrics()) || !Object.values(s.metrics).every(count)) return false;
  const valid = (i: number) => count(i) && i < w.formations.length;
  const lane = (id: string) => w.terrain.crossings.some((c) => c.id === id);
  const past = (t: number) => count(t) && t <= snap.tick;
  if (
    !Array.isArray(s.damagedCrossings) ||
    new Set(s.damagedCrossings).size !== s.damagedCrossings.length ||
    !s.damagedCrossings.every(lane)
  )
    return false;
  const occupied = new Set<number>();
  for (const [id, list] of Object.entries(s.queues)) {
    if (!lane(id) || !Array.isArray(list)) return false;
    for (const i of list) {
      if (!valid(i) || occupied.has(i)) return false;
      occupied.add(i);
    }
  }
  for (const [key, r] of Object.entries(s.yields)) {
    if (
      !r ||
      !valid(r.formationIdx) ||
      key !== String(r.formationIdx) ||
      !valid(r.yieldToIdx) ||
      r.formationIdx === r.yieldToIdx ||
      w.formations[r.formationIdx].armyId !== w.formations[r.yieldToIdx].armyId ||
      !lane(r.crossingId) ||
      !past(r.sinceTick) ||
      r.expiresTick !== r.sinceTick + cfg.maxYieldTicks ||
      r.expiresTick <= snap.tick
    )
      return false;
    const path = new Set<string>([key]);
    for (
      let next = String(r.yieldToIdx);
      Object.hasOwn(s.yields, next);
      next = String(s.yields[next].yieldToIdx)
    ) {
      if (!s.yields[next] || path.has(next)) return false;
      path.add(next);
    }
  }
  for (const [key, c] of Object.entries(s.crossings)) {
    if (
      !valid(+key) ||
      key !== String(+key) ||
      !c ||
      !lane(c.crossingId) ||
      !past(c.lastTransitionTick) ||
      !count(c.oscillations) ||
      c.oscillations >= 3 ||
      !count(c.committedUntil) ||
      c.committedUntil > snap.tick + cfg.crossingCommitTicks ||
      typeof c.lastPhase !== 'string'
    )
      return false;
  }
  for (const [key, r] of Object.entries(s.stalls)) {
    if (
      !valid(+key) ||
      key !== String(+key) ||
      !r ||
      !Number.isFinite(r.lastCheckX) ||
      !Number.isFinite(r.lastCheckZ) ||
      !past(r.lastProgressTick) ||
      !count(r.consecutiveStalls) ||
      !count(r.totalSilentStalls) ||
      r.totalSilentStalls < r.consecutiveStalls
    )
      return false;
  }
  return true;
}
