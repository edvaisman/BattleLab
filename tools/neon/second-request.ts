/** Compare the original decline, a new request and the exact portable
 * replay. No test controller, no predictive information, no forced order. */
import { strict as assert } from 'node:assert';
import { parseScenarioJson, serializeScenario } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints, digestState } from '@battlelab/simulation-core';
import { MatchContinuityAdapter } from '../../apps/web/src/continuity/MatchContinuityAdapter.js';
import { describeReply } from '../../apps/web/src/command/fieldReply.js';
import { fieldScenario, fieldGames } from '../../apps/web/src/livemap/fieldGames.js';
import { fieldStep } from '../../apps/web/src/livemap/fieldStep.js';

const spec = fieldGames.wait;
const fresh = (world?: BattleSimulation) => {
  const game = fieldScenario('wait');
  if (world) game.mission!.orders = structuredClone(world.mission!.spec.orders);
  return new BattleSimulation(parseScenarioJson(serializeScenario(game)).value!, false);
};
function until(world: BattleSimulation, tick: number) {
  while (world.tick < tick && world.winnerArmyId < 0) world.step();
}
const adapter = new MatchContinuityAdapter();
adapter.setUiState({ controlledSide: 0 });
function ask(world: BattleSimulation) {
  const frame = fieldStep(world, 'wait');
  assert(frame.canAsk);
  const rec = adapter.issueOrder(world, spec.group, spec.request);
  assert(rec.ok && rec.value?.tick === world.tick + 1);
  assert(!fieldStep(world, 'wait').canAsk);
}
function branch(w: BattleSimulation) {
  const b = fresh(w);
  b.resumeMission(structuredClone(w.captureSnapshot()));
  assert.equal(w.getStateDigest(), b.getStateDigest());
  return b;
}
function summary(w: BattleSimulation) {
  const state = w.mission!.current;
  const guard = fieldStep(w, 'wait').unit;
  return {
    tick: w.tick,
    winner: w.winnerArmyId,
    reason: state.score.reason,
    points: controlPoints(state.score.controlTicks!),
    spears: guard.aliveCount,
    remaining: state.score.present.slice(),
    digest: w.getStateDigest(),
  };
}
const a = fresh();
const step = (w: BattleSimulation) => fieldStep(w, 'wait');
assert.equal(step(a).stop, spec.review - 1);
until(a, spec.review - 1);
const prefix = digestState(a.captureSnapshot());
ask(a);
assert.equal(step(a).stop, spec.review);
a.step();
const r = step(a).first!;
assert(r.status === 'refused' && step(a).again && !step(a).stop);
const refused = describeReply(a, 0, r);
assert.match(refused, /Declined.*1:01/);
assert.equal(describeReply(a, 1, r), '');
const b = branch(a);
ask(b);
assert.deepEqual(
  b.mission!.spec.orders.map((o) => o.tick),
  [1120, 1121],
);
const c = fresh(b);
until(c, 1120);
assert.equal(c.getStateDigest(), b.getStateDigest());
const sameField = (w: BattleSimulation) => {
  const snap = w.captureSnapshot();
  snap.mission!.delivered = 0;
  return digestState([w.formations, snap]);
};
const next = step(a).next;
until(a, next - 1);
until(b, next - 1);
until(c, next - 1);
assert.equal(sameField(a), sameField(b));
assert.equal(c.getStateDigest(), b.getStateDigest());
const reloaded = branch(b);
a.step();
b.step();
c.step();
reloaded.step();
assert.equal(c.getStateDigest(), b.getStateDigest());
assert.equal(reloaded.getStateDigest(), b.getStateDigest());
assert.equal(step(a).canAsk, false);
assert.equal(a.mission!.spec.orders.length, 1);
assert.equal(a.mission!.current.fieldOrders!.length, 1);
assert.equal(describeReply(a, 0, r).includes('1:01'), false);
const rec = step(b).second!;
assert.equal(rec.status, 'accepted');
const accepted = describeReply(b, 0, rec);
assert.match(accepted, /Archers.*cover/);
const records = (w: BattleSimulation) => {
  const s = w.mission!.current,
    h = s.generalDecision!.sides[0],
    g = s.groups[4],
    o = g.field!.order;
  return {
    hq: h.chain!.directive,
    focus: h.chain!.focus,
    choice: h.chain!.commanders[1].tactic,
    accepted: h.recipients.some((v) => v.groupIndex === 4 && v.accepted),
    id: w.formations[4].id,
    x: o.x,
    z: o.z,
    method: o.method,
    assignedAt: g.assignedAt,
  };
};
const orders = [records(a), records(b)];
assert(!orders[0].accepted && orders[1].accepted);
assert.equal(orders[0].hq, orders[1].hq);
assert.equal(orders[0].focus, orders[1].focus);
assert.deepEqual(a.mission!.current.generalDecision!.sides[1], b.mission!.current.generalDecision!.sides[1]);
let moved = 0,
  losses = 0,
  score = 0;
while (a.winnerArmyId < 0 && b.winnerArmyId < 0 && a.tick < 3600) {
  a.step();
  b.step();
  const u = a.formations[4],
    v = b.formations[4];
  const ax = a.mission!.current.score,
    bx = b.mission!.current.score;
  if (!moved && Math.hypot(u.centroidX - v.centroidX, u.centroidZ - v.centroidZ) > 0.01) moved = a.tick;
  if (!losses && ax.present.some((n, i) => bx.present[i] !== n)) losses = a.tick;
  if (!score && ax.controlTicks!.some((n, i) => bx.controlTicks![i] !== n)) score = a.tick;
}
assert(moved && losses && score);
until(a, 3600);
until(b, 3600);
until(c, 3600);
assert(a.winnerArmyId === 1 && b.winnerArmyId === 0);
assert.deepEqual(summary(b), summary(c));
console.log(
  JSON.stringify({
    seed: spec.seed,
    prefix,
    refused,
    accepted,
    orders,
    moved,
    losses,
    score,
    first: summary(a),
    second: summary(b),
    replay: c.getStateDigest(),
    tape: b.mission!.spec.orders,
  }),
);
