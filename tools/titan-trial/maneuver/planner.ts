/** Neon's Team 7 planner, restricted to the three delivered one-objective starts.
 * All choices still come from the command chain. Only the choice among them
 * is changed. There is no second contact in the legal HQ view. */
import assert from 'node:assert/strict';
import { scripted, type Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import type {
  Board,
  Directive,
  DirectivePlan,
  TacticPlan,
} from '../../../packages/simulation-core/src/v3/chain/types.js';

export type Phase = 'opening' | 'pivot' | 'exploit' | 'late';
export const arms = [
  'submitted',
  'balanced',
  'clock',
  'stay',
  'pivot',
  'noLate',
  'handoff',
  'armyOnly',
  'fieldOnly',
] as const;
export const lateArms = [
  'lateArmy',
  'lateField',
  'once',
  'defer',
  'lateLeft',
  'lateMiddle',
  'lateRight',
] as const;
export type Arm = (typeof arms)[number] | (typeof lateArms)[number];

// These controls keep every earlier review unchanged. The first two give the
// new preferences to one command level, holding the other to its prior phase.
// The last three add exactly one command post under the late General.
export function whichPhase(arm: Arm, phase: Phase, tick: number, slot: number): Phase {
  if (phase !== 'late') return phase;
  if (arm === 'lateArmy' && slot >= 0) return 'exploit';
  if (arm === 'lateField' && slot < 0) return 'exploit';
  if (arm === 'once' && tick !== 3620) return 'exploit';
  if (arm === 'defer' && tick === 3620) return 'exploit';
  const single = ['lateLeft', 'lateMiddle', 'lateRight'].indexOf(arm);
  if (single >= 0 && slot >= 0 && slot !== single) return 'exploit';
  return phase;
}

export function advance(arm: Arm, phase: Phase, tick: number, leader: string, seen: number): Phase {
  // Every scenario here has a single scoring zone. Both outer wings
  // use it. A trigger comparing the two readings can never fire.
  assert(Number.isInteger(seen) && seen >= 0 && seen <= 1);
  if (phase === 'opening' && tick >= 900) {
    if (arm === 'submitted' && leader === 'other') return 'pivot';
    if (tick >= 1800 && arm !== 'stay') return arm === 'pivot' ? 'pivot' : 'exploit';
  }
  if (tick >= 3600 && arm !== 'noLate') return 'late';
  return phase;
}

function bonus(
  p: DirectivePlan,
  phase: Phase,
  main: number,
  leader: string,
  smallWing: boolean,
  strength: number,
  pins: number,
): number {
  const { id, focus } = p,
    reserve = p.transfers.some((t) => t.from === -1);
  if (phase === 'opening') {
    if (id === 'reinforce' && reserve && focus === main) return 95;
    if (id === 'press' && focus === 0) return 70;
    if (id === 'protect' && focus === main) return 45;
    if (id === 'reinforce' && focus === 0 && smallWing) return 50;
    if (id === 'press' && focus === main) return 30;
    if (id === 'protect') return 20;
    return id === 'continue' ? -30 : 0;
  }
  if (phase === 'pivot') {
    if (id === 'protect' && focus === 0) return pins < 2 ? 110 : 65;
    if (id === 'reinforce' && focus === main) return 105 + (reserve ? 25 : 0);
    if (id === 'regroup' && focus === main) return 95;
    if (id === 'press' && focus === main) return 90;
    if (id === 'deploy') return 85;
    if (id === 'press' && focus !== 0) return 55;
    if (id === 'protect' && leader === 'own') return 40;
    return id === 'continue' ? -40 : 0;
  }
  if (phase === 'exploit') {
    if (id === 'reinforce' && focus === 0) return 100 + (reserve ? 20 : 0);
    if (id === 'press' && focus === 0) return 95;
    if (id === 'deploy') return 80;
    if (id === 'protect' && focus === main) return 65;
    if (id === 'regroup' && focus === 0) return 70;
    return id === 'continue' ? -35 : 0;
  }
  if (leader === 'own') {
    if (id === 'protect') return 85;
    if (id === 'regroup' && strength < 0.6) return 80;
    if (id === 'deploy') return 75;
  } else {
    if (id === 'regroup' && strength < 0.55) return 95;
    if (id === 'reinforce' && focus === main) return 90;
    if (id === 'press') return 88;
    if (id === 'deploy') return 85;
  }
  return id === 'continue' ? -25 : 0;
}
function tactic(p: TacticPlan, phase: Phase, slot: number, main: number, duty: Directive) {
  const { id } = p;
  let s = p.score * 0.1;
  if (phase === 'opening') {
    if (slot === 0 && ['sweep', 'drive', 'spread'].includes(id)) s += 45;
    else if (slot === main && ['combine', 'near', 'deploy'].includes(id)) s += 40;
  } else if (phase === 'pivot') {
    if (slot === 0 && ['near', 'combine', 'rotate'].includes(id)) s += 55;
    else if (slot === main && ['sweep', 'drive', 'deploy'].includes(id)) s += 60;
  } else if (phase === 'exploit') {
    if (slot === 0 && ['sweep', 'drive', 'combine'].includes(id)) s += 55;
  } else {
    if (duty === 'protect' && ['near', 'combine'].includes(id)) s += 40;
    if (duty === 'press' && ['drive', 'sweep'].includes(id)) s += 45;
  }
  if (id === 'deploy') s += 30;
  if (id === 'continue') s -= 15;
  return s;
}
export function evidence(b: Board) {
  const v = b.v;
  assert(v.vision === 'fair-reports' && b.fieldRevision === 'profiles-v8' && b.profile === 'balanced-v1');
  assert(v.zones.length === 1 && b.sectors === 3);
  const [z] = v.zones;
  const sightings = v.groups.filter((g) => g.relation === 'other');
  assert(sightings.length <= 1);
  const [g] = sightings;
  assert.equal(Boolean(g), Boolean(b.contact));
  if (b.contact)
    assert(
      b.contact.observed <= b.contact.received &&
        b.contact.received <= v.tick &&
        v.tick - b.contact.observed < 120,
    );
  const seen = Number(Boolean(g) && Math.hypot(g.x - z.x, g.z - z.z) <= z.radius * 2.8 + 18);
  return {
    tick: v.tick,
    leader: z.leader,
    seen,
    contact: b.contact ?? null,
    x: g?.x ?? null,
    z: g?.z ?? null,
  };
}
export function planner(arm: Arm) {
  let phase: Phase = 'opening',
    pins = 0;
  const steps: { phase: Phase; evidence: ReturnType<typeof evidence> }[] = [];
  const decisions: unknown[] = [];
  const policy: Council = {
    fingerprint: 'team-7-one-post',
    pick(...args) {
      const [b, slot, duty, , options] = args;
      const main = b.sectors - 1;
      const info = evidence(b);
      const { tick, leader, seen } = info;
      if (slot < 0) {
        const before = phase;
        phase = advance(arm, phase, tick, leader, seen);
        if (!steps.length || phase !== before) steps.push({ phase, evidence: info });
      }
      const active = whichPhase(arm, phase, tick, slot);
      let vote;
      if (
        arm === 'balanced' ||
        (arm === 'handoff' && tick >= 1800) ||
        (arm === 'armyOnly' && slot >= 0) ||
        (arm === 'fieldOnly' && slot < 0)
      ) {
        vote = scripted.pick(...args);
      } else {
        const people = (n: number) =>
          b.units.reduce((k, u) => k + (u.available && u.sector === n ? u.people : 0), 0);
        const smaller = people(0) < people(main);
        const ratio = b.v.own.present / Math.max(1, b.v.own.initial);
        const scores = options.map((p) => {
          if ('focus' in p) {
            assert(slot < 0);
            return (
              p.score * 0.1 +
              (active === 'opening' && p.id === 'deploy' && tick < 600
                ? 80
                : bonus(p, active, main, leader, smaller, ratio, pins))
            );
          }
          assert(slot >= 0);
          return tactic(p, active, slot, main, duty);
        });
        assert(scores.every(Number.isFinite));
        const index = scores.indexOf(Math.max(...scores));
        vote = { index, logits: scores.map((_, i) => Number(i === index)) };
      }
      const choice = options[vote.index];
      if (phase === 'pivot' && 'focus' in choice && choice.id === 'protect' && choice.focus === 0) pins++;
      decisions.push([tick, slot, vote.index, choice.id]);
      return vote;
    },
  };
  return { policy, steps, decisions };
}
