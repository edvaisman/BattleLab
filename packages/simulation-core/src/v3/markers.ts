import { occupant } from './knowledge.js';
import { specialist } from './roles.js';
import { RowLinks } from './links.js';
import { squareAmount } from './shape.js';
import { distance2, sine, cosine } from './numeric.js';
import type { BattleSimulation } from '../BattleSimulation.js';
import {
  LifecycleState,
  MAX_PROJECTILES,
  unpackArmyId,
  unpackFormationIdx,
  unpackLifecycle,
  withLifecycle,
  AnimClipId,
} from '../types.js';
import { record, type Company, type MissionState } from './state.js';

export const VISITED = 1,
  PARTICIPATED = 2,
  PLAYED = 4,
  IN_RANGE = 8;
const active = (w: BattleSimulation, i: number) =>
  unpackLifecycle(w.identityPacked[i]) === LifecycleState.ALIVE && !w.mission?.carried[i];

/** The board uses moving color tokens. Solve relative motion over one
 * normalized step so passing through an avatar also counts as contact. */
export function firstTouch(x: number, z: number, dx: number, dz: number, r: number) {
  const c = x * x + z * z - r * r;
  if (c <= 0) return 0;
  const a = dx * dx + dz * dz,
    b = x * dx + z * dz;
  if (a === 0 || b >= 0) return Infinity;
  const d = b * b - a * c;
  if (d < 0) return Infinity;
  const t = c / (-b + Math.sqrt(d));
  return t <= 1 ? t : Infinity;
}
export function canPlay(g: Company, participant: number, remaining: number, cooldown: number, tick: number) {
  if (cooldown > 0 || remaining === 0 || !g.contact?.seen || tick - g.contact.tick > 12) return false;
  if (
    !g.profile.stock ||
    g.intent === 'leave' ||
    g.intent === 'wait' ||
    g.intent === 'guard' ||
    g.intent === 'reform'
  )
    return false;
  const c = g.crews[participant >> 2];
  if (c) return c.active >= 2 && c.operator === (participant & 3) && c.ready >= 20 && c.availableAt <= tick;
  if (g.profile.role === 'team' && g.active > 1 && (participant & 1) !== (Math.floor(tick / 30) & 1))
    return false;
  return true;
}
export function panelCovers(angle: number, dx: number, dz: number) {
  return sine(angle) * dx + cosine(angle) * dz > Math.sqrt(dx * dx + dz * dz) * 0.45;
}
function markParticipation(g: Company, i: number, flags: Uint8Array) {
  if (!(flags[i] & PARTICIPATED)) {
    g.stats.engaged++;
    flags[i] |= PARTICIPATED;
  }
}

/** Collect same-tick consequences before committing them. There is no
 * roster-order knockout advantage and a piece removed last tick cannot play. */
export class MarkerGame {
  private readonly changes: Float32Array;
  private readonly source: Int32Array;
  private readonly touched: Int32Array;
  private count = 0;
  private readonly links: RowLinks;
  constructor(n: number) {
    this.links = new RowLinks(n);
    this.changes = new Float32Array(n);
    this.source = new Int32Array(n);
    this.touched = new Int32Array(n);
  }
  private touch(
    w: BattleSimulation,
    s: MissionState,
    flags: Uint8Array,
    i: number,
    source: number,
    dx: number,
    dz: number,
    pulse: boolean,
  ) {
    if (!active(w, i)) return;
    const group = unpackFormationIdx(w.identityPacked[i]),
      g = s.groups[group];
    const from = s.groups[unpackFormationIdx(w.identityPacked[source])];
    markParticipation(g, i, flags);
    if (g.pressureUntil <= w.tick) g.pressureSince = w.tick;
    g.pressureUntil = w.tick + 52;
    const share = 1 / Math.max(4, g.active);
    if (g.intent === 'guard' && g.profile.panel && panelCovers(w.kinematicsB[i * 4 + 1], dx, dz)) {
      g.strain = Math.min(1, g.strain + 0.08 * share);
      g.stats.blocks++;
      if (g.stats.blocks === 1) record(s, w.tick, group, 'tag', 'Guard panel stopped a marker');
      return;
    }
    if (g.intent === 'guard' && g.profile.panel) g.stats.exposed++;
    g.strain = Math.min(1, g.strain + 0.31 * share);
    // Each member has a small number of abstract game lives.
    const loss = pulse ? 0.32 : from.intent === 'commit' ? 0.54 : 0.24;
    if (!this.changes[i]) {
      this.touched[this.count++] = i;
      this.source[i] = source;
    }
    this.changes[i] += w.maxHp[i] * loss;
  }

  private play(w: BattleSimulation, s: MissionState, flags: Uint8Array) {
    const a = w.kinematicsA;
    for (const f of w.formations) {
      const g = s.groups[f.index],
        p = g.profile;
      if (
        !f.aliveCount ||
        f.isRouting ||
        g.intent === 'wait' ||
        g.intent === 'reform' ||
        g.intent === 'leave'
      )
        continue;
      const c = g.tokens && g.contact?.seen ? occupant(w, f, g.contact) : undefined;
      if (p.role === 'block') this.links.rebuild(w, f);
      for (let j = (w.tick + f.index) & 3; j < f.initialCount; j += 4) {
        const i = f.startAgentIdx + j;
        if (!active(w, i) || w.attackCooldown[i] > 0) continue;
        const k = i * 4,
          x = a[k],
          z = a[k + 1];
        if (c && canPlay(g, j, w.ammo[i], w.attackCooldown[i], w.tick)) {
          const dx = c.x - x,
            dz = c.z - z,
            d = distance2(dx, dz);
          if (d > 2 && d <= p.reach && w.terrain.barrierTime(x, z, c.x, c.z) === Infinity) {
            if (w.projCount >= MAX_PROJECTILES) {
              s.unserved++;
              continue;
            }
            const n = w.projCount++,
              q = n * 3;
            const speed = 25;
            w.projPos[q] = w.projPrev[q] = x;
            w.projPos[q + 1] = w.projPrev[q + 1] = w.kinematicsB[k] + 1.3;
            w.projPos[q + 2] = w.projPrev[q + 2] = z;
            w.projVel[q] = (speed * dx) / d;
            w.projVel[q + 1] = 0;
            w.projVel[q + 2] = (speed * dz) / d;
            w.projMeta[n * 4] = 0;
            w.projMeta[n * 4 + 1] = p.reach / speed;
            w.projMeta[n * 4 + 2] = 0;
            w.projMeta[n * 4 + 3] = i;
            w.projFlags[n] = f.armyId | (f.index << 16);
            w.ammo[i]--;
            g.tokens--;
            g.stats.spent++;
            const crew = g.crews[j >> 2];
            if (crew) {
              crew.availableAt = w.tick + p.interval;
              crew.uses++;
              if (crew.stopped) crew.assisted = true;
            }
            markParticipation(g, i, flags);
            flags[i] |= PLAYED;
            if (!g.riding) {
              w.animLive[k] = AnimClipId.SHOOT;
              w.animLive[k + 3] = -0.0001;
            }
            w.attackCooldown[i] = p.interval / 20;
            continue;
          }
        }
        if (specialist(p) || g.intent === 'guard' || g.intent === 'recover' || g.intent === 'prepare')
          continue;
        // Physical contact is local even when flags are no longer visible.
        const reach = p.role === 'block' && f.cohesion > 0.55 ? p.reach : p.rider && g.riding ? 3.5 : 2.45;
        const other = w.grid.findNearestEnemy(x, z, reach + 1, f.armyId ^ 1, a, w.identityPacked);
        if (other < 0 || !active(w, other)) continue;
        const dx = a[other * 4] - x,
          dz = a[other * 4 + 1] - z;
        if (dx * dx + dz * dz > reach * reach || w.terrain.barrierTime(x, z, x + dx, z + dz) < Infinity)
          continue;
        if (p.role === 'block' && sine(f.facing) * dx + cosine(f.facing) * dz < 0) continue;
        if (p.role === 'block' && dx * dx + dz * dz > 2.45 ** 2) {
          if (!this.links.aligned(w, f, i)) {
            g.stats.brokenLinks++;
            continue;
          }
        }
        if (f.alternate) {
          const yaw = w.kinematicsB[k + 1];
          if (sine(yaw) * dx + cosine(yaw) * dz < 0) {
            g.stats.turnedAway++;
            continue;
          }
        }
        // A foot member may turn to acknowledge a neighboring player.
        // This local cue is not a destination, a remote target or an event.
        if (!g.riding) {
          w.targetId[i] = other;
          const yaw = w.kinematicsB[k + 1];
          if (sine(yaw) * dx + cosine(yaw) * dz < 0.4 * distance2(dx, dz)) continue;
        }
        if (p.role === 'block' && dx * dx + dz * dz > 2.45 ** 2) g.stats.linked++;
        if (f.alternate && squareAmount(f) > 0.9) g.stats.squareTouches++;
        this.touch(w, s, flags, other, i, -dx, -dz, false);
        markParticipation(g, i, flags);
        g.stats.close++;
        w.attackCooldown[i] = p.interval / 20;
        if (!g.riding) {
          w.animLive[k] = AnimClipId.ATTACK;
          w.animLive[k + 3] = -0.0001;
        }
      }
    }
  }

  private integrate(w: BattleSimulation, s: MissionState, flags: Uint8Array) {
    const pos = w.projPos,
      vel = w.projVel,
      meta = w.projMeta;
    const now = w.kinematicsA,
      prev = w.prevPose;
    let write = 0;
    for (let n = 0; n < w.projCount; n++) {
      const q = n * 3,
        k = n * 4,
        source = meta[k + 3],
        side = w.projFlags[n] & 1;
      const x = pos[q],
        z = pos[q + 2],
        dt = Math.min(0.05, meta[k + 1] - meta[k]);
      const dx = vel[q] * dt,
        dz = vel[q + 2] * dt;
      let time = w.terrain.barrierTime(x, z, x + dx, z + dz, 0.12),
        other = -1;
      const span = distance2(dx, dz);
      // Grid buckets are those from the start of the tick. Cover the entire step,
      // including length beyond the first bucket. No candidate cap for contact.
      w.grid.forEachInRadius(x + dx * 0.5, z + dz * 0.5, span * 0.5 + 4, 3, Infinity, (i) => {
        if (i === source || !active(w, i)) return;
        const friendly = unpackArmyId(w.identityPacked[i]) === side;
        if (friendly && !w.assumptions.friendlyFire) return;
        const j = i * 4;
        const t = firstTouch(
          x - prev[j],
          z - prev[j + 1],
          dx - (now[j] - prev[j]) * (dt * 20),
          dz - (now[j + 1] - prev[j + 1]) * (dt * 20),
          w.kinematicsB[j + 2] + 0.2,
        );
        if (t < time) {
          other = i;
          time = t;
        }
      });
      if (other !== -1) this.touch(w, s, flags, other, source, -dx, -dz, true);
      if (time <= 1 || meta[k] + dt + 1e-7 >= meta[k + 1]) continue;
      const out = write * 3;
      w.projPrev[out] = x;
      w.projPrev[out + 1] = pos[q + 1];
      w.projPrev[out + 2] = z;
      pos[out] = x + dx;
      pos[out + 1] = w.terrain.getHeight(x + dx, z + dz) + 1.3;
      pos[out + 2] = z + dz;
      if (write !== n) {
        vel.copyWithin(out, q, q + 3);
        meta.copyWithin(write * 4, k, k + 4);
        w.projFlags[write] = w.projFlags[n];
      }
      meta[write * 4] += dt;
      write++;
    }
    w.projCount = write;
  }

  step(w: BattleSimulation, s: MissionState, flags: Uint8Array) {
    // Markers already on the board move over the elapsed interval. New
    // markers come from the end pose and first advance on the next tick.
    // Commit all consequences together after both sides have played.
    this.integrate(w, s, flags);
    this.play(w, s, flags);
    s.peakActiveMarkers = Math.max(s.peakActiveMarkers, w.projCount);
    for (let k = 0; k < this.count; k++) {
      const i = this.touched[k],
        j = this.source[i];
      w.hp[i] = Math.max(0, w.hp[i] - this.changes[i]);
      this.changes[i] = 0;
      const mine = unpackFormationIdx(w.identityPacked[i]),
        other = unpackFormationIdx(w.identityPacked[j]);
      s.groups[other].stats.marked++;
      if (w.hp[i] > 0) continue;
      w.identityPacked[i] = withLifecycle(w.identityPacked[i], LifecycleState.DYING);
      w.kinematicsA[i * 4 + 2] = w.kinematicsA[i * 4 + 3] = 0;
      w.agentKills[j]++;
      w.formations[other].kills++;
      const f = w.formations[mine];
      f.deaths++;
      f.aliveCount--;
      const g = s.groups[mine];
      g.active--;
      g.tokens -= w.ammo[i];
      if (f.deaths === 1) record(s, w.tick, mine, 'tag', 'First member out of play');
    }
    this.count = 0;
  }
}
