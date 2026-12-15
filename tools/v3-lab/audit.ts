import {
  LifecycleState as Life,
  unpackLifecycle,
  unpackFormationIdx,
  unpackArmyId,
  type BattleSimulation,
  type Pair,
  type Company,
} from '@battlelab/simulation-core';
import { blockAt, SurfaceType } from '@battlelab/terrain';
import { PARTICIPATED, VISITED, PLAYED, IN_RANGE } from '../../packages/simulation-core/src/v3/markers.js';

const round = (x: number) => Math.round(x * 1000) / 1000;
const pair = (): Pair => [0, 0];
function checkQueue(
  q: { jobs: number[]; pending: number[]; peakDelay: number; maxServed: number },
  limit: number,
) {
  return (
    q.maxServed <= limit &&
    q.peakDelay <= Math.ceil(q.pending.length / limit) - 1 &&
    q.jobs.length === new Set(q.jobs).size &&
    q.jobs.length === q.pending.filter((t) => t >= 0).length &&
    q.jobs.every((i) => q.pending[i] >= 0)
  );
}
export class Audit {
  private ids;
  private life;
  private stock;
  private seats;
  private lastPosition;
  private previousCrew;
  private pins;
  private readonly counters: Record<string, number> = {};
  private readonly first: Record<string, { tick: number; actor: number; value: number }> = {};
  private readonly changes: Record<string, number> = {};
  private readonly events: Record<string, number> = {};
  private readonly timeline: unknown[] = [];
  private readonly perGroup;
  private readonly base;
  private readonly crews;
  private readonly n;
  private readonly visit = new Set<number>();
  private readonly traffic = new Set<number>();
  private readonly endpoints = new Set<number>();
  private readonly crossings = new Set<number>();
  private readonly observations = new Set<number>();
  private commandsLate = 0;
  private lateTravel = 0;
  private movingAndDelivery = 0;
  private contactAndMovement = 0;
  private longest = 0;
  private congestion = 0;
  private maxAvenues = 0;
  private maxMoving = 0;
  private maxContested = 0;
  private peakStep2 = 0;
  private peakCart2 = 0;
  private pressure = 0;
  private maxReportAge = 0;
  private nearestSamples = 0;
  private closeSamples = 0;
  private nearPairPeak = 0;
  private observedRecords = 0;
  private vote = -1;
  private lastMoveTime = 0;
  private peakQueue = 0;
  private peakStrip = 0;
  private readonly crossingsByPerson: Uint8Array;
  private readonly slotSeen: Int32Array;
  private readonly lastSlot: Int32Array;
  private rankChanges = 0;
  private pastGate = -1;
  private readonly gates: number[][] = [];
  private readonly travel: Record<string, { entries: Pair; returns: Pair; first: number; last: number }> = {};
  // Count centerline crossings in both directions. A return is not a new person.
  private cross(lane: string, side: 0 | 1, entry: boolean, person: number) {
    if (person >= 0) {
      const prior = this.crossingsByPerson[person];
      if (entry) this.crossingsByPerson[person] = prior | 1;
      else if (prior & 1 && !(prior & 2)) this.crossingsByPerson[person] = prior | 2;
    }
    const row = (this.travel[lane] ??= {
      entries: pair(),
      returns: pair(),
      first: this.w.tick,
      last: this.w.tick,
    });
    row[entry ? 'entries' : 'returns'][side]++;
    row.last = this.w.tick;
  }
  private river(x: number, z: number, oldX: number, oldZ: number, id: number, side: 0 | 1, cart = false) {
    const t = this.w.terrain;
    const surface = t.getSurfaceAt(x, z);
    if (surface === SurfaceType.DEEP_WATER) this.fail(cart ? 'cart water' : 'person water', id);
    if (!t.enclosure && Math.abs(z) > 40) return;
    const to = z - t.getRiverCenterZ(x);
    if (Math.abs(to) > 2) return;
    const from = oldZ - t.getRiverCenterZ(oldX);
    if (from < 0 === to < 0) return;
    const c = t.crossings.find((c) => Math.abs(x - c.x) <= c.width / 2 + 1.001);
    if (!c || surface !== (c.isBridge ? SurfaceType.BRIDGE : SurfaceType.SHALLOW_WATER))
      this.fail('unmarked crossing', id);
    this.cross((cart ? 'cart ' : '') + (c?.id ?? 'unknown'), side, to < 0, cart ? -1 : id);
  }
  constructor(private w: BattleSimulation) {
    const n = (this.n = w.agentCount),
      state = w.mission!.current;
    this.ids = w.identityPacked.slice();
    this.crossingsByPerson = new Uint8Array(n);
    this.slotSeen = new Int32Array(n);
    this.lastSlot = w.slotIndex.slice();
    this.life = Uint8Array.from(this.ids, unpackLifecycle);
    this.stock = state.groups.map((g) => g.tokens);
    this.base = state.initial;
    this.crews = state.groups.flatMap((g) => g.crews);
    this.previousCrew = this.crews.map((c) => [c.x, c.z]);
    this.lastPosition = w.formations.map((f) => [f.centroidX, f.centroidZ]);
    this.seats = new Uint8Array(n);
    this.pins = state.score.zones.map(() => pair());
    this.perGroup = state.groups.map((g, i) => ({
      intent: g.intent,
      since: g.since,
      metAt: -1,
      activated: g.released ? 0 : -1,
      firstArrival: -1,
      progress: 0,
      maxWait: 0,
      delay: 0,
      maxError: 0,
      distance: 0,
      low: 1,
      late: 0,
      blocked: 0,
      atPost: g.post,
      lastX: w.formations[i].centroidX,
      lastZ: w.formations[i].centroidZ,
    }));
  }
  private fail(rule: string, actor = -1, value = 0) {
    this.counters[rule] = (this.counters[rule] ?? 0) + 1;
    this.first[rule] ??= { tick: this.w.tick, actor, value };
  }
  private inspectCrew() {
    const w = this.w,
      t = w.terrain;
    if (!this.crews.length) return;
    this.seats.fill(0);
    for (let j = 0; j < this.crews.length; j++) {
      const c = this.crews[j],
        p = this.previousCrew[j];
      const d2 = (c.x - p[0]) ** 2 + (c.z - p[1]) ** 2;
      this.peakCart2 = Math.max(this.peakCart2, d2);
      if (t.hasRiver) this.river(c.x, c.z, p[0], p[1], j, unpackArmyId(this.ids[c.first]), true);
      if (
        !Number.isFinite(c.x + c.z + c.speed + c.angle) ||
        d2 > 0.301 ** 2 ||
        blockAt(t.blocks, c.x, c.z, -0.001) ||
        (t.enclosure &&
          t.insideFort(p[0], p[1]) !== t.insideFort(c.x, c.z) &&
          t.barrierTime(p[0], p[1], c.x, c.z, -0.05) < Infinity)
      )
        this.fail('cart motion', j, Math.sqrt(d2));
      p[0] = c.x;
      p[1] = c.z;
      if (
        c.active < 0 ||
        c.active > 4 ||
        (c.active < 2 && (c.ready || c.speed)) ||
        c.operator > 3 ||
        (c.passenger >= 0 && c.passenger !== c.first + 3)
      )
        this.fail('cart staff', j, c.active);
      if (c.passenger >= 0) {
        const i = c.passenger;
        if (
          this.seats[i]++ ||
          unpackLifecycle(w.identityPacked[i]) !== Life.ALIVE ||
          Math.abs(c.x - w.kinematicsA[i * 4]) > 0.001 ||
          Math.abs(c.z - w.kinematicsA[i * 4 + 1]) > 0.001
        )
          this.fail('seat', i, j);
      }
    }
  }
  step() {
    const w = this.w,
      t = w.terrain,
      r = w.mission!,
      s = r.current,
      score = s.score;
    const a = w.kinematicsA,
      b = w.kinematicsB,
      p = w.prevPose;
    const present = pair(),
      inside = pair(),
      withdrawn = pair(),
      arrived = pair();
    this.inspectCrew();
    if (t.enclosure) {
      if (this.pastGate !== s.routeVersion) {
        this.gates.push([
          w.tick === 1 ? 0 : w.tick,
          ...t.fortifications.filter((b) => b.breached).map((b) => b.id),
        ]);
        this.pastGate = s.routeVersion;
      }
      this.peakStrip = Math.max(this.peakStrip, s.gateCount);
    }
    let waiting = 0;
    for (const g of s.groups) if (g.active && g.preceding >= 0) waiting++;
    this.peakQueue = Math.max(this.peakQueue, waiting);
    for (const pin of this.pins) pin[0] = pin[1] = 0;
    let donated = 0,
      received = 0;
    const period = w.tick % 20 === 0;
    for (const f of w.formations) {
      const id = f.index,
        g = s.groups[id],
        side = f.armyId,
        stats = g.stats;
      let stock = 0,
        active = 0,
        playing = 0,
        visitors = 0;
      for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
        const packed = w.identityPacked[i],
          life = unpackLifecycle(packed),
          old = this.life[i];
        if (
          ((packed ^ this.ids[i]) & 0x0fffffff) !== 0 ||
          unpackFormationIdx(packed) !== id ||
          unpackArmyId(packed) !== side ||
          (life !== old &&
            !(
              (old === Life.ALIVE &&
                (life === Life.ROUTING || life === Life.DYING || life === Life.WITHDRAWN)) ||
              (old === Life.ROUTING && life === Life.WITHDRAWN) ||
              (old === Life.DYING && life === Life.DEAD)
            ))
        )
          this.fail('identity/lifecycle', i, life);
        // A person owns one slot even after leaving. A fill swaps the
        // two owners. Its active member can move up by one rank per check.
        const slot = w.slotIndex[i],
          entry = f.startAgentIdx + slot;
        if (slot < 0 || slot >= f.initialCount || this.slotSeen[entry] === w.tick)
          this.fail('slot owner', i, slot);
        this.slotSeen[entry] = w.tick;
        if (this.lastSlot[i] !== slot) {
          if (!period) this.fail('slot timing', i, slot);
          if (old === Life.ALIVE) {
            if (Math.floor(this.lastSlot[i] / f.cols) !== Math.floor(slot / f.cols) + 1)
              this.fail('rank change', i, slot);
            this.rankChanges++;
          }
          this.lastSlot[i] = slot;
        }
        this.life[i] = life;
        if (this.seats[i] !== r.carried[i]) this.fail('passenger membership', i);
        stock += w.ammo[i];
        if (r.flags[i] & VISITED) arrived[side]++;
        if (life === Life.WITHDRAWN) withdrawn[side]++;
        const j = i * 4,
          x = a[j],
          z = a[j + 1];
        if (
          !Number.isFinite(
            x + z + a[j + 2] + a[j + 3] + b[j] + b[j + 1] + w.stamina[i] + w.attackCooldown[i] + w.hp[i],
          ) ||
          Math.abs(x) > t.halfW + 0.001 ||
          Math.abs(z) > t.halfD + 0.001
        )
          this.fail('bounds', i);
        if (old > Life.ROUTING) continue;
        const d2 = (x - p[j]) ** 2 + (z - p[j + 1]) ** 2;
        if (d2 > this.peakStep2) this.peakStep2 = d2;
        if (d2 > 1.001 ** 2) this.fail('person step', i, Math.sqrt(d2));
        if (t.blocks.length && blockAt(t.blocks, x, z, -0.001)) this.fail('block', i);
        if (t.hasRiver) this.river(x, z, p[j], p[j + 1], i, side);
        if (t.enclosure && t.insideFort(x, z) !== t.insideFort(p[j], p[j + 1])) {
          if (t.barrierTime(p[j], p[j + 1], x, z, -0.05) < Infinity) this.fail('wall', i);
          const through = t.fortifications.find(
            (b) => b.breached && b.face === 'front' && x >= b.x0 - 0.05 && x <= b.x1 + 0.05,
          );
          this.cross(through ? 'opening ' + through.id : 'other', side, t.insideFort(x, z), i);
        }
        if (life > Life.ROUTING) continue;
        active += w.ammo[i];
        present[side]++;
        playing++;
        if (life !== Life.ALIVE) continue;
        for (let k = 0; k < score.zones.length; k++) {
          const zone = score.zones[k];
          if ((x - zone.x) ** 2 + (z - zone.z) ** 2 <= zone.radius ** 2) {
            inside[side]++;
            visitors++;
            this.pins[k][side]++;
            if (!(r.flags[i] & VISITED)) this.fail('missing visit', i);
          }
        }
      }
      if (visitors > 0 && this.perGroup[id].firstArrival < 0) this.perGroup[id].firstArrival = w.tick;
      if (
        playing !== f.aliveCount ||
        playing !== g.active ||
        playing + f.deaths + f.movement.withdrawn !== f.initialCount
      )
        this.fail('group ledger', id, playing);
      const remaining = this.stock[id] + stats.received - stats.donated - stats.spent;
      if (remaining !== stock || active !== g.tokens) this.fail('inventory', id, stock - remaining);
      donated += stats.donated;
      received += stats.received;
      if (
        !Number.isFinite(
          f.centroidX +
            f.centroidZ +
            f.anchorX +
            f.anchorZ +
            f.facing +
            f.cohesion +
            f.movement.nextX +
            f.movement.nextZ +
            f.movement.speed +
            f.avgStamina +
            g.strain,
        ) ||
        f.targetFormationIdx >= w.formations.length ||
        f.targetFormationIdx < -1
      )
        this.fail('group state', id);
      const met = g.contact;
      if (
        met &&
        (!w.formations[met.group] || met.tick > w.tick || met.tick < 0 || !Number.isFinite(met.x + met.z))
      )
        this.fail('contact', id);
      if (met?.seen && this.perGroup[id].metAt === -1) this.perGroup[id].metAt = w.tick;
      if (!g.contact?.seen && f.targetFormationIdx !== -1 && period) this.fail('stale target', id);
      if (g.released && this.perGroup[id].activated === -1) this.perGroup[id].activated = w.tick;
      if (g.intent !== this.perGroup[id].intent) {
        this.changes[g.intent] = (this.changes[g.intent] ?? 0) + 1;
        this.perGroup[id].intent = g.intent;
        this.perGroup[id].since = w.tick;
      }
      if (g.pressureUntil > w.tick && !f.deaths) this.pressure++;
    }
    if (donated !== received) this.fail('delivery');
    for (const k of [0, 1] as const) {
      if (
        present[k] !== score.present[k] ||
        inside[k] !== score.inside[k] ||
        withdrawn[k] !== score.withdrawn[k] ||
        arrived[k] !== score.arrived[k]
      )
        this.fail('score', k, inside[k]);
      for (const [i, z] of score.zones.entries()) if (this.pins[i][k] !== z.inside[k]) this.fail('zone', i);
    }
    for (let i = 0; i < w.projCount; i++) {
      const j = i * 3,
        source = w.projMeta[i * 4 + 3];
      if (
        !Number.isFinite(
          w.projPos[j] + w.projPos[j + 1] + w.projPos[j + 2] + w.projVel[j] + w.projVel[j + 2],
        ) ||
        source >= this.n ||
        source < 0 ||
        !(r.flags[source] & PLAYED)
      )
        this.fail('marker', i, source);
    }
    if (s.unserved) this.fail('marker backlog');
    if (s.paths.consumed > 16384 || s.paths.served > 2 || s.queue.served > 8) this.fail('work per tick');
    for (let j = s.entries.length - 1; j >= 0; j--) {
      const e = s.entries[j];
      if (e.tick !== w.tick) break;
      this.events[e.kind] = (this.events[e.kind] ?? 0) + 1;
      this.observedRecords++;
    }
    if (period || score.reason) this.sample();
  }
  private sample() {
    const w = this.w,
      r = w.mission!,
      s = r.current,
      score = s.score;
    const streets = new Set<number>();
    let moving = 0,
      contact = 0,
      nearby = 0,
      tight = 0,
      delivery = 0;
    if (!checkQueue(s.queue, 8) || !checkQueue(s.paths, 2)) this.fail('queue');
    for (const [i, f] of w.formations.entries()) {
      const g = s.groups[i],
        group = this.perGroup[i],
        p = this.lastPosition[i];
      const d = Math.hypot(f.centroidX - p[0], f.centroidZ - p[1]);
      p[0] = f.centroidX;
      p[1] = f.centroidZ;
      if (!f.aliveCount) continue;
      if (g.stats.transferredAt > w.tick - 20 && g.stats.transferredAt >= 0) delivery++;
      if (g.contact?.seen) {
        this.observations.add(i);
        contact++;
      }
      group.low = Math.min(group.low, f.cohesion);
      group.maxError = Math.max(group.maxError, f.movement.mismatch);
      group.distance += d;
      if (g.stuck || f.movement.phase === 'blocked') group.blocked++;
      const active =
        f.isRouting ||
        (f.movement.speed > 0.1 &&
          Math.hypot(f.movement.goalX - f.anchorX, f.movement.goalZ - f.anchorZ) > 5);
      if (Math.hypot(f.centroidX - group.lastX, f.centroidZ - group.lastZ) >= 1.5 || !active) {
        group.lastX = f.centroidX;
        group.lastZ = f.centroidZ;
        group.delay = 0;
      } else {
        group.delay++;
        group.maxWait = Math.max(group.maxWait, group.delay);
        this.longest = Math.max(this.longest, group.delay);
      }
      if (d >= 0.6 && f.movement.speed > 0) {
        moving++;
        this.visit.add(i);
        group.progress++;
        this.lastMoveTime = w.tick;
        const lane = Math.round(f.centroidX / 60);
        if (Math.abs(f.centroidZ) <= 125) {
          streets.add(lane);
          this.traffic.add(lane);
        }
        if (Math.abs(f.centroidZ - 30) < 15 && Math.abs(f.centroidX) < 8) this.crossings.add(i);
        if (w.tick > 21600) {
          group.late += d;
          this.lateTravel += d;
          if (g.assignedAt >= 21600 || g.since >= 21600) this.commandsLate++;
        }
      }
      if (group.firstArrival > 0) this.endpoints.add(i);
      if (!f.isRouting && !r.carried[f.startAgentIdx] && w.tick % 100 === 0) {
        // A systematic 1-in-8 spatial diagnostic, stable IDs and no random input.
        for (let j = f.startAgentIdx; j < f.startAgentIdx + f.initialCount; j += 8) {
          if (this.life[j] !== Life.ALIVE || r.carried[j]) continue;
          const a = w.kinematicsA,
            x = a[4 * j],
            z = a[4 * j + 1];
          let close = false;
          w.grid.forEachInRadius(x, z, 1.7, 3, Infinity, (i) => {
            if (
              i !== j &&
              this.life[i] === Life.ALIVE &&
              !r.carried[i] &&
              (a[4 * i] - x) ** 2 + (a[4 * i + 1] - z) ** 2 < 0.6 ** 2
            )
              close = true;
          });
          if (close) tight++;
          nearby++;
        }
      }
    }
    for (const rep of s.reports) if (rep) this.maxReportAge = Math.max(this.maxReportAge, w.tick - rep.tick);
    this.nearestSamples += nearby;
    this.closeSamples += tight;
    this.nearPairPeak = Math.max(this.nearPairPeak, tight / Math.max(1, nearby));
    if (delivery && moving >= 2) this.movingAndDelivery++;
    if (contact && moving) this.contactAndMovement++;
    this.maxMoving = Math.max(this.maxMoving, moving);
    this.maxAvenues = Math.max(this.maxAvenues, streets.size);
    const contested = score.zones.filter((z) => z.inside.every((n) => n > 0)).length;
    this.maxContested = Math.max(this.maxContested, contested);
    if (s.paths.jobs.length > 0) this.congestion++;
    if (w.tick % 600 === 0 || !!score.reason || this.vote !== score.leader) {
      this.vote = score.leader;
      this.timeline.push([
        w.tick,
        ...score.present,
        ...score.inside,
        ...score.claims,
        score.leader,
        score.held,
        moving,
        contact,
        s.gateCount,
        s.paths.jobs.length,
        s.groups.reduce((n, g) => n + g.stats.donated, 0),
      ]);
    }
  }
  finish() {
    const w = this.w,
      r = w.mission!,
      s = r.current;
    const total = (metric: (g: Company) => number) => s.groups.reduce((n, g) => n + metric(g), 0);
    const transit = w.formations.map((f) => ({
      id: f.id,
      team: f.armyId,
      insideOnce: 0,
      back: 0,
      completed: 0,
      left: f.movement.withdrawn,
      departing: 0,
      surrounded: f.aliveCount ? s.groups[f.index].crowded : 0,
    }));
    const releases = s.groups.flatMap((g, i) =>
      g.release ? [{ ...g.release, group: i, team: w.formations[i].armyId }] : [],
    );
    for (const a of [0, 1] as const) {
      const own = releases.filter((d) => d.team === a);
      if (own.length !== s.activated[a]) this.fail('release ledger', a);
      for (const d of own) {
        if (d.source >= 0 && w.formations[d.source]?.armyId !== a) this.fail('source team', d.group);
        if (
          d.cause === 'report' &&
          (d.observed < 0 ||
            d.received - d.observed < 20 ||
            d.received > d.tick ||
            d.tick - d.observed >= 120 ||
            !s.messages[a])
        )
          this.fail('undelivered report', d.group);
      }
    }
    const heldTokens = pair(),
      leavingTokens = pair(),
      removedTokens = pair(),
      startTokens = pair(),
      tokenUsers = pair();
    const assigned = pair(),
      participants = pair(),
      groupsInPlay = pair(),
      arrivalsByGroup = pair(),
      memberTotals = s.groups.map(() => 0),
      inRange = pair(),
      out = pair(),
      leaving = pair(),
      independent = pair(),
      riders = pair(),
      transports = pair();
    for (let i = 0; i < this.n; i++) {
      const a = unpackArmyId(this.ids[i]);
      assigned[a]++;
      if (r.flags[i] & PLAYED) tokenUsers[a]++;
      if (this.life[i] === Life.ALIVE) heldTokens[a] += w.ammo[i];
      else if (this.life[i] === Life.ROUTING) leavingTokens[a] += w.ammo[i];
      else removedTokens[a] += w.ammo[i];
      const row = transit[unpackFormationIdx(this.ids[i])];
      if (this.life[i] === Life.ROUTING) row.departing++;
      if (this.crossingsByPerson[i] & 1) row.insideOnce++;
      if (this.crossingsByPerson[i] & 2) {
        row.back++;
        if (this.life[i] === Life.WITHDRAWN) row.completed++;
      }
      if (r.flags[i] & PARTICIPATED) {
        participants[a]++;
        memberTotals[unpackFormationIdx(this.ids[i])]++;
      }
      if (r.flags[i] & IN_RANGE) inRange[a]++;
      if (this.life[i] === Life.DEAD || this.life[i] === Life.DYING) out[a]++;
      if (this.life[i] === Life.ROUTING) leaving[a]++;
    }
    for (const f of w.formations) {
      independent[f.armyId]++;
      startTokens[f.armyId] += this.stock[f.index];
      if (memberTotals[f.index]) groupsInPlay[f.armyId]++;
      if (this.perGroup[f.index].firstArrival >= 0) arrivalsByGroup[f.armyId]++;
      const g = s.groups[f.index];
      transports[f.armyId] += g.crews.length;
      if (g.profile.rider) riders[f.armyId] += f.initialCount;
    }
    if (
      this.base.some((n, i) => n !== assigned[i] || n !== s.score.present[i] + out[i] + s.score.withdrawn[i])
    )
      this.fail('final ledger');
    if (
      this.crews.length &&
      total((g) => g.stats.loaded - g.stats.unloaded) !== this.crews.filter((c) => c.passenger >= 0).length
    )
      this.fail('seat ledger');
    if (
      transit.some((row) => row.completed > row.left || row.completed > row.back || row.back > row.insideOnce)
    )
      this.fail('passage ledger');
    if (!s.score.reason || w.winnerArmyId !== s.score.winner || w.tick > r.spec.seconds * 20)
      this.fail('end condition');
    if (s.paths.exhausted) this.fail('route allowance');
    const activity = (army?: number) =>
      Object.fromEntries(
        (Object.keys(s.groups[0].stats) as (keyof Company['stats'])[])
          .filter((k) => k !== 'transferredAt' && k !== 'peakError')
          .map((k) => [
            k,
            s.groups.reduce(
              (sum, g, i) => sum + (army === undefined || w.formations[i].armyId === army ? g.stats[k] : 0),
              0,
            ),
          ]),
      );
    const { queue, paths } = s;
    const state = (q: typeof queue) => ({
      reviews: q.reviews,
      coalesced: q.coalesced,
      pending: q.jobs.length,
      maxPending: q.maxPending,
      peakDelay: q.peakDelay,
      maxServed: q.maxServed,
    });
    return {
      failures: this.counters,
      first: this.first,
      roll: {
        assigned,
        independent,
        tokens: {
          initial: startTokens,
          playing: heldTokens,
          leaving: leavingTokens,
          removed: removedTokens,
          users: tokenUsers,
        },
        transports,
        riders,
        participants,
        groupsInPlay,
        arrivalsByGroup,
        inRange,
        leaving,
        out,
        rendered: null,
      },
      outcome: s.score,
      tick: w.tick,
      digest: w.getStateDigest(),
      behavior: {
        changes: this.changes,
        events: this.events,
        entries: this.observedRecords,
        delivered: s.delivered,
        reserves: s.activated,
        messagesReceived: s.messages,
        releases,
        observed: this.observations.size,
        maxReportAge: this.maxReportAge,
        pressureWithoutGroupExit: this.pressure,
        peakActiveMarkers: s.peakActiveMarkers,
        unserved: s.unserved,
        stats: activity(),
        byTeam: [activity(0), activity(1)],
      },
      motion: {
        rankChanges: this.rankChanges,
        maxStep: round(Math.sqrt(this.peakStep2)),
        maxCart: round(Math.sqrt(this.peakCart2)),
        gates: s.routeVersion,
        passages: this.travel,
        transit: w.terrain.hasRiver || w.terrain.enclosure ? transit : [],
        topology: this.gates,
        peakQueued: this.peakQueue,
        peakStrip: this.peakStrip,
        participating: this.visit.size,
        maxMoving: this.maxMoving,
        maxContested: this.maxContested,
        traffic: [...this.traffic].sort((a, b) => a - b),
        maxAvenues: this.maxAvenues,
        central: this.crossings.size,
        reached: this.endpoints.size,
        changed: total((g) => g.reassignments),
        movingAndDelivery: this.movingAndDelivery,
        contactAndMovement: this.contactAndMovement,
        commandedLate: this.commandsLate,
        lateTravel: round(this.lateTravel),
        lastMoved: this.lastMoveTime,
        backups: this.congestion,
        longestWait: this.longest,
        nearby: [this.closeSamples, this.nearestSamples],
        nearbyPeak: this.nearestSamples ? round(this.nearPairPeak) : null,
      },
      tasks: {
        policy: state(queue),
        paths: {
          ...state(paths),
          expanded: paths.expanded,
          peakExpanded: paths.peakExpanded,
          unreachable: paths.unreachable,
          cancelled: paths.cancelled,
          exhausted: paths.exhausted,
        },
      },
      timeline: this.timeline,
      perGroup: this.perGroup.map((g, i) => [
        g.intent,
        g.since,
        g.activated,
        g.metAt,
        g.firstArrival,
        g.progress,
        g.maxWait,
        g.blocked,
        round(g.maxError),
        round(g.distance),
        round(g.low),
        round(g.late),
        g.atPost,
        s.groups[i].post,
        s.groups[i].reassignments,
        s.groups[i].stats.spent,
        memberTotals[i],
      ]),
    };
  }
}
