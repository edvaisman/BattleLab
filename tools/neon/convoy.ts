/** Real branches. One shared save at the order boundary, including fatigue,
 * casualties, prior sightings, commander memory, motion and guard progress.
 * Also play each published demonstration uninterrupted from portable JSON. */
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import {
  profileGame,
  parseScenarioJson,
  serializeScenario,
  setConvoyOpening,
} from '@battlelab/scenario-schema';

function tick(w: BattleSimulation, until = w.mission!.spec.seconds * 20) {
  while (w.tick < until && w.winnerArmyId < 0) w.step();
}
export function detail(w: BattleSimulation) {
  const c = w.convoy!.current;
  const g = c.groups[w.scenario.formations.findIndex((f) => f.id === 'side0_rearguard')];
  assert.equal(c.phase, 'COMPLETE');
  assert.equal(w.mission!.current.score.winner, w.winnerArmyId);
  assert.equal(w.winnerArmyId, c.outcome === 'ESCORT_VICTORY' ? 0 : 1);
  return {
    winner: w.winnerArmyId,
    reason: w.mission!.current.score.reason,
    tick: w.tick,
    crossed: c.clearedGroupIds.length,
    phase: c.signals
      .filter((e) => ['WAGON_CLEARED', 'PHASE_CHANGE', 'REAR_GUARD_HOLD', 'OUTCOME'].includes(e.kind))
      .map((e) => [e.tick, e.kind, e.groupId ?? null]),
    held: c.rearGuardHoldTicks,
    exit: c.evacuatedGroupIds.length,
    guard: [g.beyondExit, g.aliveCount],
    loss: c.totalCasualties,
    receipts: c.ordersReceived,
    hash: w.getStateDigest(),
  };
}

export function compare(grand: boolean, seed: number, replay: boolean) {
  const game = (choice: string) => {
    const setup = profileGame(grand ? 'v4_convoy_live_1500' : 'v4_convoy_live_150', seed)!;
    if (choice !== 'auto') setConvoyOpening(setup, choice);
    return parseScenarioJson(serializeScenario(setup)).value!;
  };
  const arms = grand ? ['guard-hq', 'guard-east', 'guard-west'] : ['auto', 'bridge', 'east'];
  const w = new BattleSimulation(game(arms[0]), false);
  const fork = grand ? 3619 : 40;
  tick(w, fork);
  if (w.winnerArmyId !== -1) return { grand, seed, earlyEnd: detail(w) };
  const save = w.captureSnapshot(),
    prefix = digestState(save);
  const results = arms.map((choice) => {
    const next = game(choice);
    const b = new BattleSimulation(next, false);
    b.resumeMission(structuredClone(save));
    assert.equal(digestState(b.captureSnapshot()), prefix);
    tick(b, fork + 1);
    const member = grand ? 'side0_rearguard' : 'side0_wagon_3';
    const index = next.formations.findIndex((f) => f.id === member);
    const lock = b.mission!.current.groups[index].lock;
    const expected = next.mission!.orders.find((o) => o.tick === fork + 1 && o.group === member)?.order;
    const accepted = expected ? lock === expected : lock === null;
    tick(b);
    const finish = detail(b);
    if (replay) {
      const continuous = new BattleSimulation(game(choice), false);
      tick(continuous, fork);
      assert.equal(digestState(continuous.captureSnapshot()), prefix);
      tick(continuous);
      assert.deepEqual(detail(continuous), finish);
      assert.ok(accepted);
    }
    return { choice, accepted, ...finish };
  });
  return { grand, seed, fork, prefix, replay, results };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [mode = 'quick', start = '0', stop = '0'] = process.argv.slice(2);
  assert.ok(['quick', 'grand'].includes(mode));
  const grand = mode === 'grand';
  for (let n = Number(start); n <= Number(stop); n++) {
    const seed = n === 0 ? (grand ? 80000001 : 80000000) : (grand ? 68702000 : 68701000) + n - 1;
    console.log(JSON.stringify(compare(grand, seed, n === 0)));
  }
}
