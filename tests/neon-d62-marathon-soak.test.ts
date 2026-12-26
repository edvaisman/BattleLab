import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  D62_SEED_MAX,
  D62_SEED_MIN,
  assertD62Seed,
  buildRiverValleyCampaignProbeScenario,
  buildScaledSoakScenario,
  buildWithdrawEvacScenario,
  runMarathonSoak,
} from '../packages/simulation-core/src/v4/ch5/d62_marathon_soak/index.js';

describe('Neon Delivery 62 — Marathon Soak & Memory Profile', () => {
  it('enforces the D62 seed partition [130_000_000, 130_999_999]', () => {
    expect(() => assertD62Seed(D62_SEED_MIN)).not.toThrow();
    expect(() => assertD62Seed(D62_SEED_MAX)).not.toThrow();
    expect(() => assertD62Seed(67_000_000)).toThrow(RangeError);
    expect(() => assertD62Seed(129_999_999)).toThrow(RangeError);
    expect(() => assertD62Seed(131_000_000)).toThrow(RangeError);
  });

  it('contains zero process.env references in D62 module files', () => {
    const base = resolve('packages/simulation-core/src/v4/ch5/d62_marathon_soak');
    for (const file of ['types.ts', 'soakHarness.ts', 'index.ts']) {
      const content = readFileSync(resolve(base, file), 'utf8');
      expect(content).not.toContain('process.env');
    }
  });

  it('runs a deterministic withdraw/evac soak with restore round-trip integrity', () => {
    const seed = 130_000_101;
    const scenario = buildWithdrawEvacScenario(seed);
    const report = runMarathonSoak({
      label: 'test_withdraw_evac_360',
      seed,
      ticks: 360,
      scenario,
      sampleInterval: 120,
      enableV4MovementLayer: true,
      verifyDeterminism: true,
      verifyRestoreRoundtrip: true,
    });

    expect(report.completedTicks).toBe(360);
    expect(report.allFinite).toBe(true);
    expect(report.outOfBoundsAgents).toBe(0);
    expect(report.conservationOk).toBe(true);
    expect(report.determinismMatch).toBe(true);
    expect(report.restoreRoundtripMatch).toBe(true);
    expect(report.memory.periodicSamples.length).toBe(3);
  });

  it('runs a deterministic 300-agent soak with periodic digest checks', () => {
    const seed = 130_000_201;
    const scenario = buildScaledSoakScenario(seed, 300);
    expect(scenario.formations.reduce((s, f) => s + f.count, 0)).toBe(300);

    const report = runMarathonSoak({
      label: 'test_soak_300_360',
      seed,
      ticks: 360,
      scenario,
      sampleInterval: 120,
      verifyDeterminism: true,
      verifyRestoreRoundtrip: true,
    });

    expect(report.agentCount).toBe(300);
    expect(report.allFinite).toBe(true);
    expect(report.outOfBoundsAgents).toBe(0);
    expect(report.conservationOk).toBe(report.conservationViolationCount === 0);
    expect(report.determinismMatch).toBe(true);
    expect(report.restoreRoundtripMatch).toBe(true);
    expect(report.combat.totalInitial).toBe(300);
  });

  it('builds a valid 1,200-agent soak scenario and runs a short integrity probe', () => {
    const seed = 130_000_301;
    const scenario = buildScaledSoakScenario(seed, 1200);
    const report = runMarathonSoak({
      label: 'test_soak_1200_120',
      seed,
      ticks: 120,
      scenario,
      sampleInterval: 60,
      verifyDeterminism: true,
    });

    expect(report.agentCount).toBe(1200);
    expect(report.allFinite).toBe(true);
    expect(report.outOfBoundsAgents).toBe(0);
    expect(report.conservationOk).toBe(true);
    expect(report.determinismMatch).toBe(true);
  });

  it('runs a river_valley campaign probe (ashford_valley proxy)', () => {
    const seed = 130_000_501;
    const scenario = buildRiverValleyCampaignProbeScenario(seed);
    const report = runMarathonSoak({
      label: 'test_river_valley_probe_240',
      seed,
      ticks: 240,
      scenario,
      sampleInterval: 120,
      enableV4MovementLayer: true,
      verifyDeterminism: true,
    });

    expect(report.allFinite).toBe(true);
    expect(report.outOfBoundsAgents).toBe(0);
    expect(report.conservationOk).toBe(true);
    expect(report.determinismMatch).toBe(true);
  });
});
