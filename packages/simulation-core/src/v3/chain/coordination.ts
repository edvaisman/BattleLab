import { isProfileRules, usesGuardRecovery } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../../BattleSimulation.js';
import { assign, ready } from '../assignment.js';
import { note, type Assignment } from '../fieldState.js';
import { inZone } from '../objective.js';
import { request } from '../schedule.js';
import type { MissionState } from '../state.js';

/** Use the same readiness threshold when retaining a relief pair and when
 * allowing the original formation to give up its position. */
export function replacementReady(w: BattleSimulation, s: MissionState, j: number) {
  const unit = w.formations[j],
    ally = s.groups[j];
  return (
    ready(unit, ally) &&
    ally.released &&
    ally.intent !== 'recover' &&
    ally.intent !== 'return' &&
    ally.intent !== 'leave' &&
    unit.avgStamina > 0.25 &&
    unit.cohesion > 0.35 &&
    ally.field!.stress < 0.35
  );
}

/** A live order can survive many reviews. Its partner can leave between
 * them. Only delegated links are maintained here. Initial scenario orders,
 * independent drills and individual movement rules keep their own semantics. */
function available(w: BattleSimulation, s: MissionState, i: number, a: Assignment, members: number[]) {
  const j = a.partner;
  if (i === j || !members.includes(j)) return false;
  const f = w.formations[i],
    p = w.formations[j],
    g = s.groups[i],
    ally = s.groups[j],
    other = ally.field!.order;
  if (
    p.armyId !== f.armyId ||
    !ally.released ||
    !ready(p, ally) ||
    ally.intent === 'leave' ||
    ally.intent === 'return' ||
    (other.issuer && other.issuer.slot !== a.issuer!.slot)
  )
    return false;
  const profileRules = isProfileRules(w.scenario.mission?.commandRules);
  if (a.task === 'rally' || a.task === 'relieve') {
    return (
      (!profileRules || a.task !== 'rally' || replacementReady(w, s, j)) &&
      other.partner === i &&
      other.issuer?.slot === a.issuer!.slot &&
      other.task === (a.task === 'rally' ? 'relieve' : 'rally')
    );
  }
  if (profileRules && ally.intent === 'recover') return false;
  if (a.method === 'paired') {
    return (
      other.method === 'paired' &&
      other.partner === i &&
      g.tokens > 0 &&
      ally.tokens > 0 &&
      f.aliveCount >= 2 &&
      p.aliveCount >= 2 &&
      g.profile.drill === 'pairs' &&
      ally.profile.drill === 'pairs'
    );
  }
  return other.task !== 'rally';
}

function continueAlone(w: BattleSimulation, s: MissionState, i: number) {
  const g = s.groups[i],
    v = g.field!,
    a = v.order,
    former = a.partner;
  a.partner = -1;
  if (a.method === 'paired') delete a.method;
  if (a.task === 'relieve') a.task = 'secure';
  if (a.task === 'rally' && v.handedOver) return;
  a.reason = 'Continue independently on the assigned ground';
  v.station = null;
  const profileRules = isProfileRules(w.scenario.mission?.commandRules);
  if (
    g.intent === 'join' ||
    g.intent === 'rotate' ||
    g.intent === 'relay' ||
    g.intent === 'hold' ||
    (profileRules && (g.intent === 'circle' || g.intent === 'guard'))
  )
    v.leg = null;
  request(s.queue, i, w.tick);
  note(s, w.tick, i, 'revision', 'Partner unavailable · continue independently', undefined, former);
}

/** Deployment can link a flank or support group to another formation before
 * either has a commander. These orders can also survive a keep decision.
 * Revoke both ends on an accepted takeover, before a same-tick release. */
export function detachOpeningLinks(w: BattleSimulation, s: MissionState, unit: number) {
  const army = w.formations[unit].armyId;
  s.groups[unit].field!.order.partner = -1;
  for (const f of w.formations) {
    if (f.armyId !== army || f.index === unit) continue;
    const g = s.groups[f.index],
      a = g.field?.order;
    if (a?.partner === unit && !a.issuer && !g.lock) continueAlone(w, s, f.index);
  }
}

function interrupt(w: BattleSimulation, s: MissionState, i: number) {
  const g = s.groups[i],
    f = w.formations[i],
    v = g.field!,
    a = v.order;
  const former = a.partner;
  if (a.task === 'rally' && !v.handedOver) {
    // A replacement that never arrived cannot free the outgoing unit.
    // Keep the existing ground until its commander gives a new order.
    const z = s.score.zones[g.post];
    const here = z && inZone(z, f.centroidX, f.centroidZ);
    const reason = 'Relief interrupted · keep the assigned ground';
    assign(w, s, f, {
      task: 'secure',
      partner: -1,
      tick: w.tick,
      reason,
      x: here ? f.centroidX : (z?.x ?? g.goalX),
      z: here ? f.centroidZ : (z?.z ?? g.goalZ),
    });
    note(s, w.tick, i, 'revision', reason, undefined, former);
    return;
  }

  continueAlone(w, s, i);
}

/** A routing partner can disappear during combat, after command has run.
 * Retire the link before a snapshot or another headquarters review sees it.
 * Include authored links and temporarily unavailable members. Never restart
 * a player's locked leg or interrupt a rally to fix bookkeeping. */
export function retireLostPartners(w: BattleSimulation, s: MissionState) {
  if (!usesGuardRecovery(w.scenario.mission?.commandRules)) return;
  for (const f of w.formations) {
    const i = f.index,
      g = s.groups[i],
      a = g.field?.order;
    if (!a || a.partner < 0 || !f.aliveCount || f.isRouting) continue;
    const partner = w.formations[a.partner],
      ally = s.groups[a.partner];
    if (partner && ally.released && ready(partner, ally)) continue;
    if (!g.released || !ready(f, g)) {
      a.partner = -1;
      if (a.method === 'paired') delete a.method;
      continue;
    }
    interrupt(w, s, i);
  }
}

/** Run after player orders and command dispatch, before anyone reacts. */
export function refreshLinks(w: BattleSimulation, s: MissionState) {
  retireLostPartners(w, s);
  const decisions = s.generalDecision;
  if (!decisions) return;
  for (const mem of decisions.sides) {
    if (!mem.chain) continue;
    for (const c of mem.chain.commanders)
      for (const i of c.members) {
        const f = w.formations[i],
          g = s.groups[i],
          a = g.field!.order;
        if (!a.issuer || a.partner < 0 || !g.released || !ready(f, g) || available(w, s, i, a, c.members))
          continue;
        interrupt(w, s, i);
      }
  }
}
