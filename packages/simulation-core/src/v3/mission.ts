import { type Directive, type Mission } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../BattleSimulation.js';
import type { FormationMovement } from '../maneuver.js';
import {
  LifecycleState,
  unpackLifecycle,
  withLifecycle,
  type FormationRuntimeState as Group,
} from '../types.js';
import { stepAngleToward } from '../formationMath.js';
import { inZone, scoreTick, resultText, type Pair } from './objective.js';
import { MarkerGame, VISITED, IN_RANGE } from './markers.js';
import { direct, guide } from './orders.js';
import { findPaths } from './paths.js';
import { Council, profile } from './policy.js';
import { company, initialState, record, type MissionState } from './state.js';

function gateOpen(w: BattleSimulation, s: MissionState, id: number) {
  const t = w.terrain,
    g = t.fortifications[id];
  if (!g || g.breached) return;
  t.damageFortification(id, g.maxHp);
  s.gateChanged = w.tick;
  s.routeVersion++;
  record(s, w.tick, -1, 'gate', g.isGate ? 'The gate is open' : 'A second entrance is open');
}
function start(w: BattleSimulation, m: Mission) {
  const initial: Pair = [0, 0];
  const places = w.deployment.formations;
  const groups = places.map((place, i) => {
    const f = w.formations[i],
      a = f.armyId;
    initial[a] += f.initialCount;
    const own = places.filter((p) => p.armyId === a).sort((a, b) => a.x - b.x || a.z - b.z);
    const row = Math.floor(Math.abs(place.z - m.z) / 35) % 3;
    // Derive slots using own deployment only. The opponent's formation and
    // position may be unknown. No group seeks the same point as the whole army.
    const lane = ((own.indexOf(place) + 0.5) / own.length - 0.5) * 2;
    let x = m.x + lane * m.radius * 0.87,
      z = m.z + (a === 0 ? 1 : -1) * m.radius * (0.08 + 0.19 * row);
    if (m.district) {
      x = m.x + Math.round(lane * 1.6) * 60;
      z = m.z + (a === 0 ? 1 : -1) * (row - 1) * 13;
    }
    if (place.stance === 'hold' && inZone(m, place.x, place.z)) {
      x = place.x;
      z = place.z;
    }
    const count = Math.round((profile(place).stock * m.stock) / 100);
    const g = company(place, f.startAgentIdx, count, x, z, lane);
    for (let j = 0; j < f.initialCount; j++) {
      const id = f.startAgentIdx + j;
      w.ammo[id] = count;
      w.attackCooldown[id] = (j % 9) / 20;
    }
    for (const crew of g.crews) {
      crew.x = w.kinematicsA[crew.first * 4];
      crew.z = w.kinematicsA[crew.first * 4 + 1];
    }
    return g;
  });
  const s = initialState(groups, initial);
  if (m.opening === 'open' || m.opening === 'double' || m.opening === 'switch') gateOpen(w, s, 4);
  if (m.opening === 'double') gateOpen(w, s, 5);
  return s;
}
export class MissionRules {
  current: MissionState;
  readonly flags: Uint8Array;
  private readonly game: MarkerGame;
  private readonly council = new Council();
  constructor(
    w: BattleSimulation,
    readonly spec: Mission,
  ) {
    this.flags = new Uint8Array(w.agentCount);
    this.game = new MarkerGame(w.agentCount);
    this.current = start(w, spec);
    this.count(w, false);
  }
  snapshot() {
    return structuredClone(this.current);
  }
  restore(s: MissionState, flags: Uint8Array) {
    this.current = structuredClone(s);
    this.flags.set(flags);
  }
  queue(w: BattleSimulation, index: number, order: Directive) {
    const f = w.formations[index];
    if (
      !f ||
      w.winnerArmyId >= 0 ||
      this.spec.orders.length >= 512 ||
      !['hold', 'join', 'return', 'leave', 'release'].includes(order)
    )
      return false;
    const item = { tick: w.tick + 1, group: f.id, order };
    // Subsequent scenario instructions retain their place. Equal ticks are FIFO.
    const at = this.spec.orders.findIndex((event) => event.tick > item.tick);
    if (at < 0) this.spec.orders.push(item);
    else this.spec.orders.splice(at, 0, item);
    return true;
  }
  prepare(w: BattleSimulation, move: FormationMovement) {
    const state = this.current;
    if (w.tick === 1 || w.tick % 5 === 0) {
      for (const f of w.formations) this.summarize(w, f, move);
    }
    direct(w, this.spec, state, this.council);
    for (const f of w.formations) {
      if (
        w.tick === 1 ||
        w.tick % 5 === 0 ||
        f.movement.traceTick === w.tick - 1 ||
        state.groups[f.index].since === w.tick ||
        state.gateChanged === w.tick - 1
      )
        guide(w, state, move, f);
      move.advance(f, 0.05);
    }
    findPaths(w, state);
  }

  private summarize(w: BattleSimulation, f: Group, move: FormationMovement) {
    const g = this.current.groups[f.index];
    const a = w.kinematicsA;
    let x = 0,
      z = 0,
      energy = 0,
      n = 0,
      error = 0,
      drift = 0,
      engaged = 0,
      stock = 0;
    const sin = Math.sin(f.facing),
      cos = Math.cos(f.facing);
    for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
      if (unpackLifecycle(w.identityPacked[i]) > LifecycleState.ROUTING) continue;
      const j = i * 4;
      n++;
      x += a[j];
      z += a[j + 1];
      energy += w.stamina[i];
      stock += w.ammo[i];
      const point = move.slot(f, w.slotIndex[i], a[j], a[j + 1], cos, sin);
      const dx = point.x - a[j],
        dz = point.z - a[j + 1];
      error += Math.min(50, Math.sqrt(dx * dx + dz * dz));
      drift += Math.sqrt(a[j + 2] ** 2 + a[j + 3] ** 2);
      if (w.attackCooldown[i] > 0.05 && w.tick > 10) engaged++;
    }
    g.tokens = stock;
    f.movement.ammo = stock;
    f.aliveCount = n;
    f.engagedCount = engaged;
    f.routingCount = f.isRouting ? n : 0;
    g.active = n;
    if (!n) return;
    f.centroidX = x / n;
    f.centroidZ = z / n;
    g.drift = drift / n;
    f.avgStamina = energy / n;
    f.movement.mismatch = error / n;
    g.stats.peakError = Math.max(error / n, g.stats.peakError);
    g.strain = Math.max(0, g.strain - 0.013);
    f.cohesion = Math.max(
      0.05,
      Math.min(1, 1 - error / n / Math.max(12, Math.min(29, f.depth + 10)) - 0.2 * g.strain),
    );
    f.morale = 20 * (n / f.initialCount) - g.strain * 18 - 12 * (1 - f.cohesion);
    f.moraleBand = f.isRouting ? 'routing' : f.morale < 0 ? 'wavering' : f.morale < 8 ? 'shaken' : 'steady';
    if (g.riding && f.avgStamina < 0.16) {
      g.riding = false;
      record(this.current, w.tick, f.index, 'mobility', 'Riders continue on foot with the same headcount');
    }
  }
  finish(w: BattleSimulation) {
    this.game.step(w, this.current, this.flags);
    this.count(w, true);
  }
  private count(w: BattleSimulation, advance: boolean) {
    const s = this.current,
      m = this.spec,
      score = s.score;
    const t = w.terrain,
      gate = t.fortifications[4];
    const second = gate?.breached && m.opening === 'open';
    const claim = second ? t.fortifications[5] : gate;
    const active = claim && !claim.breached && m.opening !== 'sealed' && m.opening !== 'switch';
    const a = w.kinematicsA;
    score.present[0] = score.present[1] = score.inside[0] = score.inside[1] = 0;
    let strip = 0,
      busy = false;
    for (const f of w.formations) {
      const g = s.groups[f.index],
        side = f.armyId;
      const exit =
        f.isRouting && t.enclosure && t.insideFort(g.homeX, g.homeZ)
          ? t.enclosure.rearZ + 12
          : Math.sign(g.homeZ || (side === 0 ? 1 : -1)) * (t.halfD - 13);
      for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
        const life = unpackLifecycle(w.identityPacked[i]);
        if (life > LifecycleState.ROUTING) continue;
        const x = a[i * 4],
          z = a[i * 4 + 1];
        if (
          m.opening === 'switch' &&
          Math.abs(z - t.fortLineZ) < 8 &&
          Math.abs(x - gate.centerX) < gate.length * 0.5 + 3
        )
          busy = true;
        if (life === LifecycleState.ROUTING) {
          if (
            Math.abs(z - exit) < Math.max(8, f.depth * 0.7) &&
            Math.abs(x - g.homeX) < Math.max(12, f.width)
          ) {
            w.identityPacked[i] = withLifecycle(w.identityPacked[i], LifecycleState.WITHDRAWN);
            f.aliveCount--;
            g.active--;
            f.movement.withdrawn++;
            g.tokens -= w.ammo[i];
            f.routingCount = Math.max(0, f.routingCount - 1);
            continue;
          }
          score.present[side]++;
          continue;
        }
        score.present[side]++;
        if (
          active &&
          !side &&
          z >= t.fortLineZ &&
          z < t.fortLineZ + 18 &&
          Math.abs(x - claim.centerX) < claim.length * 0.5
        )
          strip++;
        if ((x - m.x) ** 2 + (z - m.z) ** 2 <= (m.radius + 20) ** 2) this.flags[i] |= IN_RANGE;
        if (!inZone(m, x, z)) continue;
        score.inside[side]++;
        if (!(this.flags[i] & VISITED)) {
          score.arrived[side]++;
          this.flags[i] |= VISITED;
        }
      }
      if (advance && g.crews.length) this.updateCrews(w, f);
    }
    if (!advance) return;
    if (active && strip > 0) {
      const need = Math.round(
        (second ? 26 : 12) * 20 * (0.7 + 0.3 * w.scenario.terrain.fortificationStrength),
      );
      s.gateTicks++;
      if (s.gateTicks >= need) {
        gateOpen(w, s, claim.id);
        s.gateTicks = 0;
      } else claim.hp = claim.maxHp * (1 - s.gateTicks / need);
    }
    if (m.opening === 'switch' && w.tick >= 800 && gate?.breached) {
      if (!t.fortifications[5].breached) gateOpen(w, s, 5);
      if (!busy) {
        const h = t.cloneFortificationHp();
        h[4] = gate.maxHp;
        t.restoreFortificationHp(h);
        for (const f of w.formations) {
          const r = f.movement;
          r.traceTick = -1;
          r.gateHalf = r.gateSide = 0;
          r.trace = [];
        }
        s.routeVersion++;
        s.gateChanged = w.tick;
        record(s, w.tick, -1, 'gate', 'Timed route test. The clear gate closed.');
      }
    }
    s.gateCount = strip;
    const old = score.leader;
    scoreTick(score, m, s.initial, w.tick);
    if (score.leader !== old)
      record(
        s,
        w.tick,
        -1,
        'score',
        (score.leader < 0 ? 'No clear lead' : w.scenario.armies[score.leader === 0 ? 0 : 1].name + ' leads') +
          ' · ' +
          score.inside.join(' / '),
      );
    if (score.reason) {
      w.winnerArmyId = score.winner;
      record(s, w.tick, -1, 'result', resultText[score.reason]);
    }
  }
  private updateCrews(w: BattleSimulation, f: Group) {
    for (const c of this.current.groups[f.index].crews) {
      let n = 0,
        x = 0,
        z = 0;
      for (let i = c.first; i < c.first + 4; i++) {
        const j = i * 4;
        if (
          unpackLifecycle(w.identityPacked[i]) !== LifecycleState.ALIVE ||
          (w.kinematicsA[j] - c.x) ** 2 + (w.kinematicsA[j + 1] - c.z) ** 2 > 144
        )
          continue;
        x += w.kinematicsA[j];
        z += w.kinematicsA[j + 1];
        n++;
      }
      if (c.active >= 2 && n < 2)
        record(this.current, w.tick, f.index, 'crew', 'Platform stopped. Too few operators nearby.');
      c.active = n;
      if (n < 2) {
        c.speed = c.ready = 0;
        c.stalled++;
        continue;
      }
      const dx = x / n - c.x,
        dz = z / n - c.z,
        d = Math.hypot(dx, dz);
      if (d > 0.27) c.angle = stepAngleToward(c.angle, Math.atan2(dx, dz), 0.09);
      c.speed = Math.min(5, c.speed + 0.4, 4 * d);
      const dest = w.terrain.resolveObstacles(
        c.x + Math.sin(c.angle) * c.speed * 0.05,
        c.z + Math.cos(c.angle) * c.speed * 0.05,
        1.65,
        c.z,
        c.x,
      );
      if (dest.hitObstacle) c.stalled++;
      c.x = dest.x;
      c.z = dest.z;
      c.ready = c.speed < 0.9 ? Math.min(20, c.ready + 1) : 0;
    }
  }
}
