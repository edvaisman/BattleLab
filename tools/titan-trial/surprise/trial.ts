/** Independent replay of Team 5. Search that reads the real snapshot is
 * an offline oracle only. It cannot pick an order for the player. */
import assert from 'node:assert/strict';
import {
  FIELD_RULES,
  profileGame,
  isProfile,
  type ArmyId,
  type GeneralMode,
} from '@battlelab/scenario-schema';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { fairGeneralView } from '../../../packages/simulation-core/src/v3/generalView.js';
import { policyFor } from '../../../packages/simulation-core/src/v3/chain/controller.js';
import { scripted, type Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import type { DirectivePlan } from '../../../packages/simulation-core/src/v3/chain/types.js';

const learned = policyFor('neural-v2');
assert.notEqual(learned, scripted);
export type Game = { mapId: string; seed: number; seat: ArmyId; opponent: GeneralMode };
export type Arm = 'baseline' | 'twin' | 'right' | 'center' | 'oracle' | 'protect' | 'left';
export type Job = Game & { arm: Arm; legacy: boolean };
export const fixtures: Game[] = [
  { mapId: 'v3_contested_ridge', seed: 51300000, seat: 0, opponent: 'balanced-v1' },
  { mapId: 'v3_contested_ridge', seed: 51300001, seat: 1, opponent: 'daring-v1' },
  { mapId: 'v4_wooded_valley', seed: 51300002, seat: 0, opponent: 'disciplined-v1' },
  { mapId: 'v4_wooded_valley', seed: 51300003, seat: 1, opponent: 'neural-v2' },
  { mapId: 'v4_open_steppe', seed: 51300004, seat: 0, opponent: 'daring-v1' },
  { mapId: 'v4_open_steppe', seed: 51300005, seat: 1, opponent: 'balanced-v1' },
];
const stamp = 920;
export function gameFor(job: Job) {
  const { mapId, seed, seat, opponent, legacy } = job;
  const s = profileGame(mapId, seed);
  assert(s?.mission?.engine === 'command-v1' && FIELD_RULES === 'profiles-v8');
  assert(seat === 0 || seat === 1);
  assert(opponent === 'neural-v2' || isProfile(opponent));
  assert(s.formations.reduce((n, f) => n + f.count, 0) === 3000);
  s.mission.commandRules = FIELD_RULES;
  const team = legacy ? 'command-rules' : 'neural-v2';
  const other = opponent === 'neural-v2' ? team : opponent;
  s.mission.generals = seat ? [other, team] : [team, other];
  return s;
}
export function target(options: Pick<DirectivePlan, 'id' | 'focus'>[], arm: Arm, natural: number) {
  assert(options[natural]);
  if (['baseline', 'twin', 'oracle'].includes(arm)) return natural;
  const side = arm === 'left' ? 0 : arm === 'center' ? 1 : 2;
  const id = arm === 'protect' ? 'protect' : 'press';
  const indices = options.flatMap((o, i) => (o.focus === side && o.id === id ? [i] : []));
  assert(indices.length <= 1, 'Ambiguous move');
  return indices[0] ?? -1;
}
function value(w: BattleSimulation, side: number) {
  const s = w.mission!.current,
    p = s.score,
    other = 1 - side;
  if (w.winnerArmyId >= 0) return w.winnerArmyId === side ? 10 : w.winnerArmyId === other ? -10 : 0;
  const points = p.controlTicks!;
  const led = p.zones.reduce((x, z) => x + (z.leader === side ? 1 : z.leader === other ? -1 : 0), 0);
  return (
    0.6 * ((points[side] - points[other]) / (w.mission!.spec.sustain * 20)) +
    0.35 * (p.present[side] / s.initial[side] - p.present[other] / s.initial[other]) +
    0.15 * (led / p.zones.length)
  );
}
function review(w: BattleSimulation, side: number) {
  const m = w.mission!.current,
    entry = m.generalDecision!.sides[side],
    c = entry.chain;
  assert(!entry.neuralFallback && entry.vision === 'fair-reports' && c && entry.lastReviewTick === w.tick);
  const orders = entry.recipients
    .filter((r) => r.accepted)
    .map((r) => {
      const i = r.groupIndex,
        g = m.groups[i],
        o = g.field!.order;
      assert(
        !g.lock && g.assignedAt === w.tick && o.issuer && c.commanders[o.issuer.slot].members.includes(i),
      );
      return {
        unit: w.formations[i].id,
        method: o.method,
        task: o.task,
        partner: o.partner,
        issuer: o.issuer,
        x: g.goalX,
        z: g.goalZ,
      };
    });
  return {
    plan: c.directive,
    focus: c.focus,
    tactics: c.commanders.map((k) => k.tactic),
    transfers: c.transfers.map((t) => [w.formations[t.unit].id, t.from, t.to]),
    orders,
    memory: digestState(c.memory),
    roster: digestState(c.commanders.map((k) => k.members)),
  };
}
type Mark = ReturnType<typeof review>;
export function run(job: Job) {
  const { seat, opponent, legacy, arm } = job;
  const other = 1 - seat;
  const setup = gameFor(job);
  const opponentBrain = opponent === 'neural-v2' ? learned : scripted;
  const fingerprint = (legacy ? 'offline-' : '') + learned.fingerprint;
  const choices: [number, number, number, string][] = [];
  const directiveCounts: Record<string, number> = {};
  const forecasts: { tick: number; branches: { index: number; score: number }[] }[] = [];
  const reports = new Map<number, unknown[]>();
  // All review callbacks run after both sides issued their orders. Derive
  // only the delivered sighting from the fair view, independent of whether
  // the General had a choice. Cross-check the actual pre-issue policy input
  // whenever that input exists. Never read dispatches after reassignment.
  function delivered(w: BattleSimulation, side: ArmyId) {
    const v = fairGeneralView(w, side);
    const seen = v.groups.filter((g) => g.relation === 'other');
    assert(seen.length <= 1);
    const r = w.mission!.current.reports[side];
    const received =
      r && seen.length && !(legacy && (side === seat || opponent === 'neural-v2'))
        ? { observed: r.tick, received: r.received, source: r.source, engaged: !!r.front?.engaged }
        : null;
    const obs = { received, seen: seen.map((g) => [g.id, g.x, g.z, g.people]) };
    const expected = reports.get(w.tick)?.[side];
    if (expected) assert.deepEqual(obs, expected);
    return obs;
  }
  const events: { tick: number; own: Mark; enemy: Mark; sight: unknown[] }[] = [];
  const orders: unknown[] = [];
  const physical: { tick: number; positions: number[][]; points: number[]; deaths: number[] }[] = [];
  let snap: ReturnType<BattleSimulation['captureSnapshot']> | undefined;
  let prefix = '',
    changed = 0;
  let menu: { id: string; goal: string; focus: number; p: number; rank: number }[] = [];
  let chosen = -1,
    greedy = -1;
  function rollout(tick: number, index: number) {
    assert(legacy && arm === 'oracle' && snap && snap.tick === tick - 1);
    let overrides = 0;
    const branch: Council = {
      fingerprint,
      pick(...args) {
        const [b, k] = args;
        if (b.v.side !== seat) return opponentBrain.pick(...args);
        const p = learned.pick(...args);
        if (k < 0 && b.v.tick === tick) {
          assert(args[4][index]);
          overrides++;
          return { ...p, index };
        }
        return p;
      },
    };
    const copy = new BattleSimulation(structuredClone(setup), false, undefined, undefined, branch);
    copy.restoreSnapshot(snap);
    // This isolated world has history recording disabled.
    assert.equal(copy.tick, snap.tick);
    const end = Math.min(copy.mission!.spec.seconds * 20, tick + 200);
    while (copy.tick < end && copy.winnerArmyId < 0) copy.step();
    assert.equal(overrides, 1);
    return { index, score: value(copy, seat) };
  }
  const controller: Council = {
    fingerprint,
    pick(...args) {
      const [b, k, , , options] = args;
      const { side, tick } = b.v;
      assert.equal(b.v.vision, 'fair-reports');
      const old = legacy && (side === seat || opponent === 'neural-v2');
      assert.equal(
        b.profile,
        old ? undefined : side === seat || opponent === 'neural-v2' ? 'balanced-v1' : opponent,
      );
      assert.equal(b.fieldRevision, old ? undefined : FIELD_RULES);
      if (tick >= stamp && tick <= stamp + 800) {
        const seen = b.v.groups.filter((g) => g.relation === 'other');
        assert(seen.length <= 1);
        const a = reports.get(tick) ?? [null, null];
        const read = { received: b.contact ?? null, seen: seen.map((g) => [g.id, g.x, g.z, g.people]) };
        if (a[side]) assert.deepEqual(a[side], read);
        a[side] = read;
        reports.set(tick, a);
      }
      if (side !== seat) return opponentBrain.pick(...args);
      const vote = learned.pick(...args);
      if (k >= 0) return vote;
      assert(options.every((o) => 'focus' in o));
      const plans = options as DirectivePlan[];
      const logits = vote.logits;
      const sorted = options.map((_, i) => i).sort((i, j) => logits[j] - logits[i]);
      let index = vote.index;
      if (arm === 'oracle' && forecasts.length < 3 && tick >= 120) {
        const branches = sorted.slice(0, 3).map((i) => rollout(tick, i));
        branches.sort((a, b) => b.score - a.score || logits[b.index] - logits[a.index]);
        forecasts.push({ tick, branches });
        index = branches[0].index;
      }
      if (tick === stamp) {
        const p = logits.map((x) => Math.exp(x - logits[sorted[0]])),
          total = p.reduce((a, b) => a + b);
        menu = plans.map(({ id, focus, goal }, i) => ({
          id,
          goal,
          focus,
          p: p[i] / total,
          rank: sorted.indexOf(i) + 1,
        }));
        greedy = vote.index;
        if (arm !== 'oracle') {
          const next = target(plans, arm, index);
          if (next >= 0) index = next;
        }
        chosen = index;
      }
      if (index !== vote.index) changed++;
      choices.push([tick, vote.index, index, options[index].id]);
      directiveCounts[options[index].id] = (directiveCounts[options[index].id] ?? 0) + 1;
      return { ...vote, index };
    },
  };
  const w = new BattleSimulation(setup, false, undefined, undefined, controller, () => {
    const own = review(w, seat),
      enemy = review(w, other);
    orders.push([w.tick, own, enemy]);
    if (w.tick >= stamp && w.tick <= stamp + 800)
      events.push({ tick: w.tick, own, enemy, sight: [delivered(w, 0), delivered(w, 1)] });
  });
  const limit = w.mission!.spec.seconds * 20;
  while (w.winnerArmyId < 0 && w.tick < limit) {
    if (w.tick === stamp - 1) prefix = w.getStateDigest();
    if (arm === 'oracle' && forecasts.length < 3 && w.tick % 100 === 19) snap = w.captureSnapshot();
    w.step();
    if (w.tick >= stamp && w.tick % 5 === 0) {
      physical.push({
        tick: w.tick,
        positions: w.formations.map((f) => [f.centroidX, f.centroidZ]),
        points: w.mission!.current.score.controlTicks!.slice(),
        deaths: w.getArmySummaries().map((a) => a.casualties),
      });
    }
  }
  assert(arm === 'oracle' || changed <= 1);
  assert(w.winnerArmyId >= 0 && w.mission!.current.score.reason);
  const e = w.mission!.current.score,
    pts = e.controlTicks!;
  const final = {
    ticks: w.tick,
    winner: w.winnerArmyId,
    reason: e.reason,
    margin: (pts[seat] - pts[other]) / 20,
    remaining: [e.present[seat], e.present[other]],
    digest: w.getStateDigest(),
    directiveCounts,
  };
  return {
    job,
    prefix,
    menu,
    greedy,
    chosen,
    changed,
    final,
    points: pts,
    losses: w.getArmySummaries().map((a) => a.casualties),
    choices,
    orders: digestState(orders),
    events,
    physical,
    forecasts,
  };
}
