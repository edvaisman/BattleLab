/** One worker keeps both frozen actors for a batch. Ordinary game state,
 * RNG, trajectories and GRU state are private to each fresh game. */
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';
import { isProfile, PROFILE_RULES, type ProfileMode } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { SeededRng } from '../../packages/simulation-core/src/rng.js';
import type { Observation } from '../../packages/simulation-core/src/v3/neural/network.js';
import { TeamCredit } from './feedback.js';
import { handoff } from './duel.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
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
  feedback?: 'interval' | 'decision';
  rival?: 'fair' | 'command-rules' | ProfileMode;
  evaluate?: boolean;
  rivalSeat?: 0 | 1;
  matched?: boolean;
  model?: Bundle;
}
function play(
  {
    id,
    seed,
    sampleSeed,
    sameOpening,
    feedback = 'interval',
    rival,
    rivalSeat,
    evaluate = false,
    matched = false,
  }: Request,
  model: Bundle,
) {
  assert(
    (rival === undefined && rivalSeat === undefined) ||
      ((rival === 'fair' || rival === 'command-rules' || isProfile(rival)) &&
        (rivalSeat === 0 || rivalSeat === 1)),
  );
  assert(!matched || (sameOpening && id === 'v3_district'));
  assert(!sameOpening || matched || rival !== 'fair');
  assert(feedback === 'interval' || feedback === 'decision');
  const setup = loadGame(id);
  assert(setup?.mission?.engine === 'command-v1');
  const profiles = isProfile(rival);
  if (profiles) {
    assert(
      setup.mission.commandRules === PROFILE_RULES && !matched && !sameOpening && feedback === 'decision',
    );
  } else assert(!evaluate && !setup.mission.commandRules);
  // On this field the learned pair and all five rivals use the same legal
  // menus. Balanced only supplies candidate generation, never its scores.
  const mode = profiles ? 'balanced-v1' : 'command-rules';
  const players = [rival && rivalSeat === 0 ? rival : mode, rival && rivalSeat === 1 ? rival : mode] as const;
  setup.mission.generals = matched ? ['neural-v1', 'neural-v1'] : [...players];
  const credit = ([0, 1] as const).map((side) => new TeamCredit(side, feedback));
  setup.seed = seed;
  const seats = [0, 1].map(() => new Map<number, { rng: SeededRng; path: Transition[] }>());
  const choices: Record<string, number> = {};
  let referenceChoices = 0;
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
      if (side === rivalSeat) {
        assert(rival === 'command-rules' || (profiles && b.profile === rival));
        referenceChoices++;
        return scripted.pick(b, slot, duty, units, options, previous);
      }
      if (profiles) assert(b.profile === 'balanced-v1' && b.fieldRevision === PROFILE_RULES);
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
      if (evaluate) action = result.logits.indexOf(high);
      stream.path.push({ tick, obs, memory, logits: result.logits, action, reward: 0 });
      credit[side].choose(slot, stream.path.at(-1)!, potential());
      const id = (slot < 0 ? 'general/' : 'commander/') + options[action].id;
      choices[id] = (choices[id] ?? 0) + 1;
      return { ...result, index: action };
    },
  };
  const w = new BattleSimulation(setup, false, undefined, undefined, sample);
  const state = w.mission!.current,
    score = state.score;
  function potential() {
    const points = score.controlTicks;
    const margin = points ? (points[0] - points[1]) / (setup!.mission!.sustain * 20) : 0;
    return 0.65 * margin + 0.45 * (score.present[0] / state.initial[0] - score.present[1] / state.initial[1]);
  }
  const reserves = w.formations.filter((f) => !state.groups[f.index].released).map((f) => f.index);
  let common: string | undefined;
  const limit = setup.mission.seconds * 20;
  while (w.winnerArmyId < 0 && w.tick < limit) {
    w.step();
    if (matched && w.tick === 20) {
      const [a, b] = players;
      assert(!isProfile(a) && !isProfile(b));
      common = handoff(w, [a, b], reserves);
    }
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
  if (profiles) {
    assert(rivalSeat !== undefined && seats[rivalSeat].size === 0);
    assert(state.generalDecision!.sides[rivalSeat].mode === rival);
  }
  if (evaluate) {
    assert(rivalSeat !== undefined);
    const i = 1 - rivalSeat;
    return {
      id,
      seed,
      rival,
      rivalSeat,
      field: setup.mission.commandRules,
      referenceChoices,
      choices,
      ticks: w.tick,
      reason: score.reason,
      winner: w.winnerArmyId,
      digest: w.getStateDigest(),
      control: score.controlTicks,
      losses: w.getArmySummaries().map((a) => a.casualties),
      learner: {
        seat: i,
        general: general.reduce((s, v) => s + v.length, 0),
        commander: commander.reduce((s, v) => s + v.length, 0),
      },
    };
  }
  return {
    id,
    seed,
    ...(profiles && { field: setup.mission.commandRules, referenceChoices }),
    general,
    commander,
    choices,
    sameOpening,
    rival,
    rivalSeat,
    common,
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
