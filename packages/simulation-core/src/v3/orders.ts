import { handleReinforcement, respondToCalls } from './reinforcement.js';
import { coverInstruction, isFieldRequest, isCoverOrder, isCrossingOrder, tracksFormationProgress, usesArmyOrder } from '@battlelab/scenario-schema';
import { getActiveYield } from '../v4/movement/bridgeTraffic.js';
import { selectV4Crossing } from '../v4/movement/routePlanner.js';
import { detectSilentStall, evaluate18ArcRetreat } from '../v4/movement/safeRetreat.js';
import { reviewMovement } from './movementReview.js';
import { dressFront } from './line.js';
import { chainMode } from './chain/types.js';
import { detachOpeningLinks, refreshLinks } from './chain/coordination.js';
import { coordinate } from './commander.js';
import { planTactic, adoptTactic } from './tactics.js';
import { observeFront, hasFieldAction } from './sight.js';
import { approachCost, needsRoom, stageEntrance } from './courtyard.js';
import { assignedBridge, crowded, hasNearbyReturnee, riverFront } from './traffic.js';
import { coverVacancy, specialist, seekSpace, reviewSpace } from './roles.js';
import { recoveryHeading } from './alignment.js';
import { isCavalryCanterAllowed } from './cavalryCycle.js';
import { squareAmount } from './shape.js';
import { distance2, heading } from './numeric.js';
import { PLAZA_ORDERS, SUPPLY_ORDERS, SUPPLY_POSTS, UNIT_CATALOG, type Mission, type Directive } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../BattleSimulation.js';
import {
  LifecycleState,
  unpackLifecycle,
  withLifecycle,
  type FormationRuntimeState as Group,
} from '../types.js';
import { followCorridor } from '../corridor.js';
import type { FormationMovement } from '../maneuver.js';
import {
  accept,
  assembled,
  intentLabel,
  player,
  type Council,
  type Observation,
  type Proposal,
} from './policy.js';
import { record, type Company, type MissionState } from './state.js';
import { observe, occupant, report } from './knowledge.js';
import { request, review } from './schedule.js';
import { exitBounds, inZone, plazaX, withdrawAt, wardNames } from './objective.js';
import { isRecoveringOrReforming, beginBreakOrWithdraw, minRallyPeople, rallyEnabled, stepRally } from './rally.js';

const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));
const distance = (f: Group, x: number, z: number) => distance2(x - f.centroidX, z - f.centroidZ);
/** A banner in reach of the center does not imply that a remaining
 * token is in reach. Check only the observed flag and our own roster.
 * A short cooldown can expire in place, so it need not break the order. */
function available(w: BattleSimulation, f: Group, g: Company) {
  if (!g.tokens || !g.contact?.seen) return false;
  const c = occupant(w, f, g.contact);
  if (!c) return false;
  const a = w.kinematicsA;
  for (let j = 0; j < f.initialCount; j++) {
    const i = f.startAgentIdx + j;
    if (!w.ammo[i] || w.mission!.carried[i] || unpackLifecycle(w.identityPacked[i]) !== LifecycleState.ALIVE)
      continue;
    const crew = g.crews[j >> 2];
    if (crew && (crew.active < 2 || crew.operator !== (j & 3))) continue;
    const x = a[i * 4],
      z = a[i * 4 + 1];
    const d = distance2(c.x - x, c.z - z);
    if (d > 2 && d <= g.profile.reach && w.terrain.barrierTime(x, z, c.x, c.z) === Infinity) return true;
  }
  return false;
}
function view(w: BattleSimulation, f: Group, g: Company, m: Mission): Observation {
  const traits = w.scenario.commanders?.sides[f.armyId];
  const c = g.contact;
  const zone = w.mission!.current.score.zones[g.post];
  const station = m.kind === 'hold' && !!w.terrain.enclosure && specialist(g.profile);
  const reaction = 8 + Math.round((100 - (traits?.discipline ?? 50)) / 8);
  const gate =
    w.terrain.enclosure &&
    f.armyId === 0 &&
    w.terrain.fortifications.every((w) => w.face !== 'front' || !w.breached);
  return {
    tick: w.tick,
    profile: g.profile,
    current: g.intent,
    since: g.since,
    readyAt: g.readyAt,
    people: f.aliveCount,
    fraction: f.aliveCount / f.initialCount,
    cohesion: f.cohesion,
    slotError: f.movement.mismatch,
    energy: f.avgStamina,
    strain: g.strain,
    reserve: !g.released,
    atGoal: distance(f, g.goalX, g.goalZ) < Math.max(2, Math.min(m.radius * 0.22, f.depth * 0.25)),
    clearing: !!zone && needsRoom(w, f, g, zone),
    recoveringLine:
      g.courtyard &&
      !specialist(g.profile) &&
      !g.profile.rider &&
      !f.movement.gateSide &&
      f.movement.mismatch >= 5 &&
      g.pressureUntil <= w.tick &&
      f.centroidZ < w.terrain.fortLineZ - Math.max(12, f.depth * 0.55),
    covering: g.covering >= 0,
    diverting: !!g.retry?.via,
    stationed: station,
    outerPost: station && g.goalZ > w.terrain.fortLineZ,
    contestable:
      !!c?.seen &&
      (!zone || (inZone(zone, c.x, c.z) && distance(f, zone.x, zone.z) <= zone.radius * 1.25)) &&
      (!w.terrain.enclosure ||
        m.kind !== 'hold' ||
        distance(f, g.goalX, g.goalZ) < Math.max(5, f.depth * 0.36)),
    gap: c?.seen ? distance(f, c.x, c.z) : null,
    receding: !!(c?.seen && (c.movingAwayUntil ?? 0) > w.tick),
    hasTokens: g.tokens > 0,
    markerAvailable: g.field ? hasFieldAction(w, f) : available(w, f, g),
    exhaustedRole: g.profile.role === 'support' && !g.crews.length && !g.tokens && g.stats.spent > 0,
    blocked: !!gate && m.opening === 'sealed' && distance(f, 0, w.terrain.fortLineZ + 10) < 16,
    pressured: g.pressureUntil > w.tick && w.tick - g.pressureSince >= reaction,
    warned: !!(
      c?.seen &&
      c.signal &&
      // One warning per continuous sighting. Fresh pressure can still
      // trigger another response after the rest period.
      (c.firstSeen ?? c.tick) > g.panelReady - 30 &&
      w.tick - (c.firstSeen ?? c.tick) >= reaction &&
      distance(f, c.x, c.z) < 40
    ),
    panelRest:
      w.tick < g.panelReady ||
      (g.intent === 'guard' && w.tick - g.since >= 48 + Math.round(20 * f.avgStamina)),
    defending: (m.kind === 'hold' || m.kind === 'occupation') && f.armyId === 1,
    canRide: g.riding,
    aggression: traits?.aggression ?? 50,
    discipline: traits?.discipline ?? 50,
    drift: g.drift,
    deferReform: !!g.retry || w.tick < g.reformAfter || (g.intent === 'reform' && w.tick - g.since > 150),
    passage: !!(
      w.terrain.enclosure &&
      !gate &&
      g.homeZ > w.terrain.fortLineZ &&
      g.goalZ < w.terrain.fortLineZ &&
      f.centroidZ > w.terrain.fortLineZ - Math.min(28, f.depth * 0.6 + 3) &&
      Math.max(f.width, f.depth) > Math.max(10, (w.terrain.fortifications[4]?.length ?? 0) * 0.3)
    ),
    ...(rallyEnabled(m)
      ? {
          morale: f.morale,
          rallyEnabled: true,
          rallyRallies: g.rally?.rallies ?? 0,
          rallyLastBreakCount: g.rally?.lastBreakCount ?? f.initialCount,
          rallyCooldownUntil: g.rally?.cooldownUntil ?? 0,
          rallyMinPeople: minRallyPeople(f.initialCount),
        }
      : {}),
  };
}
function issue(
  w: BattleSimulation,
  s: MissionState,
  f: Group,
  o: Observation,
  p: Proposal,
  source: 'player' | 'policy',
) {
  const g = s.groups[f.index],
    m = f.movement;
  if (!accept(o, p, g.until, source)) {
    if (source === 'player') record(s, w.tick, f.index, 'reject', 'Group unable to accept that order');
    return;
  }
  if (w.tick < g.until) g.stats.interrupts++;
  const old = g.intent;
  if (p.order === 'contest' && o.receding && o.defending && g.profile.drill === 'follow') g.stats.followed++;
  if (old === 'guard' && p.order !== 'guard') g.panelReady = w.tick + 30;
  if (p.order === 'guard') {
    g.stats.guarded++;
    if (o.warned && !o.pressured) g.stats.warned++;
  }
  if (old === 'reform' && p.order !== 'reform') {
    g.reformAfter = w.tick + 160;
    if (p.order !== 'leave' && assembled(o)) {
      g.stats.rejoined++;
      record(s, w.tick, f.index, 'recovered', 'Back in formation. Mean slot error below four.');
    } else if (source === 'policy' && p.order !== 'leave' && w.tick - g.since > 150) {
      g.stats.reformTimeouts++;
      g.retry = seekSpace(w, s, f);
      record(
        s,
        w.tick,
        f.index,
        'blocked',
        'Regroup time expired. Mean slot error ' + m.mismatch.toFixed(1) + '.',
      );
    } else {
      g.stats.reformInterrupted++;
      record(
        s,
        w.tick,
        f.index,
        'blocked',
        'Regroup interrupted by ' + intentLabel(p.order, !!s.score.eligibleGroups, !s.score.zones.length).toLowerCase() + '.',
      );
    }
  }
  g.intent = p.order;
  g.since = w.tick;
  g.reason = p.reason;
  g.orders++;
  if (old !== g.intent) g.stateChanges++;
  g.until =
    w.tick +
    (p.order === 'wait'
      ? 10
      : p.order === 'commit' || p.order === 'prepare'
        ? 26
        : p.order === 'guard'
          ? 28
          : p.order === 'reform'
            ? 55
            : 38);
  if (p.order === 'reform') g.stats.reforms++;
  if (p.order === 'recover') g.readyAt = w.tick + 96;
  if (p.order === 'circle') g.turn++;
  if (source === 'player') {
    g.released = true;
    g.retry = null;
    if (g.field) {
      if (chainMode(w.scenario.mission?.generals?.[f.armyId])) detachOpeningLinks(w, s, f.index);
      if (g.field.order.issuer) {
        const order = g.field.order;
        order.partner = -1;
        if (order.task === 'rally' || order.task === 'relieve') {
          order.task = 'secure';
          g.field.handedOver = false;
        }
      }
      delete g.field.order.method;
      delete g.field.order.issuer;
      g.field.leg = null;
      g.field.maneuver = null;
      g.field.station = null;
    }
    g.lock = p.order as Directive;
    // Relinquish old routes only when the direction of travel changes.
    if (g.intent === 'return' || g.intent === 'leave' || g.intent === 'hold') {
      m.trace = [];
      m.traceTick = -1;
      m.gateSide = 0;
    }
  }
  if (g.intent === 'leave') {
    g.contact = null;
    f.targetFormationIdx = -1;
    f.isRouting = true;
    f.moraleBand = 'routing';
    m.routedAt = w.tick;
    m.trace = [];
    m.traceTick = -1;
    m.gateSide = 0;
    for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
      if (unpackLifecycle(w.identityPacked[i]) === LifecycleState.ALIVE)
        w.identityPacked[i] = withLifecycle(w.identityPacked[i], LifecycleState.ROUTING);
    }
    if (rallyEnabled(w.scenario.mission!)) {
      beginBreakOrWithdraw(w, s, f, g, p, source);
    }
  }
  m.targetSince = w.tick;
  record(s, w.tick, f.index, 'order', intentLabel(g.intent, !!s.score.eligibleGroups, !s.score.zones.length) + ' · ' + g.reason);
}
function post(w: BattleSimulation, s: MissionState, f: Group, destination: number) {
  const g = s.groups[f.index];
  if (!s.score.zones[destination] ||
      (destination === g.post && !s.score.zones[destination].ward && !s.score.supply)) return;
  g.post = destination;
  g.assignedAt = w.tick;
  g.reassignments++;
  const sector = s.score.zones[destination];
  const site = s.score.supply ? SUPPLY_POSTS[destination].name : undefined;
  if (sector.ward || site) {
    g.goalX = sector.x;
    g.goalZ = sector.z;
  } else g.goalX = (plazaX[destination] ?? sector.x) + (((f.contest?.ordinal ?? f.index) % 3) - 1) * 6;
  if (g.field) {
    g.field.order = {
      ...g.field.order,
      x: g.goalX,
      z: g.goalZ,
      tick: w.tick,
      reason: site ? 'Player assigned ' + site : sector.ward
        ? 'Player assigned ' + wardNames[destination]
        : 'Player assigned square ' + 'ABCD'[destination],
      ...(sector.ward || site ? { task: 'secure' as const, partner: -1 } : {}),
    };
    g.field.leg = null;
  }
  f.movement.traceTick = -1;
  f.movement.trace = [];
  f.movement.gateSide = 0;
  record(
    s,
    w.tick,
    f.index,
    'order',
    site ? 'Reassigned to ' + site : sector.ward ? 'Reassigned to ' + wardNames[destination] : 'Reassigned to square ' + 'ABCD'[destination],
  );
}
function general(w: BattleSimulation, s: MissionState) {
  report(w, s);
  if (w.tick % 100) return;
  for (const a of [0, 1] as const) {
    coverVacancy(w, s, a);
    const reserves = w.formations.filter(
      (f) => f.armyId === a && f.aliveCount && !s.groups[f.index].released,
    );
    if (!reserves.length) continue;
    const lead = s.reports[a],
      traits = w.scenario.commanders?.sides[a];
    const tired = w.formations.find(
      (f) =>
        f.armyId === a &&
        s.groups[f.index].released &&
        f.aliveCount > 0 &&
        !f.isRouting &&
        (f.aliveCount < f.initialCount * 0.68 || f.avgStamina < 0.4 || s.groups[f.index].stuck),
    );
    const delay = 100 + Math.round((100 - (traits?.aggression ?? 50)) * 2);
    if (w.tick - s.changed[a] < delay && s.changed[a] >= 0) continue;
    if (!lead && !tired && w.tick < delay * 3) continue;
    const near = lead ?? tired?.movement;
    const x = near ? ('x' in near ? near.x : near.goalX) : 0;
    const compare = traits?.creativity ?? 50;
    let f = reserves[0];
    for (const r of reserves)
      if (
        Math.abs(r.centroidX - x) * (compare > 75 ? -1 : 1) <
        Math.abs(f.centroidX - x) * (compare > 75 ? -1 : 1)
      )
        f = r;
    const g = s.groups[f.index];
    g.released = true;
    const source = lead?.source ?? tired?.index ?? -1;
    g.release = {
      tick: w.tick,
      cause: lead ? 'report' : tired ? 'relief' : 'scheduled',
      source,
      observed: lead?.tick ?? -1,
      received: lead?.received ?? -1,
    };
    if (w.scenario.mission!.kind === 'plazas' && source >= 0)
      post(w, s, f, lead?.post ?? s.groups[source].post);
    const reason = lead
      ? 'Banner reported by ' +
        w.formations[source].name +
        ' · ' +
        ((w.tick - lead.tick) / 20).toFixed(1) +
        ' s old'
      : tired
        ? 'Relieve ' + tired.name
        : 'Scheduled relief';
    record(s, w.tick, f.index, 'reserve', reason);
    s.activated[a]++;
    s.changed[a] = w.tick;
    s.released[a] = f.index;
    const history = w.orders[a];
    history.push({ tick: w.tick, formationIndex: f.index, stance: 'advance', reason });
    if (history.length > 3) history.shift();
    request(s.queue, f.index, w.tick);
  }
}

/** All route choices, including a standing order that just came due,
 * go through normal acceptance, lock, coordination and path cleanup. */
function deliver(w: BattleSimulation, m: Mission, s: MissionState, f: Group, order: Directive, tick: number) {
  const g = s.groups[f.index];
  const p = player(order, tick);
  if (p) {
    const destination = m.supply
      ? SUPPLY_ORDERS.findIndex((o) => o === order)
      : PLAZA_ORDERS.findIndex((o) => o === order);
    if (f.aliveCount && !f.isRouting) post(w, s, f, destination);
    if (m.kind === 'occupation' && destination >= 0) p.reason = 'Player selected ' + wardNames[destination];
    issue(w, s, f, view(w, f, g, m), p, 'player');
    if (m.traffic && isCrossingOrder(order) && g.since === w.tick && g.lock === 'join' && !f.isRouting) {
      g.lock = order;
      // A new route can replace an approach. Never pivot the rear
      // files of a formation already passing through the water.
      const r = f.movement;
      if (!r.gateSide || Math.min(Math.abs(f.anchorZ - r.gateZ), Math.abs(f.centroidZ - r.gateZ)) >
          w.terrain.riverHalfWidth + 6 + f.depth / 2) r.gateSide = r.gateHalf = 0;
      r.trace = [];
      r.traceTick = -1;
    }
  } else if (g.intent !== 'leave') {
    g.lock = null;
    g.until = w.tick;
    record(s, w.tick, f.index, 'order', 'Local control restored');
    request(s.queue, f.index, w.tick);
  }
}

export function direct(w: BattleSimulation, m: Mission, s: MissionState, council: Council) {
  if (!s.command) general(w, s);
  // External commands are never coalesced. Apply every command before ordinary reviews.
  while (s.delivered < m.orders.length && m.orders[s.delivered].tick <= w.tick) {
    const cmd = m.orders[s.delivered++],
      f = w.formations.find((f) => f.id === cmd.group);
    if (!f) throw new Error('Missing group in accepted mission order');
    if (handleReinforcement(w, s, f.index, cmd.order, s.delivered - 1)) continue;
    if (!isCoverOrder(cmd.order) && !isFieldRequest(cmd.order)) deliver(w, m, s, f, cmd.order, cmd.tick);
  }
  // The call rests on last tick's friendly report. A newer manual order
  // already cancelled it. No retry after a refusal.
  if (s.reinforcements) respondToCalls(w, s, (index, order) => deliver(w, m, s, w.formations[index], order, w.tick));
  const signal = w.convoy?.current;
  if (signal?.phase === 'WITHDRAW_EVAC' && w.tick === signal.phaseChangedTick + 1 && m.convoyMission) {
    for (const id of m.convoyMission.rearGuardGroupIds) {
      const order = coverInstruction(m, id, s.delivered, w.tick);
      if (!order) continue;
      const f = w.formations.find(unit => unit.id === id)!;
      const g = s.groups[f.index];
      if (g.lock || !f.aliveCount || f.isRouting || isRecoveringOrReforming(g)) {
        record(s, w.tick, f.index, 'reject', 'Rear guard unavailable when cover ended');
        continue;
      }
      deliver(w, m, s, f, order, w.tick);
    }
  }
  stepRally(w, m, s);
  if (s.command) {
    coordinate(w, s, m);
    refreshLinks(w, s);
  }
  if (m.opening === 'open' && s.stripNeeded) staffStrip(w, s);
  review(s.queue, w.tick, (i) => {
    const f = w.formations[i],
      g = s.groups[i];
    if (!f.aliveCount || f.isRouting || g.rally?.phase === 'reforming') return;
    if (g.field) {
      observeFront(w, s, f);
      dressFront(f, g);
    } else {
      observe(w, s, f);
      reviewSpace(w, f, g);
    }
    if (g.lock) return;
    const o = view(w, f, g, m);
    g.stats.decisions++;
    const old = g.intent;
    const scheduled = m.kind === 'withdraw' && f.armyId === 0 && w.tick >= withdrawAt(m);
    const tactic = g.field && !scheduled ? planTactic(w, s, m, f, o) : null;
    const p = scheduled
      ? { order: 'leave' as const, breakCause: 'scheduled' as const, reason: 'Scheduled exit window', tick: w.tick }
      : (tactic ?? council.propose(o));
    if (p && g.intent === p.order && o.tick >= g.until && g.reason !== p.reason) {
      // A continuing activity can acquire a new reason without restarting
      // the clock or inventing an additional order.
      g.reason = p.reason;
    }
    if (p) issue(w, s, f, o, p, 'policy');
    if (tactic) adoptTactic(w, s, f, tactic, old);
  }, 8, usesArmyOrder(m) ? w.formations : undefined);
}

// Only the posted "one, then two" game needs someone to leave the main
// queue. Pick once, from eligible friendly groups, and yield to the player.
function staffStrip(w: BattleSimulation, s: MissionState) {
  const t = w.terrain,
    claim = t.fortifications[5];
  const eligible = (f: Group) => {
    const g = s.groups[f.index];
    return (
      f.armyId === 0 &&
      !g.lock &&
      !specialist(g.profile) &&
      !f.isRouting &&
      f.aliveCount >= s.stripNeeded &&
      g.released &&
      f.centroidZ > t.fortLineZ &&
      f.anchorZ > t.fortLineZ
    );
  };
  if (s.stripGroup >= 0 && eligible(w.formations[s.stripGroup])) return;
  let best = Infinity,
    index = -1;
  for (const f of w.formations) {
    if (!eligible(f)) continue;
    const cost = distance(f, claim.centerX, t.fortLineZ + 9);
    if (cost < best) {
      best = cost;
      index = f.index;
    }
  }
  if (index !== s.stripGroup) {
    if (index >= 0) {
      const r = w.formations[index].movement;
      r.gateSide = r.gateHalf = 0;
      r.traceTick = -1;
      record(s, w.tick, index, 'gate', 'Assigned to open the second entrance');
    }
    s.stripGroup = index;
  }
}

// Join a queue on our own side of a narrow opening. Rank is a strict total
// order from deployment, so no two groups can both yield to each other.
// Follow the measured center of the preceding group, never its virtual guide.
function preceding(w: BattleSimulation, s: MissionState, f: Group) {
  const g = s.groups[f.index],
    t = w.terrain;
  if (t.hasRiver) return riverFront(w, s, f);
  const gate = t.fortifications[4];
  if (
    !t.enclosure ||
    t.hasRiver ||
    !gate ||
    g.homeZ <= t.fortLineZ ||
    g.goalZ >= t.fortLineZ ||
    f.centroidZ < t.fortLineZ + 8 ||
    f.anchorZ < t.fortLineZ + 6 ||
    Math.max(f.width, f.depth) < gate.length * 0.3
  )
    return;
  const wing = g.homeX < 0;
  const rank = (c: Company) => approachCost(c, t.fortLineZ);
  const own = rank(g);
  let first: Group | undefined,
    best = -Infinity;
  for (const other of w.formations) {
    if (
      other === f ||
      other.index === s.stripGroup ||
      other.armyId !== f.armyId ||
      !other.aliveCount ||
      other.isRouting ||
      other.centroidZ < t.fortLineZ - 5
    )
      continue;
    const c = s.groups[other.index];
    if (
      c.field?.passage?.job === 'cover' ||
      c.homeX < 0 !== wing ||
      c.homeZ <= t.fortLineZ ||
      c.goalZ >= t.fortLineZ ||
      !c.released ||
      c.lock === 'hold' ||
      c.lock === 'return' ||
      (c.stuck && c.waits >= 2 && c.preceding === -1)
    )
      continue;
    const key = rank(c);
    if (key > own || (key === own && other.id >= f.id)) continue;
    if (key > best || (key === best && first && other.id > first.id)) {
      first = other;
      best = key;
    }
  }
  return first;
}

export function guide(w: BattleSimulation, s: MissionState, move: FormationMovement, f: Group) {
  const g = s.groups[f.index],
    route = f.movement,
    t = w.terrain;
  if (!f.aliveCount) {
    g.contact = null;
    f.targetFormationIdx = -1;
    route.phase = route.withdrawn ? 'withdrawn' : 'defeated';
    route.speed = 0;
    return;
  }
  const p = g.profile,
    order = g.intent,
    contact = g.contact;
  const dir = f.armyId === 0 ? 1 : -1;
  let x = g.goalX,
    z = g.goalZ;
  const chosen = isCrossingOrder(g.lock) && order === 'join' ? assignedBridge(w, g) : undefined;
  if (chosen) {
    // A route order includes the destination. It never alters the post
    // retained by the commander for a later hand-back.
    const c = w.convoy?.config;
    const bank = Math.sign(g.homeZ - t.getRiverCenterZ(g.homeX)) || dir;
    x = c && f.armyId === c.escortArmyId
      ? c.corridor.x + clamp(chosen.x - c.corridor.x, -c.corridor.halfWidth * 0.76, c.corridor.halfWidth * 0.76)
      : chosen.x;
    z = c && f.armyId === c.escortArmyId ? c.evacLineZ - 22 : t.getRiverCenterZ(x) - bank * (t.riverHalfWidth + 36);
  }
  const outside = t.enclosure && f.centroidZ > t.fortLineZ;
  const hasGate = t.enclosure && t.fortifications.some((b) => b.face === 'front' && b.breached);
  const court = !!t.enclosure && w.scenario.mission!.kind === 'hold';
  const approach = outside && !hasGate && f.armyId === 0 && g.goalZ < t.fortLineZ;
  const close = !!contact?.seen && distance(f, contact.x, contact.z) < Math.max(f.depth + 6, 13);
  const atGate = approach && Math.abs(f.anchorZ - t.fortLineZ) < 18;
  const quiet = order === 'hold' || order === 'wait' || order === 'reform';
  const leg = !g.lock && !f.isRouting && g.field?.leg?.intent === order ? g.field.leg : null;
  const onStrip = f.index === s.stripGroup && !g.lock && !f.isRouting;
  const traffic =
    !g.lock && w.v4Movement?.config.enabled && t.hasRiver && !t.hasFortifications && !t.enclosure
      ? w.v4Movement
      : undefined;
  const threat = contact?.seen ? { x: contact.x, z: contact.z } : null;
  const needsLane = (tx: number, tz: number) => {
    const a = f.anchorZ - t.getRiverCenterZ(f.anchorX),
      b = tz - t.getRiverCenterZ(tx),
      half = t.riverHalfWidth + 6;
    return !!route.gateSide || a * b < 0 || (Math.abs(b) < half && Math.abs(a) > half);
  };
  if (traffic && !quiet && (order === 'join' || order === 'contest') && needsLane(x, z))
    selectV4Crossing(w, f, x, z, traffic, threat);
  const front = !onStrip && (order === 'join' || order === 'contest') ? preceding(w, s, f) : undefined;
  const before = g.preceding;
  g.preceding = front?.index ?? -1;
  if (before !== g.preceding && (front || order === 'join'))
    record(
      s,
      w.tick,
      f.index,
      front ? 'blocked' : 'recovered',
      front ? 'Queue behind ' + front.name : 'Passage queue advanced',
    );
  route.phase = 'advance';
  route.desiredBreadth = 1;
  if (onStrip) {
    x = t.fortifications[5].centerX;
    z = t.fortLineZ + 9;
    route.phase = 'gate';
  } else if (quiet) {
    x = f.anchorX;
    z = f.anchorZ;
    route.phase = order === 'hold' ? 'hold' : order === 'wait' ? 'waiting' : 'regroup';
    if (order === 'reform') {
      x = f.centroidX;
      z = f.centroidZ;
    }
    if (order === 'wait' && g.released) route.phase = 'blocked';
  } else if (order === 'leave' && g.rally?.phase === 'recovering') {
    x = g.rally.targetX;
    z = g.rally.targetZ;
    route.phase = 'regroup';
  } else if (order === 'leave' && g.rally?.phase === 'retreating') {
    x = g.rally.targetX;
    z = g.rally.targetZ;
    route.phase = 'fallback';
  } else if (order === 'leave' || order === 'return') {
    x = g.homeX;
    z = order === 'return' ? g.homeZ : exitBounds(t, f, g).z;
    route.phase = 'fallback';
  } else if (front && t.hasRiver) {
    const c = assignedBridge(w, g)!;
    const side = Math.sign(g.homeZ - t.getRiverCenterZ(g.homeX));
    const landing = t.riverHalfWidth + Math.max(16, 0.6 * f.depth + 8);
    const gap = (front.centroidZ - c.z) * side + 0.65 * (f.depth + front.depth) + 10;
    const shift = Math.sign(g.homeX - c.x || 1);
    x = front.isRouting
      ? c.x + shift * Math.max(Math.abs(g.homeX - c.x), c.width + f.width * 0.6 + 6)
      : g.homeX;
    z = c.z + side * Math.max(landing, Math.min(side * (g.homeZ - c.z), gap));
    route.phase = 'waiting';
  } else if (front) {
    const gate = t.fortifications[4];
    const clearance = 9 + 0.61 * (f.depth + front.depth);
    z = Math.max(t.fortLineZ + 14, Math.min(g.homeZ, front.centroidZ + clearance));
    const side = g.homeX < 0 ? -1 : 1;
    const apron = Math.min(Math.abs(g.homeX), (z - t.fortLineZ) * 0.44 + gate.length * 0.18);
    x = side * apron;
    if (g.courtyard && !g.lock) {
      // Interleaving alternate files almost doubles the depth of the
      // leading group. Leave space for its tail and our own opposite wing.
      const tail = front.depth * (1 - front.movement.breadth);
      z = Math.min(g.homeZ, Math.max(t.fortLineZ + f.depth * 0.5 + 9, z + tail));
      x = side * Math.max(apron, f.width * 0.5 + 0.8);
    }
    route.phase = 'waiting';
  } else if (approach) {
    const gate = t.fortifications.find((b) => b.isGate)!;
    const stage = stageEntrance(w, f, g, gate);
    if (stage) {
      x = stage.x;
      z = stage.z;
    } else {
      const queue = Math.floor(Math.abs(g.lane) * 2.4);
      x = clamp(g.lane * (gate.length * 0.43 + queue * 7), -gate.length * 0.9, gate.length * 0.9);
      z = t.fortLineZ + 10 + queue * Math.min(16, f.depth);
    }
    route.phase = 'gate';
  } else if (leg) {
    x = leg.x;
    z = leg.z;
    if (order === 'recover') route.phase = 'regroup';
  } else if (order === 'join' && g.retry?.via && !g.lock) {
    x = g.retry.via.x;
    z = g.retry.via.z;
    route.phase = 'regroup';
  } else if (order === 'recover') {
    x = (g.homeX + f.centroidX) * 0.5;
    z = f.centroidZ + dir * 17;
    route.phase = 'regroup';
  } else if (order === 'circle' && contact?.seen) {
    const phase = Math.floor((w.tick - g.since) / 90) + g.turn;
    const xSign = w.symmetricExecution && f.armyId === 1 ? -1 : 1;
    x = contact.x + xSign * (phase % 2 ? 1 : -1) * 16;
    z = contact.z + dir * 18;
    route.phase = 'skirmish';
  } else if (order === 'relay' || order === 'rotate') {
    if (order === 'relay' || (Math.floor(w.tick / 40) + (f.contest?.ordinal ?? f.index)) % 2 === 0) {
      x = f.anchorX;
      z = f.anchorZ;
    }
    route.phase = order === 'rotate' ? 'skirmish' : 'contact';
  } else if (order === 'guard') {
    const zone = s.score.zones[g.post];
    if (!zone || inZone(zone, f.centroidX, f.centroidZ) || g.pressureUntil > w.tick || close) {
      x = f.anchorX;
      z = f.anchorZ;
    }
    route.phase = 'guard';
  } else if ((order === 'prepare' || order === 'commit' || order === 'contest') && contact?.seen) {
    if (court && order === 'contest' && p.drill !== 'follow') {
      x += clamp(contact.x - x, -4, 4);
      z += clamp(contact.z - z, -4, 4);
    } else {
      x = contact.x;
      z = contact.z;
    }
    route.phase = 'contact';
  } else if (!specialist(p) && close && contact && g.profile.drill === 'flexible' && distance(f, x, z) > 5) {
    // Small corrections only. The mission retains ownership of the destination.
    x += clamp(contact.x - x, -4, 4);
    z += clamp(contact.z - z, -4, 4);
    route.phase = 'contact';
  }
  if (court && g.homeZ > t.fortLineZ && specialist(p) && !g.lock && !f.isRouting && !onStrip) {
    // Settling a group must not turn a temporary displacement into a new
    // route. Keep the home-side post on its own side of the wall.
    if (g.goalZ > t.fortLineZ) {
      z = Math.max(g.goalZ, z);
      if (order === 'reform') x = g.goalX;
      route.gateSide = route.gateHalf = 0;
    } else if (!front && !approach) z = Math.max(g.goalZ, z);
  }
  if (!g.field && g.stuck && !quiet && !f.isRouting && !front && !onStrip && !court) {
    x += (((f.contest?.ordinal ?? f.index) + g.waits) % 2 === 0 ? 1 : -1) * 8;
    route.phase = 'regroup';
  }
  const mission = w.scenario.mission!;
  if (f.armyId === 1 && mission.kind === 'hold' && order !== 'return' && order !== 'leave' && !quiet) {
    // A visiting group reversing course must not pull the whole garrison outside.
    const range = distance2(x - mission.x, z - mission.z);
    const follow =
      p.drill === 'follow' && order === 'contest' && contact?.seen && (contact.movingAwayUntil ?? 0) > w.tick;
    const post = !g.lock && g.field?.passage;
    const bound =
      post && (post.job === 'seal' || post.job === 'shoulder')
        ? distance2(g.goalX - mission.x, g.goalZ - mission.z)
        : mission.radius * 0.91 + (follow && !t.enclosure ? 18 : 0);
    if (range > bound) {
      const scale = bound / range;
      x = mission.x + (x - mission.x) * scale;
      z = mission.z + (z - mission.z) * scale;
    }
  }
  if (
    mission.kind === 'occupation' &&
    !g.lock &&
    !f.isRouting &&
    g.released &&
    !quiet &&
    order !== 'leave' &&
    order !== 'return'
  ) {
    const sector = s.score.zones[g.post];
    if (!sector || !inZone(sector, x, z)) {
      x = g.goalX;
      z = g.goalZ;
    }
  }
  // A nearby flag can invite a local correction, never pull a group across
  // the district into another command's square.
  if (
    mission.kind === 'plazas' &&
    (order === 'contest' || order === 'circle' || order === 'commit' || order === 'prepare')
  ) {
    const zone = s.score.zones[g.post];
    if (!zone || distance2(x - zone.x, z - zone.z) > zone.radius + 12) {
      x = g.goalX;
      z = g.goalZ;
    }
  }
  if (traffic) {
    const mobile =
      !quiet &&
      !front &&
      !close &&
      !g.lock &&
      !f.isRouting &&
      order !== 'leave' &&
      order !== 'return' &&
      !f.engagedCount;
    const halt = mobile && needsLane(x, z) ? getActiveYield(w, f, traffic) : null;
    if (halt) {
      x = halt.holdX;
      z = halt.holdZ;
      route.phase = 'waiting';
      // A queued column should actually step aside instead of proceeding
      // through a stale entry reservation.
      if (Math.abs(f.anchorZ - halt.crossing.z) > t.riverHalfWidth + 6 + f.depth / 2) route.gateSide = 0;
    }
    const stall = detectSilentStall(
      w,
      f,
      traffic,
      mobile && (distance2(x - f.anchorX, z - f.anchorZ) > 2 || !!halt),
    );
    if (stall.stalled) {
      if (stall.recommendedAction === 'yield-release') {
        delete traffic.yields[f.index];
        traffic.metrics.queueReleases++;
      } else if (stall.recommendedAction === 'replan-alternate') {
        delete traffic.crossings[f.index];
        if (Math.abs(f.anchorZ - t.getRiverCenterZ(f.anchorX)) > t.riverHalfWidth + 6 + f.depth / 2)
          route.gateSide = 0;
        route.traceTick = -1;
      } else if (!route.gateSide) {
        const pick = evaluate18ArcRetreat(w, f, f.facing + Math.PI, traffic.config, traffic);
        if (pick) {
          x = pick.x;
          z = pick.z;
          route.traceTick = -1;
        }
      }
    }
  }
  const margin = Math.min(t.halfW * 0.4, Math.max(14, distance2(f.width, f.depth) * 0.48 + 8));
  x = clamp(x, -t.halfW + margin, t.halfW - margin);
  z = clamp(z, -t.halfD + (f.isRouting ? 12 : margin), t.halfD - (f.isRouting ? 12 : margin));
  route.goalX = x;
  route.goalZ = z;
  route.nextX = x;
  route.nextZ = z;
  if (onStrip || !quiet || order === 'reform') {
    if (t.blocks.length || (t.hasRiver && t.hasFortifications)) {
      if (distance2(f.anchorX - x, f.anchorZ - z) > 2 || route.trace.length)
        followCorridor(t, f, x, z, w.tick, () => request(s.paths, f.index, w.tick));
    } else {
      const retiring =
        mission.opening === 'switch' &&
        w.tick >= 800 &&
        t.fortifications[5]?.breached &&
        t.fortifications[4].breached;
      if (
        retiring &&
        route.gateSide &&
        Math.abs(f.anchorZ - t.fortLineZ) > Math.max(15, f.depth * 0.6 + 5) &&
        route.gateSide * (f.anchorZ - t.fortLineZ) > 0 &&
        route.gateX < t.fortifications[4].x1
      ) {
        route.gateSide = 0;
        record(s, w.tick, f.index, 'gate', 'Following the new route. The old one is closing.');
      }
      const crossing = traffic && needsLane(x, z);
      const lane = crossing ? selectV4Crossing(w, f, x, z, traffic, threat) : assignedBridge(w, g);
      const closed = chosen && w.v4Movement?.damagedCrossings.includes(chosen.id) && !route.gateSide;
      if ((crossing && !lane) || closed) {
        route.nextX = f.anchorX;
        route.nextZ = f.anchorZ;
        route.phase = 'blocked';
      } else move.route(f, x, z, w.formations, retiring ? 4 : -1, lane?.x);
      const pass = g.field?.passage;
      if (
        leg &&
        !onStrip &&
        pass &&
        (pass.phase === 'spread' || pass.phase === 'advance' || pass.phase === 'stand') &&
        route.gateSide === 1 &&
        f.anchorZ < pass.z - 4 &&
        z < pass.z - 8
      ) {
        route.gateSide = 0;
        route.nextX = x;
        route.nextZ = z;
        route.desiredBreadth = 1;
      }
    }
    if (route.gateSide && !atGate && order !== 'leave') route.phase = 'crossing';
  }
  const dx = route.nextX - f.anchorX,
    dz = route.nextZ - f.anchorZ,
    d = distance2(dx, dz);
  const near = contact?.seen && distance(f, contact.x, contact.z) < 50;
  // Moving the guide back over its members during a pause is a translation.
  // Turning the slots to face that small correction forces the entire group
  // to exchange places, losing energy before it can resume the assignment.
  if (order === 'reform' && !onStrip) {
    if (w.tick === g.since) f.targetFacing = recoveryHeading(w, f);
  } else if (leg && !onStrip && !front && !approach && !route.gateSide && !route.trace.length) {
    f.targetFacing = leg.facing;
  } else if (court && !p.rider && !f.isRouting && order !== 'return' && !route.trace.length && !onStrip) {
    // Translate across the post. Turning all the files to point at each
    // correction exchanges hundreds of places while barely moving a guide.
    f.targetFacing = g.reformAfter > w.tick ? f.facing : f.armyId === 0 ? Math.PI : 0;
  } else if (
    near &&
    contact &&
    (order === 'guard' || order === 'relay' || order === 'hold' || order === 'rotate' || order === 'prepare')
  ) {
    f.targetFacing = heading(contact.x - f.centroidX, contact.z - f.centroidZ);
  } else if (front && d < Math.max(9, f.depth * 0.6)) f.targetFacing = Math.PI;
  else if (d > 2) f.targetFacing = heading(dx, dz);
  f.targetFormationIdx = contact?.seen ? contact.group : -1;
  const base = UNIT_CATALOG[f.unitType],
    tempo = w.deployment.formations[f.index].tempo ?? 1;
  // A withdrawal already asks every member to run. Let the guide use that
  // pace while the group has energy instead of keeping it at a walk.
  const speed =
    p.rider && !g.riding
      ? 3
      : order === 'commit'
        ? base.sprintSpeed
        : order === 'leave' && g.rally?.phase === 'recovering'
          ? base.speed * 0.45
          : (order === 'leave' ||
                (order === 'recover' && isCavalryCanterAllowed(w) && p.role === 'warden' && g.riding)) &&
              f.avgStamina > 0.25
            ? Math.min(base.sprintSpeed, base.speed * 1.22)
            : base.speed;
  let leash = clamp(1 - route.mismatch / Math.max(10, Math.min(f.depth + 6, 25)), 0.22, 1);
  if (order === 'leave' && route.gateHalf && d > 0.2) {
    const lag = ((f.anchorX - f.centroidX) * dx + (f.anchorZ - f.centroidZ) * dz) / d;
    // Separation from the slots can mean the group has already advanced.
    // Match the walking pace when the group is ahead. Limit forward lag.
    if (lag < 3) leash = 1;
    const reach = Math.max(10, f.depth * 0.7);
    if (lag > reach && !hasNearbyReturnee(w, f, reach)) leash = 0;
  }
  // While regrouping, the target is the members themselves. A large
  // displacement is a reason to catch the guide up to them. Applying the
  // outward pace penalty here can keep it far behind a moving crowd.
  if (order === 'reform' && !onStrip && !route.gateSide && !route.trace.length) leash = 1;
  // A guide used to advance forever at 22% speed, even when its members
  // were stationary behind a busy entrance. Brake only motion away from
  // the measured group. A turn, a correction back to the group, and actors
  // approaching their individual slots can continue. The independent path
  // and river controllers already manage progress along bent passages.
  if ((order === 'join' || order === 'contest') && !route.trace.length && !t.hasRiver && d > 0.2) {
    const lx = f.anchorX - f.centroidX,
      lz = f.anchorZ - f.centroidZ;
    const limit = clamp(0.5 * f.depth * route.scale + 3, 8, 14);
    const lag = (lx * dx + lz * dz) / d;
    if (lag > 0) {
      leash *= clamp((limit - distance2(lx, lz)) / 3, 0, 1);
      if (court && !route.gateSide && !front && !onStrip) {
        // Use the slack in the group, including after a successful pause.
        // A stationary line gets time to catch up while a moving one can
        // make progress. Never penalize travel back toward the members.
        const settling = g.reformAfter > w.tick && !g.retry && g.stats.rejoined > 0;
        leash *= clamp((4 - route.mismatch) / 2, settling ? 0.05 : 0.7, 1);
      }
    }
  }
  const shifting = !!route.blend && route.blend < 1;
  const limit =
    order === 'guard'
      ? 0.31
      : shifting
        ? 0.35
        : order === 'rotate'
          ? 0.6
          : order === 'prepare'
            ? 0.7
            : f.alternate && squareAmount(f) === 1
              ? 0.65
              : 0.87;
  route.speed = d < 0.2 ? 0 : speed * tempo * leash * limit * (0.7 + 0.3 * f.avgStamina);
  if (g.field) route.speed *= g.field.gear.pace * (1 - 0.35 * g.field.stress);
  let stalled: boolean | undefined;
  if (tracksFormationProgress(mission.commandRules) && g.field) {
    stalled = reviewMovement(
      f, g, g.field, w.tick,
      !!front || quiet || (order === 'leave' && g.rally?.phase === 'recovering'),
      d > 2 || route.phase === 'blocked' || f.isRouting ||
        distance2(route.goalX - f.anchorX, route.goalZ - f.anchorZ) > 2,
    );
  } else if (w.tick - g.progressAt >= 120) {
    stalled =
      (d > 2 || route.phase === 'blocked' || f.isRouting) &&
      !front &&
      !quiet &&
      distance2(g.lastX - f.centroidX, g.lastZ - f.centroidZ) < 1.5;
  }
  if (stalled !== undefined) {
    const nearby = stalled && f.isRouting ? crowded(w, f) : 0;
    if (stalled) {
      g.waits++;
      if (!g.stuck || (nearby > 0 && !g.crowded))
        record(
          s,
          w.tick,
          f.index,
          'blocked',
          nearby
            ? 'Return blocked by a crowd of opposing players.'
            : 'No progress for six seconds. Recheck the passage.',
        );
      route.traceTick = -1;
    } else if (g.stuck) {
      const status = g.field?.movementReview?.status;
      record(s, w.tick, f.index, 'recovered',
        status === 'engaged' ? 'In action at the front' :
        status === 'recovering' ? 'Regaining readiness' :
        status === 'waiting' ? 'Waiting under orders' :
        status === 'in-position' ? 'Reached the current position' : 'Movement resumed');
    }
    g.crowded = nearby;
    g.stuck = stalled;
    g.progressAt = w.tick;
    g.lastX = f.centroidX;
    g.lastZ = f.centroidZ;
  }
}
