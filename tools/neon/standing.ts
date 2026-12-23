/** Send one order in advance. Compare the live queue, two checkpoint
 * boundaries, portable replay, and the equivalent dated intervention.
 * Supply guard-signal.ts output as the first parameter. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import {
  profileGame,
  parseScenarioJson,
  serializeScenario,
  setConvoyOpening,
  AFTER_COVER,
  type CrossingOrder,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { detail } from './convoy.js';

const [path, which = '0'] = process.argv.slice(2);
const cases = [
  [80000001, 'cross-east'],
  [68702000, 'cross-west'],
  [68702000, 'cross-east'],
  [80000001, 'cross-west'],
  [68702100, 'cross-east'],
  [68702105, 'cross-west'],
] as const;
const [seed, route] = cases[+which];
const reference = readFileSync(path, 'utf8')
  .trim()
  .split('\n')
  .map((row) => JSON.parse(row))
  .find((row) => row.seed === seed);
assert(reference?.triggered);
const observed = reference.triggered.find((r: { order: CrossingOrder }) => r.order === route);
assert(observed.accepted && observed.at === reference.at);

function setup(challenge: string) {
  const s = profileGame('v4_convoy_live_1500', seed)!;
  setConvoyOpening(s, challenge);
  return new BattleSimulation(portable(s), false);
}
function portable(s: ScenarioV1) {
  return parseScenarioJson(serializeScenario(s)).value!;
}
function restored(w: BattleSimulation) {
  const snap = w.captureSnapshot(),
    key = digestState(snap);
  const back = new BattleSimulation(portable(w.scenario), false);
  back.resumeMission(structuredClone(snap));
  assert.equal(digestState(back.captureSnapshot()), key);
  return back;
}
let w = setup('guard-hq');
const guard = w.formations.find((f) => f.id === w.convoy!.config.rearGuardGroupIds[0])!.index;
while (w.tick < 40) w.step();
assert(w.mission!.queue(w, guard, AFTER_COVER[route]));
const whole = setup(route.replace('cross-', 'signal-'));
assert.deepEqual(whole.scenario, w.scenario);
while (w.winnerArmyId < 0 && w.convoy!.current.phase !== 'WITHDRAW_EVAC') {
  w.step();
  assert.equal(w.mission!.current.groups[guard].lock, null);
}
assert.equal(w.tick, observed.at);
const signal = w.getStateDigest();
w = restored(w);
const override = restored(w);
assert(override.mission!.queue(override, guard, 'hold'));
override.step();
assert.equal(override.mission!.current.groups[guard].lock, 'hold');
w.step();
const issued = w.mission!.current.groups[guard];
assert.equal(issued.lock, route);
assert.equal(issued.since, w.tick);
const delivered = w.getStateDigest();
w = restored(w);
while (w.winnerArmyId < 0) w.step();
while (whole.winnerArmyId < 0) {
  whole.step();
  if (whole.tick === observed.at) assert.equal(whole.getStateDigest(), signal);
  if (whole.tick === observed.at + 1) assert.equal(whole.getStateDigest(), delivered);
}
const end = detail(w);
assert.deepEqual(detail(whole), end);
const { hash, ...physical } = end;
const { hash: direct, accepted, at, order, ...baseline } = observed;
assert.deepEqual(physical, baseline);
console.log(
  JSON.stringify({
    seed,
    order: AFTER_COVER[route],
    armed: 41,
    signalTick: at,
    signal,
    fired: issued.since,
    delivered,
    override: 'hold',
    portable: whole.getStateDigest(),
    direct,
    end,
  }),
);
