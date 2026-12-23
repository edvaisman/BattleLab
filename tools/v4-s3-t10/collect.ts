/**
 * V4 Build III · Team 10: Live BattleSimulation self-play & evaluation collector.
 *
 * Enforces STRICT seed partition: 102,000,000–102,999,999 ONLY
 *   - dev:    102,000,000–102,849,999
 *   - sealed: 102,850,000–102,999,999
 * Uses TeamCredit(side, 'decision') and asserts exact telescoping error < 1e-9.
 * Zero process.env flags. Never modifies V2/V3 defaults.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { BattleSimulation } from '@battlelab/simulation-core';
import type { ArmyId } from '@battlelab/scenario-schema';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { SeededRng } from '../../packages/simulation-core/src/rng.js';
import { observe } from '../../packages/simulation-core/src/v3/chain/features.js';
import {
  infer,
  initial,
  parseBundle,
  type Bundle,
} from '../../packages/simulation-core/src/v3/chain/network.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import baseRaw from '../../packages/simulation-core/src/v3/chain/weights.json';
import { TeamCredit } from '../command-chain/feedback.js';
import { buildPriorReweightCouncil, buildVariantCouncil, loadAnyBundle, type VariantName } from './bundle.js';

export const SEED_MIN = 102_000_000;
export const SEED_DEV_MAX = 102_849_999;
export const SEED_SEALED_MIN = 102_850_000;
export const SEED_MAX = 102_999_999;

export function assertSeedPartition(seed: number, split: 'dev' | 'sealed') {
  assert(
    Number.isSafeInteger(seed) && seed >= SEED_MIN && seed <= SEED_MAX,
    `Seed ${seed} outside 102M partition`,
  );
  if (split === 'dev') {
    assert(seed <= SEED_DEV_MAX, `Dev seed ${seed} leaked into sealed range`);
  } else {
    assert(seed >= SEED_SEALED_MIN, `Sealed seed ${seed} is inside dev range`);
  }
}

const baseBundle: Bundle = parseBundle(baseRaw);

export type PolicySpec =
  | { kind: 'scripted' }
  | { kind: 'frozen_rival' } // neural-v2 (weights.json)
  | { kind: 'prior_reweight'; weight?: number }
  | { kind: 'exploiter'; temp?: number; eps?: number; modelPath?: string }
  | { kind: 'bundle'; modelPath: string; temp?: number; eps?: number }
  | { kind: 'variant'; modelPath: string; variant: VariantName };

const bundleCache = new Map<string, Bundle>();
function getBundle(modelPath: string): Bundle {
  let b = bundleCache.get(modelPath);
  if (!b) {
    const raw = JSON.parse(fs.readFileSync(modelPath, 'utf8'));
    b = loadAnyBundle(raw);
    bundleCache.set(modelPath, b);
  }
  return b;
}

function softmaxSample(logits: number[], temp: number, rng: SeededRng): { action: number; logProb: number } {
  const scaled = logits.map((x) => x / Math.max(1e-3, temp));
  const hi = Math.max(...scaled);
  const exps = scaled.map((x) => Math.exp(Math.max(-40, x - hi)));
  const sum = exps.reduce((a, b) => a + b, 0);
  const probs = exps.map((e) => e / sum);
  let u = rng.next();
  let action = probs.length - 1;
  for (let i = 0; i < probs.length; i++) {
    u -= probs[i];
    if (u <= 0) {
      action = i;
      break;
    }
  }
  return { action, logProb: Math.log(Math.max(1e-12, probs[action])) };
}

function roundVec(v: number[], digits = 4): number[] {
  const scale = Math.pow(10, digits);
  return v.map((x) => Math.round(x * scale) / scale);
}

export interface TraceStep {
  tick: number;
  slot: number;
  role: 'general' | 'commander';
  context: number[];
  groups: number[][];
  plans: number[][];
  action: number;
  numOptions: number;
  logProb: number;
  reward: number;
  before: number;
}

export interface JobSpec {
  id: string;
  map: string;
  seed: number;
  split: 'dev' | 'sealed';
  side0: PolicySpec;
  side1: PolicySpec;
  recordSide?: 0 | 1 | 'both' | 'none';
  temp?: number;
  eps?: number;
}

export interface JobResult {
  id: string;
  map: string;
  seed: number;
  split: 'dev' | 'sealed';
  winner: number;
  endTick: number;
  reason: string;
  digest: string;
  score0: number;
  score1: number;
  maxTelescopeError: number;
  totalMultiChoices: number;
  recordedDecisions: number;
  sequences: Array<{
    side: ArmyId;
    slot: number;
    role: 'general' | 'commander';
    won: number;
    steps: Omit<TraceStep, 'before'>[];
  }>;
}

export function runJob(job: JobSpec): JobResult {
  assertSeedPartition(job.seed, job.split);
  const setup = loadGame(job.map);
  assert(setup?.mission?.engine === 'command-v1', `Map ${job.map} is not command-v1`);
  setup.mission.commandRules = 'profiles-v8';
  setup.mission.generals = ['balanced-v1', 'balanced-v1'];
  setup.seed = job.seed;

  const specs: [PolicySpec, PolicySpec] = [job.side0, job.side1];
  const rngs: [SeededRng, SeededRng] = [
    new SeededRng(`t10/${job.id}/${job.seed}/0`),
    new SeededRng(`t10/${job.id}/${job.seed}/1`),
  ];
  const credit = ([0, 1] as const).map((s) => new TeamCredit(s, 'decision'));
  const traces = new Map<
    string,
    { side: ArmyId; slot: number; role: 'general' | 'commander'; steps: TraceStep[] }
  >();

  const recordSide = job.recordSide ?? 'both';
  let totalMultiChoices = 0;

  const w = new BattleSimulation(setup, false, undefined, undefined, {
    fingerprint: `t10-collector-${job.id}`,
    pick(b, slot, duty, units, options, previous) {
      const { side, tick } = b.v;
      const spec = specs[side];
      const rng = rngs[side];
      const shouldRecord = recordSide === 'both' || recordSide === side;
      const isMulti = options.length >= 2;
      if (isMulti) totalMultiChoices++;

      let action = 0;
      let logits: number[];
      let memory: number[] | undefined = previous;
      let logProb = 0;
      let obs: ReturnType<typeof observe> | undefined;

      if (spec.kind === 'scripted') {
        const res = scripted.pick(b, slot, duty, units, options, previous);
        action = res.index;
        logits = res.logits;
        memory = undefined;
      } else if (spec.kind === 'prior_reweight') {
        const c: Council = buildPriorReweightCouncil(baseBundle, spec.weight ?? 0.25);
        const res = c.pick(b, slot, duty, units, options, previous);
        action = res.index;
        logits = res.logits;
        memory = res.memory;
      } else if (spec.kind === 'variant') {
        const c = buildVariantCouncil(getBundle(spec.modelPath), baseBundle, spec.variant);
        const res = c.pick(b, slot, duty, units, options, previous);
        action = res.index;
        logits = res.logits;
        memory = res.memory;
      } else {
        obs = observe(b, slot, duty, units, options);
        const model =
          spec.kind === 'frozen_rival'
            ? baseBundle
            : spec.kind === 'exploiter'
              ? spec.modelPath
                ? getBundle(spec.modelPath)
                : baseBundle
              : getBundle(spec.modelPath);
        const nn = infer(model, slot, obs, previous ?? initial(slot));
        logits = nn.logits;
        memory = nn.memory;
        const temp = spec.kind === 'frozen_rival' ? 0 : (spec.temp ?? job.temp ?? 0);
        const eps = spec.kind === 'frozen_rival' ? 0 : (spec.eps ?? job.eps ?? 0);
        if (temp > 0 && isMulti) {
          if (eps > 0 && rng.next() < eps) {
            action = Math.floor(rng.next() * options.length);
            const scaled = logits.map((x) => x / Math.max(1e-3, temp));
            const hi = Math.max(...scaled);
            const exps = scaled.map((x) => Math.exp(Math.max(-40, x - hi)));
            const sum = exps.reduce((a, b) => a + b, 0);
            const pSoft = exps[action] / sum;
            logProb = Math.log(Math.max(1e-12, (1 - eps) * pSoft + eps / options.length));
          } else {
            const s = softmaxSample(logits, temp, rng);
            action = s.action;
            if (eps > 0) {
              const pSoft = Math.exp(s.logProb);
              logProb = Math.log(Math.max(1e-12, (1 - eps) * pSoft + eps / options.length));
            } else {
              logProb = s.logProb;
            }
          }
        } else {
          action = logits.indexOf(Math.max(...logits));
          logProb = 0;
        }
      }

      if (shouldRecord && isMulti) {
        if (!obs) obs = observe(b, slot, duty, units, options);
        const before = potential();
        const role: 'general' | 'commander' = slot < 0 ? 'general' : 'commander';
        const step: TraceStep = {
          tick,
          slot,
          role,
          context: roundVec(obs.context),
          groups: obs.groups.map((g) => roundVec(g)),
          plans: obs.plans.map((p) => roundVec(p)),
          action,
          numOptions: options.length,
          logProb: Math.round(logProb * 1e6) / 1e6,
          reward: 0,
          before,
        };
        credit[side].choose(slot, step, before);
        const key = `${side}:${slot}`;
        let tr = traces.get(key);
        if (!tr) {
          tr = { side, slot, role, steps: [] };
          traces.set(key, tr);
        }
        tr.steps.push(step);
      }

      return { index: action, logits, memory };
    },
  });

  const s = w.mission!.current;
  const score = s.score;
  const sustainTicks = Math.max(1, (setup.mission.sustain ?? 30) * 20);
  function potential(): number {
    const p = score.controlTicks;
    const margin = p ? (p[0] - p[1]) / sustainTicks : 0;
    return 0.65 * margin + 0.45 * (score.present[0] / s.initial[0] - score.present[1] / s.initial[1]);
  }

  const maxTicks = setup.mission.seconds * 20;
  while (w.winnerArmyId < 0 && w.tick < maxTicks) {
    w.step();
    if (w.tick % 20 === 0 || w.winnerArmyId >= 0) {
      const v = potential();
      credit[0].score(w.tick, v, w.winnerArmyId);
      credit[1].score(w.tick, v, w.winnerArmyId);
    }
  }
  assert(w.winnerArmyId >= 0 && score.reason, `Incomplete game ${job.id} seed=${job.seed}`);

  const prize = w.winnerArmyId === 0 ? 1 : w.winnerArmyId === 1 ? -1 : 0;
  const terminal = potential() + prize;
  let maxTelescopeError = 0;
  let recordedDecisions = 0;

  const sequences = [...traces.values()].map(({ side, slot, role, steps }) => {
    const sign = side === 0 ? 1 : -1;
    const sum = steps.reduce((acc, r) => acc + r.reward, 0);
    const err = Math.abs(sum - sign * (terminal - steps[0].before));
    assert(err < 1e-9, `Credit telescoping error ${err} >= 1e-9 on ${job.id} side=${side} slot=${slot}`);
    if (err > maxTelescopeError) maxTelescopeError = err;
    for (let i = 0; i < steps.length; i++) {
      const expected = sign * ((steps[i + 1]?.before ?? terminal) - steps[i].before);
      const stepErr = Math.abs(steps[i].reward - expected);
      assert(stepErr < 1e-9, `Step credit error ${stepErr} >= 1e-9`);
    }
    recordedDecisions += steps.length;
    const won = w.winnerArmyId === side ? 1 : w.winnerArmyId === 2 ? 0.5 : 0;
    return {
      side,
      slot,
      role,
      won,
      steps: steps.map(({ before: _b, ...rest }) => rest),
    };
  });

  const p0 = score.present[0] / s.initial[0];
  const p1 = score.present[1] / s.initial[1];
  const c0 = score.controlTicks ? score.controlTicks[0] / sustainTicks : 0;
  const c1 = score.controlTicks ? score.controlTicks[1] / sustainTicks : 0;

  return {
    id: job.id,
    map: job.map,
    seed: job.seed,
    split: job.split,
    winner: w.winnerArmyId,
    endTick: w.tick,
    reason: score.reason,
    digest: w.getStateDigest(),
    score0: (w.winnerArmyId === 0 ? 1 : 0) + 0.3 * (c0 - c1) + 0.2 * (p0 - p1),
    score1: (w.winnerArmyId === 1 ? 1 : 0) + 0.3 * (c1 - c0) + 0.2 * (p1 - p0),
    maxTelescopeError,
    totalMultiChoices,
    recordedDecisions,
    sequences,
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const mode = process.argv[2];
  if (mode === '--batch') {
    const manifestPath = process.argv[3];
    const outPath = process.argv[4];
    const jobs: JobSpec[] = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const out = fs.createWriteStream(outPath, { encoding: 'utf8' });
    for (const job of jobs) {
      const res = runJob(job);
      out.write(JSON.stringify(res) + '\n');
    }
    out.end();
  } else {
    throw new Error('Usage: collect.ts --batch <jobs.json> <out.jsonl>');
  }
}
