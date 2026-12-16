import { UNIT_CATALOG } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../BattleSimulation.js';
import type { MissionState } from './state.js';
import type { CandidatePlan } from './armyGeneral.js';
import { ready } from './assignment.js';
import type { GeneralView } from './generalView.js';

type Own = Extract<GeneralView['groups'][number], { relation: 'own' }>;
type Square = GeneralView['zones'][number];

/** Value a single change against the score earned by staying put. Square
 * ownership, both clocks and our own groups are public to this commander.
 * Only observations in the supplied view can add opposing pressure. */
export function contestPlans(w: BattleSimulation, s: MissionState, v: GeneralView): CandidatePlan[] {
  const c = v.contest!;
  const own = v.groups.filter((g): g is Own => g.relation === 'own');
  const active = own.filter((g) => g.people && !g.retreating && g.assignment !== 'rally');
  const finish = (ticks: number, rate: number) => (rate ? (v.requiredTicks - ticks) / rate : Infinity);
  const horizon = Math.min(v.remaining, finish(c.own, v.own.claims), finish(c.other, v.other.claims));
  const trailing = c.own + horizon * v.own.claims < c.other + horizon * v.other.claims;
  const keep: CandidatePlan = {
    id: 'keep',
    goal: 'Keep current posts · +' + v.own.claims + ' / +' + v.other.claims + ' per second',
    score: 0,
    expectedClaims: v.own.claims,
    assignments: [],
    workUnits: v.groups.length,
  };
  const plans = [keep];
  if (horizon <= 0 || c.arrivalWindow <= 0) return plans;
  const travel = (g: Own, z: Square) => {
    // An estimate to enter the square by the streets, in simulation ticks.
    const group = s.groups[g.index];
    const speed = UNIT_CATALOG[w.formations[g.index].unitType].speed * group.field!.gear.pace * 0.76;
    const blocks = Math.abs(g.x - z.x) + Math.abs(g.z - z.z);
    return Math.ceil((20 * Math.max(0, blocks - z.radius * 0.75)) / speed);
  };
  const assigned = active.filter((g) => !g.heldBack);
  const posts = v.zones.map((z, i) => {
    const reports = v.dispatches.filter((r) => r.post === i);
    const people = assigned.filter((g) => g.post === i);
    const incoming = people.filter(
      (g) => !g.stalled && !g.inside && !g.locked && g.assignment !== 'support' && travel(g, z) < horizon,
    );
    // A square with a delivered setback can need help even while it still scores.
    const pressure = reports.some(
      (r) => r.cause === 'pressure' || r.cause === 'losses' || r.cause === 'withdrawal',
    );
    // Even without an enemy count, their visible claim tells us they meet
    // the published minimum and have over 10% more than our occupants.
    const atLeast = z.leader === 'other' ? Math.max(c.minimum, Math.floor((z.own * 11) / 10) + 1) : 0;
    const required = Math.max(c.minimum, Math.floor((Math.max(atLeast, z.other) * 11) / 10) + 1);
    const committed = incoming.reduce((n, g) => n + g.people, z.own);
    const spare = committed - required;
    keep.workUnits += people.length + v.dispatches.length;
    return { z, people, pressure, incoming, required, spare };
  });

  for (const [post, { z, pressure, incoming, required, spare }] of posts.entries()) {
    const opposed = z.leader === 'other';
    const held = z.leader === 'own';
    // Count existing journeys. Avoid committing another group on every
    // review before the first one has even reached the assigned street.
    if (incoming.some((g) => g.lastAssigned > 0)) continue;
    if (held) {
      if (!pressure || spare >= c.minimum) continue;
    } else {
      if (!opposed && spare >= 0) continue;
      if (opposed && spare >= 0 && incoming.some((g) => travel(g, z) <= 300)) continue;
      if (!trailing && !opposed && !pressure && incoming.length) continue;
    }
    let best: CandidatePlan | undefined;
    for (const g of active) {
      keep.workUnits++;
      const group = s.groups[g.index];
      if (
        g.locked ||
        !ready(w.formations[g.index], group) ||
        group.field!.passage ||
        group.pressureUntil > v.tick ||
        g.energy < 0.24 ||
        g.stalled
      )
        continue;
      // A reserve can already have a designated post without being released.
      // Otherwise only borrow genuinely spare people from another post.
      if (!g.heldBack) {
        const from = posts[g.post];
        if (
          g.post === post ||
          g.partner ||
          g.assignment === 'support' ||
          v.tick - g.lastAssigned < 400 ||
          from.pressure ||
          from.people.some((p) => p.partner === g.id) ||
          from.z.leader !== 'own' ||
          from.z.own - g.inside < from.required ||
          from.spare < g.people
        )
          continue;
      }
      const eta = travel(g, z);
      if (eta >= Math.min(horizon, c.arrivalWindow)) continue;
      const gap = Math.max(1, required - z.own);
      const effect = Math.min(1, g.people / gap);
      // A swing can stop rival points as well as earning one per second.
      // Score partial relief conservatively. Prefer an uncommitted group.
      const swing = opposed ? 2 : 1;
      const value =
        ((horizon - eta) / 20) * effect * swing * (held || trailing ? 1 : 0.7) * (g.heldBack ? 1 : 0.75);
      if (Math.round(value) <= (best?.score ?? 0)) continue;
      const name = 'square ' + 'ABCD'[post];
      const reason = (held ? 'Protect our lead at ' : opposed ? 'Stop rival scoring at ' : 'Secure ') + name;
      // Do not turn an independent team into unlinked support because it
      // happens to have transport. Only delegate support to an actual partner.
      const partner =
        group.profile.role === 'team'
          ? -1
          : (posts[post].people.find((p) => p.assignment === 'secure' || p.assignment === 'relieve')?.index ??
            -1);
      const role = group.profile.rider
        ? 'wing'
        : partner >= 0 && group.profile.stock > 0 && g.stock > 0
          ? 'support'
          : 'secure';
      best = {
        id: g.heldBack ? 'reserve-surge' : 'counter-shift',
        goal: reason + ' · about ' + Math.ceil(eta / 20) + 's away',
        score: Math.round(value),
        expectedClaims: v.own.claims,
        workUnits: 1,
        assignments: [
          {
            groupIndex: g.index,
            groupId: g.id,
            task: role,
            post,
            partner,
            x: z.x,
            z: z.z,
            releaseReserve: g.heldBack,
            reason,
          },
        ],
      };
    }
    if (best) plans.push(best);
  }
  return plans;
}
