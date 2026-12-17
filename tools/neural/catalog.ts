/** Check V3 menu compatibility independently of the strength comparison.
 * Both sides use the deployed policy. Include reviews without an alternative. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { parseScenarioJson, serializeScenario, validateScenario } from '@battlelab/scenario-schema';
import { catalog, loadGame } from '../../apps/web/src/battleSetup.js';
import { missionLink, readLaunch } from '../../apps/web/src/missionLinks.js';
import {
  GENERAL_INITIAL_REVIEW,
  GENERAL_REVIEW_INTERVAL,
} from '../../packages/simulation-core/src/v3/armyGeneral.js';

function advance(w: BattleSimulation, review: number) {
  while (w.tick <= review && w.winnerArmyId < 0) w.step();
  assert.equal(w.tick, review + 1);
  const sides = w.mission!.current.generalDecision!.sides;
  for (const d of sides) {
    assert.equal(d.mode, 'neural-v1');
    assert.equal(d.neuralFallback, false);
    assert.equal(d.lastReviewTick, review);
    assert.equal(d.vision, 'fair-reports');
  }
  return sides;
}

const rows = catalog.filter(({ section }) => section !== 'Classic');
assert(rows.length > 0);
let both = 0;
for (const { id } of rows) {
  console.log('Checking', id);
  const setup = loadGame(id)!;
  assert(setup.mission?.engine === 'command-v1');
  setup.mission.generals = ['neural-v1', 'neural-v1'];
  const checked = validateScenario(setup);
  assert(checked.ok && checked.value, checked.errors.join(', '));
  const json = parseScenarioJson(serializeScenario(checked.value)).value!;
  const link = await missionLink('https://example.test/', checked.value);
  const linked = validateScenario(await readLaunch(new URL(link))).value!;
  assert.deepEqual(linked.mission!.generals, setup.mission.generals);

  const w = new BattleSimulation(json, false);
  const sides = advance(w, GENERAL_INITIAL_REVIEW);
  if (sides.every((d) => d.neuralMemory)) both++;
  const resumed = new BattleSimulation(linked, false);
  resumed.resumeMission(w.captureSnapshot());
  assert.equal(resumed.getStateDigest(), w.getStateDigest(), id + ' after recovery');
  for (const game of [w, resumed]) advance(game, GENERAL_INITIAL_REVIEW + GENERAL_REVIEW_INTERVAL);
  assert.equal(resumed.getStateDigest(), w.getStateDigest(), id + ' after second review');
}
console.log('Verified', rows.length, 'setups. Both sides had an opening choice in', both);
