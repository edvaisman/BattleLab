import { specialist } from './roles.js';
import { GoalEvaluator, Think } from 'yuka';
import { isReinforcement, CROSSINGS, isFieldRequest, isCoverOrder, isCrossingOrder, SUPPLY_ORDERS, SUPPLY_POSTS, type Directive, type Profile } from '@battlelab/scenario-schema';
export { profile, type Profile } from '@battlelab/scenario-schema';
export type Intent =
  | 'contest'
  | 'join'
  | 'hold'
  | 'guard'
  | 'reform'
  | 'return'
  | 'leave'
  | 'prepare'
  | 'commit'
  | 'recover'
  | 'circle'
  | 'rotate'
  | 'relay'
  | 'wait';
export interface Observation {
  tick: number;
  profile: Profile;
  current: Intent;
  since: number;
  readyAt: number;
  people: number;
  fraction: number;
  cohesion: number;
  /** Mean distance to the reachable slot owned by each current member. */
  slotError: number;
  energy: number;
  strain: number;
  reserve: boolean;
  atGoal: boolean;
  contestable: boolean;
  gap: number | null;
  hasTokens: boolean;
  markerAvailable: boolean;
  exhaustedRole: boolean;
  blocked: boolean;
  pressured: boolean;
  warned?: boolean;
  panelRest?: boolean;
  defending: boolean;
  canRide: boolean;
  aggression: number;
  discipline: number;
  drift: number;
  /** A column cannot regain its full frontage until the tail clears. */
  passage?: boolean;
  receding?: boolean;
  diverting?: boolean;
  recoveringLine?: boolean;
  covering?: boolean;
  clearing?: boolean;
  stationed?: boolean;
  outerPost?: boolean;
  deferReform?: boolean;
  morale?: number;
  rallyEnabled?: boolean;
  rallyRallies?: number;
  rallyLastBreakCount?: number;
  rallyCooldownUntil?: number;
  rallyMinPeople?: number;
}
export interface Proposal {
  order: Intent;
  breakCause?: Exclude<import('./rally.js').BreakCause, 'player'>;
  reason: string;
  tick: number;
}
export const labels: Record<Intent, string> = {
  contest: 'Contest the circle',
  join: 'Advance',
  hold: 'Hold position',
  guard: 'Guard',
  reform: 'Reform',
  return: 'Return to start',
  leave: 'Withdraw',
  prepare: 'Gather pace',
  commit: 'Commit',
  recover: 'Recover',
  circle: 'Reposition',
  rotate: 'Rotate pairs',
  relay: 'Send markers',
  wait: 'Wait for orders',
};
export function intentLabel(order: Intent, town: boolean, deathmatch = false) {
  if (deathmatch && order === 'contest') return 'Engage';
  return town && order === 'contest' ? 'Contest the ward' : labels[order];
}
// Use the same physical criterion to decide when a pause may end and to
// credit it afterwards. Cohesion alone can hide a gap across a deep group.
export function assembled(o: Pick<Observation, 'cohesion' | 'slotError'>) {
  return o.cohesion >= 0.65 && o.slotError < 4;
}
export function legal(o: Observation, order: Intent) {
  if (!o.people) return false;
  if (order === 'contest') return !specialist(o.profile);
  if (order === 'guard') return o.profile.panel && !o.panelRest;
  if (order === 'prepare' || order === 'commit')
    return (
      o.profile.role === 'warden' &&
      o.canRide &&
      o.gap !== null &&
      o.tick >= o.readyAt &&
      o.energy > 0.25 &&
      o.cohesion > 0.36 &&
      (order === 'prepare' || o.current === 'prepare' || o.current === 'commit')
    );
  if (order === 'circle') return o.profile.role === 'outrider' && o.canRide && o.hasTokens && o.gap !== null;
  if (order === 'rotate') return o.profile.role === 'team' && o.people >= 2 && o.hasTokens && o.gap !== null;
  if (order === 'relay') return o.hasTokens && o.markerAvailable && o.gap !== null;
  return true;
}
export function player(order: Directive, tick: number): Proposal | null {
  if (isFieldRequest(order)) throw Error('A field request belongs to a commander');
  if (isCoverOrder(order) || isReinforcement(order)) throw Error('A standing instruction must first receive its signal');
  if (order === 'release') return null;
  if (isCrossingOrder(order)) return { order: 'join', reason: 'Player chose ' + CROSSINGS[order].label, tick };
  if (order === 'plaza-a' || order === 'plaza-b' || order === 'plaza-c' || order === 'plaza-d')
    return { order: 'join', reason: 'Player selected square ' + order.at(-1)!.toUpperCase(), tick };
  if (order !== 'hold' && order !== 'return' && order !== 'join' && order !== 'leave') {
    const target = SUPPLY_ORDERS.indexOf(order);
    return { order: 'join', reason: 'Player selected ' + SUPPLY_POSTS[target].name, tick };
  }
  return { order, reason: 'Player order', tick };
}
type Rate = (o: Observation) => number;
interface Candidate {
  order: Intent;
  breakCause?: Proposal['breakCause'];
  reason: string;
  rate: Rate;
}
const candidates: readonly Candidate[] = [
  { order: 'join', reason: 'Move to assigned ground', rate: () => 0.12 },
  {
    order: 'join',
    reason: 'Try a different route around other groups',
    rate: (o) => (o.diverting ? 0.68 : 0),
  },
  {
    order: 'join',
    reason: 'Make room for the next group in the courtyard',
    rate: (o) => (o.clearing ? 0.75 : 0),
  },
  { order: 'join', reason: 'Take over a vacant courtyard post', rate: (o) => (o.covering ? 0.32 : 0) },
  { order: 'join', reason: 'Take the support post by the entrance', rate: (o) => (o.outerPost ? 0.38 : 0) },
  { order: 'join', reason: 'Move to the assigned relay post', rate: (o) => (o.stationed ? 0.35 : 0) },
  { order: 'join', reason: 'Clear the passage before reforming', rate: (o) => (o.passage ? 0.87 : 0) },
  { order: 'hold', reason: 'Assigned ground reached', rate: (o) => (o.atGoal ? 0.46 : 0) },
  {
    order: 'hold',
    reason: 'Hold the post with no markers left',
    rate: (o) => (o.stationed && !o.hasTokens && o.atGoal ? 0.5 : 0),
  },
  {
    order: 'relay',
    reason: 'A token carrier can play from this post',
    rate: (o) => (o.stationed && o.gap !== null && o.gap <= o.profile.reach ? 0.89 : 0),
  },
  {
    order: 'contest',
    reason: 'Nearby banner moving away',
    rate: (o) =>
      o.profile.drill === 'follow' &&
      o.defending &&
      o.receding &&
      o.gap !== null &&
      o.gap < 38 &&
      o.energy > 0.28
        ? 0.62
        : 0,
  },
  {
    order: 'contest',
    reason: 'Visible rival inside our objective',
    rate: (o) => (o.contestable && !o.hasTokens && !o.defending ? 0.54 : 0),
  },
  {
    order: 'relay',
    reason: 'In reach of a visible group',
    rate: (o) => (o.gap !== null && o.gap < o.profile.reach * 0.91 ? 0.57 : 0),
  },
  {
    order: 'rotate',
    reason: 'Pairs alternate the active role',
    rate: (o) => (o.gap !== null && o.gap < o.profile.reach ? 0.66 : 0),
  },
  {
    order: 'circle',
    reason: 'Make space for the next marker',
    rate: (o) => (o.gap !== null && o.gap < o.profile.reach * 1.15 ? 0.67 : 0),
  },
  {
    order: 'prepare',
    reason: 'Riders have room and energy',
    rate: (o) => (o.gap !== null && o.gap > 9 && o.gap < 47 && o.current !== 'commit' ? 0.62 : 0),
  },
  {
    order: 'commit',
    reason: 'Approach completed together',
    rate: (o) =>
      o.current === 'prepare' && o.tick - o.since >= 28 && o.drift > 1
        ? 0.76
        : o.current === 'commit' && o.tick - o.since < 65
          ? 0.76
          : 0,
  },
  {
    order: 'recover',
    reason: 'Finish the run and settle',
    rate: (o) =>
      (o.current === 'commit' && (o.tick - o.since >= 65 || o.gap === null || o.gap < 4)) ||
      (o.current === 'prepare' && (o.tick - o.since > 78 || o.gap === null || o.gap <= 9)) ||
      o.tick < o.readyAt
        ? 0.83
        : 0,
  },
  {
    order: 'guard',
    reason: 'Visible signal held in view long enough to respond',
    rate: (o) => (o.warned && o.profile.drill !== 'bold' && o.cohesion > 0.45 ? 0.71 : 0),
  },
  {
    order: 'guard',
    reason: 'Recent pressure on a formed group',
    rate: (o) => (o.pressured && o.profile.drill !== 'bold' ? 0.72 : 0),
  },
  {
    order: 'hold',
    reason: 'Wait for nearby support',
    rate: (o) => (o.profile.drill === 'patient' && o.gap !== null && o.gap < 22 && o.defending ? 0.7 : 0),
  },
  {
    order: 'reform',
    reason: 'Settle into the courtyard after losing formation',
    rate: (o) => (o.recoveringLine && !o.deferReform ? 0.77 : 0),
  },
  {
    order: 'reform',
    reason: 'Members still returning to their places',
    rate: (o) => (o.current === 'reform' && !o.deferReform && !assembled(o) ? 0.78 : 0),
  },
  {
    order: 'reform',
    reason: 'Close the gaps between members',
    rate: (o) =>
      !o.deferReform &&
      o.cohesion <
        (o.profile.drill === 'close' || o.profile.drill === 'follow'
          ? 0.66
          : o.profile.drill === 'bold'
            ? 0.23
            : 0.38) +
          o.discipline * 0.0006
        ? 0.78
        : 0,
  },
  {
    order: 'reform',
    reason: 'Recover energy and settle',
    // The old common threshold sent a tired group back to rest after
    // about eight seconds of walking. Leave some energy for its next leg.
    // A pause is still bounded by the review deadline in deferReform.
    rate: (o) =>
      !o.deferReform && (o.energy < (o.current === 'reform' ? 0.38 : 0.23) || o.strain > 0.74) ? 0.85 : 0,
  },
  { order: 'wait', reason: 'Await a new route', rate: (o) => (o.blocked ? 0.88 : 0) },
  { order: 'wait', reason: 'Await release by the general', rate: (o) => (o.reserve ? 0.92 : 0) },
  {
    order: 'leave',
    breakCause: 'exhausted',
    reason: 'Independent support pieces have played their last marker',
    rate: (o) => (o.exhaustedRole && !o.reserve && !o.defending ? 0.95 : 0),
  },
  {
    order: 'leave',
    breakCause: 'pressure',
    reason: 'Cohesion and morale broke under pressure',
    rate: (o) =>
      o.rallyEnabled &&
      o.morale !== undefined &&
      o.tick >= (o.rallyCooldownUntil ?? 0) &&
      o.morale <= -11 &&
      o.fraction < 0.78 &&
      (o.pressured || o.strain > 0.42)
        ? 0.97
        : 0,
  },
  {
    order: 'leave',
    reason: 'Too few members remain to continue',
    rate: (o) => {
      if (!o.rallyEnabled) return o.fraction < 0.24 - o.aggression * 0.0014 ? 0.99 : 0;
      if (o.rallyMinPeople !== undefined && o.people < o.rallyMinPeople) return 0.99;
      if (o.fraction >= 0.24 - o.aggression * 0.0014) return 0;
      if ((o.rallyRallies ?? 0) === 0) return 0.99;
      if (o.tick < (o.rallyCooldownUntil ?? 0)) return 0;
      return o.people <= Math.floor((o.rallyLastBreakCount ?? o.people) * 0.8) ? 0.99 : 0;
    },
  },
];

class CandidateEvaluator extends GoalEvaluator<Ballot> {
  constructor(readonly item: Candidate) {
    super();
  }
  calculateDesirability(b: Ballot) {
    const score = legal(b.view, this.item.order) ? this.item.rate(b.view) : 0;
    return score > 0 ? score : -2;
  }
  setGoal(b: Ballot) {
    b.choice = this.item;
  }
}
interface Ballot {
  view: Observation;
  choice: Candidate | null;
}

/** One reusable arbiter per world. It can only return a value. No actor pointers,
 * random generators, time functions, memory or asynchronous callbacks cross this boundary. */
export class Council {
  private readonly engine = new Think<Ballot | null>(null);
  constructor() {
    for (const item of candidates) this.engine.addEvaluator(new CandidateEvaluator(item));
  }
  propose(o: Observation): Proposal | null {
    if (!o.people) return null;
    const vote: Ballot = { view: o, choice: null };
    this.engine.owner = vote;
    this.engine.arbitrate();
    this.engine.owner = null;
    const win = vote.choice;
    if (!win) return null;
    const proposal: Proposal = { order: win.order, reason: win.reason, tick: o.tick };
    if (win.breakCause) proposal.breakCause = win.breakCause;
    return proposal;
  }
}

export function accept(
  o: Observation,
  proposal: Proposal,
  until: number,
  source: 'player' | 'policy',
): boolean {
  if (proposal.tick !== o.tick || !legal(o, proposal.order)) return false;
  if (o.current === 'leave') return false;
  if (source === 'player') return true;
  if (proposal.order === o.current) return false;
  if (o.tick >= until || !legal(o, o.current)) return true;
  return (
    proposal.order === 'leave' || proposal.order === 'recover' || (proposal.order === 'guard' && o.pressured)
  );
}
