import { SUPPLY_POSTS, type Mission } from '@battlelab/scenario-schema';
import { settleSupply, type SupplyScore } from './supply.js';
export { supplied } from './supply.js';
import type { BattlefieldTerrain } from '@battlelab/terrain';
import type { BattleSimulation } from '../BattleSimulation.js';
import type { FormationRuntimeState } from '../types.js';

export type Pair = [number, number];
export type EndReason =
  | 'last-standing'
  | 'capture'
  | 'convoy-home'
  | 'convoy-lost'
  | 'convoy-time'
  | 'control-target'
  | 'control-time'
  | 'level-time'
  | 'denied'
  | 'passage'
  | 'empty'
  | 'contested'
  | 'expired'
  | 'alone'
  | 'disengaged'
  | 'plazas'
  | 'occupation'
  | 'protected'
  | 'unopposed'
  | 'insufficient'
  | 'withdraw'
  | 'escort'
  | 'reinforce';
type Leader = -1 | 0 | 1;
export interface Zone {
  x: number;
  z: number;
  radius: number;
  inside: Pair;
  leader: Leader;
  ward?: { groups: Pair; held: number };
}
export interface Score {
  leader: Leader;
  held: number;
  /** Public match clock for each side. The current streak stays independent. */
  controlTicks?: Pair;
  supply?: SupplyScore;
  inside: Pair;
  arrived: Pair;
  present: Pair;
  eligibleGroups?: Pair;
  recoverable?: Pair;
  peak: Pair;
  withdrawn: Pair;
  zones: Zone[];
  claims: Pair;
  requiredGroup: number;
  requiredCount: number;
  requiredInside: number;
  cartInside: boolean;
  winner: -1 | 0 | 1 | 2;
  reason: EndReason | null;
}
export const plazaX = [-120, -60, 60, 120] as const;
export const wardNames = ['Northwest', 'Northeast', 'Southwest', 'Southeast'] as const;
export const wardIndex = (x: number, z: number) => (x >= 0 ? 1 : 0) + (z >= 0 ? 2 : 0);
export const WARD_ENTRY_TICKS = 120;
export const townQuorum = (initial: number) => Math.max(3, Math.ceil(initial * 0.4));

/** Each group can contest one ward, on the strength of its members on the
 * ground. A split group gets no vote until it has a unique main presence. */
export function townPresence(counts: readonly number[], initial: number) {
  const most = Math.max(...counts);
  if (most < townQuorum(initial)) return -1;
  const pick = counts.indexOf(most);
  return counts.lastIndexOf(most) === pick ? pick : -1;
}
/** Movement through an intersection is not an established presence. Keep
 * each group's uninterrupted dwell on its own snapshot, including on seek. */
export function establishWard(g: { presence?: { ward: number; since: number } }, here: number, tick: number) {
  if (here < 0) {
    delete g.presence;
    return false;
  }
  if (g.presence?.ward !== here) g.presence = { ward: here, since: tick };
  return tick - g.presence.since >= WARD_ENTRY_TICKS;
}

export function newScore(m?: Mission): Score {
  return {
    leader: -1,
    held: 0,
    ...(m?.scoring === 'cumulative' ? { controlTicks: [0, 0] as Pair } : {}),
    inside: [0, 0],
    arrived: [0, 0],
    present: [0, 0],
    ...(m?.kind === 'occupation' ? { eligibleGroups: [0, 0] as Pair } : {}),
    ...(m?.supply && {
      supply: { phase: 0 as const, rate: [0, 0] as Pair, remainder: [0, 0] as Pair, connectedTicks: [0, 0] as Pair },
    }),
    peak: [0, 0],
    withdrawn: [0, 0],
    claims: [0, 0],
    zones: m?.supply ? SUPPLY_POSTS.map(({ x, z, radius }) => ({
      x, z, radius, inside: [0, 0] as Pair, leader: -1 as const,
    })) : m?.kind === 'occupation'
        ? wardNames.map((_, i) => ({
            x: (i % 2 ? 1 : -1) * m.radius,
            z: (i < 2 ? -1 : 1) * m.radius,
            radius: m.radius,
            inside: [0, 0] as Pair,
            leader: -1 as const,
            ward: { groups: [0, 0] as Pair, held: 0 },
          }))
        : m && m.kind !== 'deathmatch'
          ? (m.kind === 'plazas' ? plazaX : [m.x]).map((x) => ({
              x,
              z: m.z,
              radius: m.radius,
              inside: [0, 0],
              leader: -1,
            }))
          : [],
    requiredGroup: -1,
    requiredCount: 0,
    requiredInside: 0,
    cartInside: false,
    winner: -1,
    reason: null,
  };
}

export function inZone(m: Pick<Mission, 'x' | 'z' | 'radius'> & Pick<Zone, 'ward'>, x: number, z: number) {
  if (m.ward)
    return (
      Math.abs(x - m.x) <= m.radius &&
      Math.abs(z - m.z) <= m.radius &&
      wardIndex(x, z) === wardIndex(m.x, m.z)
    );
  return (x - m.x) ** 2 + (z - m.z) ** 2 <= m.radius * m.radius;
}
export function lead(a: number, b: number): Leader {
  return a * 10 > b * 11 ? 0 : b * 10 > a * 11 ? 1 : -1;
}

/** The same threshold applies to both sides. Recompute from present people
 * so losses cannot make control impossible. */
export function quorum(s: Score) {
  return Math.max(1, Math.ceil(Math.min(...s.present) / 5));
}
/** A multi-zone game divides the field requirement across its objectives.
 * A driver passing through an empty square cannot claim it for a large team. */
export function zoneQuorum(s: Score) {
  return Math.ceil(quorum(s) / Math.max(1, s.zones.length));
}

export function controlPoints(ticks: Pair): Pair {
  return [Math.floor(ticks[0] / 20), Math.floor(ticks[1] / 20)];
}

/** Latest useful arrival assuming the rival keeps its current income on
 * approach and we then take the entire board. Uses only the public clock. */
export function controlWindow(s: Score, m: Mission, side: 0 | 1, tick: number) {
  const remaining = m.seconds * 20 - tick;
  if (!s.controlTicks) return remaining - m.sustain * 20;
  const own = s.controlTicks[side], rival = s.controlTicks[1 - side];
  const target = m.sustain * 20;
  const rate = s.supply ? s.supply.rate[1 - side] / 20 : s.claims[1 - side];
  // Optimistic upper bound. No supply phase ever pays more than 7.95/s.
  const capacity = s.supply ? 159 / 20 : s.zones.length;
  const toPass = (remaining * capacity + own - rival - 20) / (capacity + rate);
  const toTarget = remaining - (target - own) / capacity;
  const rivalTarget = rate ? (target - rival) / rate : Infinity;
  return Math.max(0, Math.floor(Math.min(remaining, rivalTarget, Math.max(toTarget, toPass))));
}

export function updateClaims(s: Score, m?: Mission) {
  s.claims[0] = s.claims[1] = 0;
  const needed = s.controlTicks ? zoneQuorum(s) : m?.kind === 'hold' || m?.kind === 'control' ? quorum(s) : 1;
  for (const z of s.zones) {
    if (z.ward) {
      const [a, b] = z.ward.groups;
      z.leader = a && !b ? 0 : b && !a ? 1 : -1;
      if (z.leader !== -1) s.claims[z.leader]++;
      continue;
    }
    const l = Math.max(...z.inside) < needed ? -1 : lead(...z.inside);
    z.leader = l;
    if (l !== -1) s.claims[l]++;
  }
}
/** Scoring, movement and presentation share the same home exits. The
 * ordinary rendezvous used before departure never scores this objective. */
export function exitBounds(
  t: BattlefieldTerrain,
  f: Pick<FormationRuntimeState, 'armyId' | 'width' | 'depth'>,
  g: { homeX: number; homeZ: number },
  leaving = true,
) {
  const z =
    leaving && t.enclosure && t.insideFort(g.homeX, g.homeZ)
      ? t.enclosure.rearZ + 12
      : Math.sign(g.homeZ || (f.armyId === 0 ? 1 : -1)) * (t.halfD - 13);
  return { x: g.homeX, z, halfX: Math.max(12, f.width), halfZ: Math.max(8, f.depth * 0.7) };
}

/** Clip the drawn portion of each exit to the board. */
export function withdrawalExits(w: BattleSimulation) {
  const t = w.terrain,
    m = w.mission;
  if (m?.spec.kind !== 'withdraw') return [];
  return w.formations
    .filter((f) => !f.armyId)
    .map((f) => {
      const b = exitBounds(t, f, m.current.groups[f.index]);
      const left = Math.max(-t.halfW, b.x - b.halfX);
      const right = Math.min(t.halfW, b.x + b.halfX);
      const north = Math.max(-t.halfD, b.z - b.halfZ);
      const south = Math.min(t.halfD, b.z + b.halfZ);
      return {
        group: f.index,
        x: (left + right) / 2,
        z: (north + south) / 2,
        halfX: (right - left) / 2,
        halfZ: (south - north) / 2,
      };
    });
}

export const withdrawAt = (m: Mission) => Math.round((m.seconds * 20) / 3);
export function objectiveLeader(s: Score, m: Mission): Leader {
  const [a, b] = s.inside;
  if (s.supply) {
    const [red, blue] = s.supply.rate;
    return red > blue ? 0 : blue > red ? 1 : -1;
  }
  if (s.controlTicks)
    return s.claims[0] > s.claims[1] ? 0 : s.claims[1] > s.claims[0] ? 1 : -1;
  if (m.kind === 'plazas' || m.kind === 'occupation') return s.claims[0] >= 3 ? 0 : s.claims[1] >= 3 ? 1 : -1;
  if (m.kind === 'escort') return s.cartInside && a >= 5 ? 0 : -1;
  if (m.kind === 'reinforce')
    return s.requiredCount > 0 && s.requiredInside >= s.requiredCount && a > s.requiredInside ? 0 : -1;
  if (m.kind === 'withdraw' || m.kind === 'passage') return -1;
  return Math.max(a, b) < quorum(s) ? -1 : lead(a, b);
}
/** Evaluate once, after all arrivals, marker contacts and withdrawals for the
 * same tick. A deadline has no implicit survivor tiebreak. */
export function scoreTick(s: Score, m: Mission, initial: Pair, tick: number) {
  if (s.winner !== -1) return;
  const [a, b] = s.inside;
  updateClaims(s, m);
  if (s.supply) settleSupply(s, tick);
  const current = objectiveLeader(s, m);
  function finish(side: 0 | 1 | 2, reason: EndReason) {
    s.winner = side;
    s.reason = reason;
  }
  if (m.kind === 'deathmatch') {
    // Only members still in play count. Evaluate both sides on the same
    // completed tick. No objective, deadline or survivor-count tiebreak.
    // A brief break in contact is not elimination. Recovery has a finite
    // window and permanent departures never prolong the match.
    const [red, blue] = s.present;
    if ((!red && s.recoverable?.[0]) || (!blue && s.recoverable?.[1])) return;
    if (!red && !blue) return finish(2, 'disengaged');
    if (!red || !blue) return finish(red ? 0 : 1, 'last-standing');
    return;
  }
  s.peak[0] = Math.max(a, s.peak[0]);
  s.peak[1] = Math.max(b, s.peak[1]);
  if (m.kind === 'occupation') {
    // The third longest ongoing claim. Substituting another neighborhood
    // cannot transfer time already earned in a different part of town.
    for (const z of s.zones) z.ward!.held = z.leader === 0 ? z.ward!.held + 1 : 0;
    s.held = s.zones.map((z) => z.ward!.held).sort((a, b) => b - a)[2];
    s.leader = current;
    if (s.held >= m.sustain * 20) return finish(0, 'occupation');
    const [visitors, home] = s.eligibleGroups!;
    const [recVisitors, recHome] = s.recoverable ?? [0, 0];
    const defending = s.zones.some((z) => z.ward!.groups[1] > 0);
    // A side must still occupy the town to win. Only bounded recoverable groups
    // can postpone elimination; once none remain, end the resolved game cleanly.
    if (!(home + recHome) && visitors + recVisitors < 3) return finish(2, 'insufficient');
    if (!(home + recHome) && current === 0) return finish(0, 'unopposed');
    if (visitors + recVisitors < 3 && defending) return finish(1, 'protected');
    if (tick >= m.seconds * 20)
      return defending ? finish(1, 'denied') : finish(2, a || b ? 'expired' : 'empty');
    return;
  }
  if (current < 0 || current !== s.leader) s.held = 0;
  s.leader = current;
  if (current !== -1) s.held++;
  if (s.controlTicks) {
    // Keep fractional seconds between visits. An interruption stops earning
    // points, but it cannot erase earlier control or transfer it to a rival.
    // Credit each square and settle both clocks on the very same tick.
    if (!s.supply) {
      s.controlTicks[0] += s.claims[0];
      s.controlTicks[1] += s.claims[1];
    }
    const target = Math.max(...s.controlTicks) >= m.sustain * 20;
    if (!s.present[0] && !s.present[1]) return finish(2, 'disengaged');
    if (current !== -1 && !s.present[1 - current]) return finish(current, 'alone');
    if (!target && tick < m.seconds * 20) return;
    // Settle on the same whole points the players see. No hidden tiebreak.
    const [red, blue] = controlPoints(s.controlTicks);
    if (red === blue) return finish(2, !s.peak[0] && !s.peak[1] ? 'empty' : 'level-time');
    return finish(red > blue ? 0 : 1, target ? 'control-target' : 'control-time');
  }
  if (m.kind === 'withdraw') {
    if (s.withdrawn[0] * 5 >= initial[0] * 3) return finish(0, 'withdraw');
  } else if (m.kind === 'passage') {
    if (s.arrived[0] * 2 >= initial[0]) return finish(0, 'passage');
  } else if (s.held >= m.sustain * 20 && current !== -1 && (current === 0 || m.kind !== 'hold')) {
    return finish(current, m.kind === 'control' || m.kind === 'hold' ? 'capture' : m.kind);
  }
  const delivery =
    m.kind === 'escort' || m.kind === 'reinforce' || m.kind === 'passage' || m.kind === 'withdraw';
  if (!s.present[0] && !s.present[1]) return finish(2, 'disengaged');
  if (!s.present[0] && (current === 1 || delivery)) return finish(1, 'alone');
  if (m.kind === 'control' && !s.present[1] && current === 0) return finish(0, 'alone');
  if (tick < m.seconds * 20) return;
  if (delivery && s.present[1]) return finish(1, 'denied');
  if (m.kind === 'hold' && current === 1) return finish(1, 'denied');
  if (!a && !b) return finish(2, 'empty');
  return finish(2, current === -1 ? 'contested' : 'expired');
}
export const resultText: Record<EndReason, string> = {
  'last-standing': 'Only one side still has active members on the field.',
  insufficient: 'Neither side has enough groups left to claim the town.',
  unopposed: 'The visitors secured three wards and no defending squad could still contest them.',
  protected: 'The garrison still occupies the town and too few visiting groups remain to hold three wards.',
  occupation: 'The visitors held three town wards without opposition for the full interval.',
  capture: 'Continuous control reached the required time.',
  'convoy-home': 'The columns crossed, the rear guard held and the survivors reached the evacuation line.',
  'convoy-lost': 'The escort lost a required column or its rear guard.',
  'convoy-time': 'The raiders delayed the convoy beyond its deadline.',
  'control-target': 'The winning side reached the control point target.',
  'control-time': 'The winning side earned more control points before time ran out.',
  'level-time': 'Both sides finished with the same control score.',
  plazas: 'Three or more squares stayed under control for the full interval.',
  withdraw: 'At least 60% of the original visitors reached their exit.',
  escort: 'A staffed cart and five visitors stayed together in the circle.',
  reinforce: 'Half the named reserve and a second friendly group held a meeting in the circle.',
  passage: 'Half the visiting roster reached the exit.',
  denied: 'The defenders met the denial condition at the deadline.',
  empty: 'The objective was empty at the deadline.',
  contested: 'Neither side met the objective at the deadline.',
  expired: 'The lead was too brief to count as a capture.',
  alone: 'The opposing side left the field and the objective was secure.',
  disengaged: 'Neither side remained on the field.',
};
