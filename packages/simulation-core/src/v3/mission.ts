import { observeReinforcements, reinforcementBlock } from './reinforcement.js';
import { recordPressEntry } from './emptyQuiverClear.js';
import { retireLostPartners } from './chain/coordination.js';
import { sine, cosine } from './numeric.js';
import {
  ARCHER_ONCE_RULES,
  SUPPLY_POSTS,
  fieldProfile,
  UNIT_CATALOG,
  DIRECTIVES,
  isCoverOrder,
  isFieldRequest,
  acceptsFieldRequests,
  requestReview,
  isCrossingOrder,
  MAX_JSON_BYTES,
  type Directive,
  type Mission,
} from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../BattleSimulation.js';
import type { FormationMovement } from '../maneuver.js';
import {
  LifecycleState,
  unpackLifecycle,
  withLifecycle,
  type FormationRuntimeState as Group,
} from '../types.js';
import { updateCrews, shareTokens } from './platforms.js';
import {
  inZone,
  exitBounds,
  plazaX,
  updateClaims,
  scoreTick,
  resultText,
  wardIndex,
  townPresence,
  townQuorum,
  establishWard,
  type Pair,
} from './objective.js';
import { headquarters, createFieldGroup } from './fieldState.js';
import { CommandCombat } from './combat.js';
import { initializeCommand } from './commander.js';
import { MarkerGame, VISITED, IN_RANGE } from './markers.js';
import { direct, guide } from './orders.js';
import { findPaths } from './paths.js';
import { supplyPost } from './supply.js';
import { reserveGround } from './layout.js';
import { Passing } from './passing.js';
import { adaptShape } from './shape.js';
import { Council, profile } from './policy.js';
import { company, initialState, record, type MissionState } from './state.js';
import { createRallyState, initialRallyCounts, isRecoveringOrReforming, rallyEnabled, refreshLiveRallyCounts } from './rally.js';

/** A lone runner cannot operate a whole entrance in a large game. The
 * threshold never exceeds the number of people who could still arrive. */
export function stripMinimum(remaining: number, width: number) {
  return Math.max(1, Math.min(Math.ceil(remaining / 16), Math.floor(width / 2)));
}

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
    // Opposite columns start at mirrored depths. Use distance from the
    // objectives to assign their lanes in the same order on either side.
    const depth = (z: number) => m.scoring && m.kind === 'plazas' ? Math.abs(z - m.z) : z;
    const own = places.filter((p) => p.armyId === a).sort((a, b) => a.x - b.x || depth(a.z) - depth(b.z));
    const row = Math.floor(Math.abs(place.z - m.z) / 35) % 3;
    // Derive slots using own deployment only. The opponent's formation and
    // position may be unknown. No group seeks the same point as the whole army.
    const lane = ((own.indexOf(place) + 0.5) / own.length - 0.5) * 2;
    const home = (m.scoring && Math.sign(place.z - m.z)) || (a === 0 ? 1 : -1);
    let x = m.x + lane * m.radius * 0.87,
      z = m.z + home * m.radius * (0.08 + 0.19 * row);
    let post = m.kind === 'plazas' ? Math.floor((lane + 1) * 2) : 0;
    if (m.supply) {
      // Assign the near-side supporting archer to the depot. Rotate
      // this choice too, so every opening assignment has a counterpart.
      const depot = place.unitType === 'archers' && place.x * home < 0 && Math.abs(place.x) < 65;
      post = depot ? 3 + a : Math.abs(place.x) < 65 ? 1 : place.x < 0 ? 0 : 2;
      const site = SUPPLY_POSTS[post];
      x = site.x + (place.x - site.x) * 0.15;
      z = site.z + home * (row - 1) * 6;
    } else if (m.kind === 'plazas') {
      x = plazaX[post] + ((own.indexOf(place) % 3) - 1) * 6;
      z = m.z + home * (row - 1) * 8;
    } else if (m.district) {
      x = m.x + lane * Math.min(m.radius * 0.65, 11);
    }
    if (m.kind === 'deathmatch') {
      // Start on separate routes across the board. Use our own deployment
      // and the public street grid, never the other side's starting slots.
      x = m.district ? Math.round(place.x / 60) * 60 : place.x * 0.52;
      z = -(Math.sign(place.z) || (a ? -1 : 1)) * (m.district ? 60 : 40);
    } else if (!m.supply && m.kind !== 'plazas' && place.stance === 'hold' && inZone(m, place.x, place.z)) {
      x = place.x;
      z = place.z;
    }
    const p = m.engine ? fieldProfile(place) : profile(place);
    const count = Math.round((p.stock * m.stock) / 100);
    const g = company(place, f.startAgentIdx, count, x, z, lane);
    if (m.engine) {
      g.profile = p;
      g.field = createFieldGroup(place, g);
    }
    if (rallyEnabled(m)) g.rally = createRallyState();
    g.post = post;
    for (let j = 0; j < f.initialCount; j++) {
      const id = f.startAgentIdx + j;
      w.ammo[id] = count;
      w.attackCooldown[id] = (j % 9) / 20;
    }
    for (const crew of g.crews) {
      crew.x = w.kinematicsA[(crew.first + 3) * 4];
      crew.z = w.kinematicsA[(crew.first + 3) * 4 + 1];
    }
    return g;
  });
  if (!m.supply && m.kind !== 'deathmatch') reserveGround(w, m, groups);
  const s: MissionState = initialState(groups, initial, m);
  if (rallyEnabled(m)) s.rallyCounts = initialRallyCounts();
  if (m.kind === 'reinforce' || m.kind === 'escort') {
    const index = w.formations.findIndex(
      (f) =>
        f.armyId === 0 &&
        (m.kind === 'escort' ? groups[f.index].crews.length : places[f.index].duty === 'reserve'),
    );
    if (index < 0) throw Error('Mission requires an eligible visiting group');
    s.score.requiredGroup = index;
    s.score.requiredCount = m.kind === 'escort' ? 5 : Math.ceil(w.formations[index].initialCount / 2);
  }
  if (m.opening === 'single' || m.opening === 'open' || m.opening === 'double' || m.opening === 'switch')
    gateOpen(w, s, 4);
  if (m.opening === 'double') gateOpen(w, s, 5);
  if (m.engine) {
    s.command = headquarters();
    initializeCommand(w, s, m);
  }
  return s;
}
/** Keep the visible foot rig and collision footprint in sync. Reuse the
 * original member ids, slots and home exits on both sides of a dismount. */
export function syncRiderFootprint(w: BattleSimulation, f: Group, riding: boolean) {
  const radius = UNIT_CATALOG[riding ? f.unitType : 'light_infantry'].radius;
  const end = f.startAgentIdx + f.initialCount;
  for (let i = f.startAgentIdx; i < end; i++) w.kinematicsB[4 * i + 2] = radius;
}

export class MissionRules {
  current: MissionState;
  readonly flags: Uint8Array;
  readonly passing: Passing;
  readonly carried: Uint8Array;
  /** Presentation evidence only. Each pair is the last obstructed action
   * and last barrier stop. Never read by decisions or captured in saves. */
  readonly coverTicks: Int32Array;
  private readonly game: MarkerGame | CommandCombat;
  private readonly council = new Council();
  constructor(
    w: BattleSimulation,
    readonly spec: Mission,
  ) {
    this.passing = new Passing(w.agentCount);
    this.flags = new Uint8Array(w.agentCount);
    this.carried = new Uint8Array(w.agentCount);
    this.coverTicks = new Int32Array(w.formations.length * 2).fill(-1);
    this.game = spec.engine ? new CommandCombat(w.agentCount) : new MarkerGame(w.agentCount);
    this.current = start(w, spec);
    this.count(w, false);
  }
  snapshot() {
    return structuredClone(this.current);
  }
  restore(s: MissionState, flags: Uint8Array) {
    this.current = structuredClone(s);
    this.coverTicks.fill(-1);
    this.flags.set(flags);
    this.refreshSeats();
  }
  refreshSeats() {
    this.carried.fill(0);
    for (const g of this.current.groups)
      for (const c of g.crews) if (c.passenger >= 0) this.carried[c.passenger] = 1;
  }
  queue(w: BattleSimulation, index: number, order: Directive) {
    const f = w.formations[index];
    const branch = w.tick < w.historyStats.last;
    const orders = branch ? this.spec.orders.slice(0, this.current.delivered) : this.spec.orders;
    if (
      !f ||
      w.winnerArmyId >= 0 ||
      orders.length >= 512 ||
      !f.aliveCount ||
      f.isRouting ||
      isRecoveringOrReforming(this.current.groups[index]) ||
      !DIRECTIVES.includes(order) ||
      (isCrossingOrder(order) && !this.spec.traffic) ||
      reinforcementBlock(this.spec, this.current, f, w.tick, order, orders) ||
      (isFieldRequest(order) && (!acceptsFieldRequests(this.spec, f.armyId) ||
        requestReview(w.tick + 1) > this.spec.seconds * 20 ||
        !!this.current.groups[index].lock ||
        !this.current.generalDecision?.sides[f.armyId].chain?.commanders.some(c => c.members.includes(index)))) ||
      (isCoverOrder(order) && (!this.spec.traffic || !w.convoy?.config.rearGuardGroupIds.includes(f.id) ||
        w.convoy.current.phase === 'WITHDRAW_EVAC' || !!this.current.groups[index].lock ||
        orders.some(o => o.tick === w.tick + 1 && o.group === f.id && !isCoverOrder(o.order)))) ||
      (order.startsWith('supply-') && !this.spec.supply) ||
      (order.startsWith('plaza-') && this.spec.kind !== 'plazas' && this.spec.kind !== 'occupation') ||
      orders.some((o) => o.tick === w.tick + 1 && o.group === f.id && o.order === 'leave')
    )
      return false;
    const item = { tick: w.tick + 1, group: f.id, order };
    const bytes = new TextEncoder();
    const next = { ...w.scenario, mission: { ...this.spec, orders: [...orders, item] } };
    if (bytes.encode(JSON.stringify(next)).length > MAX_JSON_BYTES) return false;
    // Only an accepted edit may destroy future history and scheduled orders.
    if (branch) w.branchHere();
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
      adaptShape(state, f, w.tick);
      if (
        w.tick === 1 ||
        w.tick % 5 === 0 ||
        f.movement.traceTick === w.tick - 1 ||
        state.groups[f.index].since === w.tick ||
        state.gateChanged === w.tick - 1
      )
        guide(w, state, move, f);
    }
    // A queue takes its spacing from the actual breadth of the group
    // ahead. Read the same start-of-tick shape on both wings.
    for (const f of w.formations) move.advance(f, 0.05, true);
    findPaths(w, state);
    this.passing.prepare(w, move);
  }

  private summarize(w: BattleSimulation, f: Group, move: FormationMovement) {
    const g = this.current.groups[f.index];
    const a = w.kinematicsA;
    const passage = g.field?.passage;
    if (passage) passage.through = passage.holding = 0;
    let x = 0,
      z = 0,
      energy = 0,
      n = 0,
      error = 0,
      drift = 0,
      engaged = 0,
      stock = 0;
    const sin = sine(f.facing),
      cos = cosine(f.facing);
    for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
      if (unpackLifecycle(w.identityPacked[i]) > LifecycleState.ROUTING) continue;
      const j = i * 4;
      n++;
      x += a[j];
      z += a[j + 1];
      energy += w.stamina[i];
      stock += w.ammo[i];
      if (passage && !f.isRouting && !this.carried[i]) {
        const inward = passage.z - a[j + 1],
          across = passage.wing * (a[j] - passage.x);
        if (inward > 4) passage.through++;
        if (inward >= 0 && inward <= 20 && across >= 0 && across < passage.width * 0.5) passage.holding++;
      }
      const point = move.slot(f, w.slotIndex[i], a[j], a[j + 1], cos, sin, g.field?.sections);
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
    if (g.intent === 'guard' && g.drift > 0.5) g.stats.guardTravel++;
    f.avgStamina = energy / n;
    f.movement.mismatch = error / n;
    g.stats.peakError = Math.max(error / n, g.stats.peakError);
    g.strain = Math.max(0, g.strain - 0.013);
    f.cohesion = Math.max(
      0.05,
      Math.min(1, 1 - error / n / Math.max(12, Math.min(29, f.depth + 10)) - 0.2 * g.strain),
    );
    f.morale = 20 * (n / f.initialCount) - g.strain * 18 - 12 * (1 - f.cohesion);
    if (g.field) {
      const status = g.field;
      status.stress = Math.max(0, status.stress - (g.pressureUntil > w.tick ? 0.008 : 0.035));
      f.morale -= 9 * status.stress + 5 * (1 - f.avgStamina);
      if (status.stress >= 0.42) status.stats.suppressed++;
    }
    f.moraleBand = f.isRouting ? 'routing' : f.morale < 0 ? 'wavering' : f.morale < 8 ? 'shaken' : 'steady';
    if (g.riding && f.avgStamina < 0.16) {
      g.riding = false;
      syncRiderFootprint(w, f, false);
      record(this.current, w.tick, f.index, 'mobility', 'Riders continue on foot with the same headcount');
    }
  }
  finish(w: BattleSimulation) {
    this.game.step(w, this.current, this.flags);
    for (const f of w.formations) {
      if (this.current.groups[f.index].crews.length) updateCrews(w, this.current, f, this.carried);
      shareTokens(w, this.current, f, this.carried);
    }
    this.count(w, true);
    retireLostPartners(w, this.current);
    if (this.spec.commandRules === ARCHER_ONCE_RULES) recordPressEntry(this.current);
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
    score.requiredInside = 0;
    for (const zone of score.zones) {
      zone.inside[0] = zone.inside[1] = 0;
      if (zone.ward) zone.ward.groups[0] = zone.ward.groups[1] = 0;
    }
    if (score.eligibleGroups) score.eligibleGroups.fill(0);
    const wards = m.kind === 'occupation' ? [0, 0, 0, 0] : null;
    const cart = m.kind === 'escort' ? s.groups[score.requiredGroup].crews[0] : null;
    score.cartInside = !!cart && cart.active >= 2 && inZone(m, cart.x, cart.z);
    let strip = 0,
      mobile = 0,
      busy = false;
    for (const f of w.formations) {
      const g = s.groups[f.index],
        side = f.armyId;
      if (g.field) g.field.inside = 0;
      wards?.fill(0);
      let eligible = 0;
      const exit = exitBounds(t, f, g, f.isRouting);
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
          const canExit = !rallyEnabled(m) || g.rally?.phase === 'withdrawn';
          if (
            canExit &&
            Math.abs(z - exit.z) < exit.halfZ &&
            Math.abs(x - exit.x) < exit.halfX
          ) {
            w.identityPacked[i] = withLifecycle(w.identityPacked[i], LifecycleState.WITHDRAWN);
            f.aliveCount--;
            g.active--;
            f.movement.withdrawn++;
            score.withdrawn[side]++;
            g.tokens -= w.ammo[i];
            f.routingCount = Math.max(0, f.routingCount - 1);
            continue;
          }
          // A permanent departure is final even if the walk to the edge
          // takes another minute. A group with a live rally can still play.
          // Keep the original exit timing for historical continuous clocks.
          if (m.kind !== 'deathmatch' && !(score.controlTicks && canExit)) score.present[side]++;
          continue;
        }
        if (isRecoveringOrReforming(g)) {
          if (m.kind !== 'deathmatch') score.present[side]++;
          continue;
        }
        score.present[side]++;
        if (!side) mobile++;
        if (
          active &&
          !side &&
          z >= t.fortLineZ &&
          z < t.fortLineZ + 18 &&
          Math.abs(x - claim.centerX) < claim.length * 0.5
        )
          strip++;
        if (wards) {
          if (this.carried[i] || f.isRouting) continue;
          eligible++;
        }
        if (!score.zones.length) continue;
        if (score.controlTicks && this.carried[i]) continue;
        const zi = score.supply ? supplyPost(x, z) : wards
          ? wardIndex(x, z)
          : score.zones.length === 1
            ? 0
            : x < -90
              ? 0
              : x < 0
                ? 1
                : x < 90
                  ? 2
                  : 3;
        const zone = score.zones[zi];
        if (
          wards
            ? Math.max(Math.abs(x - zone.x), Math.abs(z - zone.z)) <= zone.radius + 20
            : (x - zone.x) ** 2 + (z - zone.z) ** 2 <= (zone.radius + 20) ** 2
        )
          this.flags[i] |= IN_RANGE;
        if (!inZone(zone, x, z)) continue;
        if (wards) wards[zi]++;
        if (g.field && !this.carried[i] && zone === score.zones[g.post]) g.field.inside++;
        zone.inside[side]++;
        if (f.index === score.requiredGroup) score.requiredInside++;
        score.inside[side]++;
        if (!(this.flags[i] & VISITED)) {
          score.arrived[side]++;
          this.flags[i] |= VISITED;
        }
      }
      if (wards) {
        if (eligible >= townQuorum(f.initialCount)) score.eligibleGroups![side]++;
        const here = townPresence(wards, f.initialCount);
        if (establishWard(g, here, w.tick)) score.zones[here].ward!.groups[side]++;
      }
    }
    if (rallyEnabled(m)) score.recoverable = refreshLiveRallyCounts(w, s);
    s.stripNeeded = active ? stripMinimum(mobile, claim.length) : 0;
    s.gateCount = strip;
    if (!advance) {
      updateClaims(score, m);
      return;
    }
    if (active && strip >= s.stripNeeded) {
      const need = Math.round(
        (second ? 26 : 12) * 20 * (0.7 + 0.3 * w.scenario.terrain.fortificationStrength),
      );
      s.gateTicks++;
      if (s.gateTicks >= need) {
        gateOpen(w, s, claim.id);
        s.gateTicks = 0;
        s.gateCount = s.stripNeeded = 0;
        s.stripGroup = -1;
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
    const old = score.leader;
    // The circle remains a rendezvous for existing commanders. Convoys
    // have one result, settled from the people who actually crossed.
    if (w.convoy) w.convoy.step(w);
    else scoreTick(score, m, s.initial, w.tick);
    if (s.reinforcements) observeReinforcements(w, s);
    if (score.leader !== old) {
      const description = score.leader < 0
        ? score.controlTicks ? 'Equal scoring rates' : 'No clear lead'
        : w.scenario.armies[score.leader === 0 ? 0 : 1].name +
          (score.controlTicks ? ' earns points faster' : ' leads');
      record(
        s,
        w.tick,
        -1,
        'score',
        description + ' · ' +
          (m.supply || m.kind === 'occupation' || (score.controlTicks && m.kind === 'plazas') ? score.claims : score.inside).join(' / '),
      );
    }
    if (score.reason) {
      w.winnerArmyId = score.winner;
      record(s, w.tick, -1, 'result', resultText[score.reason]);
    }
  }
}
