/** Play the three decision links through ordinary player input only. */
import assert from 'node:assert/strict';
import { fieldGames, fieldScenario, type FieldGameId } from '../../apps/web/src/livemap/fieldGames.js';
import { MatchContinuityAdapter } from '../../apps/web/src/continuity/MatchContinuityAdapter.js';
import { parseScenarioJson, serializeScenario, fieldRequest } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints, digestState } from '@battlelab/simulation-core';

function summary(w: BattleSimulation) {
  const s = w.mission!.current.score;
  const score = s.controlTicks!;
  return {
    tick: w.tick,
    winner: w.winnerArmyId,
    reason: s.reason,
    points: controlPoints(score),
    controlMargin: score[0] - score[1],
    remaining: s.present.slice(),
    digest: w.getStateDigest(),
  };
}
function play(key: FieldGameId) {
  const spec = fieldGames[key],
    game = fieldScenario(key);
  const portable = (s = game) => new BattleSimulation(parseScenarioJson(serializeScenario(s)).value!, false);
  const a = portable();
  const i = a.formations.findIndex((f) => f.id === spec.group);
  assert(i >= 0);
  while (a.tick < spec.review - 1) a.step();
  const prefix = a.captureSnapshot();
  const b = portable();
  b.resumeMission(structuredClone(prefix));
  assert.equal(a.getStateDigest(), b.getStateDigest());
  const current = (w: BattleSimulation) => w.mission!.current;
  const member = current(a).generalDecision!.sides[0].chain!.commanders.find((c) => c.members.includes(i))!;
  const slot = member.slot;
  const adapter = new MatchContinuityAdapter();
  adapter.setUiState({ controlledSide: 0 });
  const sent = adapter.issueOrder(b, spec.group, spec.request);
  assert(sent.ok && sent.value?.tick === spec.review);
  const sentGame = { ...game, mission: structuredClone(b.mission!.spec) };
  assert.deepEqual(sentGame.mission.orders, [{ tick: spec.review, group: spec.group, order: spec.request }]);
  const state = (w: BattleSimulation) => {
    const s = current(w),
      h = s.generalDecision!.sides[0],
      c = h.chain!,
      cc = c.commanders[slot];
    return {
      tactic: cc.tactic,
      goal: cc.goal,
      directive: c.directive,
      focus: c.focus,
      units: cc.members.map((n) => {
        const f = w.formations[n],
          g = s.groups[n],
          o = g.field!.order;
        return {
          id: f.id,
          method: o.method,
          target: [o.x, o.z],
          task: o.task,
          partner: o.partner,
          accepted: h.recipients.some((r) => r.groupIndex === n && r.accepted),
        };
      }),
    };
  };
  const first: {
    motion?: [number, string];
    score?: number;
    sites?: [number, number[], number[]];
    losses?: number;
  } = {};
  const before = summary(a);
  a.step();
  b.step();
  const receipt = current(b).fieldOrders?.[0];
  assert(
    receipt &&
      receipt.status === 'accepted' &&
      receipt.unit === i &&
      receipt.slot === slot &&
      receipt.tick === spec.review,
  );
  assert.equal(current(b).groups[i].lock, null);
  const choice = [state(a), state(b)];
  assert.equal(choice[0].tactic, receipt.normal);
  assert.equal(choice[1].tactic, fieldRequest[spec.request].tactic);
  assert.notEqual(choice[0].tactic, choice[1].tactic);
  const chains = [a, b].map((w) => current(w).generalDecision!.sides[0].chain!);
  assert.deepEqual(chains[0].memory, chains[1].memory);
  assert.deepEqual(
    chains[0].commanders.map((c) => c.memory),
    chains[1].commanders.map((c) => c.memory),
  );
  assert.deepEqual(current(a).generalDecision!.sides[1], current(b).generalDecision!.sides[1]);
  const restored = portable(sentGame);
  restored.resumeMission(structuredClone(b.captureSnapshot()));
  assert.equal(restored.getStateDigest(), b.getStateDigest());
  const inspect = () => {
    if (!first.motion)
      for (const f of a.formations) {
        const other = b.formations[f.index];
        if (Math.hypot(f.centroidX - other.centroidX, f.centroidZ - other.centroidZ) > 0.01) {
          first.motion = [a.tick, f.id];
          break;
        }
      }
    const scores = [current(a).score, current(b).score];
    if (!first.score && scores[0].controlTicks!.some((v, k) => v !== scores[1].controlTicks![k]))
      first.score = a.tick;
    const sites = scores.map((s) => s.zones.map((z) => z.leader));
    if (!first.sites && sites[0].some((v, k) => v !== sites[1][k]))
      first.sites = [a.tick, sites[0], sites[1]];
    if (!first.losses && scores[0].present.some((v, k) => v !== scores[1].present[k])) first.losses = a.tick;
  };
  while (a.tick < 2400) {
    inspect();
    a.step();
    b.step();
  }
  const midpoint = [summary(a), summary(b)];
  const replay = portable(sentGame);
  for (const w of [a, b, replay]) {
    while (w.tick < game.mission!.seconds * 20 && w.winnerArmyId < 0) w.step();
    assert(w.winnerArmyId >= 0);
  }
  const results = [summary(a), summary(b)];
  assert.deepEqual(summary(b), summary(replay));
  assert.deepEqual(current(b).fieldOrders, [receipt]);
  return {
    key,
    seed: spec.seed,
    slot,
    before,
    group: spec.group,
    review: spec.review,
    prefix: digestState(prefix),
    choice,
    receipt,
    first,
    midpoint,
    results,
    replay: summary(replay).digest,
  };
}
// The second-request exercise is replayed separately in second-request.ts.
for (const key of ['edge', 'link', 'wing'] as const)
  if (process.argv.length === 2 || process.argv.slice(2).includes(key))
    console.log(JSON.stringify(play(key)));
