import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import {
  assertD90SeedInSplit,
  D90_DEFAULT_MAX_TICKS,
  D90_DEV_SEED_MAX,
  D90_DEV_SEED_MIN,
  D90_DISTILLED_V2_BUNDLE,
  D90_SEALED_SEED_MAX,
  D90_SEALED_SEED_MIN,
  extractLiveLawfulObservation,
  getD90CommanderProfile,
  runLiveMatch,
  type D90BenchmarkReport,
} from '../packages/simulation-core/src/v4/d90_long_horizon_neural_sim/index.js';

describe('Delivery 90: Long-Horizon Live BattleSimulation Neural Tournament & distilled_45k_v2', () => {
  it('uses zero process.env flags across d90 module and tools', () => {
    const dirs = [
      path.resolve(process.cwd(), 'packages/simulation-core/src/v4/d90_long_horizon_neural_sim'),
      path.resolve(process.cwd(), 'tools/v4-d90'),
    ];
    for (const dir of dirs) {
      for (const entry of fs.readdirSync(dir)) {
        if (!entry.endsWith('.ts')) continue;
        const content = fs.readFileSync(path.join(dir, entry), 'utf8');
        expect(content, `found process.env in ${entry}`).not.toContain('process.env');
      }
    }
  });

  it('enforces strict D90 seed partitions and blocks Astra seeds (67M-69.99M)', () => {
    expect(() => assertD90SeedInSplit(D90_DEV_SEED_MIN, 'dev')).not.toThrow();
    expect(() => assertD90SeedInSplit(D90_DEV_SEED_MAX, 'dev')).not.toThrow();
    expect(() => assertD90SeedInSplit(D90_SEALED_SEED_MIN, 'sealed')).not.toThrow();
    expect(() => assertD90SeedInSplit(D90_SEALED_SEED_MAX, 'sealed')).not.toThrow();
    expect(() => assertD90SeedInSplit(D90_SEALED_SEED_MIN, 'dev')).toThrow();
    expect(() => assertD90SeedInSplit(D90_DEV_SEED_MAX, 'sealed')).toThrow();
    expect(() => assertD90SeedInSplit(68_000_000, 'dev')).toThrow();
    expect(() => assertD90SeedInSplit(68_000_000, 'sealed')).toThrow();
  });

  it('validates distilled_45k_v2 275-param dev-only live calibration provenance', () => {
    expect(D90_DISTILLED_V2_BUNDLE.version).toBe('d90-distilled-v2');
    expect(D90_DISTILLED_V2_BUNDLE.paramCount).toBe(275);
    expect(D90_DISTILLED_V2_BUNDLE.sealedSeedsAccessed).toBe(false);
    expect(D90_DISTILLED_V2_BUNDLE.samplesCollected).toBeGreaterThan(200);
    expect(D90_DISTILLED_V2_BUNDLE.postCalibrationAgreementWithAttention).toBeGreaterThan(
      D90_DISTILLED_V2_BUNDLE.preCalibrationAgreementWithAttention,
    );
    for (const s of D90_DISTILLED_V2_BUNDLE.devCalibrationSeeds) {
      expect(() => assertD90SeedInSplit(s, 'dev')).not.toThrow();
    }
    expect(getD90CommanderProfile('distilled_45k_v2').paramCount).toBe(275);
  });

  it('preserves V3 contestedRidge(133000010) tick 200 bit-exact parity', () => {
    const sim = new BattleSimulation(contestedRidge(133_000_010), false);
    for (let t = 0; t < 200; t += 1) {
      sim.step(undefined, false);
    }
    expect(sim.getStateDigest()).toBe('261fe2f9743dce02');
  });

  it('extracts strictly fog-safe observations insensitive to unspotted enemy mutations', () => {
    const simA = new BattleSimulation(contestedRidge(158_310_103), false);
    const simB = new BattleSimulation(contestedRidge(158_310_103), false);
    for (let t = 0; t < 10; t += 1) {
      simA.step(undefined, false);
      simB.step(undefined, false);
    }
    for (const f of simB.formations) {
      if (f.armyId === 1) {
        f.centroidX += 250;
        f.centroidZ -= 250;
        f.morale = 0.05;
      }
    }
    const extA = extractLiveLawfulObservation(simA, 0, 'v3_contested_ridge', D90_DEFAULT_MAX_TICKS);
    const extB = extractLiveLawfulObservation(simB, 0, 'v3_contested_ridge', D90_DEFAULT_MAX_TICKS);
    expect(extA.fogLeakViolations).toBe(0);
    expect(extB.fogLeakViolations).toBe(0);
    expect(extA.observation).toEqual(extB.observation);
  });

  it('produces bit-exact deterministic replay parity and meets latency budget', () => {
    const req = {
      pairId: 'det-check',
      isSwapped: false,
      seed: 158_310_103,
      split: 'dev' as const,
      theater: 'v4_supply_lines' as const,
      seat0: 'attention_memory_trained' as const,
      seat1: 'distilled_45k_v2' as const,
      maxTicks: 400,
      decisionIntervalTicks: 100,
      decisionBudgetMs: 0.5,
    };
    const a = runLiveMatch(req);
    const b = runLiveMatch(req);
    expect(a.finalStateDigest).toBe(b.finalStateDigest);
    expect(a.outcome).toBe(b.outcome);
    expect(a.conservationViolations).toBe(0);
    expect(a.trueDeadViolations).toBe(0);
    expect(a.fogLeakViolations).toBe(0);
    expect(a.seat0Latency.medianMs).toBeLessThan(0.5);
    expect(a.seat1Latency.medianMs).toBeLessThan(0.5);
  });

  const d90ReportPath = path.resolve(process.cwd(), 'evidence/d90-long-horizon-benchmark-report.json');
  it.skipIf(!fs.existsSync(d90ReportPath))(
    'verifies D90 benchmark report invariants across all 3 theaters (dev & sealed)',
    () => {
      const reportPath = d90ReportPath;
      expect(fs.existsSync(reportPath)).toBe(true);
      const report = JSON.parse(fs.readFileSync(reportPath, 'utf8')) as D90BenchmarkReport;

    expect(report.delivery).toBe('90-long-horizon-neural-sim');
    expect(report.horizonTicks).toBeGreaterThanOrEqual(1600);
    expect(report.horizonTicks).toBeLessThanOrEqual(2000);
    expect(report.envFlagsUsed).toBe(0);
    expect(report.v3ParityCheck.exactMatch).toBe(true);
    expect(report.v3ParityCheck.actualDigest).toBe('261fe2f9743dce02');
    expect(report.replayDeterminismCheck.exactMatch).toBe(true);
    expect(report.overallConservationViolations).toBe(0);
    expect(report.overallTrueDeadViolations).toBe(0);
    expect(report.overallFogLeakViolations).toBe(0);

    for (const split of [report.dev, report.sealed]) {
      expect(split.decisiveRate).toBe(1);
      expect(split.perTheater).toHaveLength(3);
      for (const th of split.perTheater) {
        expect(th.decisiveMatches).toBe(th.matches);
        expect(th.avgTotalDeaths).toBeGreaterThan(200);
      }
      for (const row of split.ladder) {
        expect(row.latency.medianMs).toBeLessThan(0.5);
        expect(row.conservationViolations).toBe(0);
        expect(row.trueDeadViolations).toBe(0);
        expect(row.fogLeakViolations).toBe(0);
      }
    }
    expect(report.sealed.ladder[0].commanderId).toBe('attention_memory_trained');
    expect(report.sealed.ladder[0].eloMle).toBeGreaterThan(1550);
  });
});
