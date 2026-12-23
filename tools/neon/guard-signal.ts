/** Same rear guard, same legal alternative, different trigger. Retain
 * interception before eligibility and refused orders in the denominator.
 * Neither elapsed-time nor conditional orders bypass the player queue. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  profileGame,
  parseScenarioJson,
  serializeScenario,
  setConvoyOpening,
  type Directive,
} from '@battlelab/scenario-schema';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { detail } from './convoy.js';

const [record = 'benchmarks/v3/neon/grand-controls.jsonl', step = '0', stop = '4'] = process.argv.slice(2);
const references = readFileSync(record, 'utf8')
  .trim()
  .split('\n')
  .map((s) => JSON.parse(s));
const seeds = [
  80000001, 68702000, 68702001, 68702002, 68702003, 68702100, 68702101, 68702102, 68702103, 68702104,
  68702105,
];
const ready = (sim: BattleSimulation) => sim.convoy!.current.phase === 'WITHDRAW_EVAC';
function run(seed: number) {
  const fresh = () => {
    const scenario = profileGame('v4_convoy_live_1500', seed)!;
    setConvoyOpening(scenario, 'guard-hq');
    return new BattleSimulation(parseScenarioJson(serializeScenario(scenario)).value!, false);
  };
  const reference = references.find((r) => r.seed === seed);
  const w = fresh();
  const target = w.formations.find((f) => f.id === w.convoy!.config.rearGuardGroupIds[0])!.index;
  while (w.winnerArmyId < 0 && !ready(w) && w.tick < 3619) w.step();
  if (w.winnerArmyId >= 0) {
    const earlyEnd = detail(w);
    if (reference) assert.deepEqual(earlyEnd, reference.earlyEnd);
    return { seed, earlyEnd };
  }
  const save = w.captureSnapshot(),
    prefix = digestState(save);
  const restore = () => {
    const sim = fresh();
    sim.resumeMission(structuredClone(save));
    assert.equal(digestState(sim.captureSnapshot()), prefix);
    return sim;
  };
  const finish = (sim: BattleSimulation) => {
    while (sim.winnerArmyId < 0) sim.step();
    return detail(sim);
  };
  const send = (sim: BattleSimulation, order: Directive) => {
    if (sim.winnerArmyId >= 0) return { order, at: null, accepted: false, ...detail(sim) };
    const at = sim.tick;
    const queued = sim.convoy!.issuePlayerOrder(sim, target, order);
    sim.step();
    const accepted = queued && sim.mission!.current.groups[target].lock === order;
    return { order, at, accepted, ...finish(sim) };
  };
  const arms = ['cross-east', 'cross-west'] as const;
  const existing = reference?.results && w.tick === 3619;
  if (existing) assert.equal(prefix, reference.prefix);
  const fixed = arms.map((order, j) => {
    if (existing) {
      const { choice, ...r } = reference.results[j + 1];
      assert.equal(choice, order === 'cross-east' ? 'guard-east' : 'guard-west');
      return { order, at: 3619, ...r };
    }
    const b = restore();
    while (b.tick < 3619 && b.winnerArmyId < 0) b.step();
    return send(b, order);
  });
  while (w.winnerArmyId < 0 && !ready(w)) w.step();
  const at = ready(w) ? w.tick : null;
  if (at === null) return { seed, prefix, fixed, noSignal: detail(w) };
  const last = w.captureSnapshot(),
    signalPrefix = digestState(last);
  const triggered = arms.map((order, j) => {
    const b = fresh();
    b.resumeMission(structuredClone(last));
    assert.equal(digestState(b.captureSnapshot()), signalPrefix);
    const r = send(b, order);
    if (at === 3619) assert.deepEqual(r, fixed[j]);
    return r;
  });
  const hq = existing ? reference.results[0] : finish(restore());
  return { seed, prefix, at, signalPrefix, hq, fixed, triggered };
}
assert(
  Number.isInteger(+step) && Number.isInteger(+stop) && +step >= 0 && +stop < seeds.length && +step <= +stop,
);
for (let i = +step; i <= +stop; i++) console.log(JSON.stringify(run(seeds[i])));
