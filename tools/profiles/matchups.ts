/** Reproduce the 10 existing development games through the player path.
 * No injected council and no new fixtures. Pin the entire resulting state. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import {
  PROFILE_MODES,
  isProfile,
  parseScenarioJson,
  serializeScenario,
  type ArmyId,
} from '@battlelab/scenario-schema';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { presetLink, readLaunch } from '../../apps/web/src/missionLinks.js';
import { setGenerals } from '../../apps/web/src/profileSetup.js';
import type { SideGeneralMemory } from '../../packages/simulation-core/src/v3/armyGeneral.js';
import frozen from '../../benchmarks/v3/profiles/v4/frozen.json';
import { policyFor } from '../../packages/simulation-core/src/v3/chain/controller.js';
import { scripted } from '../../packages/simulation-core/src/v3/chain/review.js';

const weights = readFileSync(
  new URL('../../packages/simulation-core/src/v3/chain/weights.json', import.meta.url),
);
assert.equal(createHash('sha256').update(weights).digest('hex'), frozen.weights);
const policy = policyFor('neural-v2');
assert.notEqual(policy, scripted);

// The original sampler recorded the neutral menu name as its mode and
// labelled both controllers offline-training. Compare a private copy using
// those exact labels. No orders, memories, counters or physics are omitted.
function samplerDigest(w: BattleSimulation, side: ArmyId) {
  const scenario = structuredClone(w.scenario),
    snapshot = structuredClone(w.captureSnapshot());
  assert.equal(scenario.mission!.generals![side], 'neural-v2');
  scenario.mission!.generals![side] = 'balanced-v1';
  const seats = snapshot.mission!.generalDecision!.sides;
  assert.equal(seats[side].mode, 'neural-v2');
  assert.equal(seats[side].neuralFallback, false);
  seats[side].mode = 'balanced-v1';
  delete seats[side].neuralFallback;
  for (const i of [0, 1] as const) {
    const chain = seats[i].chain!;
    assert.equal(chain.fingerprint, i === side ? policy.fingerprint : scripted.fingerprint);
    chain.fingerprint = 'offline-training';
  }
  return digestState({ scenario, maxHp: w.maxHp, snapshot, formations: w.formations });
}
async function check(g: (typeof frozen.games)[number], index: number) {
  const side = g.learner.seat;
  assert(side === 0 || side === 1);
  assert(isProfile(g.rival) && g.rivalSeat === 1 - side);
  const setup = loadGame(g.id)!;
  setup.seed = g.seed;
  setGenerals(setup.mission!, side === 0 ? 'neural-v2' : g.rival, side === 1 ? 'neural-v2' : g.rival);
  const game = parseScenarioJson(serializeScenario(setup)).value!;
  assert.equal(game.mission!.commandRules, g.field);
  assert.equal(game.mission!.revision, frozen.field.rules);
  const url = new URL(presetLink('https://example.org/matchups.html', game)!);
  assert.equal(url.pathname, '/matchups.html');
  url.searchParams.set('view', 'map');
  const decoded = await readLaunch(url);
  assert.deepEqual(decoded, game);
  let w = new BattleSimulation(decoded!, false);
  const restart = 820 + (index % 3) - 1;
  let restored = false;
  const choices: Record<string, number> = {};
  const count = (id: string) => (choices[id] = (choices[id] ?? 0) + 1);
  const attempts: { tick: number; unit: string; from: number; to: number; task: string; method?: string }[] =
    [];
  while (w.winnerArmyId < 0 && w.tick <= g.ticks) {
    w.step();
    if (w.tick === restart) {
      const snapshot = structuredClone(w.captureSnapshot());
      const copy = new BattleSimulation(structuredClone(game), false);
      copy.resumeMission(snapshot);
      assert.equal(copy.getStateDigest(), w.getStateDigest());
      w = copy;
      restored = true;
    }
    if (w.tick % 100 !== 20) continue;
    const mem: SideGeneralMemory = w.mission!.current.generalDecision!.sides[side];
    assert.equal(mem.vision, 'fair-reports');
    const c = mem.chain!;
    if (c.choices > 1) count('general/' + c.directive);
    for (const sector of c.commanders) if (sector.choices > 1) count('commander/' + sector.tactic);
    for (const { unit, from, to } of c.transfers) {
      const order = w.mission!.current.groups[unit].field!.order;
      assert.equal(order.tick, w.tick);
      assert.equal(order.issuer?.slot, to);
      assert(c.commanders[to].members.includes(unit));
      attempts.push({
        tick: w.tick,
        unit: w.formations[unit].id,
        from,
        to,
        task: order.task,
        method: order.method,
      });
    }
  }
  const decision = w.mission!.current.generalDecision!.sides;
  const updates = decision.map(({ chain }) => [
    chain!.updates,
    chain!.commanders.reduce((sum, k) => sum + k.updates, 0),
  ]);
  assert(restored);
  assert.deepEqual(updates[side], [g.learner.general, g.learner.commander]);
  assert.equal(updates[1 - side][0] + updates[1 - side][1], g.referenceChoices);
  assert.deepEqual(choices, g.choices);
  const result = {
    ticks: w.tick,
    reason: w.mission!.current.score.reason,
    winner: w.winnerArmyId,
    control: w.mission!.current.score.controlTicks,
    losses: w.getArmySummaries().map((a) => a.casualties),
  };
  const { ticks, reason, winner, control, losses } = g;
  assert.deepEqual(result, { ticks, reason, winner, control, losses });
  const digest = w.getStateDigest(),
    comparison = samplerDigest(w, side);
  assert.equal(comparison, g.digest);
  assert.equal(w.getStateDigest(), digest);
  return {
    opponent: g.rival,
    side,
    path: url.pathname.slice(1) + url.search,
    restart,
    digest,
    comparison,
    ...result,
    updates,
    attempts,
  };
}
assert.equal(frozen.games.length, 10);
for (const p of PROFILE_MODES)
  for (const side of [0, 1])
    assert.equal(frozen.games.filter((g) => g.rival === p && g.learner.seat === side).length, 1);
for (const [i, g] of frozen.games.entries()) console.log(JSON.stringify(await check(g, i)));
