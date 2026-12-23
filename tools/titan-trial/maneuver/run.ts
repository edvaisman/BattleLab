/** Matched replay with the delivered legal plan. Compare choices, orders and
 * formation motion independently. Never feed a comparison back to a policy. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FIELD_RULES, type ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../../apps/web/src/battleSetup.js';
import { policyFor } from '../../../packages/simulation-core/src/v3/chain/controller.js';
import { scripted, type Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import { arms, lateArms, planner, type Arm } from './planner.js';

const live = policyFor('neural-v2');
assert.notEqual(live, scripted);
const root = 'benchmarks/v3/titan-trial';
const reported = JSON.parse(readFileSync(join(root, 'maneuver-reported.json'), 'utf8'));
const fixtures = [
  ['v3_contested_ridge', 19380000, 0],
  ['v4_wooded_valley', 19380001, 0],
  ['v4_open_steppe', 19380002, 1],
] as const;

function run(board: string, seed: number, side: ArmyId, arm: Arm) {
  const s = loadGame(board);
  assert(s?.mission?.engine === 'command-v1');
  s.seed = seed;
  s.mission.commandRules = FIELD_RULES;
  s.mission.generals = ['balanced-v1', 'balanced-v1'];
  assert.equal(FIELD_RULES, 'profiles-v8');
  assert.equal(
    s.formations.reduce((n, f) => n + f.count, 0),
    3000,
  );
  const { policy, steps, decisions } = planner(arm);
  const directives: Record<string, number> = {},
    tactics: Record<string, number> = {};
  const transfers: number[][] = [];
  const router: Council = {
    fingerprint: policy.fingerprint,
    pick(...args) {
      const [b, slot, , , options] = args;
      assert(b.profile === 'balanced-v1' && b.fieldRevision === FIELD_RULES && b.v.vision === 'fair-reports');
      if (b.v.side !== side) return live.pick(...args);
      const vote = policy.pick(...args);
      const choice = options[vote.index],
        counts = slot < 0 ? directives : tactics;
      assert(choice);
      counts[choice.id] = (counts[choice.id] ?? 0) + 1;
      if ('transfers' in choice)
        for (const t of choice.transfers) transfers.push([b.v.tick, t.unit, t.from, t.to]);
      return vote;
    },
  };
  const moments: ReturnType<typeof snapshot>[] = [];
  const frames: { tick: number; positions: number[][]; points: number[]; losses: number[] }[] = [];
  function snapshot(w: BattleSimulation) {
    const m = w.mission!.current,
      a = m.generalDecision!.sides[side],
      c = a.chain;
    assert(!a.neuralFallback && a.vision === 'fair-reports' && c && a.lastReviewTick === w.tick);
    const orders = a.recipients
      .filter((r) => r.accepted)
      .map((r) => {
        const j = r.groupIndex,
          g = m.groups[j],
          o = g.field!.order;
        assert(
          !g.lock && g.assignedAt === w.tick && o.issuer && c.commanders[o.issuer.slot].members.includes(j),
        );
        return {
          group: w.formations[j].id,
          x: g.goalX,
          z: g.goalZ,
          task: o.task,
          method: o.method,
          partner: o.partner,
        };
      })
      .sort((a, b) => (a.group < b.group ? -1 : 1));
    return {
      tick: w.tick,
      directive: c.directive,
      focus: c.focus,
      tactics: c.commanders.map((k) => k.tactic),
      orders,
    };
  }
  const w = new BattleSimulation(s, false, undefined, undefined, router, () => {
    moments.push(snapshot(w));
  });
  const prefixes: Record<string, string> = {};
  while (w.winnerArmyId < 0 && w.tick < s.mission.seconds * 20) {
    w.step();
    if (w.tick === 1819 || w.tick === 3619) prefixes[w.tick] = w.getStateDigest();
    if (w.tick % 5 === 0) {
      frames.push({
        tick: w.tick,
        positions: w.formations.map((f) => [f.centroidX, f.centroidZ]),
        points: w.mission!.current.score.controlTicks!.slice(),
        losses: w.getArmySummaries().map((a) => a.casualties),
      });
    }
  }
  const score = w.mission!.current.score;
  assert(w.winnerArmyId >= 0 && score.reason && moments.length > 0);
  const result = {
    board,
    seed,
    evalSeat: side,
    winner: w.winnerArmyId,
    ticks: w.tick,
    reason: score.reason,
    control: score.controlTicks,
    casualties: w.getArmySummaries().map((a) => a.casualties),
  };
  const detail = { phases: steps.map((s) => s.evidence.tick), transfers, directives, tactics };
  if (arm === 'submitted' || arm === 'balanced') {
    const expected = reported.find(
      (r: typeof result & Partial<typeof detail>) =>
        r.board === board && Boolean(r.phases) === (arm === 'submitted'),
    );
    assert.deepEqual(arm === 'submitted' ? { ...result, ...detail } : result, expected);
  }
  return {
    frames,
    moments,
    summary: {
      arm,
      ...result,
      prefixes,
      steps,
      transfers,
      directives,
      tactics,
      accepted: moments.reduce((n, m) => n + m.orders.length, 0),
      decisions: digestState(decisions),
      physicalOrders: digestState(moments.map((m) => m.orders)),
      digest: w.getStateDigest(),
    },
  };
}
type Replay = ReturnType<typeof run>;
function compare(a: Replay, b: Replay) {
  const src = a.summary,
    dst = b.summary,
    arm = dst.arm;
  if (arm === 'clock') {
    assert.equal(src.decisions, dst.decisions);
    assert.equal(src.physicalOrders, dst.physicalOrders);
    assert.equal(src.digest, dst.digest);
  }
  const prefix =
    arm === 'noLate' || lateArms.some((x) => x === arm)
      ? 3619
      : ['balanced', 'armyOnly', 'fieldOnly'].includes(arm)
        ? 0
        : 1819;
  if (prefix) {
    assert(src.prefixes[prefix]);
    assert.equal(src.prefixes[prefix], dst.prefixes[prefix]);
  }
  const mismatch = (onlyOrders: boolean) => {
    const i = a.moments.findIndex((m, i) => {
      const t = b.moments[i];
      if (!t) return false;
      assert(t.tick === m.tick);
      return onlyOrders
        ? JSON.stringify(m.orders) !== JSON.stringify(t.orders)
        : JSON.stringify(m) !== JSON.stringify(t);
    });
    if (i < 0) return null;
    assert(a.moments[i].tick > prefix);
    return { submitted: a.moments[i], comparison: b.moments[i] };
  };
  const changed = mismatch(false),
    issued = mismatch(true);
  const frame = (test: (a: Replay['frames'][0], b: Replay['frames'][0]) => boolean) => {
    const i = a.frames.findIndex((p, i) => b.frames[i] && test(p, b.frames[i]));
    if (i < 0) return null;
    const tick = a.frames[i].tick;
    assert(tick > prefix && tick === b.frames[i].tick);
    return tick;
  };
  const motion = frame((x, y) =>
    x.positions.some(([u, v], j) => Math.hypot(u - y.positions[j][0], v - y.positions[j][1]) > 0.001),
  );
  const control = frame((x, y) => x.points.some((v, j) => v !== y.points[j]));
  const casualties = frame((x, y) => x.losses.some((v, j) => v !== y.losses[j]));
  if (arm === 'clock') assert(!changed && !motion && !control && !casualties);
  return { prefix, firstReview: changed?.submitted.tick ?? null, issued, motion, control, casualties };
}
const decomposition = process.argv.includes('--split-late');
function play(i: number) {
  const [id, seed, side] = fixtures[i];
  const a = run(id, seed, side, 'submitted');
  const records: unknown[] = [a.summary];
  console.log(i, a.summary.arm, a.summary.ticks, a.summary.control);
  for (const arm of decomposition ? lateArms : arms.slice(1)) {
    const b = run(id, seed, side, arm),
      comparison = compare(a, b);
    console.log(
      i,
      arm,
      b.summary.ticks,
      b.summary.control,
      comparison.firstReview,
      comparison.issued?.submitted.tick,
      comparison.motion,
    );
    records.push({ ...b.summary, comparison });
  }
  return JSON.stringify(records) + '\n';
}
assert.equal(reported.length, 6);
for (let i = 0; i < fixtures.length; i++) {
  if (decomposition && i !== 0) continue;
  if (process.argv.includes('--field') && Number(process.argv[process.argv.indexOf('--field') + 1]) !== i)
    continue;
  const path = join(root, decomposition ? 'ridge-late.json' : 'maneuver-' + (i + 1) + '.json');
  const bytes = play(i);
  if (process.argv.includes('--write')) writeFileSync(path, bytes);
  else assert.equal(readFileSync(path, 'utf8'), bytes);
}
