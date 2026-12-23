/** Separate the two decisions in Neon's west diversion. Each arm starts from the
 * same review and uses the exact order path available in the Command panel. */
import assert from 'node:assert/strict';
import { FIELD_RULES, profileGame, type ArmyId, type Directive } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints } from '@battlelab/simulation-core';
import { fairGeneralView } from '../../packages/simulation-core/src/v3/generalView.js';
import { MatchContinuityAdapter } from '../../apps/web/src/continuity/MatchContinuityAdapter.js';

const arms = ['delegate', 'west', 'spears', 'both', 'center', 'stack'] as const;
function trial(seed: number, seat: ArmyId, opponent: 'daring-v1' | 'disciplined-v1') {
  const other = (1 - seat) as ArmyId;
  const setup = profileGame('v4_supply_lines', seed)!;
  const spec = setup.mission!;
  assert.equal(spec.commandRules, FIELD_RULES);
  assert(!spec.orders.length);
  spec.generals = seat === 0 ? ['balanced-v1', opponent] : [opponent, 'balanced-v1'];
  const start = () => new BattleSimulation(structuredClone(setup), false);
  const base = start();
  while (base.tick < 520) base.step();
  const root = base.getStateDigest(),
    saved = base.captureSnapshot();
  for (const arm of arms) {
    const w = start();
    w.resumeMission(structuredClone(saved));
    assert.equal(w.getStateDigest(), root);
    const input = new MatchContinuityAdapter();
    input.setUiState({ controlledSide: seat });
    const group = (i: number) => w.formations.find((f) => f.id === 'side' + seat + '_' + i)!;
    const cavalry = group(8),
      spears = group(2);
    assert.equal(cavalry.initialCount, 100);
    assert.equal(spears.initialCount, 200);
    function send(id: string, order: Directive) {
      const r = input.issueOrder(w, id, order);
      assert(r.ok && r.value?.tick === 521, r.error);
    }
    if (arm === 'both' || arm === 'west') send(cavalry.id, 'supply-west');
    if (arm === 'stack' || arm === 'center') send(cavalry.id, 'supply-center');
    if (arm === 'both' || arm === 'stack' || arm === 'spears') send(spears.id, 'supply-center');
    const sent = structuredClone(w.mission!.spec.orders);
    const held = [0, 0, 0, 0, 0],
      enemyHeld = held.slice();
    const entered = [-1, -1],
      firstLoss = [-1, -1],
      checks: unknown[] = [],
      replies: unknown[] = [];
    const troops = [cavalry, spears];
    const state = () => w.mission!.current;
    const pose = () =>
      troops.map((f) => [Number(f.centroidX.toFixed(3)), Number(f.centroidZ.toFixed(3)), f.aliveCount]);
    const close = () => {
      const score = state().score;
      const ticks = score.controlTicks!;
      return {
        tick: w.tick,
        points: controlPoints(ticks),
        margin: ticks[seat] - ticks[other],
        present: score.present.slice(),
        alive: troops.map((f) => f.aliveCount),
        connected: score.supply!.connectedTicks.slice(),
        held: held.slice(),
        enemyHeld: enemyHeld.slice(),
      };
    };
    while (w.winnerArmyId < 0 && w.tick < spec.seconds * 20) {
      w.step();
      const s = state();
      if (w.tick === 521)
        for (const order of sent) {
          const f = w.formations.find((f) => f.id === order.group)!;
          const g = s.groups[f.index];
          assert.equal(f.armyId, seat);
          assert.equal(g.since, 521);
          assert.equal(g.lock, 'join');
          assert.equal(g.post, order.order === 'supply-west' ? 0 : 1);
        }
      for (const [i, z] of s.score.zones.entries()) {
        held[i] += Number(z.leader === seat);
        enemyHeld[i] += Number(z.leader === other);
      }
      for (const [i, f] of troops.entries()) {
        if (f.aliveCount < f.initialCount && firstLoss[i] < 0) firstLoss[i] = w.tick;
        if (s.groups[f.index].field!.inside > 0 && entered[i] < 0) entered[i] = w.tick;
      }
      if (w.tick % 100 === 20) {
        const enemy = s.generalDecision!.sides[other],
          plan = enemy.chain!;
        assert(enemy.vision === 'fair-reports' && !enemy.neuralFallback);
        const seen = fairGeneralView(w, other)
          .groups.filter((g) => g.relation === 'other')
          .map((g) => g.id);
        const recipients = enemy.recipients.filter((r) => r.accepted).map((r) => [r.groupId, r.post, r.task]);
        replies.push([w.tick, seen, plan.directive, plan.focus, recipients, pose()]);
      }
      if ([525, 620, 920, 1200, 1800, 2400].includes(w.tick)) checks.push({ ...close(), pose: pose() });
    }
    assert(w.winnerArmyId >= 0 && state().score.reason);
    console.log(
      JSON.stringify({
        seed,
        seat,
        opponent,
        arm,
        root,
        sent,
        entered,
        firstLoss,
        checks,
        replies,
        ...close(),
        winner: w.winnerArmyId,
        reason: state().score.reason,
        digest: w.getStateDigest(),
      }),
    );
  }
}
const [start = '0', end = '14'] = process.argv.slice(2);
assert(Number.isInteger(+start) && Number.isInteger(+end) && +start >= 0 && +end <= 14 && +start < +end);
for (let i = +start; i < +end; i++) {
  if (i < 2) trial(i === 0 ? 101000002 : 101850001, 0, 'daring-v1');
  else trial(68930000 + Math.floor((i - 2) / 2), (i % 2) as ArmyId, i < 8 ? 'daring-v1' : 'disciplined-v1');
}
