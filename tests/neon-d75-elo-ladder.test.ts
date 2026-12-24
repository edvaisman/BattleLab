import { describe, expect, it } from 'vitest';
import {
  assertD75SeedInRange,
  ASTRA_SEED_MIN,
  countFogLeakViolations,
  createInitialMemory,
  createMulberry32,
  D75_COMMANDER_IDS,
  D75_DEV_SEED_MAX,
  D75_DEV_SEED_MIN,
  D75_SEALED_SEED_MAX,
  D75_SEALED_SEED_MIN,
  D75_THEATER_IDS,
  DEFAULT_D75_DEV_SEEDS,
  DEFAULT_D75_SEALED_SEEDS,
  FORBIDDEN_OBSERVATION_KEYS,
  getCommanderProfile,
  runD75Match,
  runD75Tournament,
  sanitizeLawfulObservation,
  type D75RawObservation,
} from '../packages/simulation-core/src/v4/ch3/d75_elo_ladder';

describe('Delivery 75 — Multi-Theater Commander Elo Ladder & Side-Swap Fairness', () => {
  it('enforces assigned seed range 143M-143.99M and rejects Astra seeds (67M-69.99M)', () => {
    expect(() => assertD75SeedInRange(D75_DEV_SEED_MIN, 'dev')).not.toThrow();
    expect(() => assertD75SeedInRange(D75_DEV_SEED_MAX, 'dev')).not.toThrow();
    expect(() => assertD75SeedInRange(D75_SEALED_SEED_MIN, 'sealed')).not.toThrow();
    expect(() => assertD75SeedInRange(D75_SEALED_SEED_MAX, 'sealed')).not.toThrow();

    expect(() => assertD75SeedInRange(D75_SEALED_SEED_MIN, 'dev')).toThrow();
    expect(() => assertD75SeedInRange(D75_DEV_SEED_MAX, 'sealed')).toThrow();
    expect(() => assertD75SeedInRange(ASTRA_SEED_MIN)).toThrow();
    expect(() => assertD75SeedInRange(68_500_000)).toThrow();
    expect(() => assertD75SeedInRange(142_999_999)).toThrow();
    expect(() => assertD75SeedInRange(144_000_000)).toThrow();
    expect(() => assertD75SeedInRange(143_000_000.5)).toThrow();
  });

  it('strips all forbidden hidden/future fields and produces bit-identical decisions under secret mutation', () => {
    const baseRaw: D75RawObservation = {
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

    const mutatedRaw: D75RawObservation = {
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
    // Future report at tick 200 must be dropped.
    expect(cleanA.reports.length).toBe(2);
    expect(cleanA.reports.every((r) => r.observedTick <= cleanA.tick)).toBe(true);
    for (const k of FORBIDDEN_OBSERVATION_KEYS) {
      expect(Object.prototype.hasOwnProperty.call(cleanA, k)).toBe(false);
    }

    for (const id of D75_COMMANDER_IDS) {
      const profile = getCommanderProfile(id);
      const decA = profile.decide(cleanA, createInitialMemory(), createMulberry32(143_000_007));
      const decB = profile.decide(cleanB, createInitialMemory(), createMulberry32(143_000_007));
      expect(decA).toEqual(decB);
    }
  });

  it('maintains zero conservation and zero fog-leak violations across individual paired matches', () => {
    for (const theater of D75_THEATER_IDS) {
      const norm = runD75Match({
        seed: 143_001_011,
        split: 'dev',
        theater,
        seat0: 'teacher_250k',
        seat1: 'rules_baseline',
        pairId: `unit:${theater}`,
        isSwapped: false,
      });
      const swap = runD75Match({
        seed: 143_001_011,
        split: 'dev',
        theater,
        seat0: 'rules_baseline',
        seat1: 'teacher_250k',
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

  it('is strictly deterministic across repeated runs of the full tournament', () => {
    const devSubset = DEFAULT_D75_DEV_SEEDS.slice(0, 2);
    const sealedSubset = DEFAULT_D75_SEALED_SEEDS.slice(0, 2);
    const run1 = runD75Tournament({ devSeeds: devSubset, sealedSeeds: sealedSubset });
    const run2 = runD75Tournament({ devSeeds: devSubset, sealedSeeds: sealedSubset });

    expect(run1.dev.reportDigest).toBe(run2.dev.reportDigest);
    expect(run1.sealed.reportDigest).toBe(run2.sealed.reportDigest);
    expect(run1.dev.ladder.map((r) => [r.commanderId, r.eloMle, r.wins, r.draws, r.losses])).toEqual(
      run2.dev.ladder.map((r) => [r.commanderId, r.eloMle, r.wins, r.draws, r.losses]),
    );
    expect(run1.sealed.ladder.map((r) => [r.commanderId, r.eloMle, r.wins, r.draws, r.losses])).toEqual(
      run2.sealed.ladder.map((r) => [r.commanderId, r.eloMle, r.wins, r.draws, r.losses]),
    );
  });

  it('runs the full 6-commander 3-theater paired round-robin on dev & sealed with 0 violations', () => {
    const report = runD75Tournament();

    expect(report.envFlagsUsed).toBe(0);
    expect(report.overallConservationViolations).toBe(0);
    expect(report.overallFogLeakViolations).toBe(0);

    // 6 commanders => 15 unordered pairs x 3 theaters x 6 seeds x 2 (normal+swapped) = 540 matches per split
    expect(report.dev.totalMatches).toBe(540);
    expect(report.sealed.totalMatches).toBe(540);
    expect(report.dev.sideSwapFairness.pairedMatches).toBe(270);
    expect(report.sealed.sideSwapFairness.pairedMatches).toBe(270);

    // Check WDL matrix exact symmetry and match totals
    for (const splitReport of [report.dev, report.sealed]) {
      expect(splitReport.ladder.length).toBe(6);
      expect(splitReport.perTheater.length).toBe(3);

      // Every commander plays 5 opponents x 3 theaters x 6 seeds x 2 sides = 180 matches
      for (const row of splitReport.ladder) {
        expect(row.matches).toBe(180);
        expect(row.wins + row.draws + row.losses).toBe(180);
        expect(row.conservationViolations).toBe(0);
        expect(row.fogLeakViolations).toBe(0);
        expect(row.latency.meanMs).toBeLessThan(12);
      }

      // WDL matrix antisymmetry: wins(A,B) === losses(B,A) and draws(A,B) === draws(B,A)
      for (const a of D75_COMMANDER_IDS) {
        for (const b of D75_COMMANDER_IDS) {
          const ab = splitReport.wdlMatrix[a][b];
          const ba = splitReport.wdlMatrix[b][a];
          expect(ab.wins).toBe(ba.losses);
          expect(ab.losses).toBe(ba.wins);
          expect(ab.draws).toBe(ba.draws);
          expect(ab.matches).toBe(a === b ? 0 : 36);
        }
      }

      // Seat-0 vs Seat-1 fairness bias should be strictly tight (< 0.08 absolute)
      expect(Math.abs(splitReport.sideSwapFairness.seat0Bias)).toBeLessThan(0.08);
      expect(splitReport.sideSwapFairness.maxCommanderSeatBiasAbs).toBeLessThan(0.15);
    }

    // Mirror self-play check: exact symmetry => near-zero scoreDelta and 0 violations
    expect(report.mirrorSelfPlayCheck.length).toBe(18);
    for (const m of report.mirrorSelfPlayCheck) {
      expect(m.conservationViolations).toBe(0);
      expect(m.fogLeakViolations).toBe(0);
    }
  });
});
