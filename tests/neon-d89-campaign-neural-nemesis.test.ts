import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  D84_ATTENTION_MEMORY_TRAINED_DIGEST,
  D89_DEV_SEEDS,
  D89_INITIAL_ROSTER,
  D89_MLP_V4_PARAM_COUNT,
  D89_SEALED_SEEDS,
  assertD89Seed,
  auditLawfulObservation,
  createLawfulNemesisObservation,
  createMulberry32,
  getNemesisMetadata,
  getSharedMlpRefusalGateV4,
  runAshfordCampaign,
  runD89Benchmark,
} from '../packages/simulation-core/src/v4/d89_campaign_neural_nemesis/index.js';

describe('BattleLab Delivery 89 — Ashford Valley 8-Day Campaign vs Trained Neural Nemesis + MLP v4 Refusal Gate', () => {
  it('enforces D89 seed partition and rejects Astra 67M-69.99M seeds', () => {
    expect(() => assertD89Seed(157_001_003, 'dev')).not.toThrow();
    expect(() => assertD89Seed(157_851_019, 'sealed')).not.toThrow();
    expect(() => assertD89Seed(67_500_000)).toThrow(/Astra/i);
    expect(() => assertD89Seed(69_999_999)).toThrow(/Astra/i);
    expect(() => assertD89Seed(156_999_999)).toThrow(/outside allowed range/i);
    expect(() => assertD89Seed(158_000_000)).toThrow(/outside allowed range/i);
    expect(() => assertD89Seed(157_851_019, 'dev')).toThrow(/Expected dev seed/i);
    expect(() => assertD89Seed(157_001_003, 'sealed')).toThrow(/Expected sealed seed/i);
  });

  it('loads exact D84 attention_memory_trained (495 params) and D83 MlpRefusalGateV4 (462 params)', () => {
    const nemesis = getNemesisMetadata();
    expect(nemesis.model).toBe('attention_memory_trained');
    expect(nemesis.paramCount).toBe(495);
    expect(nemesis.weightDigest).toBe(D84_ATTENTION_MEMORY_TRAINED_DIGEST);

    const gate = getSharedMlpRefusalGateV4();
    expect(gate.paramCount).toBe(462);
    expect(D89_MLP_V4_PARAM_COUNT).toBe(462);
    expect(gate.refuseThreshold).toBe(0.53);
    expect(gate.checkpointSha256).toBe(
      '4320e491936d19b1e19f1a4b46b0b0eb4faed7131c2dc298d59e473a565d7cb8',
    );
    expect(gate.calibration.macroTheaterValF1).toBeGreaterThan(0.95);
  });

  it('enforces zero fog leakage and detects forbidden leaked fields', () => {
    const rng = createMulberry32(157_012_345);
    const lawfulObs = createLawfulNemesisObservation({
      day: 1,
      phase: 1,
      totalPhases: 6,
      theaterId: 'v3_contested_ridge',
      enemyAliveBySector: { left: 150, center: 200, right: 150 },
      enemySupply: 0.85,
      enemyMorale: 0.82,
      enemyObjectiveControl: 0.5,
      enemyRouting: 0,
      enemyReserveReady: 120,
      friendlySectorTrueCounts: { left: 160, center: 160, right: 160 },
      objectiveDelta: 0,
      rng,
    });
    expect(auditLawfulObservation(lawfulObs)).toBe(0);

    const poisonedObs = {
      ...lawfulObs,
      exactEnemyAlive: 480,
      enemyPositions: [],
    };
    expect(auditLawfulObservation(poisonedObs as typeof lawfulObs)).toBeGreaterThan(0);
  });

  it('runs the full 2x2 matrix on dev and sealed seeds with zero conservation drift and zero fog leaks', () => {
    const report = runD89Benchmark(D89_DEV_SEEDS, D89_SEALED_SEEDS);
    expect(report.totalCampaigns).toBe((D89_DEV_SEEDS.length + D89_SEALED_SEEDS.length) * 4);
    expect(report.maxConservationDrift).toBe(0);
    expect(report.totalFogLeaks).toBe(0);
    expect(report.determinismVerified).toBe(true);
    expect(report.envFlagsUsed).toBe(0);
    expect(report.v2v3DefaultsModified).toBe(false);

    // Every single campaign and every single day preserves exact initial roster
    for (const run of report.runs) {
      expect(run.initialRoster).toBe(D89_INITIAL_ROSTER);
      expect(run.maxConservationDrift).toBe(0);
      expect(run.fogLeakCount).toBe(0);
      expect(run.finalAlive + run.finalKilled + run.finalWounded + run.finalEvacuated).toBe(
        D89_INITIAL_ROSTER,
      );
      for (const day of run.days) {
        expect(day.conservation.drift).toBe(0);
        expect(
          day.conservation.alive +
            day.conservation.killed +
            day.conservation.wounded +
            day.conservation.evacuated,
        ).toBe(D89_INITIAL_ROSTER);
        expect(day.fogLeaksToday).toBe(0);
      }
    }

    // Verify mlp_v4_gate dramatically preserves veteran squads (>2x survival) and maintains >=0.80 F1 across all 2x2 cells
    for (const split of ['dev', 'sealed'] as const) {
      for (const opp of ['scripted_opponent', 'neural_nemesis'] as const) {
        const rulesCell = report.matrix.find(
          (c) => c.split === split && c.opponentMode === opp && c.gateMode === 'rules_gate',
        )!;
        const mlpCell = report.matrix.find(
          (c) => c.split === split && c.opponentMode === opp && c.gateMode === 'mlp_v4_gate',
        )!;
        expect(mlpCell.veteranSurvivalRate).toBeGreaterThan(rulesCell.veteranSurvivalRate * 2);
        expect(mlpCell.refusalF1).toBeGreaterThanOrEqual(0.8);
        if (opp === 'scripted_opponent') {
          expect(mlpCell.refusalF1).toBeGreaterThan(rulesCell.refusalF1);
        }
      }
    }
  });

  it('produces bit-exact deterministic 8-day campaign digests on replay', () => {
    const devA = runAshfordCampaign({
      seed: D89_DEV_SEEDS[2],
      split: 'dev',
      opponentMode: 'neural_nemesis',
      gateMode: 'mlp_v4_gate',
    });
    const devB = runAshfordCampaign({
      seed: D89_DEV_SEEDS[2],
      split: 'dev',
      opponentMode: 'neural_nemesis',
      gateMode: 'mlp_v4_gate',
    });
    expect(devA.digest).toBe(devB.digest);
    expect(devA.daysWon).toBe(devB.daysWon);
    expect(devA.finalAlive).toBe(devB.finalAlive);

    const sealedA = runAshfordCampaign({
      seed: D89_SEALED_SEEDS[3],
      split: 'sealed',
      opponentMode: 'neural_nemesis',
      gateMode: 'mlp_v4_gate',
    });
    const sealedB = runAshfordCampaign({
      seed: D89_SEALED_SEEDS[3],
      split: 'sealed',
      opponentMode: 'neural_nemesis',
      gateMode: 'mlp_v4_gate',
    });
    expect(sealedA.digest).toBe(sealedB.digest);
    expect(sealedA.maxConservationDrift).toBe(0);
    expect(sealedA.fogLeakCount).toBe(0);
  });

  it('contains zero process.env reads inside d89_campaign_neural_nemesis', () => {
    const dir = join(
      process.cwd(),
      'packages/simulation-core/src/v4/d89_campaign_neural_nemesis',
    );
    const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThanOrEqual(6);
    for (const file of files) {
      const content = readFileSync(join(dir, file), 'utf8');
      expect(content).not.toContain('process.env');
    }
  });
});
