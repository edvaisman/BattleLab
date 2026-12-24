import { describe, expect, it } from 'vitest';
import {
  assertD84SeedInRange,
  ASTRA_SEED_MIN,
  countFogLeakViolations,
  createInitialMemory,
  createMulberry32,
  D84_COMMANDER_IDS,
  D84_DEV_SEED_MAX,
  D84_DEV_SEED_MIN,
  D84_SEALED_SEED_MAX,
  D84_SEALED_SEED_MIN,
  D84_THEATER_IDS,
  D84_TRAINED_COMMANDER_IDS,
  D84_TRAINED_WEIGHTS,
  DEFAULT_D84_DEV_SEEDS,
  DEFAULT_D84_SEALED_SEEDS,
  DEFAULT_D84_TRAIN_SEEDS,
  FORBIDDEN_OBSERVATION_KEYS,
  getCommanderProfile,
  runD84DevTrainer,
  runD84Match,
  runD84Tournament,
  sanitizeLawfulObservation,
  type D84RawObservation,
} from '../packages/simulation-core/src/v4/ch3/d84_trained_elo_ladder';

describe('Delivery 84 — Trained Neural Commander Elo Dethronement Benchmark', () => {
  it('enforces seed partition 152M-152.99M (final 15% sealed) and rejects Astra seeds (67M-69.99M)', () => {
    expect(() => assertD84SeedInRange(D84_DEV_SEED_MIN, 'dev')).not.toThrow();
    expect(() => assertD84SeedInRange(D84_DEV_SEED_MAX, 'dev')).not.toThrow();
    expect(() => assertD84SeedInRange(D84_SEALED_SEED_MIN, 'sealed')).not.toThrow();
    expect(() => assertD84SeedInRange(D84_SEALED_SEED_MAX, 'sealed')).not.toThrow();

    expect(() => assertD84SeedInRange(D84_SEALED_SEED_MIN, 'dev')).toThrow();
    expect(() => assertD84SeedInRange(D84_DEV_SEED_MAX, 'sealed')).toThrow();
    expect(() => assertD84SeedInRange(ASTRA_SEED_MIN)).toThrow();
    expect(() => assertD84SeedInRange(68_500_000)).toThrow();
    expect(() => assertD84SeedInRange(151_999_999)).toThrow();
    expect(() => assertD84SeedInRange(153_000_000)).toThrow();
    expect(() => assertD84SeedInRange(152_000_000.5)).toThrow();

    // Training seeds must all be strictly inside dev and disjoint from eval dev & sealed seeds.
    const trainSet = new Set(DEFAULT_D84_TRAIN_SEEDS);
    for (const s of DEFAULT_D84_TRAIN_SEEDS) {
      expect(() => assertD84SeedInRange(s, 'dev')).not.toThrow();
    }
    for (const s of DEFAULT_D84_DEV_SEEDS) {
      expect(trainSet.has(s)).toBe(false);
    }
    for (const s of DEFAULT_D84_SEALED_SEEDS) {
      expect(trainSet.has(s)).toBe(false);
      expect(() => assertD84SeedInRange(s, 'sealed')).not.toThrow();
    }
  });

  it('blocks trainer from ever accepting sealed seeds', () => {
    expect(() =>
      runD84DevTrainer({
        devTrainingSeeds: [D84_SEALED_SEED_MIN],
        teacherGenerations: 1,
        studentGenerations: 1,
        attentionGenerations: 1,
        populationSize: 2,
      }),
    ).toThrow();
  });

  it('strips all forbidden hidden/future fields and produces bit-identical decisions under secret mutation', () => {
    const baseRaw: D84RawObservation = {
      tick: 160,
      maxTicks: 480,
      theater: 'contested_ridge',
      seat: 0,
      own: {
        alive: { left: 260, center: 410, right: 250 },
        totalAlive: 920,
        deaths: 55,
        routing: 25,
        supply: 0.78,
        morale: 0.84,
        objectiveControl: 0.54,
        reserveReady: 180,
      },
      reports: [
        { sector: 'left', observedTick: 120, estimatedStrength: 245, confidence: 0.81, stalenessTicks: 40, pressureSignal: -0.05 },
        { sector: 'center', observedTick: 140, estimatedStrength: 430, confidence: 0.88, stalenessTicks: 20, pressureSignal: 0.08 },
        { sector: 'right', observedTick: 200, estimatedStrength: 999, confidence: 0.99, stalenessTicks: -40, pressureSignal: 0.99 },
      ],
      objectiveDelta: 0.08,
      theaterPhase: 'mid',
      hiddenEnemyIntent: 'push_center',
      trueEnemyStrength: { left: 100, center: 100, right: 800 },
      enemySupplySecret: 0.12,
      enemyQueuedAction: 'interdict_supply',
      futureTickReport: { observedTick: 240, sector: 'left', estimatedStrength: 10 },
    };

    const mutatedRaw: D84RawObservation = {
      ...baseRaw,
      hiddenEnemyIntent: 'flank_left',
      trueEnemyStrength: { left: 900, center: 50, right: 50 },
      enemySupplySecret: 0.99,
      enemyQueuedAction: 'coordinated_push',
      futureTickReport: { observedTick: 320, sector: 'right', estimatedStrength: 900 },
    };

    const cleanA = sanitizeLawfulObservation(baseRaw);
    const cleanB = sanitizeLawfulObservation(mutatedRaw);

    expect(countFogLeakViolations(cleanA)).toBe(0);
    expect(countFogLeakViolations(cleanB)).toBe(0);
    expect(cleanA.reports.length).toBe(2);
    expect(cleanA.reports.every((r) => r.observedTick <= cleanA.tick)).toBe(true);
    for (const k of FORBIDDEN_OBSERVATION_KEYS) {
      expect(Object.prototype.hasOwnProperty.call(cleanA, k)).toBe(false);
    }

    for (const id of D84_COMMANDER_IDS) {
      const profile = getCommanderProfile(id);
      const decA = profile.decide(cleanA, createInitialMemory(), createMulberry32(152_000_007));
      const decB = profile.decide(cleanB, createInitialMemory(), createMulberry32(152_000_007));
      expect(decA).toEqual(decB);
    }
  });

  it('maintains real non-zero dev-trained weights and zero violations on paired matches', () => {
    expect(D84_TRAINED_WEIGHTS.version).toBe('d84-v1');
    expect(D84_TRAINED_WEIGHTS.weightDigest).not.toBe('placeholder');
    for (const seed of D84_TRAINED_WEIGHTS.devTrainingSeeds) {
      expect(() => assertD84SeedInRange(seed, 'dev')).not.toThrow();
    }
    for (const id of D84_TRAINED_COMMANDER_IDS) {
      const profile = getCommanderProfile(id);
      expect(profile.isNeuralTrained).toBe(true);
      expect(profile.paramCount).toBeGreaterThan(200);
    }

    for (const theater of D84_THEATER_IDS) {
      const norm = runD84Match({
        seed: 152_001_011,
        split: 'dev',
        theater,
        seat0: 'attention_memory_trained',
        seat1: 'rules_baseline',
        pairId: `unit:${theater}`,
        isSwapped: false,
      });
      const swap = runD84Match({
        seed: 152_001_011,
        split: 'dev',
        theater,
        seat0: 'rules_baseline',
        seat1: 'attention_memory_trained',
        pairId: `unit:${theater}`,
        isSwapped: true,
      });
      expect(norm.conservationViolations).toBe(0);
      expect(norm.fogLeakViolations).toBe(0);
      expect(swap.conservationViolations).toBe(0);
      expect(swap.fogLeakViolations).toBe(0);
      expect(norm.seat0Latency.meanMs).toBeLessThan(12);
      expect(swap.seat1Latency.meanMs).toBeLessThan(12);
    }
  });

  it('is strictly deterministic across repeated tournament runs', () => {
    const devSubset = DEFAULT_D84_DEV_SEEDS.slice(0, 2);
    const sealedSubset = DEFAULT_D84_SEALED_SEEDS.slice(0, 2);
    const run1 = runD84Tournament({ devSeeds: devSubset, sealedSeeds: sealedSubset });
    const run2 = runD84Tournament({ devSeeds: devSubset, sealedSeeds: sealedSubset });

    expect(run1.dev.reportDigest).toBe(run2.dev.reportDigest);
    expect(run1.sealed.reportDigest).toBe(run2.sealed.reportDigest);
    expect(run1.dev.ladder.map((r) => [r.commanderId, r.eloMle, r.wins, r.draws, r.losses])).toEqual(
      run2.dev.ladder.map((r) => [r.commanderId, r.eloMle, r.wins, r.draws, r.losses]),
    );
    expect(run1.sealed.ladder.map((r) => [r.commanderId, r.eloMle, r.wins, r.draws, r.losses])).toEqual(
      run2.sealed.ladder.map((r) => [r.commanderId, r.eloMle, r.wins, r.draws, r.losses]),
    );
  });

  it('dethrones rules_baseline on sealed (152,850,000+) seeds with zero violations and tight seat bias', () => {
    const report = runD84Tournament();

    expect(report.envFlagsUsed).toBe(0);
    expect(report.sealedSeedsTouchedDuringTraining).toBe(0);
    expect(report.overallConservationViolations).toBe(0);
    expect(report.overallFogLeakViolations).toBe(0);

    expect(report.dev.totalMatches).toBe(540);
    expect(report.sealed.totalMatches).toBe(540);
    expect(report.dev.sideSwapFairness.pairedMatches).toBe(270);
    expect(report.sealed.sideSwapFairness.pairedMatches).toBe(270);

    // Core Delivery 84 proof: trained neural commanders AND distilled student dethrone rules_baseline on sealed.
    expect(report.dethronementSummary.sealedAllTrainedBeatsRules).toBe(true);
    expect(report.dethronementSummary.sealedBestTrainedElo).toBeGreaterThan(
      report.dethronementSummary.sealedRulesBaselineElo,
    );
    expect(report.dethronementSummary.sealedBestTrainedH2hWinRate).toBeGreaterThan(0.5);
    expect(report.dethronementSummary.sealedDistilledElo).toBeGreaterThan(
      report.dethronementSummary.sealedRulesBaselineElo,
    );
    expect(report.dethronementSummary.sealedDistilledH2hWinRate).toBeGreaterThan(0.5);

    for (const splitReport of [report.dev, report.sealed]) {
      expect(splitReport.ladder.length).toBe(6);
      expect(splitReport.perTheater.length).toBe(3);

      for (const row of splitReport.ladder) {
        expect(row.matches).toBe(180);
        expect(row.wins + row.draws + row.losses).toBe(180);
        expect(row.conservationViolations).toBe(0);
        expect(row.fogLeakViolations).toBe(0);
        expect(row.latency.meanMs).toBeLessThan(5);
      }

      for (const a of D84_COMMANDER_IDS) {
        for (const b of D84_COMMANDER_IDS) {
          const ab = splitReport.wdlMatrix[a][b];
          const ba = splitReport.wdlMatrix[b][a];
          expect(ab.wins).toBe(ba.losses);
          expect(ab.losses).toBe(ba.wins);
          expect(ab.draws).toBe(ba.draws);
          expect(ab.matches).toBe(a === b ? 0 : 36);
        }
      }

      // Strict seat-swap bias gate (< 0.04).
      expect(Math.abs(splitReport.sideSwapFairness.seat0Bias)).toBeLessThan(0.04);
    }

    expect(report.mirrorSelfPlayCheck.length).toBe(18);
    for (const m of report.mirrorSelfPlayCheck) {
      expect(m.conservationViolations).toBe(0);
      expect(m.fogLeakViolations).toBe(0);
    }
  });
});
