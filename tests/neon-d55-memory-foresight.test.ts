import { describe, expect, it } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  D55_DEV_SEED_MAX,
  D55_SEALED_SEED_MIN,
  assertValidD55Seed,
  createMemoryForesightGeneral,
  extractLawfulObservationFromSim,
  generateDevelopingThreatEpisode,
  planWithBoundedSearch,
  runEpisodeEvaluation,
  runFullBenchmarkMatrix,
  runStaleReportDemo,
  updateMemory,
  createMemoryState,
  DEFAULT_MEMORY_CONFIG,
  verifyLawfulIsolation,
} from '../packages/simulation-core/src/v4/ch3/d55_memory_foresight/index.js';

describe('Neon #164 Delivery 55 — Memory and Foresight', () => {
  it('enforces D55 seed range and rejects Astra or cross-split seeds', () => {
    expect(() => assertValidD55Seed(123_000_000, 'dev')).not.toThrow();
    expect(() => assertValidD55Seed(D55_DEV_SEED_MAX, 'dev')).not.toThrow();
    expect(() => assertValidD55Seed(D55_SEALED_SEED_MIN, 'sealed')).not.toThrow();
    expect(() => assertValidD55Seed(123_999_999, 'sealed')).not.toThrow();

    // Cross-split and Astra 67M-69.99M must throw.
    expect(() => assertValidD55Seed(123_850_000, 'dev')).toThrow();
    expect(() => assertValidD55Seed(123_849_999, 'sealed')).toThrow();
    expect(() => assertValidD55Seed(67_500_000, 'dev')).toThrow();
  });

  it('extracts strictly lawful observations from live BattleSimulation (command-v1)', () => {
    const scenario = createMission('district');
    scenario.mission!.engine = 'command-v1';
    scenario.mission!.generals = ['fair', 'fair'];

    const sim = new BattleSimulation(scenario, false);
    for (let i = 0; i < 40; i++) {
      sim.step(0.05);
    }

    const obs = extractLawfulObservationFromSim(sim, 0, 0);
    expect(obs.side).toBe(0);
    expect(obs.ownCommanders).toHaveLength(4);
    expect(verifyLawfulIsolation(obs).ok).toBe(true);

    // Contamination audit must catch injected forbidden keys.
    const contaminated = { ...obs, hiddenEnemies: [{ id: 'e1' }] };
    expect(verifyLawfulIsolation(contaminated).ok).toBe(false);

    // Live general review succeeds strictly on the lawful observation.
    const gen = createMemoryForesightGeneral({
      seed: 123_001_001,
      memory: { kind: 'recurrent_gru_lite' },
      searchBudget: { maxContinuations: 4, timeLimitMs: 12, horizonReviews: 3 },
    });
    const rec = gen.review(obs);
    expect(rec.plan.directives).toHaveLength(4);
    expect(() => gen.review(contaminated as unknown as typeof obs)).toThrow(
      /Lawful observation isolation violated/,
    );
  });

  it('compares recurrent_gru_lite vs attention_window memory models with normalized beliefs', () => {
    const episode = generateDevelopingThreatEpisode(123_020_001, 'dev', 'feint_then_switch', 6);
    const recCfg = { ...DEFAULT_MEMORY_CONFIG, kind: 'recurrent_gru_lite' as const };
    const attCfg = { ...DEFAULT_MEMORY_CONFIG, kind: 'attention_window' as const, attentionWindowSize: 8 };

    let recState = createMemoryState(recCfg);
    let attState = createMemoryState(attCfg);
    let lastRecBelief = null;
    let lastAttBelief = null;

    for (const pair of episode) {
      const rRes = updateMemory(recState, pair.observation, recCfg);
      recState = rRes.state;
      lastRecBelief = rRes.belief;

      const aRes = updateMemory(attState, pair.observation, attCfg);
      attState = aRes.state;
      lastAttBelief = aRes.belief;
    }

    expect(recState.kind).toBe('recurrent_gru_lite');
    expect(attState.kind).toBe('attention_window');
    if (attState.kind === 'attention_window') {
      expect(attState.tokens.length).toBeLessThanOrEqual(8);
      const weightSum = attState.lastAttentionWeights.reduce((acc, w) => acc + w.weight, 0);
      expect(weightSum).toBeCloseTo(1, 3);
    }

    const recHypSum = Object.values(lastRecBelief!.hypothesisWeights).reduce((a, b) => a + b, 0);
    const attHypSum = Object.values(lastAttBelief!.hypothesisWeights).reduce((a, b) => a + b, 0);
    expect(recHypSum).toBeCloseTo(1, 3);
    expect(attHypSum).toBeCloseTo(1, 3);
  });

  it('evaluates 1, 4, and 16 continuations deterministically under measured time limits', () => {
    const episode = generateDevelopingThreatEpisode(123_010_002, 'dev', 'feint_then_switch', 4);
    const obs = episode[2].observation;
    const cfg = { ...DEFAULT_MEMORY_CONFIG, kind: 'recurrent_gru_lite' as const };
    const { belief } = updateMemory(createMemoryState(cfg), obs, cfg);

    const r1 = planWithBoundedSearch(obs, belief, { maxContinuations: 1, timeLimitMs: 25, horizonReviews: 3 }, null, 123_010_002);
    const r4 = planWithBoundedSearch(obs, belief, { maxContinuations: 4, timeLimitMs: 25, horizonReviews: 3 }, null, 123_010_002);
    const r16 = planWithBoundedSearch(obs, belief, { maxContinuations: 16, timeLimitMs: 25, horizonReviews: 3 }, null, 123_010_002);
    const r16Repeat = planWithBoundedSearch(obs, belief, { maxContinuations: 16, timeLimitMs: 25, horizonReviews: 3 }, null, 123_010_002);

    expect(r1.continuationsEvaluated).toBe(8); // 8 templates * 1
    expect(r4.continuationsEvaluated).toBe(32); // 8 templates * 4
    expect(r16.continuationsEvaluated).toBe(128); // 8 templates * 16
    expect(r16.chosenTemplate).toBe(r16Repeat.chosenTemplate);
    expect(r16.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(r16.timedOut).toBe(false);
  });

  it('demonstrates stale report protection against over-commitment', () => {
    const demo = runStaleReportDemo(123_040_001);
    expect(demo.staleReportAgeTicks).toBe(150);
    expect(demo.staleAwareWarning).toBe(true);
    expect(demo.staleAwareTemplate).not.toBe('shift_left_commit');
    expect(['shift_left_commit', 'counter_feint_right_to_left']).toContain(
      demo.naiveIgnoreStalenessTemplate,
    );
    expect(demo.avoidedOvercommit).toBe(true);
    expect(demo.staleAwareScore).toBeGreaterThanOrEqual(demo.naiveScore);
  });

  it('runs unseen opponent on sealed 15% seeds and produces complete benchmark matrix', () => {
    const unseen = runEpisodeEvaluation({
      seed: 123_860_001,
      split: 'sealed',
      archetype: 'pincer_stall_rear',
      modelKind: 'attention_window',
      continuations: 16,
    });
    expect(unseen.split).toBe('sealed');
    expect(unseen.archetype).toBe('pincer_stall_rear');
    expect(unseen.reviewsCount).toBe(10);

    const matrix = runFullBenchmarkMatrix();
    // 12 dev + 8 sealed seeds, 2 models, 3 k values = 120 episodes
    expect(matrix.summaries).toHaveLength(120);
  });
});
