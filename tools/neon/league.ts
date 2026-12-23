/** Matched starts, both seats, both fixed opponents. No sampling or training. */
import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { BattleSimulation, controlPoints } from '@battlelab/simulation-core';
import { FIELD_RULES, type ArmyId, type NeonMode } from '@battlelab/scenario-schema';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { neon } from '../../packages/simulation-core/src/v3/chain/models.js';
import { policyFor } from '../../packages/simulation-core/src/v3/chain/controller.js';
import { star } from '../../packages/simulation-core/src/v3/chain/star.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import tiny from './models/direct.json';
import medium from './models/teacher.json';
import reference from '../../benchmarks/v3/neon/reference.json';

const stock = policyFor('neural-v2');
assert.notEqual(stock, scripted);
export const models = {
  distilled_from_233k_46k: neon['neon-45-v1'].council,
  distilled_45k_v2: neon['neon-45-v2'].council,
  distilled_110k_v2: neon['neon-113-v2'].council,
  baseline_neural_v2: stock,
  tiny_46k: star(tiny, '949bda8d85989a19').council,
  med_233k: star(medium, 'ed248cb0b923ee3b').council,
};
export type Candidate = keyof typeof models;
export const maps = [
  'v3_contested_ridge',
  'v3_mixed_crossing',
  'v4_wooded_valley',
  'v4_open_steppe',
] as const;
export const fresh: Candidate[] = [
  'distilled_from_233k_46k',
  'distilled_45k_v2',
  'distilled_110k_v2',
  'baseline_neural_v2',
];
export const installed: Partial<Record<Candidate, NeonMode | 'neural-v2'>> = {
  distilled_from_233k_46k: 'neon-45-v1',
  distilled_45k_v2: 'neon-45-v2',
  distilled_110k_v2: 'neon-113-v2',
  baseline_neural_v2: 'neural-v2',
};
export const opponents = ['command-rules', 'neural-v2', 'balanced-v1'] as const;
type Rival = (typeof opponents)[number];
export type Job = {
  series: string;
  board: string;
  seed: number;
  candidate: Candidate;
  rival: Rival;
  seat: ArmyId;
  expected?: (typeof reference)[number]['expected'];
};
export function schedule(set: string): Job[] {
  if (set === 'reference') return reference as Job[];
  assert.equal(set, 'fresh');
  const jobs: Job[] = [];
  for (let block = 0; block < 8; block++)
    for (const [i, board] of maps.entries()) {
      const seed = 67000000 + block * maps.length + i;
      for (const candidate of fresh)
        for (const rival of opponents)
          for (const seat of [0, 1] as const) jobs.push({ series: set, board, seed, candidate, rival, seat });
    }
  return jobs;
}

export function match(job: Job) {
  const { series, board, seed, candidate, rival, seat } = job;
  const game = loadGame(board);
  assert(game?.mission && game.mission.engine === 'command-v1' && FIELD_RULES === 'profiles-v8');
  game.seed = seed;
  game.mission.commandRules = FIELD_RULES;
  // Use the ordinary game with no injected policy for independent runs.
  const mode = job.expected ? 'neural-v2' : installed[candidate];
  assert(mode);
  game.mission.generals = seat === 0 ? [mode, rival] : [rival, mode];
  const policy = models[candidate],
    enemy = policyFor(rival);
  let candGeneralDecisions = 0,
    candCommanderDecisions = 0,
    reviews = 0,
    accepted = 0,
    transfers = 0;
  const latency: number[] = [];
  const dispatch: Council = {
    // Reference digests include this historical experiment label. The
    // installed model and its actual fingerprint are logged separately.
    fingerprint: series + '-' + candidate + '-vs-' + rival,
    pick(...args) {
      const [b, slot, , , , previous] = args;
      // The original scripted rival is the pre-profile menu. It must
      // never stand in for the profiled Balanced opponent.
      const legacy = b.v.side !== seat && rival === 'command-rules';
      assert.equal(b.profile, legacy ? undefined : 'balanced-v1');
      assert.equal(b.fieldRevision, legacy ? undefined : FIELD_RULES);
      assert.equal(b.v.vision, 'fair-reports');
      if (b.v.side !== seat) return enemy.pick(...args);
      const start = performance.now(),
        vote = policy.pick(...args);
      latency.push(performance.now() - start);
      if (slot < 0) candGeneralDecisions++;
      else candCommanderDecisions++;
      assert(vote.memory && (!previous || previous.length === vote.memory.length));
      assert(Number.isSafeInteger(vote.index) && args[4][vote.index]);
      return vote;
    },
  };
  const w = job.expected
    ? new BattleSimulation(game, false, undefined, undefined, dispatch)
    : new BattleSimulation(game, false);
  const fingerprint = job.expected ? dispatch.fingerprint : policy.fingerprint;
  const limit = game.mission.seconds * 20;
  while (w.tick < limit && w.winnerArmyId < 0) {
    w.step();
    if (w.tick % 100 === 20) {
      const hq = w.mission!.current.generalDecision!.sides[seat];
      const theirs = w.mission!.current.generalDecision!.sides[1 - seat];
      assert(hq.vision === 'fair-reports' && !hq.neuralFallback && hq.chain?.fingerprint === fingerprint);
      assert(
        theirs.vision === 'fair-reports' &&
          !theirs.neuralFallback &&
          theirs.chain?.fingerprint === (job.expected ? dispatch.fingerprint : enemy.fingerprint),
      );
      if (!job.expected) {
        candGeneralDecisions = hq.chain.updates;
        candCommanderDecisions = hq.chain.commanders.reduce((n, c) => n + c.updates, 0);
      }
      accepted += hq.recipients.filter((r) => r.accepted).length;
      transfers += hq.chain.transfers.length;
      reviews++;
    }
  }
  const s = w.mission!.current.score;
  assert(w.winnerArmyId >= 0 && s.reason, 'Incomplete battle');
  const result = {
    winner: w.winnerArmyId,
    tick: w.tick,
    reason: s.reason,
    reviews,
    candGeneralDecisions,
    candCommanderDecisions,
    points: s.controlTicks ? controlPoints(s.controlTicks) : null,
    remaining: [s.present[seat], s.present[1 - seat]],
    digest: w.getStateDigest(),
  };
  latency.sort((a, b) => a - b);
  return {
    series,
    board,
    seed,
    candidate,
    rival,
    seat,
    ...result,
    accepted,
    transfers,
    model: policy.fingerprint,
    ...(latency.length && { p95ms: Number(latency[Math.floor(0.95 * latency.length)].toFixed(4)) }),
    ...(job.expected && { exact: isDeepStrictEqual(result, job.expected) }),
  };
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [set = 'reference', from = '0', step = '1', end] = process.argv.slice(2);
  const jobs = schedule(set);
  const n = end === undefined ? jobs.length : Number(end);
  assert(
    Number.isSafeInteger(+from) &&
      +from >= 0 &&
      Number.isSafeInteger(+step) &&
      +step > 0 &&
      Number.isSafeInteger(n) &&
      n <= jobs.length,
  );
  for (let i = +from; i < n; i += +step) {
    const output = match(jobs[i]);
    console.log(JSON.stringify({ i, ...output }));
    if (output.exact === false) process.exitCode = 1;
  }
}
