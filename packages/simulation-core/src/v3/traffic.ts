import type { BattleSimulation } from '../BattleSimulation.js';
import type { FormationMovement } from '../maneuver.js';
import type { Passing } from './passing.js';
import { LifecycleState, unpackArmyId, unpackLifecycle } from '../types.js';
import { sine, cosine } from './numeric.js';

import type { Company, MissionState } from './state.js';
import type { FormationRuntimeState as Group } from '../types.js';

export function assignedBridge(w: BattleSimulation, c: Company) {
  const t = w.terrain;
  if (!t.hasRiver || t.enclosure || t.hasFortifications) return;
  let chosen = t.crossings[0];
  for (const crossing of t.crossings)
    if (Math.abs(crossing.x - c.homeX) < Math.abs(chosen.x - c.homeX)) chosen = crossing;
  return chosen;
}

/** Once the guide is clear of a crossing, a few late arrivals on the
 * other bank cannot stop the people walking right beside it. A guide with
 * nobody in reach still waits. Nobody receives exit credit from this test. */
export function hasNearbyReturnee(w: BattleSimulation, f: Group, reach: number) {
  const m = f.movement;
  if ((f.anchorZ - m.gateZ) * Math.sign(m.goalZ - m.gateZ) < m.gateDepth + reach) return false;
  const a = w.kinematicsA;
  for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++)
    if (
      unpackLifecycle(w.identityPacked[i]) === LifecycleState.ROUTING &&
      (a[4 * i] - f.anchorX) ** 2 + (a[4 * i + 1] - f.anchorZ) ** 2 <= reach * reach
    )
      return true;
  return false;
}

/** A diagnostic for a stalled exit, computed from local physical contacts.
 * It never steers a person, reports a hidden position or changes a score. */
export function crowded(w: BattleSimulation, f: Group) {
  let count = 0;
  const a = w.kinematicsA;
  for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
    if (unpackLifecycle(w.identityPacked[i]) !== LifecycleState.ROUTING) continue;
    const x = a[i * 4],
      z = a[i * 4 + 1];
    let directions = 0;
    w.grid.forEachInRadius(x, z, 4, 1 << (f.armyId ^ 1), 32, (j) => {
      if (
        unpackArmyId(w.identityPacked[j]) === f.armyId ||
        unpackLifecycle(w.identityPacked[j]) !== LifecycleState.ALIVE
      )
        return;
      const dx = a[4 * j] - x,
        dz = a[4 * j + 1] - z;
      if (dx * dx + dz * dz > 16 || w.terrain.barrierTime(x, z, x + dx, z + dz) < Infinity) return;
      directions |= Math.abs(dx) > Math.abs(dz) ? (dx < 0 ? 1 : 2) : dz < 0 ? 4 : 8;
    });
    if (directions === 15) count++;
  }
  return count;
}

export function riverFront(w: BattleSimulation, s: MissionState, f: Group) {
  const g = s.groups[f.index],
    crossing = assignedBridge(w, g);
  if (!crossing) return;
  const t = w.terrain,
    side = Math.sign(g.homeZ - t.getRiverCenterZ(g.homeX));
  if (
    (g.goalZ - t.getRiverCenterZ(g.goalX)) * side >= 0 ||
    (f.centroidZ - crossing.z) * side < t.riverHalfWidth + 8 ||
    (f.anchorZ - crossing.z) * side < t.riverHalfWidth + 6 ||
    f.initialCount < 16
  )
    return;
  const rank = (c: Company) => (c.homeX - crossing.x) ** 2 + (c.homeZ - crossing.z) ** 2;
  const self = rank(g);
  let first: Group | undefined,
    best = -Infinity;
  for (const other of w.formations) {
    if (f.armyId !== other.armyId || other === f || !other.aliveCount) continue;
    const c = s.groups[other.index];
    if (
      !c.released ||
      c.lock === 'hold' ||
      c.lock === 'return' ||
      assignedBridge(w, c) !== crossing ||
      (c.homeZ - t.getRiverCenterZ(c.homeX)) * side <= 0 ||
      (c.goalZ - t.getRiverCenterZ(c.goalX)) * side >= 0
    )
      continue;
    const remaining = (other.centroidZ - crossing.z) * side;
    if (other.isRouting) {
      if (remaining < t.riverHalfWidth + 32) return other;
      continue;
    }
    if (remaining < -t.riverHalfWidth - Math.max(7, other.depth * 0.42)) continue;
    const k = rank(c);
    if (k > self || (k === self && other.id >= f.id)) continue;
    if (k > best || (k === best && first && other.id > first.id)) {
      first = other;
      best = k;
    }
  }
  return first;
}

type Aisle = {
  x: number;
  z: number;
  half: number;
  back: number;
  outer: number;
  split: boolean;
  team: number;
  sign: number;
};

/** Opposing streams on an opening. Actual people create the request, and
 * the last person to pass releases it. The solver retains all step limits,
 * separation, energy and obstacles. The public route never changes. */
export function counterflow(w: BattleSimulation, move: FormationMovement, out: Passing) {
  const t = w.terrain;
  if ((!t.enclosure && !t.hasRiver) || (t.hasRiver && t.enclosure)) return;
  const state = w.mission!.current;
  let flows: Map<number, Aisle> | undefined;
  const a = w.kinematicsA;
  for (const f of w.formations) {
    // A small party can pass normally. Larger columns need a dedicated
    // lane when their route back overlaps the other groups' approach.
    if (!f.isRouting || !f.aliveCount || f.initialCount < 16) continue;
    const r = f.movement;
    if (!r.gateHalf) continue;
    const wall = t.fortifications.find(
      (b) => b.face === 'front' && b.breached && b.x0 <= r.gateX && r.gateX <= b.x1,
    );
    const bridge = t.crossings.find((c) => Math.abs(c.x - r.gateX) <= c.width / 2);
    if (!wall && !bridge) continue;
    const x = wall?.centerX ?? bridge!.x,
      center = wall ? t.fortLineZ : bridge!.z;
    const sign = Math.sign(r.goalZ - center);
    if (!sign || (wall && sign < 0) || sign * (state.groups[f.index].homeZ - center) <= 0) continue;
    const z = center * sign;
    let back = Infinity;
    for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++)
      if (unpackLifecycle(w.identityPacked[i]) === LifecycleState.ROUTING)
        back = Math.min(back, sign * a[i * 4 + 1]);
    if (back > z + 25) continue;
    const width = wall?.length ?? bridge!.width;
    const split = width < 34;
    const half = split ? width / 4 - 0.95 : Math.min(11, width * 0.18);
    back = Math.min(back - 8, z - 18);
    flows ??= new Map();
    const key = x + f.armyId * t.width;
    const old = flows.get(key);
    if (old) old.back = Math.min(old.back, back);
    else flows.set(key, { x, z, half, outer: width / 2 - 1.8, back, split, sign, team: f.armyId });
  }
  if (!flows) return;
  for (const lane of flows.values())
    for (const f of w.formations) {
      if (f.armyId !== lane.team || !f.aliveCount) continue;
      const sign = lane.sign;
      const cx = cosine(f.facing),
        sz = sine(f.facing);
      const m = f.movement,
        returning = f.isRouting;
      const own = Math.abs(m.gateX - lane.x) <= lane.outer + 1;
      if (returning && !own) continue;
      const edge = lane.z + (lane.split ? 46 : 32);
      for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
        if (unpackLifecycle(w.identityPacked[i]) > LifecycleState.ROUTING || w.mission!.carried[i]) continue;
        const x = a[4 * i] - lane.x,
          z = a[4 * i + 1] * sign;
        if (z < lane.back || z > edge + 12 || Math.abs(x) > lane.outer + 16) continue;
        const p = move.slot(f, w.slotIndex[i], x + lane.x, z * sign, cx, sz),
          offset = p.x - lane.x;
        if (returning) {
          const side = state.groups[f.index].homeX < 0 ? -1 : 1;
          const file = Math.max(-1, Math.min(1, (p.x - m.gateX) / Math.max(m.gateHalf, 1)));
          const line = lane.split ? lane.half * (1.15 + file * 0.88) : lane.half * (side * 0.45 + file * 0.4);
          out.x[i] = lane.x + line;
          out.z[i] = sign * Math.max(z + 3, p.z * sign);
          if (z > edge) {
            const weight = (z - edge) / 12;
            out.x[i] += (p.x - out.x[i]) * weight;
            out.z[i] = sign * Math.max(z, p.z * sign);
          }
          out.gap[i] = 0.001;
          continue;
        }
        if (z > edge) continue;
        const side = x < 0 ? -1 : 1;
        const half = lane.half + 1;
        const desired = Math.max(0, Math.min(1, (side * offset) / lane.outer));
        const newX = side * (half + desired * (lane.outer - half));
        if (lane.split) {
          const to = Math.max(-1, Math.min(1, offset / lane.outer));
          if (z > lane.z + t.riverHalfWidth + 5) {
            // Keep a landing clear. Do not pull waiting people into the neck.
            if (Math.abs(x) > lane.outer + 2) continue;
            out.x[i] = lane.x + (x < 0 ? -1 : 1) * (lane.outer + 4);
            out.z[i] = sign * Math.max(z, lane.z + t.riverHalfWidth + 12);
          } else if (z < lane.z - t.riverHalfWidth - 3) continue;
          else {
            out.x[i] = lane.x + lane.half * (-1.15 + to * 0.88);
            out.z[i] = sign * (x > -0.45 ? z : Math.min(p.z * sign, z - 3));
          }
        } else {
          out.x[i] = lane.x + (Math.abs(offset) > lane.outer && side * offset > 0 ? offset : newX);
          out.z[i] = Math.abs(x) < half ? z * sign : p.z;
        }
        out.gap[i] = 0.001;
      }
    }
}
