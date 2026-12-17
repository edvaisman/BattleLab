import { isProfileRules } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../BattleSimulation.js';
import {
  AnimClipId,
  LifecycleState,
  unpackArmyId,
  unpackFormationIdx,
  unpackLifecycle,
  type FormationRuntimeState as Group,
} from '../types.js';
import { MEMORY_TICKS } from './knowledge.js';
import { cosine, sine, heading, distance2 } from './numeric.js';
import { record, type MissionState } from './state.js';
import { note } from './fieldState.js';

interface Sample {
  x: number;
  z: number;
  rank: number;
  group: number;
  d: number;
  firing: boolean;
}

/** Each sector retains one actual visible position. Reduce the observations
 * on the facing side of the closest contact to an occupied front, not a
 * rendezvous at an opposing centroid. Hidden roster size is never consulted. */
export function observeFront(w: BattleSimulation, s: MissionState, f: Group) {
  const g = s.groups[f.index],
    v = g.field!,
    old = g.contact;
  const bins: (Sample | undefined)[] = new Array(24);
  const x = f.centroidX,
    z = f.centroidZ,
    a = w.kinematicsA,
    t = w.terrain;
  const other = 1 - f.armyId;
  let nearest: Sample | undefined;
  v.aim.length = 0;
  v.front = null;
  const scan = (eyeX: number, eyeZ: number, reach: number) =>
    w.grid.forEachInRadius(eyeX, eyeZ, reach, 1 << other, 6, (i) => {
      const packed = w.identityPacked[i];
      if (
        unpackArmyId(packed) !== other ||
        unpackLifecycle(packed) !== LifecycleState.ALIVE ||
        w.mission!.carried[i]
      )
        return;
      const u = a[i * 4],
        p = a[i * 4 + 1],
        dx = u - x,
        dz = p - z;
      const d = distance2(dx, dz);
      const seenFrom = distance2(u - eyeX, p - eyeZ);
      if (seenFrom > reach || seenFrom > 68 - 30 * Math.min(1, t.getForestCover(u, p))) return;
      const index = (Math.floor((heading(dx, dz) / Math.PI + 1) * 12) + 24) % 24;
      const group = unpackFormationIdx(packed),
        rank = d * (old?.group === group ? 0.88 : 1);
      if ((bins[index]?.rank ?? Infinity) <= rank || t.barrierTime(eyeX, eyeZ, u, p) !== Infinity) return;
      const point = { x: u, z: p, rank, group, d, firing: w.animLive[4 * i] === AnimClipId.SHOOT };
      bins[index] = point;
      if (!nearest || rank < nearest.rank) nearest = point;
    }, isProfileRules(w.scenario.mission?.commandRules) ? w.identityPacked : undefined);
  scan(x, z, 68);
  // A long line can extend beyond the sight of its own center. Sample up
  // to two real observers on opposite files. Positions never authorize an
  // action on their own. Each participant still needs its own unobstructed
  // action window and a current occupant.
  if (g.tokens && !g.profile.rider && f.width > v.gear.reach * 0.75) {
    const sn = sine(f.facing),
      cs = cosine(f.facing);
    let left = -1,
      right = -1,
      lo = 0,
      hi = 0;
    for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
      if (unpackLifecycle(w.identityPacked[i]) !== LifecycleState.ALIVE || w.mission!.carried[i]) continue;
      const dx = a[i * 4] - x,
        dz = a[i * 4 + 1] - z;
      const along = dx * cs - dz * sn;
      if (Math.abs(along) > f.width * 0.65) continue;
      const forward = dx * sn + dz * cs;
      if (forward < 0 || forward > f.depth * 0.7 + 3) continue;
      if (along - forward * 0.4 < lo) {
        lo = along - forward * 0.4;
        left = i;
      }
      if (along + forward * 0.4 > hi) {
        hi = along + forward * 0.4;
        right = i;
      }
    }
    if (left >= 0) scan(a[left * 4], a[left * 4 + 1], Math.min(68, v.gear.reach + 6));
    if (right >= 0 && right !== left) scan(a[right * 4], a[right * 4 + 1], Math.min(68, v.gear.reach + 6));
  }
  if (!nearest) {
    if (old?.seen) {
      old.seen = false;
      g.stats.lost++;
      record(s, w.tick, f.index, 'lost', 'Lost sight of opposing group');
    }
    if (old && w.tick - old.tick >= MEMORY_TICKS) {
      g.contact = null;
      g.stats.expired++;
    }
    return;
  }
  const selected = nearest,
    visible = s.groups[selected.group];
  const same = old?.seen && old.group === selected.group;
  if (!same) {
    if (!g.stats.observed)
      note(s, w.tick, f.index, 'observe', 'First occupied front in view', undefined, selected.group);
    g.stats.observed++;
    record(s, w.tick, f.index, 'contact', 'Opposing members in view');
  }
  // Smooth the facing using a short section of the observed front.
  // The nearest point itself stays available to the action validator.
  const angle = heading(selected.x - x, selected.z - z),
    sn = sine(angle),
    cs = cosine(angle);
  let sumX = 0,
    sumZ = 0,
    count = 0,
    left = 0,
    right = 0,
    fire = false;
  for (const q of bins) {
    if (!q) continue;
    v.aim.push({ x: q.x, z: q.z });
    const dx = q.x - x,
      dz = q.z - z;
    if (q.d > selected.d + Math.max(7, Math.min(20, f.width * 0.46)) || dx * sn + dz * cs < q.d * 0.35)
      continue;
    const cross = dx * cs - dz * sn;
    left = Math.min(left, cross);
    right = Math.max(right, cross);
    sumX += q.x;
    sumZ += q.z;
    count++;
    if (q.firing) fire = true;
  }
  v.front = {
    x: count ? sumX / count : selected.x,
    z: count ? sumZ / count : selected.z,
    span: right - left,
    count,
    firing: fire,
    distance: selected.d,
  };
  g.contact = {
    group: selected.group,
    tick: w.tick,
    x: selected.x,
    z: selected.z,
    seen: true,
    signal: visible.profile.stock > 0,
    mounted: visible.riding,
    firstSeen: same ? old.firstSeen : w.tick,
  };
}

/** Shared communication is a short lived observation, never an order to
 * act on an empty coordinate. The endpoint is rechecked at execution. */
export function hasFieldAction(w: BattleSimulation, f: Group) {
  const g = w.mission!.current.groups[f.index],
    v = g.field!;
  if (!g.tokens || !v.front || !g.contact?.seen || w.tick - g.contact.tick > 12) return false;
  const a = w.kinematicsA;
  for (let j = 0; j < f.initialCount; j++) {
    const i = f.startAgentIdx + j;
    if (!w.ammo[i] || w.mission!.carried[i] || unpackLifecycle(w.identityPacked[i]) !== LifecycleState.ALIVE)
      continue;
    const crew = g.crews[j >> 2];
    if (crew && (crew.active < 2 || crew.operator !== (j & 3))) continue;
    for (const point of v.aim) {
      const x = a[i * 4],
        z = a[i * 4 + 1],
        d = distance2(x - point.x, z - point.z);
      if (d > 2 && d <= g.profile.reach && w.terrain.barrierTime(x, z, point.x, point.z) === Infinity)
        return true;
    }
  }
  return false;
}
