import { describe, expect, it } from 'vitest';
import { contestedRidge, mixedCrossing, supplyLines } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import {
  D84_TRAINED_WEIGHTS,
  D88_COMMANDER_IDS,
  D88_DEV_SEED_MAX,
  D88_DEV_SEED_MIN,
  D88_DEV_SEEDS,
  D88_SEALED_SEED_MAX,
  D88_SEALED_SEED_MIN,
  D88_SEALED_SEEDS,
  D88_SEED_MAX,
  D88_SEED_MIN,
  extractLiveLawfulObservation,
  getD88CommanderProfile,
  runLiveMatch,
  runLiveSplitTournament,
} from '../packages/simulation-core/src/v4/d88_live_neural_commander/index.js';

describe('BattleLab Delivery 88 — Live BattleSimulation Neural Commander Integration', () => {
  it('preserves exact V3 contestedRidge(133000010) tick 200 digest with D65 conservation fix', () => {
    const sim = new BattleSimulation(contestedRidge(133000010), false);
    for (let i = 0; i < 200; i += 1) sim.step();
    expect(sim.tick).toBe(200);
    expect(sim.getStateDigest()).toBe('261fe2f9743dce02');
  });

  it('enforces D88 seed partition and Astra isolation', () => {
    expect(D88_SEED_MIN).toBe(156_000_000);
    expect(D88_SEED_MAX).toBe(156_999_999);
    expect(D88_DEV_SEED_MIN).toBe(156_000_000);
    expect(D88_DEV_SEED_MAX).toBe(156_849_999);
    expect(D88_SEALED_SEED_MIN).toBe(156_850_000);
    expect(D88_SEALED_SEED_MAX).toBe(156_999_999);
    for (const s of D88_DEV_SEEDS) {
      expect(s).toBeGreaterThanOrEqual(D88_DEV_SEED_MIN);
      expect(s).toBeLessThanOrEqual(D88_DEV_SEED_MAX);
    }
    for (const s of D88_SEALED_SEEDS) {
      expect(s).toBeGreaterThanOrEqual(D88_SEALED_SEED_MIN);
      expect(s).toBeLessThanOrEqual(D88_SEALED_SEED_MAX);
    }
    expect(D84_TRAINED_WEIGHTS.weightDigest).toBe('fa98454df1197cd5');
  });

  it('extracts strictly fog-safe observations invariant to hidden unspotted enemy mutations', () => {
    const scenarios = [
      { id: 'v3_contested_ridge' as const, sc: contestedRidge(156_000_111) },
      { id: 'v3_mixed_crossing' as const, sc: mixedCrossing(156_000_222) },
      { id: 'v4_supply_lines' as const, sc: supplyLines(156_000_333) },
    ];
    for (const { id, sc } of scenarios) {
      const sim = new BattleSimulation(sc, false);
      for (let i = 0; i < 10; i += 1) sim.step();

      const before = extractLiveLawfulObservation(sim, 0, id, 1200);
      expect(before.fogLeakViolations).toBe(0);
      expect(before.unspottedEnemyGroupsExposed).toBe(0);

      // Mutate unspotted enemy formation state directly (must not leak into side 0's lawful view)
      for (const f of sim.formations) {
        if (f.armyId === 1) {
          f.centroidX += 42;
          f.centroidZ -= 37;
          f.morale = 0.11;
          f.aliveCount = Math.max(1, f.aliveCount - 50);
        }
      }

      const after = extractLiveLawfulObservation(sim, 0, id, 1200);
      expect(after.fogLeakViolations).toBe(0);
      expect(after.unspottedEnemyGroupsExposed).toBe(0);
      expect(after.observation).toEqual(before.observation);
    }
  });

  it('verifies all Drop 84 trained commanders load and meet < 0.5 ms decision latency budget', () => {
    expect(D88_COMMANDER_IDS).toContain('attention_memory_trained');
    expect(D88_COMMANDER_IDS).toContain('teacher_250k_trained');
    expect(D88_COMMANDER_IDS).toContain('distilled_45k_trained');
    expect(D88_COMMANDER_IDS).toContain('rules_baseline');

    const match = runLiveMatch({
      pairId: 'smoke-teacher-vs-attn',
      isSwapped: false,
      seed: 156_001_001,
      split: 'dev',
      theater: 'v3_contested_ridge',
      seat0: 'teacher_250k_trained',
      seat1: 'attention_memory_trained',
      maxTicks: 400,
      decisionIntervalTicks: 50,
      decisionBudgetMs: 0.5,
    });
    expect(match.conservationViolations).toBe(0);
    expect(match.trueDeadViolations).toBe(0);
    expect(match.fogLeakViolations).toBe(0);
    expect(match.seat0Latency.medianMs).toBeLessThan(0.5);
    expect(match.seat1Latency.medianMs).toBeLessThan(0.5);
    expect(getD88CommanderProfile('teacher_250k_trained').paramCount).toBe(609);
    expect(getD88CommanderProfile('distilled_45k_trained').paramCount).toBe(275);
    expect(getD88CommanderProfile('attention_memory_trained').paramCount).toBe(495);
  });

  it('guarantees bit-exact deterministic replay parity for identical seed and commanders', () => {
    const req = {
      pairId: 'det-replay',
      isSwapped: false,
      seed: 156_010_103,
      split: 'dev' as const,
      theater: 'v3_mixed_crossing' as const,
      seat0: 'attention_memory_trained' as const,
      seat1: 'distilled_45k_trained' as const,
      maxTicks: 300,
      decisionIntervalTicks: 100,
    };
    const runA = runLiveMatch(req);
    const runB = runLiveMatch(req);
    expect(runA.finalStateDigest).toBe(runB.finalStateDigest);
    expect(runA.seat0Score).toBe(runB.seat0Score);
    expect(runA.seat1Score).toBe(runB.seat1Score);
    expect(runA.conservationViolations).toBe(0);
    expect(runA.trueDeadViolations).toBe(0);
    expect(runA.fogLeakViolations).toBe(0);
  });

  it('runs paired side-swapped live matches across all 3 theaters on dev and sealed seeds with zero violations', () => {
    const dev = runLiveSplitTournament({
      split: 'dev',
      seeds: [D88_DEV_SEEDS[0]],
      maxTicks: 240,
      decisionIntervalTicks: 80,
      decisionBudgetMs: 0.5,
    });
    const sealed = runLiveSplitTournament({
      split: 'sealed',
      seeds: [D88_SEALED_SEEDS[0]],
      maxTicks: 240,
      decisionIntervalTicks: 80,
      decisionBudgetMs: 0.5,
    });

    for (const r of [dev.report, sealed.report]) {
      expect(r.totalMatches).toBe(18);
      expect(r.conservationViolations).toBe(0);
      expect(r.trueDeadViolations).toBe(0);
      expect(r.fogLeakViolations).toBe(0);
      expect(r.perTheater.map((t) => t.theater)).toEqual([
        'v3_contested_ridge',
        'v3_mixed_crossing',
        'v4_supply_lines',
      ]);
      for (const row of r.ladder) {
        if (row.isNeuralTrained) {
          expect(row.latency.medianMs).toBeLessThan(0.5);
        }
      }
    }
  }, 120_000);
});
