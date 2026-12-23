import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../apps/web/src/battleSetup.js';
import { council, infer, initial, parseBundle } from '../packages/simulation-core/src/v3/chain/network.js';
import baseRaw from '../packages/simulation-core/src/v3/chain/weights.json';
import { observe } from '../packages/simulation-core/src/v3/chain/features.js';
import {
  buildPriorReweightCouncil,
  buildVariantCouncil,
  countBundleParams,
  packBundleInt8,
  unpackBundleInt8,
  type VariantName,
} from '../tools/v4-s3-t10/bundle.js';
import {
  assertSeedPartition,
  runJob,
  SEED_DEV_MAX,
  SEED_MAX,
  SEED_MIN,
  SEED_SEALED_MIN,
} from '../tools/v4-s3-t10/collect.js';

const baseBundle = parseBundle(baseRaw);
const TOOL_DIR = path.resolve(import.meta.dirname, '../tools/v4-s3-t10');
const PROMOTED_PATH = path.join(TOOL_DIR, 'artifacts/promoted-best-int8.json');
const RESULTS_PATH = path.join(TOOL_DIR, 'RESULTS.json');

describe('V4 Build III · Team 10 — Real Self-Play Beyond Imitation', () => {
  it('fails closed on corrupt sizes and on overlapping but numerically plausible tensors', () => {
    const canonical = packBundleInt8(baseBundle);
    const mutate: Array<(p: typeof canonical) => void> = [
      (p) => {
        p.tensors.commander.group.offset = 0;
      },
      (p) => {
        p.tensors.general.group.length = 4_294_967_296;
      },
      (p) => {
        p.tensors.general.logit.offset++;
      },
      (p) => {
        p.tensors.commander.actor.scale = Infinity;
      },
      (p) => {
        p.meta.commanderHidden = 40 as typeof p.meta.commanderHidden;
      },
      (p) => {
        p.meta.generation = 0.5;
      },
      (p) => {
        p.totalBytes += 1;
      },
      (p) => {
        p.weightsB64 = p.weightsB64.slice(0, -1) + 'x';
      },
    ];
    for (const breakIt of mutate) {
      const copy = structuredClone(canonical);
      breakIt(copy);
      expect(() => unpackBundleInt8(copy)).toThrow();
    }
  });

  it('enforces strict 102M seed partition (dev vs sealed disjoint)', () => {
    expect(SEED_MIN).toBe(102_000_000);
    expect(SEED_DEV_MAX).toBe(102_849_999);
    expect(SEED_SEALED_MIN).toBe(102_850_000);
    expect(SEED_MAX).toBe(102_999_999);
    expect(() => assertSeedPartition(102_000_001, 'dev')).not.toThrow();
    expect(() => assertSeedPartition(102_850_000, 'sealed')).not.toThrow();
    expect(() => assertSeedPartition(102_850_000, 'dev')).toThrow();
    expect(() => assertSeedPartition(102_849_999, 'sealed')).toThrow();
    expect(() => assertSeedPartition(68_000_000, 'dev')).toThrow();
  });

  it('packs and unpacks Bundle v2 int8 checkpoint compatible with v3/chain/network.ts', () => {
    const counts = countBundleParams(baseBundle);
    expect(counts.general).toBe(32_243);
    expect(counts.commander).toBe(13_587);
    expect(counts.total).toBe(45_830);

    const packed = packBundleInt8(baseBundle, 0, 'test');
    expect(packed.format).toBe('battlelab-bundle-v2-int8-b64');
    expect(packed.totalBytes).toBe(45_830);

    const roundTrip = unpackBundleInt8(packed);
    expect(() => parseBundle(roundTrip)).not.toThrow();
    expect(() => council(roundTrip)).not.toThrow();

    // Check max dequantization error is bounded by scale/2 (~1e-2)
    let maxErr = 0;
    for (const k of Object.keys(baseBundle.general) as (keyof typeof baseBundle.general)[]) {
      for (let i = 0; i < baseBundle.general[k].length; i++) {
        maxErr = Math.max(maxErr, Math.abs(baseBundle.general[k][i] - roundTrip.general[k][i]));
      }
    }
    expect(maxErr).toBeLessThan(0.05);
  });

  it('reloads promoted int8 checkpoint and matches v3/chain/network.ts council()', () => {
    expect(fs.existsSync(PROMOTED_PATH)).toBe(true);
    const raw = JSON.parse(fs.readFileSync(PROMOTED_PATH, 'utf8'));
    const loaded = unpackBundleInt8(raw);
    expect(() => council(loaded)).not.toThrow();

    const g = loadGame('neon_salt_plain_standard')!;
    g.mission!.commandRules = 'profiles-v8';
    g.mission!.generals = ['balanced-v1', 'balanced-v1'];
    g.seed = 102_000_777;

    let seenObs = false;
    const direct = council(loaded);
    const w = new BattleSimulation(g, false, undefined, undefined, {
      fingerprint: 'parity-check',
      pick(b, slot, duty, units, options, prev) {
        const res = direct.pick(b, slot, duty, units, options, prev);
        const obs = observe(b, slot, duty, units, options);
        const inf = infer(loaded, slot, obs, prev ?? initial(slot));
        expect(res.logits).toEqual(inf.logits);
        expect(res.memory).toEqual(inf.memory);
        seenObs = true;
        return res;
      },
    });
    for (let t = 0; t < 120 && w.winnerArmyId < 0; t++) w.step();
    expect(seenObs).toBe(true);
  });

  it('satisfies exact TeamCredit(side, decision) telescoping < 1e-9 on live gameplay', () => {
    const res = runJob({
      id: 'vitest_telescope',
      map: 'neon_salt_plain_standard',
      seed: 102_000_123,
      split: 'dev',
      side0: { kind: 'bundle', modelPath: PROMOTED_PATH, temp: 1.0, eps: 0.05 },
      side1: { kind: 'frozen_rival' },
      recordSide: 'both',
    });
    expect(res.maxTelescopeError).toBeLessThan(1e-9);
    expect(res.recordedDecisions).toBeGreaterThan(10);
    expect([0, 1, 2]).toContain(res.winner);
  });

  it('supports all 4 variants and verifies no_memory resets recurrent state', () => {
    const raw = JSON.parse(fs.readFileSync(PROMOTED_PATH, 'utf8'));
    const trained = unpackBundleInt8(raw);
    const variants: VariantName[] = ['general_only', 'commander_only', 'paired', 'no_memory'];
    for (const v of variants) {
      const c = buildVariantCouncil(trained, baseBundle, v, 'unit');
      const g = loadGame('neon_long_orchard_wooded')!;
      g.mission!.commandRules = 'profiles-v8';
      g.mission!.generals = ['balanced-v1', 'balanced-v1'];
      g.seed = 102_000_555;
      let nonZeroMem = false;
      const w = new BattleSimulation(g, false, undefined, undefined, {
        fingerprint: c.fingerprint,
        pick(b, slot, duty, units, options, prev) {
          const out = c.pick(b, slot, duty, units, options, prev);
          if (out.memory && out.memory.some((x) => x !== 0)) nonZeroMem = true;
          return out;
        },
      });
      for (let t = 0; t < 200 && w.winnerArmyId < 0; t++) w.step();
      if (v === 'no_memory') expect(nonZeroMem).toBe(false);
      else expect(nonZeroMem).toBe(true);
    }

    const pr = buildPriorReweightCouncil(baseBundle, 0.25);
    expect(pr.fingerprint).toContain('prior-reweight');
  });

  it('records >= 3 live self-play generations, >= 3,000 choices, and sealed 4-variant RESULTS.json', () => {
    expect(fs.existsSync(RESULTS_PATH)).toBe(true);
    const results = JSON.parse(fs.readFileSync(RESULTS_PATH, 'utf8'));
    expect(results.verification.bptt_gradcheck_pass).toBe(true);
    expect(results.verification.telescope_pass_lt_1e9).toBe(true);
    expect(results.verification.max_telescope_error).toBeLessThan(1e-9);
    expect(results.experience_summary.total_live_multi_option_choices).toBeGreaterThanOrEqual(3000);
    const onlineGens = results.stages.generations.filter(
      (g: { stage: string }) => g.stage === 'online_selfplay',
    );
    expect(onlineGens.length).toBeGreaterThanOrEqual(3);
    expect(results.sealed_eval.seed_base).toBeGreaterThanOrEqual(102_850_000);
    for (const v of ['general_only', 'commander_only', 'paired', 'no_memory']) {
      expect(results.sealed_eval.variants[v]).toBeDefined();
      expect(results.sealed_eval.variants[v].games).toBeGreaterThan(0);
    }
  });
});
