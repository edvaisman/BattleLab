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
  | 'disengaged';
export interface Score {
  leader: -1 | 0 | 1;
  held: number;
  inside: Pair;
  arrived: Pair;
  present: Pair;
  peak: Pair;
  winner: -1 | 0 | 1 | 2;
  reason: EndReason | null;
}

export function newScore(): Score {
  return {
    leader: -1,
    held: 0,
    inside: [0, 0],
    arrived: [0, 0],
    present: [0, 0],
    peak: [0, 0],
    winner: -1,
    reason: null,
  };
}

export function inZone(m: Mission, x: number, z: number) {
  return (x - m.x) ** 2 + (z - m.z) ** 2 <= m.radius * m.radius;
}

export function lead(a: number, b: number): -1 | 0 | 1 {
  // A changing handful of entrants must not toggle a contested circle every tick.
  return a * 10 > b * 11 ? 0 : b * 10 > a * 11 ? 1 : -1;
}

/** Evaluated after all arrivals, tags and withdrawals for the same tick.
 * A deadline has no implicit survivor tiebreak. */
export function scoreTick(s: Score, m: Mission, initial: Pair, tick: number) {
  if (s.winner !== -1) return;
  const [a, b] = s.inside;
  const current = lead(a, b);
  function finish(side: 0 | 1 | 2, reason: EndReason) {
    s.winner = side;
    s.reason = reason;
  }
  s.peak[0] = Math.max(a, s.peak[0]);
  s.peak[1] = Math.max(b, s.peak[1]);
  if (current < 0 || current !== s.leader) s.held = 0;
  s.leader = current;
  if (current !== -1) s.held++;
  if (m.kind === 'passage') {
    if (s.arrived[0] * 2 >= initial[0]) return finish(0, 'passage');
  } else if (s.held >= m.sustain * 20 && current !== -1 && (current === 0 || m.kind === 'control')) {
    return finish(current, 'capture');
  }
  if (!s.present[0] && !s.present[1]) return finish(2, 'disengaged');
  if (!s.present[0] && (current === 1 || m.kind === 'passage')) return finish(1, 'alone');
  if (m.kind === 'control' && !s.present[1] && current === 0) return finish(0, 'alone');
  if (tick < m.seconds * 20) return;
  if (m.kind === 'passage' && s.present[1]) return finish(1, 'denied');
  if (m.kind === 'hold' && current === 1) return finish(1, 'denied');
  if (!a && !b) return finish(2, 'empty');
  return finish(2, current === -1 ? 'contested' : 'expired');
}

export const resultText: Record<EndReason, string> = {
  capture: 'Continuous control reached the required time.',
  passage: 'Half the visiting roster reached the exit.',
  denied: 'The defenders met the denial condition at the deadline.',
  empty: 'The objective was empty at the deadline.',
  contested: 'Neither side led by more than 10% at the deadline.',
  expired: 'The lead was too brief to count as a capture.',
  alone: 'The opposing side left the field and the objective was secure.',
  disengaged: 'Neither side remained on the field.',
};
