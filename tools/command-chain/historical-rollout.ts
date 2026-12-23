/** One worker keeps both frozen actors for a batch. Ordinary game state,
 * RNG, trajectories and GRU state are private to each fresh game. */
// For the original command engine at 148bf00 only. The Python driver checks
// the engine commit, stages this worker beside its modules, and verifies the
// old-clock match ledger and exported policies before accepting a result.
import { TeamCredit } from './feedback.js';
import { createHash } from 'node:crypto';
const digestState = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { SeededRng } from '../../packages/simulation-core/src/rng.js';
import type { Observation } from '../../packages/simulation-core/src/v3/neural/network.js';
import type { Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { observe } from '../../packages/simulation-core/src/v3/chain/features.js';
import {
  initial,
  infer,
  parseBundle,
  type Bundle,
} from '../../packages/simulation-core/src/v3/chain/network.js';

interface Transition {
  tick: number;
  obs: Observation;
  memory: number[];
  logits: number[];
  action: number;
  reward: number;
}
interface Request {
  id: string;
  seed: number;
  sampleSeed: number;
  sameOpening: boolean;
  model?: Bundle;
  feedback?: 'interval' | 'decision';
  auditTiming?: boolean;
}
function play(
  { id, seed, sampleSeed, sameOpening, feedback = 'interval', auditTiming = false }: Request,
  model: Bundle,
) {
  assert(seed >= 4_000_000 && seed < 4_004_800 && (feedback === 'interval' || feedback === 'decision'));
  const credit = ([0, 1] as const).map((side) => new TeamCredit(side, feedback));
  const setup = loadGame(id);
  assert(setup?.mission?.engine === 'command-v1');
  setup.mission.generals = ['command-rules', 'command-rules'];
  setup.seed = seed;
  const seats = [0, 1].map(() => new Map<number, { rng: SeededRng; path: Transition[] }>());
  const choices: Record<string, number> = {};
  // Optional offline recorder. It never contributes an input to the policy.
  const boundaries = new WeakMap<
    Transition,
    { side: 0 | 1; slot: number; before: number; interval: number }
  >();
  let interval = 0,
    skipped = 0,
    decisions = 0,
    forced = 0;
  const orders: unknown[] = [];
  const sample: Council = {
    fingerprint: 'offline-training',
    pick(b, slot, duty, units, options, previous) {
      const { tick, side } = b.v;
      // Remove the easy opening advantage in part of the curriculum. A
      // forced order is neither a policy gradient example nor a GRU update.
      if (sameOpening && tick === 20) {
        const index =
          slot < 0
            ? Math.max(
                0,
                options.findIndex((p) => p.id === 'deploy'),
              )
            : 0;
        return { index, logits: options.map(() => 0) };
      }
      let stream = seats[side].get(slot);
      if (!stream) {
        stream = { rng: new SeededRng('council/' + sampleSeed + '/' + side + '/' + slot), path: [] };
        seats[side].set(slot, stream);
      }
      const obs = observe(b, slot, duty, units, options),
        memory = previous ?? initial(slot);
      const result = infer(model, slot, obs, memory);
      const high = Math.max(...result.logits);
      const exps = result.logits.map((x) => Math.exp(x - high));
      let u = stream.rng.next() * exps.reduce((a, b) => a + b, 0);
      let action = 0;
      while (action < exps.length - 1 && (u -= exps[action]) > 0) action++;
      assert(Number.isFinite(u), 'Non-finite action distribution');
      stream.path.push({ tick, obs, memory, logits: result.logits, action, reward: 0 });
      const actionTaken = stream.path.at(-1)!;
      const before = potential();
      if (auditTiming) boundaries.set(actionTaken, { side, slot, before, interval });
      credit[side].choose(slot, actionTaken, before);
      const id = (slot < 0 ? 'general/' : 'commander/') + options[action].id;
      choices[id] = (choices[id] ?? 0) + 1;
      return { ...result, index: action };
    },
  };
  function reviewed() {
    for (const m of state.generalDecision!.sides) {
      const chain = m.chain!;
      assert(chain && m.lastReviewTick === w.tick);
      for (const menu of [chain, ...chain.commanders]) {
        if (menu.choices === 1) skipped++;
        else if (sameOpening && w.tick === 20) forced++;
        else decisions++;
      }
      orders.push(
        digestState([
          w.tick,
          chain,
          m.recipients,
          m.recipients
            .filter((r) => r.accepted)
            .map((r) => {
              const g = state.groups[r.groupIndex];
              return [g.goalX, g.goalZ, g.field!.order];
            }),
        ]),
      );
    }
  }
  const w = new BattleSimulation(setup, false, undefined, undefined, sample);
  const state = w.mission!.current,
    score = state.score;
  function potential() {
    const points = score.controlTicks;
    const margin = points ? (points[0] - points[1]) / (setup!.mission!.sustain * 20) : 0;
    return 0.65 * margin + 0.45 * (score.present[0] / state.initial[0] - score.present[1] / state.initial[1]);
  }
  const limit = setup.mission.seconds * 20;
  while (w.winnerArmyId < 0 && w.tick < limit) {
    w.step();
    if (auditTiming && w.tick % 100 === 20) reviewed();
    if (auditTiming && w.tick % 20 === 0) interval = potential();
    if ((feedback === 'interval' && w.tick % 20 === 0) || w.winnerArmyId >= 0) {
      const next = potential();
      for (const stream of credit) stream.score(w.tick, next, w.winnerArmyId);
    }
  }
  assert(w.winnerArmyId >= 0 && score.reason, 'Training requires a completed game');
  const general: Transition[][] = [],
    commander: Transition[][] = [];
  for (const streams of seats)
    for (const [slot, { path }] of streams) (slot < 0 ? general : commander).push(path);
  if (auditTiming) {
    assert.equal(decisions, [...general, ...commander].flat().length);
    const describe = (paths: Transition[][]) =>
      paths.map((path) =>
        path.map((row) => {
          const info = boundaries.get(row);
          assert(info);
          return info;
        }),
      );
    return {
      id,
      seed,
      general,
      commander,
      choices,
      sameOpening,
      ticks: w.tick,
      winner: w.winnerArmyId,
      reason: score.reason,
      audit: {
        digest: w.getStateDigest(),
        orders: digestState(orders),
        decisions,
        skipped,
        forced,
        potential: potential(),
        general: describe(general),
        commander: describe(commander),
      },
    };
  }
  return {
    id,
    seed,
    general,
    commander,
    choices,
    sameOpening,
    ticks: w.tick,
    winner: w.winnerArmyId,
    reason: score.reason,
  };
}

let frozen: Bundle | undefined;
for await (const line of createInterface({ input: process.stdin })) {
  const request: Request = JSON.parse(line);
  if (request.model) frozen = parseBundle(request.model);
  assert(frozen, 'Batch must begin with frozen actors');
  console.log(JSON.stringify(play(request, frozen)));
}
