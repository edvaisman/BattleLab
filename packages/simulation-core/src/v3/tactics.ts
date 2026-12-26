import { usesFieldTactics, isProfileRules, usesGuardRecovery, usesLocalRelief, usesLocalDefence } from '@battlelab/scenario-schema';
import { controlWindow, inZone, townQuorum, wardNames } from './objective.js';
import { screen } from './support.js';
import { turnLeg } from './turn.js';
import { passageLeg } from './passage.js';
import { doctrine, UNIT_CATALOG, type Mission } from '@battlelab/scenario-schema';
import { replacementReady } from './chain/coordination.js';
import { movementArea, ready } from './assignment.js';
import type { BattleSimulation } from '../BattleSimulation.js';
import type { FormationRuntimeState as Group } from '../types.js';
import { note, type FieldGroup } from './fieldState.js';
import { distance2, heading, cosine, sine } from './numeric.js';
import { course } from './course.js';
import { cavalryBreakClearDistance } from './cavalryCycle.js';
import { isCoverWithdrawalEnabled, retreatCoverTarget } from './coverWithdrawal.js';
import { isGuardDisciplineEnabled } from './guardDiscipline.js';
import { isReliefHandoverEnabled, reliefArrivalSpan } from './reliefHandover.js';
import { emptyQuiverClearZ } from './emptyQuiverClear.js';
import { facingContact } from './line.js';
import { legal, intentLabel, type Proposal, type Observation, type Intent } from './policy.js';
import type { MissionState } from './state.js';

type Leg = NonNullable<FieldGroup['leg']>;
type Tactic = Proposal & { leg: Leg };
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/**
 * One review chooses a feasible, dated movement leg. Inputs are the assignment,
 * own roster, friendly partner, public terrain/clock and the local sight sample.
 * No opponent formation objects, scenario identifiers or spectator totals.
 */
export function planTactic(
  w: BattleSimulation,
  s: MissionState,
  m: Mission,
  f: Group,
  o: Observation,
): Tactic {
  const g = s.groups[f.index],
    v = g.field!,
    a = v.order,
    e = v.gear,
    p = g.profile;
  const x = f.centroidX,
    z = f.centroidZ,
    tick = w.tick;
  // A command can shape a legal response, never grant new capabilities
  // or cancel a commitment, a relief handshake or a passage slot.
  const profileRules = isProfileRules(m.commandRules);
  const method = a.method;
  const partner = a.partner >= 0 ? w.formations[a.partner] : undefined;
  const linked = partner && partner.aliveCount && !partner.isRouting &&
    (!profileRules || (ready(partner,s.groups[a.partner]) && s.groups[a.partner].released && s.groups[a.partner].intent !=='recover' && s.groups[a.partner].intent!=='return'&&s.groups[a.partner].intent!=='leave'));
  const behavior = doctrine[p.drill];
  const initiative = clamp(behavior.initiative * 0.8 + o.aggression * 0.002, 0, 1);
  const zone = movementArea(w, s, g.post);
  const home = Math.sign(g.homeZ - zone.z) || (f.armyId === 0 ? 1 : -1);
  const side = Math.sign(g.homeX - zone.x) || Math.sign(g.lane) || 1;
  const front = v.front;
  const range = front?.distance ?? Infinity;
  const normal = front
    ? facingContact(g, f)
    : distance2(a.x - x, a.z - z) > 8
      ? heading(a.x - x, a.z - z)
      : f.facing;
  const nx = sine(normal),
    nz = cosine(normal);
  const edgeDistance = (u: number, b: number) =>
    zone.ward ? Math.max(Math.abs(u - zone.x), Math.abs(b - zone.z)) : distance2(u - zone.x, b - zone.z);
  const travel = Math.max(0, edgeDistance(x, z) - zone.radius + f.depth * 0.4);
  const pace = UNIT_CATALOG[f.unitType].speed * e.pace * clamp(0.78 - v.stress * 0.32, 0.4, 0.85);
  const contributing = v.inside >= Math.max(1, 0.62 * g.active);
  v.urgent = m.kind !== 'deathmatch' && !contributing && m.kind !== 'withdraw' &&
    (s.score.controlTicks
      ? controlWindow(s.score, m, f.armyId, tick) <= (travel / pace + 7) * 20
      : m.seconds - tick / 20 <= m.sustain + travel / pace + 7);
  const choose = (
    order: Intent,
    reason: string,
    u = a.x,
    b = a.z,
    facing = normal,
    duration = 30,
  ): Tactic => {
    if (!legal(o, order)) throw Error('Invalid field proposal ' + order);
    return { order, reason, tick, leg: { intent: order, x: u, z: b, facing, expires: tick + duration } };
  };
  const persist = (): Tactic => ({ order: g.intent, reason: g.reason, tick, leg: v.leg! });
  const ongoing = () => v.leg && v.leg.intent === g.intent && tick < v.leg.expires && legal(o, g.intent);
  const recentlyCovered = v.coveredAt >= 0 && tick - v.coveredAt <= 44;
  const distToPartner = linked ? distance2(x - partner.centroidX, z - partner.centroidZ) : Infinity;

  if (!g.released && range > Math.max(10, f.depth * 0.55 + 4) && !o.pressured) {
    const post = v.staging;
    if (post && distance2(x - post.x, z - post.z) > 4) {
      return choose(
        'join',
        'Move into supporting distance while held in reserve',
        post.x,
        post.z,
        heading(post.x - x, post.z - z),
        40,
      );
    }
    return choose('wait', 'Held in reserve pending a report', x, z);
  }
  if (m.kind === 'deathmatch' && !o.hasTokens && (p.role === 'support' || p.role === 'relay'))
    return { ...choose('leave', 'No remaining support actions · withdraw'), breakCause: 'exhausted' };
  if (
    o.rallyEnabled &&
    o.morale !== undefined &&
    o.tick >= (o.rallyCooldownUntil ?? 0) &&
    o.morale <= -11 &&
    o.fraction < 0.78 &&
    (o.pressured || o.strain > 0.42)
  )
    return { ...choose('leave', 'Cohesion and morale broke under pressure'), breakCause: 'pressure' };
  if (o.fraction < 0.18 && (v.stress > 0.48 || f.morale < -3) && !v.urgent) {
    if (
      !o.rallyEnabled ||
      (o.rallyMinPeople !== undefined && o.people < o.rallyMinPeople) ||
      (o.rallyRallies ?? 0) === 0 ||
      (o.tick >= (o.rallyCooldownUntil ?? 0) && o.people <= Math.floor((o.rallyLastBreakCount ?? o.people) * 0.8))
    )
      return choose('leave', 'Remaining members cannot sustain the assignment');
  }
  if (g.intent === 'commit') {
    // The decision is irreversible through contact. No chasing a new sight
    // sample mid-run. Momentum must still be earned by individual motion.
    if (ongoing() && v.stats.shocks === v.hitsAtCommit && o.energy > 0.24 && o.cohesion > 0.36)
      return persist();
    if (v.stats.shocks > v.hitsAtCommit && tick - g.since < 34 && ongoing()) return persist();
    // A fixed step toward the home corner compounds on every cycle. On
    // assigned ground, use the previous run's frame and slide back toward
    // the group's post. Keep the original geometry for old replays.
    const pull = cavalryBreakClearDistance(w);
    let dx = side * 14,
      dz = home * pull;
    if (o.rallyEnabled && m.kind !== 'deathmatch' && v.leg?.intent === 'commit') {
      const sx = sine(v.leg.facing),
        sz = cosine(v.leg.facing);
      const lateral = clamp((a.x - x) * sz - (a.z - z) * sx, -14, 14);
      dx = -sx * pull + sz * lateral;
      dz = -sz * pull - sx * lateral;
    }
    return choose(
      'recover',
      v.stats.shocks > v.hitsAtCommit
        ? 'Contact made · break clear and recover'
        : 'Run ended · regroup before retrying',
      x + dx,
      z + dz,
      heading(dx, dz),
      96,
    );
  }
  if (g.intent === 'recover' && ongoing() && !v.urgent) return persist();

  // A convoy is a standing mission, executed by the same local
  // proposal, acceptance, route and combat pipeline as any other order.
  // The commander can only use the public phase, its own role and post.
  if (w.convoy && f.armyId === w.convoy.config.escortArmyId && g.released) {
    const { config, current } = w.convoy;
    const { corridor: c, evacLineZ } = config;
    const role = current.groups[f.index].role;
    const outbound = current.phase === 'WITHDRAW_EVAC';
    if (role === 'wagon' || role === 'rearguard' || outbound) {
      const cover = role === 'rearguard' && !outbound;
      const offset = clamp(g.homeX - c.x, -c.halfWidth * 0.75, c.halfWidth * 0.75);
      const tx = c.x + (cover ? offset : offset * 0.92);
      const tz = cover ? c.zMax + 23 : evacLineZ - 18 - Math.min(f.depth / 2, 18);
      if (distance2(x - tx, z - tz) < 5) {
        if (cover && front && legal(o, 'guard')) return choose('guard', 'Protect the crossing', x, z);
        return choose('hold', cover ? 'Keep the approach open' : 'Secure the evacuation line', x, z);
      }
      return choose('join', cover ? 'Cover the near bank' : role === 'wagon'
        ? 'Take the supply column across' : 'Break contact and cross the evacuation line',
        tx, tz, heading(tx - x, tz - z), 35);
    }
  }

  const localRelief = usesLocalRelief(m.commandRules);
  const shieldLine = (usesLocalDefence(m.commandRules) || isCoverWithdrawalEnabled(w)) && e.panel && !p.rider && !p.stock;
  // A relief is a handshake. Keep covering until someone actually arrives.
  if (a.task === 'rally' && (linked || (a.issuer && v.handedOver)) && (!v.urgent || (profileRules && !v.handedOver))) {
    const atReliefPoint=linked&&distance2(partner.centroidX-s.groups[a.partner].goalX,partner.centroidZ-s.groups[a.partner].goalZ)<8;
    // Touching the tips of two long lines does not mean the replacement
    // occupies the ground. If the incumbent is scoring, require actual feet inside.
    const reliefSpan = isReliefHandoverEnabled(w) && linked ? reliefArrivalSpan(f, partner) : 12;
    const minFeet = isReliefHandoverEnabled(w) ? Math.min(20, Math.max(1, Math.floor(v.inside * 0.5))) : 1;
    const arrived=linked&&(profileRules
      ? replacementReady(w,s,a.partner) && (distToPartner<reliefSpan || atReliefPoint) &&
        (!v.inside || (s.groups[a.partner].post===g.post && s.groups[a.partner].field!.inside>=minFeet))
      : (distToPartner<Math.max(12,(f.width+partner.width)*0.54)||atReliefPoint));
    if (arrived || v.handedOver) {
      if (!v.handedOver) {
        v.handedOver = true;
        v.reliefArrived = tick;
        note(s, tick, f.index, 'revision', 'Relief reached the line · handing over', undefined, a.partner);
      }
      if (localRelief) {
        const atPost = distance2(x - a.x, z - a.z) < 8;
        const clearAndTired = !o.pressured && range > 12 && o.energy < 0.45;
        if (atPost || clearAndTired) {
          const safeToRest = !(shieldLine && o.energy >= 0.24 && o.pressured && front &&
            range < Math.max(12, f.depth * 0.6 + 5));
          if (safeToRest && legal(o, 'recover') && (o.energy < 0.65 || v.stress > 0.15))
            return choose('recover', 'Relieved · recover readiness', x, z, f.facing, 60);
          if (!safeToRest && legal(o, 'guard'))
            return choose('guard', 'Relieved · defend rally post under pressure', x, z, normal, 48);
          return choose('hold', 'Relieved · rebuilding readiness', x, z, normal, 32);
        }
        return choose('join', 'Relief in position · fall back to assigned post', a.x, a.z, heading(a.x - x, a.z - z), 28);
      }
      if (distance2(x - a.x, z - a.z) < 6 && !front) return choose('hold', 'Relieved · rebuilding readiness');
      return choose('join', 'Relief in position · fall back to assigned post');
    }
    if(profileRules && front && legal(o,'guard')) return choose('guard','Cover until relief arrives',x,z,normal,32);
    if (!front||profileRules) return choose('hold', 'Cover until relief arrives', x, z);
  }
  if (
    localRelief &&
    a.task === 'relieve' &&
    linked &&
    !v.urgent &&
    s.groups[a.partner].field!.order.task === 'rally' &&
    s.groups[a.partner].field!.order.partner === f.index &&
    !s.groups[a.partner].field!.handedOver &&
    replacementReady(w, s, f.index)
  ) {
    // The partner may have moved since dispatch. Aim just behind its current line.
    const tx = partner.centroidX;
    const tz = clamp(partner.centroidZ + home * 4, zone.z - zone.radius * 0.88, zone.z + zone.radius * 0.88);
    const atRelief = distToPartner < 11.5 || distance2(x - a.x, z - a.z) < 7.5;
    const pinned = o.pressured && range < 3.5 && v.stress > 0.28;
    if (!atRelief && !pinned)
      return choose('join', 'Move to relieve ' + partner.name, tx, tz, heading(tx - x, tz - z), 28);
  }
  if (zone.ward && g.released) {
    // Enter the assigned neighborhood before reacting to unrelated sightings.
    // A local contact can change how to work inside it, not which ward we serve.
    const inPlace = inZone(zone, x, z) && v.inside >= townQuorum(f.initialCount);
    const nearby = front && inZone(zone, front.x, front.z);
    if (!inPlace) return choose('join', a.reason, a.x, a.z, heading(a.x - x, a.z - z));
    // Repeatedly backing up across a ward and returning to it costs more
    // energy. Once in the street, stop for a recovery interval.
    if (o.energy < 0.17 && !v.urgent)
      return choose('recover', 'Regain energy in the current street', x, z, f.facing, 160);
    if (!nearby) {
      // A contested ward reports no coordinates. Check its open streets
      // until local sight supplies a real contact, then use normal tactics.
      if (zone.ward.groups[1 - f.armyId]) {
        const step = (Math.floor((tick - g.assignedAt) / 320) + f.index) % 4;
        const u = zone.x + [0, 1, 0, -1][step] * zone.radius * 0.64;
        const b = zone.z + [1, 0, -1, 0][step] * zone.radius * 0.64;
        return choose('join', 'Check a contested street · ' + wardNames[g.post], u, b, heading(u - x, b - z));
      }
      if (distance2(x - a.x, z - a.z) > 10)
        return choose('join', a.reason, a.x, a.z, heading(a.x - x, a.z - z));
      return choose('hold', 'Watch the streets · ' + wardNames[g.post], x, z);
    }
  }
  const turn = turnLeg(w, s, f, o, choose);
  if (turn) return turn;
  const role = passageLeg(w, s, f, o, choose);
  if (role) return role;
  const warned = o.pressured || o.warned || !!(front?.firing && range < 50);
  const mounted = !!g.contact?.seen && g.contact.mounted && range < Math.max(20, f.depth * 0.65 + 9);
  const recoveryRules = usesGuardRecovery(m.commandRules);
  // The field can respond to a failed recovery with ordinary actions.
  // Do not carry a speculative decision into the next review. Only an
  // accepted leg can retain the twelve-second window, without extending it.
  const melee = range < Math.max(12, f.depth * 0.6 + 5);
  if (
    shieldLine &&
    g.released && !g.lock && !v.urgent && !mounted && !o.passage &&
    o.energy >= 0.24 && o.pressured && front && v.lastImpact >= tick - 45
  ) {
    const exposed = g.intent === 'recover' && tick - g.since >= 120;
    const deadline = exposed ? tick + 240
      : v.leg?.intent === g.intent ? v.leg.standUntil : undefined;
    if (deadline !== undefined && deadline > tick && deadline <= tick + 240) {
      const defend = (plan: Tactic) => {
        plan.leg.standUntil = deadline;
        return plan;
      };
      if (melee && legal(o, 'contest'))
        return defend(choose('contest', 'Withdrawal exposed · stand and fight back', front.x, front.z, normal, 48));
      if (isCoverWithdrawalEnabled(w)) {
        const step = retreatCoverTarget(w, f, normal);
        if (legal(o, 'guard')) {
          return defend(choose(
            'guard',
            step?.covered
              ? 'Withdrawal exposed · back toward cover under shields'
              : step
                ? 'Withdrawal exposed · back out of fire under shields'
                : 'Withdrawal exposed · raise shields under fire',
            step?.x ?? x, step?.z ?? z, normal, 60,
          ));
        }
        // A hold always anchors the group. Use an ordinary, unshielded
        // movement leg for a safe step during panel rest on the new field.
        // Retain the original hold for the historical withdrawal experiment.
        return defend(choose(
          step && usesFieldTactics(m.commandRules) ? 'join' : 'hold',
          step?.covered
            ? 'Withdrawal exposed · pull back to cover while shields rest'
            : step
              ? 'Withdrawal exposed · pull back while shields rest'
              : 'Withdrawal exposed · hold while shields rest',
          step?.x ?? x, step?.z ?? z, normal, 30,
        ));
      }
      if (legal(o, 'guard')) {
        const cov = course(w, s, f, a.x, a.z, 'cover');
        const step = cov && distance2(x - cov.x, z - cov.z) > 4 ? cov : null;
        return defend(choose(
          'guard',
          step ? 'Withdrawal exposed · move toward cover' : 'Withdrawal exposed · raise shields under fire',
          step?.x ?? x, step?.z ?? z, normal, 60,
        ));
      }
      // A shield must still rest on its regular schedule.
      return defend(choose('hold', 'Withdrawal exposed · hold while shields rest', x, z, normal, 30));
    }
  }
  const needsRecover =
    !v.urgent &&
    (v.stress > behavior.resolve + (recentlyCovered ? 0.29 : 0.18) ||
      o.energy < 0.17 ||
      (f.morale < -3 && v.stress > 0.2));
  const closeMelee =
    recoveryRules &&
    g.intent === 'contest' &&
    range < Math.max(12, f.depth * 0.6 + 5) &&
    tick - g.since < 55;
  const braceContact =
    profileRules &&
    method === 'brace' &&
    e.panel &&
    !!front &&
    range < Math.max(24, f.depth * 0.7 + 12);
  const recoverBlocksGuard =
    recoveryRules &&
    (needsRecover || (g.intent === 'recover' && v.stress > behavior.resolve * 0.85)) &&
    !(mounted && range < f.depth * 0.55 + 6);
  const guardDiscipline = isGuardDisciplineEnabled(w);
  const sustainedMelee =
    guardDiscipline &&
    g.intent === 'contest' &&
    melee &&
    !mounted &&
    method !== 'brace' &&
    v.stress <= behavior.resolve;
  const meleeBlocksGuard = (closeMelee || sustainedMelee) && !mounted;
  if (
    !recoverBlocksGuard &&
    !meleeBlocksGuard &&
    legal(o, 'guard') &&
    (warned || mounted || braceContact) &&
    (method === 'brace' ||
      behavior.protect + v.stress * 0.65 > (v.urgent ? 0.88 : 0.48) ||
      (mounted && p.role === 'block'))
  ) {
    const step = !g.released || (contributing && o.defending) ? 0 : Math.min(5, Math.max(0, range - 1));
    return choose(
      'guard',
      mounted ? 'Brace toward approaching riders' : 'Visible pressure · turn protected side forward',
      front ? x + nx * step : a.x,
      front ? z + nz * step : a.z,
      normal,
      42,
    );
  }
  if (
    guardDiscipline &&
    g.released &&
    !v.urgent &&
    !needsRecover &&
    braceContact &&
    !melee &&
    o.panelRest
  ) {
    return choose('hold', 'Braced line · hold while shields rest', x, z, normal, 30);
  }
  if (!g.released) return choose('hold', 'Respond in place while held in reserve', x, z);
  if (needsRecover) {
    // Rest is a stationary leg, distinct from yielding under pressure.
    // Walking home every review costs energy until the map boundary stops
    // the group. Retain its anchor and facing so the slots can settle.
    if ((o.rallyEnabled || m.kind === 'deathmatch') && o.energy < 0.17 && !o.pressured)
      return choose('recover', 'Halt to recover energy', f.anchorX, f.anchorZ, f.facing, 92);
    const away = front ? normal : heading(0, -home);
    return choose(
      'recover',
      o.energy < 0.17 ? 'Fatigued · regain energy' : 'Pressure exceeds resolve · yield space',
      x - 8 * sine(away),
      z - 8 * cosine(away),
      away,
      60,
    );
  }
  if (
    method === 'anchor' &&
    contributing &&
    !v.urgent &&
    front &&
    edgeDistance(front.x, front.z) > zone.radius &&
    range > f.depth * 0.5 + 5
  ) {
    if (legal(o, 'relay')) return choose('relay', 'Keep the objective in range', x, z, normal, 32);
    return choose('hold', 'Anchor on the near edge', x, z, normal, 32);
  }
  if (
    method === 'push' &&
    !contributing &&
    !o.pressured &&
    front &&
    range > Math.max(10, f.depth * 0.6) &&
    !o.atGoal &&
    !p.rider &&
    !p.stock
  )
    return choose('join', 'Advance together to the objective');
  if (
    a.task === 'support' &&
    linked &&
    o.hasTokens &&
    (p.role === 'relay' || p.role === 'support') &&
    !v.urgent
  ) {
    const point = screen(w, s, f, partner, home);
    if (point) {
      const active = legal(o, 'relay') && distance2(point.x - f.anchorX, point.z - f.anchorZ) < 4;
      return choose(
        active ? 'relay' : 'join',
        active ? 'Support the line beside ' + partner.name : 'Keep a working gap behind ' + partner.name,
        point.x,
        point.z,
        heading(0, -home),
        28,
      );
    }
  }
  if (!front) {
    if (ongoing() && g.intent === 'join' && !v.urgent && !g.stuck) return persist();
    if (g.stuck && !o.atGoal) {
      const alternative = course(w, s, f, a.x, a.z, 'clear');
      if (alternative)
        return choose(
          'join',
          'Blocked · take reachable space beside the queue',
          alternative.x,
          alternative.z,
          normal,
          46,
        );
    }
    if (m.kind === 'deathmatch') return choose('join', a.reason);
    if (o.atGoal && (contributing || !v.urgent)) return choose('hold', 'Watch assigned ground');
    // Support follows a real partner only until reaching its own assigned
    // sector. It must neither pass that partner nor follow a retreat home.
    if (
      a.task === 'support' &&
      linked &&
      !contributing &&
      !v.urgent &&
      !g.courtyard &&
      !g.stuck &&
      travel > 10 &&
      s.groups[a.partner].released &&
      s.groups[a.partner].field!.order.task !== 'rally'
    ) {
      const dir = Math.sign(g.homeZ - zone.z) || home;
      const setback = Math.min(e.reach * 0.66, (partner.depth + f.depth) * 0.48 + 5);
      const pz = partner.centroidZ + dir * setback;
      const px = partner.centroidX + clamp(a.x - partner.centroidX, -12, 12);
      if ((pz - a.z) * dir > 0 && (pz - g.homeZ) * dir < 4) {
        return choose('join', 'Keep a working gap behind ' + partner.name, px, pz, heading(0, -dir), 28);
      }
    }
    if (a.task === 'wing' && linked && travel > zone.radius * 0.4 && !v.urgent) {
      const lateral = side * Math.min(0.35 * zone.radius, Math.max(10, f.width * 0.55));
      const u = clamp(a.x + lateral, zone.x - zone.radius * 0.97, zone.x + zone.radius * 0.97);
      return choose(
        'join',
        'Approach the open side of the linked group',
        u,
        a.z,
        heading(u - x, a.z - z),
        50,
      );
    }
    return choose('join', v.urgent ? 'Arrival window closing · make a contribution' : a.reason);
  }
  // Prioritize reachable ground. A sighting outside a held area must not
  // pull the whole line away. Use the visible width to occupy distinct edges.
  const edge = edgeDistance(front.x, front.z) - zone.radius;
  const outside = o.defending && edge > Math.min(8, zone.radius * 0.15) && range > f.depth * 0.5 + 4;
  if (v.urgent && range > Math.max(5, f.depth * 0.5) && a.task !== 'support')
    return choose('join', 'Use remaining time to reach the objective');
  if (p.role === 'warden' && g.riding && !outside) {
    if (profileRules && method === 'anchor' && o.defending && edge > 6 && range > f.depth * 0.6 + 10)
      return choose('hold', 'Hold flank counter-charge position', x, z, normal, 32);
    if ((o.tick < g.readyAt || (profileRules && (o.energy < 0.28 || v.stress > 0.34))) && !v.urgent)
      return choose('join', 'Recover spacing before the next run');
    const prepRange = profileRules && method === 'push' ? 40 + 10 * initiative : 35 + 10 * initiative;
    const commitTicks = profileRules && method === 'push' ? 22 : 25;
    const commitRange = profileRules && method === 'push' ? 30 + 6 * initiative : 27 + 6 * initiative;
    if (legal(o, 'prepare') && range < prepRange) {
      if (legal(o, 'commit') && tick - g.since >= commitTicks && range < commitRange) {
        const depth = Math.min(15, f.depth * 0.5 + 4);
        return choose(
          'commit',
          'Clear run at occupied ground · commit to this line',
          front.x + nx * depth,
          front.z + nz * depth,
          normal,
          80,
        );
      }
      return choose('prepare', 'Align and gather pace before commitment', front.x, front.z);
    }
  }
  if (e.stock && o.hasTokens && (g.riding || !p.rider)) {
    const band = e.reach * (method === 'screen' ? 0.84 : 0.56 + 0.2 * (1 - initiative)) * behavior.spacing;
    if (p.role === 'outrider' && legal(o, 'circle') && !outside && range < e.reach * 1.45) {
      if (ongoing() && g.intent === 'circle' && range > 5) return persist();
      const hand = (g.turn % 2 === 0 ? 1 : -1) * (w.symmetricExecution ? 1 : side);
      const lateral = method === 'screen' ? clamp(f.width * 0.75, 13, 26) : clamp(f.width * 0.5, 9, 20);
      // A moving tangent with radial correction. Re-evaluate the free side
      // from known board limits at the end of each leg.
      const r =
        profileRules && range < e.reach * 0.45
          ? -16
          : clamp(range - band, -14, 13);
      let u = x + nx * r + nz * hand * lateral,
        b = z + nz * r - nx * hand * lateral;
      if (
        Math.abs(u) > w.terrain.halfW - f.width ||
        Math.abs(b) > w.terrain.halfD - f.depth ||
        w.terrain.barrierTime(x, z, u, b) !== Infinity
      ) {
        u = x + nx * r - nz * hand * lateral;
        b = z + nz * r + nx * hand * lateral;
      }
      return choose(
        'circle',
        'Move across the visible front while spending limited stock',
        u,
        b,
        heading(u - x, b - z),
        58,
      );
    }
    if (p.role === 'team' && legal(o, 'rotate') && range < e.reach * 1.1 && p.drill === 'pairs') {
      const cycle = Math.floor(tick / 34);
      if (v.lastCycle !== cycle) {
        if (v.lastCycle >= 0) v.stats.turns++;
        v.lastCycle = cycle;
        v.movingPair = cycle & 1;
      }
      // A linked pair alternates the moving team as well as the moving
      // members within each team. A missing partner never stops a unit.
      const supporting =
        method === 'paired' &&
        linked &&
        !s.groups[a.partner].lock &&
        s.groups[a.partner].field!.order.method === 'paired' &&
        (cycle & 1) === Number(f.index > partner.index) &&
        distToPartner < e.reach &&
        !v.urgent;
      const go = (o.defending && contributing) || supporting;
      const step =
        range < band * 0.52 ? -5 : go ? 0 : clamp(range - band * (method === 'push' ? 0.4 : 0.6), 0, 9);
      const alt = step && o.pressured ? course(w, s, f, x + nx * step, z + nz * step, 'cover') : null;
      return choose(
        'rotate',
        supporting
          ? 'Cover the other team’s advance'
          : alt
            ? 'Pairs move toward cover and open space'
            : 'Alternate movement with a ready partner',
        alt?.x ?? x + nx * step,
        alt?.z ?? z + nz * step,
      );
    }
    if (legal(o, 'relay')) {
      // A useful line of sight is more valuable than shuffling constantly
      // inside the band. A blocked group can try a clear neighboring lane.
      const starved = g.intent === 'relay' && tick - Math.max(v.shotsAt, g.since) > e.interval + 26;
      if (starved) {
        const alt = course(w, s, f, front.x, front.z, 'clear');
        if (alt) return choose('join', 'No clear action · take an open position', alt.x, alt.z, normal, 46);
      }
      const step =
        outside || (o.defending && contributing) || Math.abs(range - band) < e.reach * 0.2
          ? 0
          : clamp(range - band, -8, 5);
      return choose(
        'relay',
        step < -2 ? 'Restore distance while in reach' : 'Use a clear line to an observed position',
        x + nx * step,
        z + nz * step,
      );
    }
    if (!outside && range > band && !v.urgent)
      return choose('join', 'Move into a usable band', front.x - nx * band, front.z - nz * band);
    if (range < band * 0.6 && !v.urgent)
      return choose('join', 'No clear action · regain working space', x - nx * 8, z - nz * 8);
    return choose('join', a.reason);
  }
  if (profileRules && p.role === 'outrider' && !o.hasTokens && !v.urgent) {
    return choose(
      'join',
      'Mounted stock exhausted · withdraw to safe flank',
      a.x,
      a.z + home * Math.min(18, zone.radius * 0.35),
      heading(0, -home),
      44,
    );
  }
  if ((p.role === 'support' || p.role === 'relay') && !o.hasTokens && !v.urgent) {
    if (p.role === 'support' || initiative < 0.68)
      return choose(
        'join',
        'Stock exhausted · clear space for the active group',
        a.x,
        emptyQuiverClearZ(w, e.volley, z, a.z, home, zone.radius, {
          formation: f.id, contributing, zoneZ: zone.z, order: a, pressEntryTick: v.pressEntryTick,
        }),
      );
    return choose('join', 'Stock exhausted · remain on assigned ground');
  }
  if (outside || !legal(o, 'contest'))
    return choose(o.atGoal ? 'hold' : 'join', 'Keep control of assigned ground');
  if (ongoing() && g.intent === 'contest' && !v.urgent && range > 4 && !g.stuck) return persist();
  const near = range < Math.max(4, f.depth * 0.42 + 2);
  const bound = contributing ? zone.radius * 0.83 : zone.radius + Math.min(18, zone.radius * 0.45);
  if (edge > bound - zone.radius && !near) return choose('join', 'Ignore a diversion outside the assignment');
  const advance = near ? clamp(range - f.depth * 0.28, -1.5, 2.5) : Math.max(2, range - f.depth * 0.26);
  let along = 0;
  if (!near && front.span > 2) {
    const offset = (a.x - front.x) * nz - (a.z - front.z) * nx;
    const wing = a.task === 'wing' || (initiative > 0.55 && Math.abs(offset) > front.span * 0.4);
    along = clamp(offset, -front.span * 0.55, front.span * 0.55);
    if (wing)
      along +=
        (Math.sign(offset) || side) *
        (method === 'sweep' ? Math.min(f.width * 0.45, 12) : Math.min(f.width * 0.3, 8));
  }
  const u = x + nx * advance + nz * along,
    b = z + nz * advance - nx * along;
  if (!near && (g.stuck || Math.abs(along) > 2 || a.task === 'wing')) {
    const free = course(w, s, f, u, b, 'edge');
    if (free) {
      v.stats.edgeMoves++;
      return choose('contest', 'Use the open side of the friendly line', free.x, free.z, normal, 40);
    }
  }
  const facing = near || !along || v.normal !== null ? normal : heading(front.x - u, front.z - b);
  if (Math.abs(along) > 3) v.stats.edgeMoves++;
  return choose(
    'contest',
    near
      ? 'Maintain contact across the occupied front'
      : Math.abs(along) > 3
        ? 'Take the free edge of the visible front'
        : 'Align with the occupied front',
    u,
    b,
    facing,
    near ? 15 : 35,
  );
}

/** Only an accepted intent can own a leg. Repeated reviews can refine the
 * destination without restarting a commitment, recovery or animation. */
export function adoptTactic(w: BattleSimulation, s: MissionState, f: Group, p: Tactic, old: Intent) {
  const g = s.groups[f.index],
    v = g.field!;
  if (g.intent !== p.order || g.lock) return;
  const previous = v.leg;
  v.leg = p.leg;
  if (g.intent === 'circle' && previous !== p.leg && old === 'circle') g.turn++;
  if (old === p.order) return;
  if (g.intent === 'commit') {
    v.chargeStart = w.tick;
    v.hitsAtCommit = v.stats.shocks;
    v.stats.charges++;
  }
  if (g.intent === 'recover' && old === 'commit') v.stats.recoveries++;
  if (
    g.stateChanges < 4 ||
    (g.intent === 'guard' && g.stats.guarded === 1) ||
    (g.intent === 'commit' && v.stats.charges === 1) ||
    (g.intent === 'recover' && v.stats.recoveries === 1) ||
    (g.intent === 'rotate' && !v.stats.turns) ||
    (g.intent === 'circle' && g.turn === 1)
  )
    note(
      s,
      w.tick,
      f.index,
      'tactic',
      (s.score.eligibleGroups ? intentLabel(p.order, true) : p.order) + ' · ' + p.reason,
    );
}
