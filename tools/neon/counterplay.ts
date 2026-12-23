/** Reproduce Neon's Build II counterplay calls and continue every interrupted
 * battle to its actual outcome. A one-decision test inside a council is
 * an offline intervention. It does not give a human the commander's menu. */
import assert from 'node:assert/strict';
import { profileGame, type ArmyId, type ProfileRules } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints, digestState } from '@battlelab/simulation-core';
import { policyFor } from '../../packages/simulation-core/src/v3/chain/controller.js';
import type { Council, Proposal } from '../../packages/simulation-core/src/v3/chain/review.js';
import type { CommandMode } from '../../packages/simulation-core/src/v3/chain/types.js';
import cases from '../../benchmarks/v3/neon/lab-calls.json';

function confirm(p: Proposal, i: number) {
  return {
    index: i,
    id: p.id,
    goal: p.goal,
    scriptedScore: p.score,
    ...('focus' in p ? { focus: p.focus, transferCount: p.transfers.length } : {}),
  };
}
function run(r: (typeof cases)[number]) {
  const {
    id,
    seed,
    objectiveId,
    decision: { tick, side, slot },
  } = r;
  const army = side as ArmyId;
  const generals = r.generals as [CommandMode, CommandMode];
  const policy = generals.map(policyFor);
  const setup = profileGame(objectiveId, seed)!;
  setup.mission!.commandRules = r.commandRules as ProfileRules;
  setup.mission!.generals = generals;
  const create = (change: boolean) => {
    let seen = 0,
      observed = '',
      memory = '';
    const policySet: Council = {
      fingerprint: 'routed:' + policy[0].fingerprint + '|' + policy[1].fingerprint,
      pick(...args) {
        const [board, s, duty, units, menu, prior] = args;
        const choice = policy[board.v.side].pick(...args);
        if (board.v.side !== side || board.v.tick !== tick || s !== slot) return choice;
        assert.equal(board.v.vision, 'fair-reports');
        assert.equal(seen++, 0);
        assert.deepEqual(confirm(menu[choice.index], choice.index), r.baselineOption);
        const i = r.alternateOption.index;
        assert.notEqual(i, choice.index);
        assert.deepEqual(confirm(menu[i], i), r.alternateOption);
        observed = digestState([board.v, duty, units, menu, prior ?? null]);
        memory = digestState(choice.memory ?? null);
        return change ? { ...choice, index: i } : choice;
      },
    };
    const w = new BattleSimulation(structuredClone(setup), false, undefined, undefined, policySet);
    const roll = (limit: number) => {
      while (w.winnerArmyId < 0 && w.tick < limit) w.step();
    };
    const summary = () => {
      const m = w.mission!.current;
      const score = m.score;
      const points = controlPoints(score.controlTicks!);
      return {
        tick: w.tick,
        winner: w.winnerArmyId,
        reason: score.reason,
        points,
        remaining: score.present.slice(),
        alive: [0, 1].map((side) =>
          w.formations.reduce((n, f) => n + (f.armyId === side ? f.aliveCount : 0), 0),
        ),
        margin: points[side] - points[1 - side],
        controlMargin: score.controlTicks![side] - score.controlTicks![1 - side],
        digest: w.getStateDigest(),
      };
    };
    const current = () => ({ seen, observed, memory });
    return { w, roll, current, summary };
  };
  const a = create(false),
    b = create(true);
  a.roll(tick - 1);
  const snapshot = a.w.captureSnapshot();
  assert.equal(a.w.getStateDigest(), r.preDecisionDigest, id);
  b.w.restoreSnapshot(structuredClone(snapshot));
  assert.equal(b.w.getStateDigest(), r.preDecisionDigest, id);
  const first: Record<string, unknown> = {};
  for (let time = tick; time <= 2400; time++) {
    a.w.step();
    b.w.step();
    assert(a.w.winnerArmyId < 0 && b.w.winnerArmyId < 0);
    const left = a.w.mission!.current,
      right = b.w.mission!.current;
    if (time === tick) {
      assert.equal(a.current().seen, 1);
      assert.deepEqual(a.current(), b.current());
      assert.deepEqual(left.generalDecision!.sides[1 - army], right.generalDecision!.sides[1 - army]);
    }
    if (!first.orders && time % 100 === 20) {
      const receipts = (s: typeof left) =>
        s
          .generalDecision!.sides[army].recipients.filter((r) => r.accepted)
          .map((r) => {
            const g = s.groups[r.groupIndex];
            return [
              r.groupIndex,
              g.post,
              g.field?.order.task,
              g.field?.order.method,
              g.field?.order.partner,
              g.field?.order.x,
              g.field?.order.z,
            ];
          });
      const la = receipts(left),
        lb = receipts(right);
      if (JSON.stringify(la) !== JSON.stringify(lb)) first.orders = [time, la, lb];
    }
    if (!first.motion)
      for (const f of a.w.formations) {
        const other = b.w.formations[f.index];
        if (Math.hypot(f.centroidX - other.centroidX, f.centroidZ - other.centroidZ) > 0.01) {
          first.motion = [time, f.id];
          break;
        }
      }
    if (!first.score && left.score.controlTicks!.some((x, i) => x !== right.score.controlTicks![i]))
      first.score = time;
  }
  const midpoint = [a.summary(), b.summary()];
  for (const [index, target] of [r.baselineOutcome, r.alternateOutcome].entries()) {
    const actual = midpoint[index];
    assert.equal(actual.digest, target.finalDigest, id);
    assert.equal(actual.controlMargin, target.controlMargin, id);
    assert.equal(actual.alive[side], target.aliveOwn, id);
    assert.equal(actual.alive[1 - side], target.aliveOther, id);
  }
  assert.equal(midpoint[1].controlMargin - midpoint[0].controlMargin, r.deltaControlMargin);
  const results = [a, b].map((branch) => {
    branch.roll(setup.mission!.seconds * 20);
    const final = branch.summary();
    assert(final.winner >= 0 && final.reason);
    assert.equal(
      final.winner,
      final.points[0] === final.points[1] ? 2 : Number(final.points[1] > final.points[0]),
    );
    return final;
  });
  return {
    id,
    objectiveId,
    seed,
    side,
    decision: tick,
    slot,
    baseline: r.baselineOption.id,
    alternate: r.alternateOption.id,
    prefix: r.preDecisionDigest,
    ...a.current(),
    first,
    midpoint,
    results,
    midpointDelta: r.deltaControlMargin,
    endDelta: results[1].controlMargin - results[0].controlMargin,
    flipped: results[1].winner !== results[0].winner,
  };
}
const [offset = '0', stride = '1'] = process.argv.slice(2);
assert(
  Number.isInteger(+stride) && +stride > 0 && Number.isInteger(+offset) && +offset >= 0 && +offset < +stride,
);
for (let i = +offset; i < cases.length; i += +stride) console.log(JSON.stringify(run(cases[i])));
