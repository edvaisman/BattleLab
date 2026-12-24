import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  D64_DEV_MAX,
  D64_SEALED_MIN,
  D64_SEED_MAX,
  D64_SEED_MIN,
  assertD64Seed,
  buildD64SurpriseCandidates,
  classifyD64Seed,
  computeNormalizedEntropy,
  computeTailWeight,
  evaluateD64SurpriseCandidate,
  remapD64OrdersForSeatSwap,
  runAdaptiveForesightExperiment,
  runMlpRefusalExperiment,
} from '../packages/simulation-core/src/v4/ch5/d64_ai_gaps/index.js';

describe('Neon #164+ Delivery 64 — Adaptive Foresight, MLP Refusals & 6,000t Surprise Hunt', () => {
  it('enforces strict 132M seed partition (dev vs sealed, rejecting Astra 67M–69.99M)', () => {
    expect(classifyD64Seed(D64_SEED_MIN)).toBe('dev');
    expect(classifyD64Seed(D64_DEV_MAX)).toBe('dev');
    expect(classifyD64Seed(D64_SEALED_MIN)).toBe('sealed');
    expect(classifyD64Seed(D64_SEED_MAX)).toBe('sealed');

    expect(() => assertD64Seed(67_500_000)).toThrow(RangeError);
    expect(() => assertD64Seed(122_001_000)).toThrow(RangeError);
    expect(() => assertD64Seed(132_900_000, 'dev')).toThrow(RangeError);
    expect(() => assertD64Seed(132_100_000, 'sealed')).toThrow(RangeError);
  });

  it('Part 1 (D54 Gap): 2-layer MLP (tanh/ReLU) outperforms linear-softmax on disjunctive refusals', () => {
    const report = runMlpRefusalExperiment();
    expect(report.devSeeds.every((s) => classifyD64Seed(s) === 'dev')).toBe(true);
    expect(report.sealedSeeds.every((s) => classifyD64Seed(s) === 'sealed')).toBe(true);
    expect(report.training).toHaveLength(3);

    for (const t of report.training) {
      expect(t.lossAfter).toBeLessThan(t.lossBefore);
      expect(t.checkpointSha256).toMatch(/^[0-9a-f]{64}$/);
    }

    const byActor = Object.fromEntries(report.sealedResults.map((r) => [r.actor, r]));
    expect(byActor.mlp_tanh_6.credibleRefusals).toBeGreaterThan(byActor.linear_softmax_6.credibleRefusals);
    expect(byActor.mlp_relu_6.credibleRefusals).toBeGreaterThan(byActor.linear_softmax_6.credibleRefusals);
    expect(byActor.mlp_tanh_6.credibleRefusals).toBeGreaterThan(byActor.rules_standard_6.credibleRefusals);
    expect(byActor.mlp_relu_6.credibleRefusals).toBeGreaterThan(byActor.rules_standard_6.credibleRefusals);
    expect(byActor.mlp_tanh_6.preventableLosses).toBeGreaterThan(byActor.rules_standard_6.preventableLosses);
  });

  it('Part 2 (D55 Gap): adaptive entropy-gated tailWeight gates down on steady threats and up on ambiguity', () => {
    const sharpBelief = [0.96, 0.02, 0.01, 0.01];
    const flatBelief = [0.28, 0.24, 0.25, 0.23];

    expect(computeNormalizedEntropy(sharpBelief)).toBeLessThan(0.2);
    expect(computeNormalizedEntropy(flatBelief)).toBeGreaterThan(0.95);

    const wSteadyFixed = computeTailWeight('fixed', 16, sharpBelief, 0.05);
    const wSteadyAdapt = computeTailWeight('adaptive_entropy_gated', 16, sharpBelief, 0.05);
    const wAmbigAdapt = computeTailWeight('adaptive_entropy_gated', 16, flatBelief, 0.65);

    expect(wSteadyFixed).toBe(0.34);
    expect(wSteadyAdapt).toBeLessThan(0.03);
    expect(wAmbigAdapt).toBeGreaterThan(0.30);

    const report = runAdaptiveForesightExperiment();
    const adaptSteadyK16 = report.steadyThreatRows.find(
      (r) =>
        r.split === 'sealed' &&
        r.memoryModel === 'attention_window' &&
        r.tailMode === 'adaptive_entropy_gated' &&
        r.continuationsK === 16,
    )!;
    const fixedSteadyK16 = report.steadyThreatRows.find(
      (r) =>
        r.split === 'sealed' &&
        r.memoryModel === 'attention_window' &&
        r.tailMode === 'fixed' &&
        r.continuationsK === 16,
    )!;
    expect(adaptSteadyK16.meanTailWeight).toBeLessThan(fixedSteadyK16.meanTailWeight);
    expect(adaptSteadyK16.meanTotalScore).toBeGreaterThanOrEqual(fixedSteadyK16.meanTotalScore);
    expect(report.overallRows.every((r) => r.totalTimeouts === 0)).toBe(true);
  });

  it('Part 3 (D58 Gap): seat-swap remap works and 4,800–6,000t 5-check hunt is fog-safe and honest', () => {
    const remapped = remapD64OrdersForSeatSwap(
      [
        { tick: 480, formationId: 'side0_2', order: 'supply-south' },
        { tick: 480, formationId: 'side0_6', order: 'supply-east' },
      ],
      0,
      1,
    );
    expect(remapped[0].formationId).toBe('side1_2');
    expect(remapped[0].order).toBe('supply-north');
    expect(remapped[1].formationId).toBe('side1_6');
    expect(remapped[1].order).toBe('supply-east');

    const candidates = buildD64SurpriseCandidates();
    expect(candidates).toHaveLength(3);
    expect(candidates.every((c) => c.horizonTick >= 4000 && c.horizonTick <= 6000)).toBe(true);
    expect(candidates.every((c) => classifyD64Seed(c.seed) === 'dev')).toBe(true);

    const fastCandidate = {
      id: 'd64-smoke-convoy-4800',
      title: 'Smoke: Convoy Live 150 Delayed Hold (4,800t)',
      category: 'delayed_reserve_commit' as const,
      scenarioId: 'v4_convoy_live_150',
      opponent: 'daring-v1' as const,
      friendlyGeneral: 'disciplined-v1' as const,
      seed: 132_100_041,
      pauseTick: 360,
      shortTermTick: 900,
      horizonTick: 4800,
      keyFormationId: 'side0_rearguard',
      candidateOrders: [
        { tick: 360, formationId: 'side0_rearguard', order: 'hold' as const, decisiveTrigger: true },
      ],
      obviousAlternativeOrders: [
        { tick: 360, formationId: 'side0_rearguard', order: 'release' as const },
      ],
    };

    const ev = evaluateD64SurpriseCandidate(fastCandidate, { nearbyOffsets: [1, 2] });
    expect(ev.checks).toHaveLength(5);
    expect(ev.antiExploitAudit.noScoringExploit).toBe(true);
    expect(ev.antiExploitAudit.noHiddenKnowledge).toBe(true);
    expect(ev.antiExploitAudit.noScriptedMoves).toBe(true);
    expect(ev.antiExploitAudit.preDecisionDigestMatched).toBe(true);
    expect(ev.antiExploitAudit.allOrdersLegalDirectives).toBe(true);
    expect(ev.antiExploitAudit.ownSideOnlyTargets).toBe(true);
    expect(ev.antiExploitAudit.fogViewVerified).toBe(true);
    expect(['robust_surprise', 'promising_partial', 'fell_apart']).toContain(ev.verdict);
  }, 120_000);

  it('uses zero process.env flags across all D64 source files', () => {
    const dir = resolve('packages/simulation-core/src/v4/ch5/d64_ai_gaps');
    for (const file of ['types.ts', 'd54_mlpRefusals.ts', 'd55_adaptiveForesight.ts', 'd58_deepSurpriseHunt.ts', 'index.ts']) {
      const content = readFileSync(resolve(dir, file), 'utf8');
      expect(content.includes('process.env')).toBe(false);
    }
  });
});
