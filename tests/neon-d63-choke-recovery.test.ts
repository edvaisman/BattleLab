import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildD63Scenario,
  createAllEnabledD63Features,
  createAllEnabledPrimitives,
  createDisabledD63Features,
  createDisabledPrimitives,
  DEFAULT_D63_RECOVERY_CONFIG,
  runD63BeforeAfter,
  runD63Simulation,
  type ScenarioKind,
} from '../packages/simulation-core/src/v4/ch5/d63_choke_recovery/index.js';

const DEV_SEEDS = [131000101, 131000202, 131000303, 131000404, 131000505];
const SEALED_SEEDS = [131850101, 131850202, 131850303];
const SCENARIOS: ScenarioKind[] = ['clear_road', 'choke_point', 'road_cut_after_departure'];

describe('Delivery 63 — Choke-Point Throughput & Engineer Convoy Recovery', () => {
  it('guarantees bit-exact no-op control (enabled: false vs all primitives and D63 OFF)', () => {
    for (const scenario of SCENARIOS) {
      const seed = DEV_SEEDS[0];
      const offCfg = buildD63Scenario(scenario, seed, {
        enabled: false,
        primitives: createAllEnabledPrimitives(),
        d63Features: createAllEnabledD63Features(),
      });
      const disabledCfg = buildD63Scenario(scenario, seed, {
        enabled: true,
        primitives: createDisabledPrimitives(),
        d63Features: createDisabledD63Features(),
      });
      const offRes = runD63Simulation(scenario, offCfg, 'noop_off');
      const disabledRes = runD63Simulation(scenario, disabledCfg, 'all_disabled');
      expect(offRes.digest).toBe(disabledRes.digest);
      expect(offRes.metrics).toEqual(disabledRes.metrics);
    }
  });

  it('reproduces D48 baseline failures on choke_point and road_cut_after_departure', () => {
    const choke = runD63BeforeAfter('choke_point', DEV_SEEDS[0]).before;
    expect(choke.metrics.success).toBeLessThanOrEqual(0.5);
    expect(choke.metrics.bridgeHolds).toBeGreaterThan(1000);

    const roadCut = runD63BeforeAfter('road_cut_after_departure', DEV_SEEDS[0]).before;
    expect(roadCut.metrics.success).toBeCloseTo(5 / 6, 3);
    expect(roadCut.metrics.allArrived).toBe(false);
    expect(roadCut.metrics.engineerJobsCleared).toBe(0);
  });

  it('improves choke_point success and drastically cuts bridgeHolds and stoppages with alternate-ford + multi-file scheduling', () => {
    for (const seed of DEV_SEEDS) {
      const { before, after } = runD63BeforeAfter('choke_point', seed);
      expect(after.metrics.success).toBeGreaterThan(before.metrics.success);
      expect(after.metrics.success).toBe(1);
      expect(after.metrics.bridgeHolds).toBeLessThan(before.metrics.bridgeHolds * 0.25);
      expect(after.metrics.stoppages).toBeLessThan(before.metrics.stoppages * 0.25);
      expect(after.metrics.fordDispatches).toBeGreaterThan(0);
    }
  });

  it('recovers halted convoy via engineers in road_cut_after_departure and reaches 1.0000 success', () => {
    for (const seed of DEV_SEEDS) {
      const { before, after } = runD63BeforeAfter('road_cut_after_departure', seed);
      expect(before.metrics.success).toBeCloseTo(5 / 6, 3);
      expect(after.metrics.success).toBe(1);
      expect(after.metrics.allArrived).toBe(true);
      expect(after.metrics.engineerJobsCleared).toBe(1);
      expect(after.metrics.engineerWorkTicks).toBeGreaterThan(0);
      expect(after.engineerJobs).toHaveLength(1);
      expect(after.engineerJobs[0].permanentlyCleared).toBe(true);
      expect(after.engineerJobs[0].status).toBe('cleared');
    }
  });

  it('preserves partial engineer progress during interruption and distant threat slowdown before permanent clearance', () => {
    const cfg = buildD63Scenario('road_cut_after_departure', DEV_SEEDS[2], {
      enabled: true,
      primitives: createAllEnabledPrimitives(),
      d63Features: createAllEnabledD63Features(),
      recovery: {
        ...DEFAULT_D63_RECOVERY_CONFIG,
        engineerRequiredWork: 40,
        engineerWorkRate: 1.0,
        engineerThreatMultiplier: 0.5,
        threatWindow: { startTick: 60, endTick: 69, reason: 'distant_skirmishers' },
        interruptWindow: { startTick: 70, endTick: 84, reason: 'direct_enemy_contact' },
      },
    });
    const res = runD63Simulation('road_cut_after_departure', cfg, 'interrupt_test');
    expect(res.metrics.success).toBe(1);
    expect(res.metrics.allArrived).toBe(true);
    expect(res.metrics.engineerInterrupts).toBe(1);
    expect(res.metrics.engineerThreatTicks).toBe(10);

    const job = res.engineerJobs[0];
    expect(job.permanentlyCleared).toBe(true);
    expect(job.interruptCount).toBe(1);
    const interruptedEvt = job.events.find((e) => e.event === 'interrupted');
    const resumedEvt = job.events.find((e) => e.event === 'resumed');
    expect(interruptedEvt).toBeDefined();
    expect(resumedEvt).toBeDefined();
    expect(interruptedEvt!.progress).toBeGreaterThan(0);
    expect(resumedEvt!.progress).toBe(interruptedEvt!.progress);
  });

  it('maintains deterministic repeatability on identical seeds', () => {
    for (const scenario of SCENARIOS) {
      const r1 = runD63BeforeAfter(scenario, DEV_SEEDS[1]).after;
      const r2 = runD63BeforeAfter(scenario, DEV_SEEDS[1]).after;
      expect(r1.digest).toBe(r2.digest);
      expect(r1.metrics).toEqual(r2.metrics);
    }
  });

  it('passes on all 3 sealed seeds (131850101-131850303)', () => {
    for (const seed of SEALED_SEEDS) {
      const choke = runD63BeforeAfter('choke_point', seed);
      expect(choke.after.metrics.success).toBe(1);
      expect(choke.after.metrics.bridgeHolds).toBeLessThan(choke.before.metrics.bridgeHolds);

      const roadCut = runD63BeforeAfter('road_cut_after_departure', seed);
      expect(roadCut.after.metrics.success).toBe(1);
      expect(roadCut.after.metrics.engineerJobsCleared).toBe(1);
    }
  });

  it('contains zero process.env references in the D63 module', () => {
    const dir = join(process.cwd(), 'packages/simulation-core/src/v4/ch5/d63_choke_recovery');
    const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const content = readFileSync(join(dir, f), 'utf8');
      expect(content).not.toContain('process.env');
    }
  });
});
