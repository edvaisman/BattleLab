/** Stress the two deployed actors through normal recovery. Each proof is a
 * complete unbroken replay against a second, repeatedly resumed simulation.
 * The clean replay uses only the portable scenario, not a model callback. */
import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { BattleSimulation } from '@battlelab/simulation-core';
import { parseScenarioJson, serializeScenario } from '@battlelab/scenario-schema';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { compatibleCommand } from '../../packages/simulation-core/src/v3/chain/checkpoint.js';
import { chainMode } from '../../packages/simulation-core/src/v3/chain/types.js';

const { values } = parseArgs({
  options: {
    game: { type: 'string', multiple: true },
    first: { type: 'string', default: '17400000' },
    rules: { type: 'boolean' },
    manual: { type: 'boolean' },
    count: { type: 'string', default: '1' },
  },
});
const boards = values.game ?? [
  'neon_salt_plain_standard',
  'neon_four_bells_standard',
  'v3_court',
  'neon_league_games',
  'neon_north_market_peer_40v40',
  'neon_lantern_relay',
  'v3_relay',
  'v3_bellstone',
  'v3_ridge',
  'v3_district',
];
const first = Number(values.first),
  n = Number(values.count);
assert(Number.isSafeInteger(first) && first > 0 && Number.isSafeInteger(n) && n > 0);
for (const id of boards)
  for (let seed = first; seed < first + n; seed++) {
    const setup = loadGame(id)!;
    setup.seed = seed;
    const spec = setup.mission!;
    const actors = values.rules ? 'command-rules' : 'neural-v2';
    spec.generals = [actors, actors];
    const seats = [0, 1] as const;
    if (values.manual) {
      const probe = new BattleSimulation(setup, false);
      for (const side of seats) {
        const group = probe.formations.find(
          (f) => f.armyId === side && probe.mission!.current.groups[f.index].released,
        )!.id;
        spec.orders.push(
          { tick: 119 + side, order: 'hold', group },
          { tick: 221 + side, order: 'release', group },
        );
      }
      spec.orders.sort((a, b) => a.tick - b.tick);
    }
    const portable = serializeScenario(setup);
    const origin = new BattleSimulation(setup, false);
    const fresh = () => new BattleSimulation(parseScenarioJson(portable).value!, false);
    let restored = fresh();
    const own = seats.map((side) => origin.formations.filter((f) => f.armyId === side).map((f) => f.index));
    const reloads: number[] = [];
    let checks = 0,
      swaps = 0,
      returns = 0;
    const state = origin.mission!.current;
    const saved = new Set([1, 19, 20, 21, 119, 120, 121, 219, 220, 221, 222, 223, 321, 519, 520, 521]);
    const roundTrip = (tick: number) => {
      const digest = origin.getStateDigest();
      assert.equal(restored.getStateDigest(), digest, `Divergence before reload ${id} ${seed} ${tick}`);
      const snap = structuredClone(restored.captureSnapshot());
      restored = fresh();
      restored.resumeMission(snap);
      assert.equal(restored.getStateDigest(), digest, `Reload drift ${id} ${seed} ${tick}`);
      reloads.push(tick);
    };
    const released = state.groups.map((g) => g.released);
    while (origin.winnerArmyId < 0 && origin.tick < spec.seconds * 20) {
      origin.step();
      restored.step();
      const t = origin.tick;
      if (origin.winnerArmyId >= 0) break;
      let sample = saved.has(t) || t % 997 === 0;
      if (t % 100 === 20) {
        for (const r of state.generalDecision!.sides) {
          assert(!r.neuralFallback && r.chain);
          if (r.chain.transfers.some((a) => a.from >= 0)) sample = ++swaps <= 3 || sample;
        }
      }
      for (let j = 0; j < released.length; j++) {
        if (released[j] && !state.groups[j].released) sample = ++returns <= 3 || sample;
        released[j] = state.groups[j].released;
      }
      if (sample || t % 20 === 0 || t % 100 === 19 || t % 100 === 21) {
        for (const side of seats) {
          const mode = spec.generals[side];
          assert(chainMode(mode));
          assert(
            compatibleCommand(
              mode,
              state.generalDecision?.sides[side],
              own[side],
              state,
              t,
              origin.formations,
            ),
            `Rejected live state ${id} ${seed} ${side} ${t}`,
          );
          checks++;
        }
      }
      if (sample) roundTrip(t);
    }
    assert(origin.winnerArmyId >= 0 && state.score.reason);
    const digest = origin.getStateDigest();
    assert.equal(restored.getStateDigest(), digest, `Final mismatch ${id} ${seed}`);
    console.log(
      JSON.stringify({
        id,
        seed,
        actors,
        manual: !!values.manual,
        checks,
        swaps,
        returns,
        reloads,
        winner: origin.winnerArmyId,
        tick: origin.tick,
        digest,
      }),
    );
  }
