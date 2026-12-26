/**
 * Continue the Ridge comparison past its published 80-second measurement.
 * Use the same fixed policy inputs throughout. No updating, filtering, or
 * switching of opponents when a player takes the lead.
 */
import assert from 'node:assert/strict';
import { BattleSimulation } from '../../packages/simulation-core/src/BattleSimulation.js';
import {
  applyDecisionToLiveSim, createInitialMemory, extractLiveLawfulObservation, mulberry32,
} from '../../packages/simulation-core/src/v4/d113_attention_memory_v3/index.js';
import { trueSymmetricRidge } from '../../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/arenas.js';
import { getD158CommanderProfile } from '../../packages/simulation-core/src/v4/d158_24seed_router_v4_confirmation/router.js';
import { D162_DEFAULT_MAX_TICKS as horizon, D162_DEFAULT_DECISION_INTERVAL_TICKS as interval } from '../../packages/simulation-core/src/v4/d162_pure_24seed_cluster_bootstrap/seeds.js';
import type { D162ReplicationReport } from '../../packages/simulation-core/src/v4/d162_pure_24seed_cluster_bootstrap/types.js';
import { archivedReport } from './archive.js';

const report = archivedReport<D162ReplicationReport>('d162-replication-report.json');
type Side = 0 | 1;
type Review = 'original' | 'reverse' | 'simultaneous';
const series = (first: number, n: number) => Array.from({ length: n }, (_, i) => first + i);
const replay = report.seeds.slice(0, 2);
const heldOut = series(69_426_101, 8);

function play(seed: number, learned: Side, review: Review) {
  const sim = new BattleSimulation(trueSymmetricRidge(seed), false, undefined, undefined, undefined, undefined, true);
  const rng = [mulberry32((seed ^ 0x51a7c3) >>> 0), mulberry32((seed ^ 0x9b3e1d) >>> 0)];
  const memory = [createInitialMemory(), createInitialMemory()];
  const profiles = [0, 1].map(i => getD158CommanderProfile(i === learned ? 'theater_meta_router_v4' : 'rules_baseline'));
  const outcome = (side: number) => side === learned ? 'win' : side === 1 - learned ? 'loss' : 'draw';
  const score = () => Array.from(sim.mission!.current.score.controlTicks!);
  const state = () => ({
    tick: sim.tick, controlTicks: score(), losses: sim.getArmySummaries().map(a => a.casualties), digest: sim.getStateDigest(),
  });
  const decide = (side: Side) => {
    const view = extractLiveLawfulObservation(sim, side, 'v3_contested_ridge', horizon);
    assert.equal(view.fogLeakViolations + view.unspottedEnemyGroupsExposed, 0);
    const decision = profiles[side].decide(view.observation, memory[side], rng[side]);
    return () => applyDecisionToLiveSim(sim, side, decision, view.frame);
  };
  let short;
  while (sim.winnerArmyId < 0 && sim.tick <= 20 * sim.mission!.spec.seconds) {
    sim.step(undefined, false);
    if (sim.winnerArmyId < 0 && (sim.tick === 1 || sim.tick % interval === 0)) {
      const first: Side = (sim.tick % 2 === 0) !== (review === 'reverse') ? 1 : 0;
      const second = first === 1 ? 0 : 1;
      if (review === 'simultaneous') {
        // Read both seats before either writes, then alternate who issues first.
        const issue = [decide(0), decide(1)];
        const a = Math.floor(sim.tick / interval) % 2;
        issue[a]();
        issue[1 - a]();
      } else {
        decide(first)();
        decide(second)();
      }
    }
    if (sim.tick === horizon) {
      const [a, b] = score();
      short = { ...state(), result: outcome(a === b ? 2 : a > b ? 0 : 1) };
    }
  }
  assert(short && sim.winnerArmyId >= 0);
  const final = { ...state(), result: outcome(sim.winnerArmyId) };
  return { seed, learned, short, final };
}

const runs: ReturnType<typeof play>[] = [];
for (const seed of [...replay, ...heldOut]) {
  for (const learned of [0, 1] as const) {
    const reference = replay.includes(seed);
    const run = play(seed, learned, reference ? 'original' : 'simultaneous');
    if (reference) {
      const match = report.matches.find(m => m.seed === seed && m.arena === 'v4_true_symmetric_ridge' && m.routerV4Seat === learned);
      assert(match);
      assert.deepEqual(run.short.controlTicks, [match.seat0Score, match.seat1Score]);
      assert.equal(run.short.result, match.routerV4Outcome);
    }
    const controls = !reference && seed < heldOut[2];
    console.log(JSON.stringify({ reference, ...run }));
    if (controls) {
      // Test the original fixed review order and its exact reverse.
      for (const variant of ['original', 'reverse'] as const) assert.deepEqual(play(seed, learned, variant), run);
    }
    if (!reference) runs.push(run);
  }
}
console.log(JSON.stringify({
  sample: runs.length,
  records: (['short', 'final'] as const).map(key =>
    Object.fromEntries(['win', 'draw', 'loss'].map(o => [o, runs.filter(r => r[key].result === o).length]))),
  changed: runs.filter(r => r.short.result !== r.final.result).length,
}));
