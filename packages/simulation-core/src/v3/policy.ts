import { GoalEvaluator, Think } from 'yuka';
import {
  defaultDrill,
  UNIT_CATALOG,
  type Directive,
  type Drill,
  type FormationPlacement,
} from '@battlelab/scenario-schema';

export interface Profile {
  role: 'block' | 'cohort' | 'guard' | 'relay' | 'warden' | 'outrider' | 'team' | 'support';
  drill: Drill;
  panel: boolean;
  rider: boolean;
  stock: number;
  interval: number;
  reach: number;
}

export function profile(f: FormationPlacement): Profile {
  const role: Profile['role'] =
    f.unitType === 'cavalry'
      ? (f.rider ?? 'warden')
      : f.unitType === 'spear_phalanx'
        ? 'block'
        : f.unitType === 'sword_cohort'
          ? 'cohort'
          : f.unitType === 'modern_light_infantry' || f.unitType === 'modern_heavy_infantry'
            ? 'team'
            : f.platforms || f.unitType === 'siege_onager'
              ? 'support'
              : UNIT_CATALOG[f.unitType].role === 'ranged'
                ? 'relay'
                : 'guard';
  // All distances, counts and timing below refer to marker play in the game.
  const [stock, interval, reach] =
    role === 'outrider'
      ? [12, 58, 32]
      : role === 'relay'
        ? [14, 64, 38]
        : role === 'support'
          ? [10, 92, 48]
          : role === 'team'
            ? [16, 46, 36]
            : [0, role === 'warden' ? 39 : 50, role === 'block' ? 4.8 : 2.45];
  return {
    role,
    drill: defaultDrill(f),
    panel: role === 'guard' || role === 'cohort' || role === 'block',
    rider: role === 'outrider' || role === 'warden',
    stock,
    interval,
    reach,
  };
}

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
  energy: number;
  strain: number;
  reserve: boolean;
  atGoal: boolean;
  contestable: boolean;
  gap: number | null;
  hasTokens: boolean;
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
  deferReform?: boolean;
}
export interface Proposal {
  order: Intent;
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
export function legal(o: Observation, order: Intent) {
  if (!o.people) return false;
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
  if (order === 'relay') return o.hasTokens && o.gap !== null;
  return true;
}
export function player(order: Directive, tick: number): Proposal | null {
  if (order === 'release') return null;
  if (order === 'plaza-a' || order === 'plaza-b' || order === 'plaza-c' || order === 'plaza-d')
    return { order: 'join', reason: 'Player selected square ' + order.at(-1)!.toUpperCase(), tick };
  return { order, reason: 'Player order', tick };
}
type Rate = (o: Observation) => number;
interface Candidate {
  order: Intent;
  reason: string;
  rate: Rate;
}
const candidates: readonly Candidate[] = [
  { order: 'join', reason: 'Move to assigned ground', rate: () => 0.12 },
  { order: 'join', reason: 'Clear the passage before reforming', rate: (o) => (o.passage ? 0.87 : 0) },
  { order: 'hold', reason: 'Assigned ground reached', rate: (o) => (o.atGoal ? 0.46 : 0) },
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
    rate: (o) => (!o.deferReform && (o.energy < 0.23 || o.strain > 0.74) ? 0.85 : 0),
  },
  { order: 'wait', reason: 'Await a new route', rate: (o) => (o.blocked ? 0.88 : 0) },
  { order: 'wait', reason: 'Await release by the general', rate: (o) => (o.reserve ? 0.92 : 0) },
  {
    order: 'leave',
    reason: 'Too few members remain to continue',
    rate: (o) => (o.fraction < 0.24 - o.aggression * 0.0014 ? 0.99 : 0),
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
    return win ? { order: win.order, reason: win.reason, tick: o.tick } : null;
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
