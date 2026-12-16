import { distance2, sine, cosine, heading } from './numeric.js';
import type { BattleSimulation } from '../BattleSimulation.js';
import { stepAngleToward } from '../formationMath.js';
import {
  AnimClipId,
  LifecycleState,
  unpackLifecycle,
  unpackArmyId,
  unpackFormationIdx,
  type FormationRuntimeState as Group,
} from '../types.js';
import { record, type Company, type MissionState, type Crew } from './state.js';

const alive = (w: BattleSimulation, i: number) =>
  unpackLifecycle(w.identityPacked[i]) === LifecycleState.ALIVE;
function unseat(w: BattleSimulation, g: Company, c: Crew, carried: Uint8Array) {
  if (c.passenger < 0) return;
  const i = c.passenger;
  carried[i] = 0;
  // Stand up where the seat was. Normal movement resumes on the next tick.
  w.kinematicsA[i * 4 + 2] = w.kinematicsA[i * 4 + 3] = 0;
  c.passenger = -1;
  c.boardAfter = w.tick + 120;
  g.stats.unloaded++;
}
function seat(w: BattleSimulation, g: Company, c: Crew, carried: Uint8Array) {
  const id = c.first + 3,
    k = id * 4,
    a = w.kinematicsA;
  if (c.passenger < 0) {
    if (
      w.tick < c.boardAfter ||
      !alive(w, id) ||
      c.operator === 3 ||
      distance2(a[k] - c.x, a[k + 1] - c.z) > 0.7
    )
      return;
    c.passenger = id;
    carried[id] = 1;
    g.stats.loaded++;
  }
  a[k] = c.x;
  a[k + 1] = c.z;
  a[k + 2] = c.speed * sine(c.angle);
  a[k + 3] = c.speed * cosine(c.angle);
  w.kinematicsB[k] = w.terrain.getHeight(c.x, c.z);
  w.kinematicsB[k + 1] = c.angle;
  w.animLive[k] = AnimClipId.IDLE;
}

/** The driver and the relay are separate game abilities. The reserve may
 * travel in the seat. A busy seat never supplies a free fourth operator. */
export function updateCrews(w: BattleSimulation, s: MissionState, f: Group, carried: Uint8Array) {
  const g = s.groups[f.index],
    a = w.kinematicsA;
  for (const c of g.crews) {
    const riding =
      w.scenario.mission!.district &&
      !g.contact?.seen &&
      g.released &&
      !f.isRouting &&
      f.movement.speed > 0.15 &&
      g.intent !== 'hold' &&
      g.intent !== 'reform' &&
      g.intent !== 'wait';
    if (!riding || (c.passenger >= 0 && !alive(w, c.passenger))) unseat(w, g, c, carried);
    let n = 0,
      x = 0,
      z = 0,
      mask = 0,
      stock = 0;
    for (let j = 0; j < 4; j++) {
      const i = c.first + j,
        k = i * 4;
      if (
        !alive(w, i) ||
        carried[i] ||
        (a[k] - c.x) ** 2 + (a[k + 1] - c.z) ** 2 > 144 ||
        w.terrain.barrierTime(c.x, c.z, a[k], a[k + 1]) !== Infinity
      )
        continue;
      x += a[k];
      z += a[k + 1];
      n++;
      mask |= 1 << j;
      if (w.ammo[i]) stock |= 1 << j;
    }
    if (n < 2 && c.passenger >= 0) {
      unseat(w, g, c, carried);
      if (alive(w, c.first + 3)) {
        n++;
        mask |= 8;
        x += c.x;
        z += c.z;
        if (w.ammo[c.first + 3]) stock |= 8;
      }
    }
    const was = c.active >= 2;
    if (was && n < 2) {
      g.stats.abandoned++;
      record(s, w.tick, f.index, 'crew', 'Platform parked. Fewer than two staff nearby.');
    } else if (!was && n >= 2) record(s, w.tick, f.index, 'crew', 'Two staff have rejoined the platform.');
    c.active = n;
    const old = c.operator;
    c.driver = mask & 2 ? 1 : mask & 4 ? 2 : -1;
    c.stopped = c.driver < 0 || n < 2;
    // When parked any stocked member may take the relay. A change of
    // operator never resets the platform's own recovery interval.
    const candidates = stock || mask;
    if (n < 2) c.operator = -1;
    else if (old < 0 || !(candidates & (1 << old))) {
      c.operator = 31 - Math.clz32(candidates & -candidates);
      g.stats.replacements++;
    }
    if (n < 2) {
      c.speed = 0;
      c.ready = 0;
      c.stalled++;
      continue;
    }
    const dx = x / n - c.x,
      dz = z / n - c.z,
      d = distance2(dx, dz);
    if (!c.stopped && d > 0.24) c.angle = stepAngleToward(c.angle, heading(dx, dz), 0.09);
    const sin = sine(c.angle),
      cos = cosine(c.angle);
    const pace = Math.min(4.6, Math.max(0, (dx * sin + dz * cos) * 3.5));
    c.speed = c.stopped ? 0 : Math.min(c.speed + 0.24, Math.max(c.speed - 0.44, pace));
    if (c.speed > 0) {
      const dest = w.terrain.resolveObstacles(
        c.x + sin * c.speed * 0.05,
        c.z + cos * c.speed * 0.05,
        1.65,
        c.z,
        c.x,
        true,
      );
      if (distance2(dest.x - c.x, dest.z - c.z) <= 0.3) {
        c.x = dest.x;
        c.z = dest.z;
      }
      if (dest.hitObstacle) {
        c.stalled++;
        c.speed = 0;
      }
    }
    c.ready = c.speed < 0.9 ? Math.min(20, c.ready + 1) : 0;
    if (riding && !c.stopped && (c.passenger >= 0 || c.active >= 3)) {
      const empty = c.passenger < 0;
      seat(w, g, c, carried);
      if (empty && c.passenger >= 0) c.active--;
    } else unseat(w, g, c, carried);
  }
}

/** One explicit, short local transfer per relief group per second. There
 * is no replenishment. The same stock would otherwise be available to play. */
export function shareTokens(w: BattleSimulation, s: MissionState, f: Group, carried: Uint8Array) {
  const g = s.groups[f.index];
  if (
    !w.scenario.mission!.district ||
    w.tick % 20 !== (f.contest?.ordinal ?? f.index) % 20 ||
    !g.released ||
    w.deployment.formations[f.index].duty !== 'relief' ||
    f.isRouting ||
    !g.tokens
  )
    return;
  let donor = -1;
  for (let j = 0; j < f.initialCount; j++) {
    const i = f.startAgentIdx + ((j + Math.floor(w.tick / 20)) % f.initialCount);
    if (alive(w, i) && !carried[i] && w.ammo[i] >= 3) {
      donor = i;
      break;
    }
  }
  if (donor < 0) return;
  const a = w.kinematicsA,
    x = a[donor * 4],
    z = a[donor * 4 + 1];
  let target = -1,
    best = Infinity;
  w.grid.forEachInRadius(x, z, 10, 1 << f.armyId, 12, (i) => {
    const id = w.identityPacked[i];
    if (!alive(w, i) || carried[i] || unpackArmyId(id) !== f.armyId) return;
    const index = unpackFormationIdx(id),
      other = s.groups[index];
    if (index === f.index || w.deployment.formations[index].duty === 'relief' || !other.profile.stock) return;
    const max = Math.round((other.profile.stock * w.scenario.mission!.stock) / 100);
    if (w.ammo[i] >= max - 1) return;
    const d = (x - a[i * 4]) ** 2 + (z - a[i * 4 + 1]) ** 2;
    const cost = d + 100 * w.ammo[i];
    if (d > 100 || cost >= best || w.terrain.barrierTime(x, z, a[i * 4], a[i * 4 + 1]) !== Infinity) return;
    target = i;
    best = cost;
  });
  if (target < 0) return;
  const other = unpackFormationIdx(w.identityPacked[target]),
    receiver = s.groups[other];
  w.ammo[donor] -= 2;
  g.tokens -= 2;
  g.stats.donated += 2;
  w.ammo[target] += 2;
  receiver.tokens += 2;
  receiver.stats.received += 2;
  g.stats.transferredAt = receiver.stats.transferredAt = w.tick;
  record(s, w.tick, f.index, 'transfer', 'Two tokens delivered to group ' + (other + 1));
}
