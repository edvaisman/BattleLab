import type { Mission } from '@battlelab/scenario-schema';

export type Pair = [number, number];
export type EndReason =
  | 'capture'
  | 'denied'
  | 'passage'
  | 'empty'
  | 'contested'
  | 'expired'
  | 'alone'
  | 'disengaged'
  | 'plazas'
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
}
export interface Score {
  leader: Leader;
  held: number;
  inside: Pair;
  arrived: Pair;
  present: Pair;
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
export function newScore(m?: Mission): Score {
  return {
    leader: -1,
    held: 0,
    inside: [0, 0],
    arrived: [0, 0],
    present: [0, 0],
    peak: [0, 0],
    withdrawn: [0, 0],
    claims: [0, 0],
    zones: m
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

export function inZone(m: Pick<Mission, 'x' | 'z' | 'radius'>, x: number, z: number) {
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
export function updateClaims(s: Score, m?: Mission) {
  s.claims[0] = s.claims[1] = 0;
  for (const z of s.zones) {
    const l =
      (m?.kind === 'hold' || m?.kind === 'control') && Math.max(...z.inside) < quorum(s)
        ? -1
        : lead(...z.inside);
    z.leader = l;
    if (l !== -1) s.claims[l]++;
  }
}
export const withdrawAt = (m: Mission) => Math.round((m.seconds * 20) / 3);
export function objectiveLeader(s: Score, m: Mission): Leader {
  const [a, b] = s.inside;
  if (m.kind === 'plazas') return s.claims[0] >= 3 ? 0 : s.claims[1] >= 3 ? 1 : -1;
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
  const current = objectiveLeader(s, m);
  function finish(side: 0 | 1 | 2, reason: EndReason) {
    s.winner = side;
    s.reason = reason;
  }
  s.peak[0] = Math.max(a, s.peak[0]);
  s.peak[1] = Math.max(b, s.peak[1]);
  if (current < 0 || current !== s.leader) s.held = 0;
  s.leader = current;
  if (current !== -1) s.held++;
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
  capture: 'Continuous control reached the required time.',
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
