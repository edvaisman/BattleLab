/** Neon R5-T2, ported to the repository's rules and credit ledger.
 * "reference" recreates the historical offline lock perturbation so we can
 * compare the old reward column. Only the corrected rewards are exported
 * for learning. "transfer" uses real player orders and the full legal menu. */
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { BattleSimulation } from '@battlelab/simulation-core';
import type { ArmyId } from '@battlelab/scenario-schema';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { SeededRng } from '../../packages/simulation-core/src/rng.js';
import { initial, infer, parseBundle } from '../../packages/simulation-core/src/v3/chain/network.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { observe } from '../../packages/simulation-core/src/v3/chain/features.js';
import raw from '../../packages/simulation-core/src/v3/chain/weights.json';
import { TeamCredit } from '../command-chain/feedback.js';

const pair = parseBundle(raw);
const teachers = [
  [0, 0],
  [0, 1],
  [1, 0],
  [1, 1],
  [0, 2],
  [2, 0],
  [1, 2],
  [2, 1],
] as const;
const fields = ['neon_four_bells_standard', 'neon_salt_plain_standard', 'neon_long_orchard_wooded'] as const;
const mixed = [
  'v4_paired_ridge',
  'v4_paired_crossing',
  'v4_paired_steppe',
  'v4_paired_valley',
  'v4_supply_lines',
] as const;
type Panel = 'reference' | 'transfer';
type Job = {
  panel: Panel;
  map: string;
  seed: number;
  split: number;
  teachers: (typeof teachers)[number];
  hold: boolean;
};
export function jobs(panel: Panel) {
  assert(panel === 'reference' || panel === 'transfer');
  const earlier = panel === 'reference';
  const runs: Job[] = [];
  const starts = earlier ? [57100000, 57240000, 57270000] : [68200000, 68240000, 68270000];
  const counts = earlier ? [84, 18, 18] : [8, 2, 2];
  for (const [split, start] of starts.entries())
    for (const [i, map] of (earlier ? fields : mixed).entries())
      for (let n = 0; n < counts[split]; n++)
        runs.push({
          panel,
          map,
          seed: start + (i + 1) * 1000 + n,
          split,
          teachers: teachers[earlier ? n % 8 : (n + 2 * split) % 8],
          hold: n % 5 === 0,
        });
  return runs;
}

const round = (row: number[]) => row.map((x) => Math.round(x * 1e4) / 1e4);
type Row = {
  tick: number;
  context: number[];
  groups: number[][];
  plans: number[][];
  action: number;
  disrupted: boolean;
  reward: number;
  old: { reward: number };
  before: number;
};
type Trace = { side: ArmyId; slot: number; steps: Row[] };
export function collect(job: Job) {
  const { seed, map, teachers } = job,
    setup = loadGame(map);
  assert(setup?.mission?.engine === 'command-v1');
  setup.mission.commandRules = 'profiles-v8';
  setup.mission.generals = ['balanced-v1', 'balanced-v1'];
  setup.seed = seed;
  const ordering = job.panel === 'reference';
  // R5-T2 used R4's flat-ground correction. On the two treeless plains
  // this is exactly rotation-v1 without changing any spawn. The wooded
  // orchard used the original winding road and tree generation.
  if (
    ordering &&
    setup.terrain.preset === 'open_plains' &&
    setup.terrain.hillHeight === 0 &&
    setup.terrain.forestDensity === 0
  )
    setup.terrain.layout = 'rotation-v1';
  const rngs = [0, 1].map((id) => new SeededRng((ordering ? 'r5t2' : 'v4-transfer') + '/' + seed + '/' + id));
  const traces = new Map<string, Trace>();
  const old = ([0, 1] as const).map((s) => new TeamCredit(s, 'interval'));
  const exact = ([0, 1] as const).map((s) => new TeamCredit(s, 'decision'));
  const disruptedSide = Math.floor(seed / 5) % 2,
    start = 420 + ((seed * 37) % 900);
  let locked = -1,
    released = false,
    held = false;
  const policy: Council = {
    fingerprint: ordering ? 'r5-t2-clean-seq-v3' : 'v4-teacher-comparison',
    pick(b, slot, duty, units, options, previous) {
      assert(
        b.v.vision === 'fair-reports' && b.profile === 'balanced-v1' && b.fieldRevision === 'profiles-v8',
      );
      const { side, tick } = b.v;
      const teacher = teachers[side],
        key = side + ':' + slot;
      const obs = observe(b, slot, duty, units, options);
      const neural = infer(pair, slot, obs, previous ?? initial(slot));
      let logits = neural.logits;
      let action = logits.indexOf(Math.max(...logits));
      const rng = rngs[side];
      if (teacher === 1) {
        const choice = scripted.pick(b, slot, duty, units, options, previous);
        action = choice.index;
        logits = choice.logits;
      } else if (teacher === 2) {
        if (rng.next() < 0.15) action = Math.floor(rng.next() * options.length);
        else {
          const scaled = logits.map((x) => x / 1.35),
            hi = Math.max(...scaled);
          const exp = scaled.map((x) => Math.exp(x - hi));
          let u = rng.next() * exp.reduce((x, y) => x + y, 0);
          action = 0;
          while (action < exp.length - 1 && (u -= exp[action]) > 0) action++;
        }
      }
      assert(
        options.length >= 2 && obs.plans.length === options.length && obs.groups.length === units.length,
      );
      assert(options[action]);
      // R5 drew an extra random number for an unexecuted alternative every review.
      if (ordering) rng.next();
      const row: Row = {
        tick,
        context: round(obs.context),
        groups: obs.groups.map(round),
        plans: obs.plans.map(round),
        action,
        disrupted: held && !released && side === disruptedSide,
        reward: 0,
        old: { reward: 0 },
        before: potential(),
      };
      old[side].choose(slot, row.old, row.before);
      exact[side].choose(slot, row, row.before);
      if (!traces.has(key)) traces.set(key, { side, slot, steps: [] });
      traces.get(key)!.steps.push(row);
      return { index: action, logits, memory: neural.memory };
    },
  };
  const w = new BattleSimulation(setup, false, undefined, undefined, policy);
  const s = w.mission!.current,
    score = s.score;
  function potential(): number {
    const p = score.controlTicks;
    const margin = p ? (p[0] - p[1]) / (setup!.mission!.sustain * 20) : 0;
    return 0.65 * margin + 0.45 * (score.present[0] / s.initial[0] - score.present[1] / s.initial[1]);
  }
  while (w.winnerArmyId < 0 && w.tick < setup.mission.seconds * 20) {
    if (job.hold && w.tick === start) {
      for (const [i, group] of s.groups.entries()) {
        const f = w.formations[i];
        if (f.armyId !== disruptedSide || group.lock !== null || !f.aliveCount) continue;
        if (ordering) group.lock = 'hold';
        else if (!w.mission!.queue(w, i, 'hold')) continue;
        held = true;
        locked = i;
        break;
      }
    } else if (held && w.tick === start + 600) {
      if (ordering) {
        s.groups[locked].lock = null;
        released = true;
      } else released = w.mission!.queue(w, locked, 'release');
    }
    w.step();
    if (w.tick % 20 === 0 || w.winnerArmyId >= 0) {
      const v = potential();
      for (const credit of [...old, ...exact]) credit.score(w.tick, v, w.winnerArmyId);
    }
    if (w.tick % 100 === 20) for (const r of s.generalDecision!.sides) assert(!r.neuralFallback);
  }
  assert(w.winnerArmyId >= 0 && score.reason, 'Incomplete game ' + seed);
  const terminal = potential() + (w.winnerArmyId === 0 ? 1 : w.winnerArmyId === 1 ? -1 : 0);
  let changed = 0,
    maxError = 0,
    beforeFirst = 0,
    skipped = 0;
  const sequences = [...traces.values()].map(({ side, slot, steps }) => {
    const sign = side === 0 ? 1 : -1;
    const sum = steps.reduce((n, r) => n + r.reward, 0);
    const error = Math.abs(sum - sign * (terminal - steps[0].before));
    assert(error < 1e-10, 'A decision path does not telescope');
    maxError = Math.max(error, maxError);
    const historic = steps.reduce((n, r) => n + r.old.reward, 0);
    if (Math.abs(historic - sum) > 1e-10) beforeFirst++;
    for (const [i, r] of steps.entries()) {
      if (Math.abs(r.old.reward - r.reward) > 1e-10) changed++;
      if (i > 0 && r.tick - steps[i - 1].tick > 100) skipped++;
      const expected = sign * ((steps[i + 1]?.before ?? terminal) - r.before);
      assert(Math.abs(r.reward - expected) < 1e-10);
    }
    return {
      side,
      slot,
      steps: steps.map(({ before, old, ...step }) => ({
        ...step,
        historical: Math.round(old.reward * 1e5) / 1e5,
      })),
    };
  });
  return {
    ...job,
    winner: w.winnerArmyId,
    end: w.tick,
    reason: score.reason,
    digest: w.getStateDigest(),
    held,
    released,
    locked,
    changed,
    maxError,
    beforeFirst,
    skipped,
    sequences,
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const list = jobs(process.argv[2] as Panel);
  const start = Number(process.argv[3] ?? 0),
    stride = Number(process.argv[4] ?? 1),
    end = Number(process.argv[5] ?? list.length);
  assert(
    [start, stride, end].every(Number.isSafeInteger) &&
      start >= 0 &&
      stride >= 1 &&
      end > start &&
      end <= list.length,
  );
  for (let i = start; i < end; i += stride) console.log(JSON.stringify(collect(list[i])));
}
