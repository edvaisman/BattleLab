import type { BattleSimulation } from '../BattleSimulation.js';
import {
  AnimClipId,
  LifecycleState,
  MAX_PROJECTILES,
  unpackFormationIdx,
  unpackLifecycle,
  withLifecycle,
  type FormationRuntimeState as Group,
} from '../types.js';
import type { Equipment } from '@battlelab/scenario-schema';
import type { Company, MissionState } from './state.js';
import { record } from './state.js';
import { note } from './fieldState.js';
import { cosine, sine, distance2, heading } from './numeric.js';
import { RowLinks } from './links.js';
import { advanceFlights } from './flights.js';
import { PARTICIPATED, PLAYED } from './markers.js';
import { squareAmount } from './shape.js';

const active = (w: BattleSimulation, i: number) =>
  unpackLifecycle(w.identityPacked[i]) === LifecycleState.ALIVE && !w.mission!.carried[i];
function participating(g: Company, i: number, flags: Uint8Array) {
  if (!(flags[i] & PARTICIPATED)) {
    flags[i] |= PARTICIPATED;
    g.stats.engaged++;
  }
}

/** Pair membership follows the roster. Neither an absent, exhausted or
 * distant partner, nor a seat, can grant support to a moving member. */
export function partnerReady(w: BattleSimulation, f: Group, i: number, a: Float32Array) {
  const j = f.startAgentIdx + ((i - f.startAgentIdx) ^ 1);
  if (j >= f.startAgentIdx + f.initialCount || !active(w, j) || !w.ammo[j] || w.stamina[j] < 0.15)
    return false;
  const x = a[i * 4],
    z = a[i * 4 + 1],
    u = a[j * 4],
    v = a[j * 4 + 1];
  return (u - x) ** 2 + (v - z) ** 2 < 64 && w.terrain.barrierTime(x, z, u, v) === Infinity;
}

/** All quantities here are abstract game points. Source side, controller,
 * historical label and intended maneuver never enter the protection model. */
export function resolveImpact(
  attack: Equipment,
  defense: Equipment,
  power: number,
  frontal: boolean,
  guard: boolean,
  cohesion: number,
  energy: number,
  ranged: boolean,
  cover: number,
  braced: boolean,
) {
  const rating = defense.armor * (1 - attack.pierce);
  const protectedSide = defense.panel && frontal;
  const deflect = protectedSide
    ? defense.block * (guard ? 1.55 : 0.5) * (0.5 + 0.5 * cohesion) * (0.55 + 0.45 * energy)
    : 0;
  const obstruction = ranged ? 1 - 0.48 * Math.max(0, Math.min(1, cover)) : 1;
  const amount = (power * obstruction * 24) / (24 + rating);
  const mitigated = (amount * (1 - Math.min(0.85, deflect))) / (braced ? Math.max(1, defense.resistance) : 1);
  return { loss: Math.max(0, mitigated), saved: amount - mitigated };
}

export function impactReady(w: BattleSimulation, f: Group, g: Company, i: number) {
  if (
    !g.riding ||
    g.intent !== 'commit' ||
    g.field!.chargeStart < 0 ||
    w.tick - g.field!.chargeStart > 80 ||
    f.cohesion < 0.4 ||
    w.stamina[i] < 0.24 ||
    w.chargeTimer[i] < 0.25
  )
    return false;
  const a = w.kinematicsA,
    k = i * 4;
  return distance2(a[k + 2], a[k + 3]) > 3.5;
}

/** Resolve individual opportunities, then commit same-tick consequences.
 * Travel and walls share the world's swept collision solver with the
 * engineering fixture. This controller has its own eligibility, resource
 * accounting, timing, damage, readiness, fatigue and suppression rules. */
/** Local movement and contact resolution must agree on the same footprint.
 * A dismounted group keeps its stored kit, but can no longer use it. */
export function contactRange(g: Company, gear: Equipment) {
  if (g.profile.rider && !g.riding) return 1.85;
  return gear.stock && !g.riding ? 1.65 : gear.close;
}

export class CommandCombat {
  private readonly changes: Float32Array;
  private readonly largest: Float32Array;
  private readonly source: Int32Array;
  private readonly touched: Int32Array;
  private readonly links: RowLinks;
  private readonly exertion: Float32Array;
  private readonly stress: number[] = [];
  private readonly strain: number[] = [];
  private count = 0;
  constructor(n: number) {
    this.changes = new Float32Array(n);
    this.largest = new Float32Array(n);
    this.source = new Int32Array(n);
    this.touched = new Int32Array(n);
    this.links = new RowLinks(n);
    this.exertion = new Float32Array(n);
  }

  private effect(
    w: BattleSimulation,
    s: MissionState,
    flags: Uint8Array,
    i: number,
    source: number,
    dx: number,
    dz: number,
    power: number,
    ranged: boolean,
    shock = false,
  ) {
    if (!active(w, i)) return;
    const own = unpackFormationIdx(w.identityPacked[i]),
      from = unpackFormationIdx(w.identityPacked[source]);
    const g = s.groups[own],
      p = s.groups[from],
      f = w.formations[own],
      v = g.field!,
      h = p.field!;
    const yaw = w.kinematicsB[4 * i + 1];
    const front = sine(yaw) * dx + cosine(yaw) * dz > 0.42 * distance2(dx, dz);
    const steady = f.cohesion > 0.52 && g.drift < 1.7;
    const braced =
      shock &&
      front &&
      steady &&
      (g.intent === 'guard' || g.profile.role === 'block' || squareAmount(f) > 0.82);
    const { loss, saved } = resolveImpact(
      h.gear,
      v.gear,
      power,
      front,
      g.intent === 'guard',
      f.cohesion,
      w.stamina[i],
      ranged,
      w.terrain.getForestCover(w.kinematicsA[4 * i], w.kinematicsA[4 * i + 1]),
      braced,
    );
    if (!loss) return;
    if (shock) h.stats.shocks++;
    if (braced) v.stats.braced++;
    if (g.intent === 'guard') {
      if (front && saved > 0) {
        g.stats.blocks++;
        v.stats.deflected += saved;
      } else g.stats.exposed++;
    }
    if (
      !v.stats.contacts ||
      (shock && h.stats.shocks === 1) ||
      (g.intent === 'guard' && g.stats.blocks === 1 && saved > 0)
    ) {
      note(
        s,
        w.tick,
        own,
        'effect',
        (braced ? 'Braced' : shock ? 'Momentum' : ranged ? 'Ranged contact' : 'Close contact') +
          ' · ' +
          Math.round(loss) +
          ' HP' +
          (saved > 0 ? ' · ' + Math.round(saved) + ' prevented' : ''),
        i,
        source,
      );
    }
    v.stats.contacts++;
    v.stats.taken += loss;
    h.stats.damage += loss;
    v.lastImpact = w.tick;
    participating(g, i, flags);
    if (g.pressureUntil <= w.tick) g.pressureSince = w.tick;
    g.pressureUntil = w.tick + 42;
    const share = 1 / Math.max(5, g.active);
    // Local effects accumulate with the exposed share of the group.
    // All action choices on this tick read the same readiness. Publishing
    // stress here would favor whichever army happened to be listed first.
    this.stress[own] =
      (this.stress[own] ?? 0) + share * (ranged ? 1.6 : shock ? 2.9 : 0.6) * (0.38 + loss / 32);
    this.strain[own] = (this.strain[own] ?? 0) + share * Math.min(1, loss / 64);
    if (this.changes[i] === 0) this.touched[this.count++] = i;
    if (loss > this.largest[i]) {
      this.largest[i] = loss;
      this.source[i] = source;
    }
    this.changes[i] += loss;
  }

  /** Sample actual occupants at observed points. The next flight carries
   * only its initial velocity and effect. It cannot track the chosen member. */
  private fire(w: BattleSimulation, s: MissionState, f: Group, g: Company, i: number, j: number) {
    if (!g.field!.gear.stock) return false;
    const window = shotWindow(w, f, i);
    if (typeof window === 'string') {
      if (window === 'obstruction') w.mission!.coverTicks[f.index * 2] = w.tick;
      if (window === 'capacity') s.unserved++;
      return false;
    }
    const v = g.field!,
      e = v.gear,
      crew = g.crews[j >> 2],
      a = w.kinematicsA;
    const { other, x, z, tx, tz, dx, dz, motion } = window;
    const k = i * 4;
    const n = w.projCount++,
      q = n * 3,
      h = n * 4;
    w.projPos[q] = w.projPrev[q] = x;
    w.projPos[q + 1] = w.projPrev[q + 1] = w.kinematicsB[k] + 1.3;
    w.projPos[q + 2] = w.projPrev[q + 2] = z;
    // Fixed-seed scatter is indexed by the member and its own expenditure.
    // No extra random-stream draws when another group changes its mind.
    const paired = g.intent === 'rotate' && partnerReady(w, f, i, a);
    const scatter =
      (1 - f.cohesion) * 0.065 +
      v.stress * 0.052 +
      (1 - w.stamina[i]) * 0.04 +
      Math.min(1, motion / 5) * 0.065 +
      (paired ? 0.008 : e.volley === 'pulse' ? 0.026 : 0.041);
    const member = f.contest ? f.contest.drawStart + j : i;
    let bits = Math.imul(member + 17, 0x45d9f3b) ^ Math.imul(w.ammo[i], 0x27d4eb2d) ^ w.scenario.seed;
    bits = Math.imul(bits ^ (bits >>> 16), 0x45d9f3b);
    const angle = heading(dx, dz) + (bits / 2147483648) * scatter;
    w.projVel[q] = e.speed * sine(angle);
    w.projVel[q + 1] = 0;
    w.projVel[q + 2] = e.speed * cosine(angle);
    w.projMeta[h] = 0;
    w.projMeta[h + 1] = e.reach / e.speed;
    w.projMeta[h + 2] = e.effect * (0.7 + 0.3 * w.stamina[i]) * (1 - v.stress * 0.18);
    w.projMeta[h + 3] = i;
    w.projFlags[n] = f.armyId | (f.index << 16);
    w.ammo[i]--;
    g.tokens--;
    g.stats.spent++;
    if (g.intent === 'circle' && g.riding && v.front && v.front.distance > 6 && motion > 1.5)
      v.stats.harrying++;
    if (paired) v.stats.paired++;
    const linked = v.order.partner;
    if (
      linked >= 0 &&
      s.groups[linked].active &&
      s.groups[linked].pressureUntil >= w.tick &&
      distance2(tx - w.formations[linked].centroidX, tz - w.formations[linked].centroidZ) <=
        Math.max(9, w.formations[linked].width * 0.62)
    ) {
      v.stats.supported++;
      v.supportAt = w.tick;
      s.groups[linked].field!.coveredAt = w.tick;
    }
    if (crew) {
      crew.availableAt = w.tick + e.interval;
      crew.uses++;
      if (crew.stopped) crew.assisted = true;
    }
    if (g.stats.spent === 1)
      note(s, w.tick, f.index, 'act', e.volley + ' · ' + w.ammo[i] + ' remaining for member', i, other);
    v.shotsAt = w.tick;
    return true;
  }

  private act(w: BattleSimulation, s: MissionState, flags: Uint8Array) {
    const a = w.kinematicsA;
    for (const f of w.formations) {
      const g = s.groups[f.index],
        v = g.field!,
        e = v.gear;
      if (
        !f.aliveCount ||
        f.isRouting ||
        g.intent === 'wait' ||
        g.intent === 'return' ||
        g.intent === 'leave' ||
        g.intent === 'reform'
      )
        continue;
      if (g.profile.role === 'block') this.links.rebuild(w, f);
      for (let j = (w.tick + (f.contest?.ordinal ?? f.index)) & 3; j < f.initialCount; j += 4) {
        const i = f.startAgentIdx + j;
        if (!active(w, i) || w.attackCooldown[i] > 0) continue;
        const k = i * 4,
          x = a[k],
          z = a[k + 1];
        const ranged = this.fire(w, s, f, g, i, j);
        if (!ranged) {
          // Ranged groups have limited personal reactions. A cart or a
          // stationary support piece never participates as ordinary foot.
          if (
            g.profile.role === 'support' ||
            g.intent === 'recover' ||
            g.intent === 'prepare' ||
            (g.riding && g.profile.role === 'outrider' && g.tokens > 0)
          )
            continue;
          const reach = contactRange(g, e);
          const other = w.grid.findNearestEnemy(x, z, reach + 0.5, f.armyId ^ 1, a, w.identityPacked);
          if (other < 0 || !active(w, other)) continue;
          const dx = a[other * 4] - x,
            dz = a[other * 4 + 1] - z,
            d = distance2(dx, dz);
          if (d > reach || w.terrain.barrierTime(x, z, x + dx, z + dz) !== Infinity) continue;
          if (!g.riding) w.targetId[i] = other;
          const yaw = w.kinematicsB[k + 1];
          if (sine(yaw) * dx + cosine(yaw) * dz < 0.32 * d) continue;
          if (g.profile.role === 'block' && d > 2) {
            if (f.cohesion < 0.5 || !this.links.aligned(w, f, i)) {
              g.stats.brokenLinks++;
              continue;
            }
            g.stats.linked++;
          }
          const shock = impactReady(w, f, g, i);
          const power =
            e.impact *
            (0.6 + 0.4 * w.stamina[i]) *
            (0.72 + 0.28 * f.cohesion) *
            (shock ? e.momentum : 1) *
            (g.intent === 'guard' ? 0.65 : 1);
          this.effect(w, s, flags, other, i, -dx, -dz, power, false, shock);
          if (shock) w.chargeTimer[i] = 0;
          if (!g.stats.close)
            note(
              s,
              w.tick,
              f.index,
              'act',
              shock ? 'First momentum contact' : 'First close action',
              i,
              other,
            );
          g.stats.close++;
        }
        participating(g, i, flags);
        if (ranged) flags[i] |= PLAYED;
        v.stats.lastAction = w.tick;
        const cost = (ranged ? 0.023 : 0.04) * e.load * w.assumptions.fatigueRate;
        this.exertion[i] = cost;
        w.attackCooldown[i] =
          ((ranged ? e.interval : e.recovery) / 20) * (1 + v.stress * 0.65 + (1 - w.stamina[i]) * 0.42);
        if (!g.riding && g.intent !== 'guard') {
          w.animLive[k] = ranged ? AnimClipId.SHOOT : AnimClipId.ATTACK;
          w.animLive[k + 3] = -0.0001;
        }
      }
    }
  }

  step(w: BattleSimulation, s: MissionState, flags: Uint8Array) {
    advanceFlights(w, (i, source, dx, dz, power) => this.effect(w, s, flags, i, source, dx, dz, power, true));
    this.act(w, s, flags);
    for (const f of w.formations) {
      const g = s.groups[f.index],
        v = g.field!,
        a = f.index;
      v.stress = Math.min(1, v.stress + (this.stress[a] ?? 0));
      g.strain = Math.min(1, g.strain + (this.strain[a] ?? 0));
      this.stress[a] = this.strain[a] = 0;
      for (let j = (w.tick + (f.contest?.ordinal ?? a)) & 3; j < f.initialCount; j += 4) {
        const i = f.startAgentIdx + j;
        if (this.exertion[i]) {
          w.stamina[i] = Math.max(0, w.stamina[i] - this.exertion[i]);
          this.exertion[i] = 0;
        }
      }
    }
    for (let k = 0; k < this.count; k++) {
      const i = this.touched[k],
        source = this.source[i],
        loss = this.changes[i];
      this.changes[i] = this.largest[i] = 0;
      const f = w.formations[unpackFormationIdx(w.identityPacked[i])],
        g = s.groups[f.index];
      const other = w.formations[unpackFormationIdx(w.identityPacked[source])];
      s.groups[other.index].stats.marked++;
      w.hp[i] = Math.max(0, w.hp[i] - loss);
      if (w.hp[i] > 0) continue;
      w.identityPacked[i] = withLifecycle(w.identityPacked[i], LifecycleState.DYING);
      w.kinematicsA[i * 4 + 2] = w.kinematicsA[i * 4 + 3] = 0;
      w.agentKills[source]++;
      other.kills++;
      f.deaths++;
      f.aliveCount--;
      g.active--;
      g.tokens -= w.ammo[i];
      g.field!.lossTick = w.tick;
      if (f.deaths === 1) {
        note(
          s,
          w.tick,
          f.index,
          'effect',
          'First loss after ' + g.field!.stats.contacts + ' contacts',
          i,
          source,
        );
        record(s, w.tick, f.index, 'tag', 'First loss · member ' + (i + 1));
      }
    }
    this.count = 0;
    s.peakActiveMarkers = Math.max(s.peakActiveMarkers, w.projCount);
  }
}

/** Read only. Shared by the live resolver and individual audit. Group sight
 * proposes candidate points. Execution needs a visible, living occupant in
 * the acting member's arc now. No token or cooldown is spent on a refusal. */
export function shotWindow(w: BattleSimulation, f: Group, i: number) {
  const g = w.mission?.current.groups[f.index],
    v = g?.field,
    j = i - f.startAgentIdx;
  if (!v || !g || j < 0 || j >= f.initialCount || !v.gear.stock) return 'unsupported';
  if (!active(w, i) || f.isRouting) return 'inactive';
  if (!w.ammo[i]) return 'empty';
  if (!g.released && g.intent !== 'hold') return 'reserve';
  if (w.attackCooldown[i] > 0) return 'cooldown';
  if (
    g.intent === 'return' ||
    g.intent === 'guard' ||
    g.intent === 'wait' ||
    g.intent === 'recover' ||
    g.intent === 'leave' ||
    g.intent === 'reform'
  )
    return 'order';
  if (!g.riding && g.profile.rider) return 'dismounted';
  if (!g.contact?.seen || w.tick - g.contact.tick > 12 || v.aim.length === 0) return 'no-sighting';
  const crew = g.crews[j >> 2],
    e = v.gear;
  if (crew && (crew.active < 2 || crew.operator !== (j & 3) || crew.ready < 20 || crew.availableAt > w.tick))
    return 'crew';
  const a = w.kinematicsA,
    k = i * 4,
    x = a[k],
    z = a[k + 1];
  if (g.intent === 'rotate' && (j & 1) === v.movingPair && partnerReady(w, f, i, a)) return 'moving-partner';
  const motion = distance2(a[k + 2], a[k + 3]);
  if ((e.volley === 'bow' && motion > 1.35) || (e.volley === 'support' && motion > 0.72)) return 'settling';
  if (w.projCount >= MAX_PROJECTILES) return 'capacity';
  const yaw = w.kinematicsB[k + 1],
    sn = sine(yaw),
    cs = cosine(yaw);
  let best = Infinity,
    point: null | { x: number; z: number } = null;
  let refused = 'range';
  for (const pt of v.aim) {
    const u = pt.x - x,
      b = pt.z - z,
      d = u * u + b * b;
    if (d >= best || d > (e.reach + 4) ** 2) continue;
    if (!g.riding && sn * u + cs * b < Math.sqrt(d) * 0.1) {
      refused = 'facing';
      continue;
    }
    if (w.terrain.barrierTime(x, z, pt.x, pt.z) !== Infinity) {
      refused = 'obstruction';
      continue;
    }
    point = pt;
    best = d;
  }
  if (!point) return refused;
  const other = w.grid.findNearestEnemy(point.x, point.z, 4, f.armyId ^ 1, a, w.identityPacked);
  if (other < 0 || !active(w, other)) return 'lost';
  const tx = a[other * 4],
    tz = a[other * 4 + 1],
    dx = tx - x,
    dz = tz - z,
    d = distance2(dx, dz);
  if (d < 2 || d > e.reach) return 'range';
  if (!g.riding && sn * dx + cs * dz < d * 0.1) return 'facing';
  if (w.terrain.barrierTime(x, z, tx, tz) !== Infinity) return 'obstruction';
  // The first few board units of a direct action need clear space.
  // Adjacent groups can obstruct each other even with friendly fire off.
  // A bow arc can clear its own files. A pulse needs a gap between neighbors.
  if (e.volley !== 'mounted') {
    let blocked = false;
    const side = f.armyId;
    w.grid.forEachInRadius(x, z, 3.5, 1 << side, 24, (j) => {
      if (blocked || j === i || !active(w, j)) return;
      const group = unpackFormationIdx(w.identityPacked[j]);
      if (w.formations[group].armyId !== side || (group === f.index && e.volley !== 'pulse')) return;
      const u = a[j * 4] - x,
        b = a[j * 4 + 1] - z;
      const ahead = (u * dx + b * dz) / d;
      if (
        ahead > 0 &&
        ahead < Math.min(d, 3.25) &&
        Math.abs(u * dz - b * dx) < d * w.kinematicsB[j * 4 + 2] * 0.84
      )
        blocked = true;
    });
    if (blocked) return 'crowded';
  }
  return { other, x, z, tx, tz, dx, dz, motion };
}
