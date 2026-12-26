import { describe, expect, it } from 'vitest';
import { contestedRidge } from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  LifecycleState,
  unpackLifecycle,
  withLifecycle,
} from '@battlelab/simulation-core';
import { auditConservation } from '../packages/simulation-core/src/v4/s3/reliability/redTeam.js';
import {
  D73_THEATERS,
  assertD73Seed,
  makeD73TheaterScenario,
  runD73TheaterSoak,
  runD73WorkerParity,
} from '../packages/simulation-core/src/v4/s5/d73_soak_worker_parity/index.js';

describe('BattleLab Delivery 73: Multi-Theater 10k Soak & Web Worker Protocol Parity', () => {
  it('enforces D73 seed partition (141,000,000–141,999,999) and blocks Astra seeds', () => {
    expect(assertD73Seed(141_000_000)).toBe('dev');
    expect(assertD73Seed(141_849_999)).toBe('dev');
    expect(assertD73Seed(141_850_000)).toBe('sealed');
    expect(assertD73Seed(141_999_999)).toBe('sealed');
    expect(() => assertD73Seed(67_000_000)).toThrow();
    expect(() => assertD73Seed(69_999_999)).toThrow();
    expect(() => assertD73Seed(140_999_999)).toThrow();
    expect(() => assertD73Seed(142_000_000)).toThrow();
  });

  it('D65 fix: simultaneous lethal hits and routing death conserve alive + deaths === initial', () => {
    const sim = BattleSimulation.forV4(makeD73TheaterScenario('open_plains', 60, 141_000_001), false);
    const applyDamage = (
      sim as unknown as {
        applyDamage: (victimIdx: number, damage: number, killerIdx: number, killerForm: unknown) => void;
      }
    ).applyDamage.bind(sim);

    const vicForm = sim.formations[0];
    const killerForm = sim.formations[sim.formations.length - 1];
    const initAlive = vicForm.aliveCount;
    const initDeaths = vicForm.deaths;

    // Simultaneous lethal hits on agent 0
    applyDamage(0, 10_000, killerForm.startAgentIdx, killerForm);
    applyDamage(0, 10_000, -1, killerForm);
    applyDamage(0, 10_000, -1, killerForm);

    expect(unpackLifecycle(sim.identityPacked[0])).toBe(LifecycleState.DYING);
    expect(vicForm.deaths).toBe(initDeaths + 1);
    expect(vicForm.aliveCount).toBe(initAlive - 1);

    // Routing agent death atomically decrements routingCount
    sim.identityPacked[1] = withLifecycle(sim.identityPacked[1], LifecycleState.ROUTING);
    vicForm.routingCount = 1;
    applyDamage(1, 10_000, -1, killerForm);
    expect(vicForm.routingCount).toBe(0);
    expect(vicForm.deaths).toBe(initDeaths + 2);
    expect(vicForm.aliveCount).toBe(initAlive - 2);
    expect(auditConservation(sim).ok).toBe(true);
  });

  it('preserves bit-exact V3 contestedRidge(133000010) digest at tick 200', () => {
    const sim = new BattleSimulation(contestedRidge(133_000_010), false);
    for (let t = 0; t < 200; t++) sim.step(1 / 20, false);
    expect(sim.getStateDigest()).toBe('261fe2f9743dce02');
    expect(sim.getStateHash()).toBe('65104672');
  }, 30_000);

  it('maintains 0 conservation violations and 0 NaN/Inf/OOB across 3 theaters at 300 agents (dev + sealed)', () => {
    for (let i = 0; i < D73_THEATERS.length; i++) {
      const theater = D73_THEATERS[i];
      for (const seed of [141_000_100 + i, 141_850_100 + i]) {
        const res = runD73TheaterSoak({ theater, agents: 300, ticks: 200, seed });
        expect(res.conservation.ok, `${theater} seed=${seed}`).toBe(true);
        expect(res.conservation.totalViolations).toBe(0);
        expect(res.conservation.trueDeadMismatchTicks).toBe(0);
        expect(res.spatial.nonFiniteTotal).toBe(0);
        expect(res.spatial.outOfBoundsTotal).toBe(0);
      }
    }
  }, 60_000);

  it('maintains 0 conservation violations and 0 NaN/Inf/OOB across 3 theaters at 3,000 agents', () => {
    for (let i = 0; i < D73_THEATERS.length; i++) {
      const theater = D73_THEATERS[i];
      const res = runD73TheaterSoak({
        theater,
        agents: 3000,
        ticks: 60,
        seed: 141_000_300 + i,
      });
      expect(res.conservation.ok, `${theater} 3k`).toBe(true);
      expect(res.conservation.totalViolations).toBe(0);
      expect(res.conservation.trueDeadMismatchTicks).toBe(0);
      expect(res.spatial.nonFiniteTotal).toBe(0);
      expect(res.spatial.outOfBoundsTotal).toBe(0);
    }
  }, 60_000);

  it('proves bit-exact structured-clone Web Worker protocol round-trip parity & backpressure bounds', () => {
    const cases: Array<[typeof D73_THEATERS[number], number, number]> = [
      ['open_plains', 300, 141_000_501],
      ['river_crossing', 300, 141_850_502],
      ['hilltop_fortress', 300, 141_000_503],
      ['open_plains', 3000, 141_850_504],
    ];
    for (const [theater, agents, seed] of cases) {
      const res = runD73WorkerParity({
        theater,
        agents,
        seed,
        ticks: agents >= 3000 ? 40 : 80,
        checkpointTick: agents >= 3000 ? 20 : 40,
        maxInFlightFrames: 2,
        digestInterval: 10,
      });
      expect(res.bitExactDigestMatch, `${theater} n=${agents}`).toBe(true);
      expect(res.bitExactHashMatch, `${theater} n=${agents}`).toBe(true);
      expect(res.checkpointRestoreDigestMatch, `${theater} n=${agents}`).toBe(true);
      expect(res.perIntervalMismatches).toBe(0);
      expect(res.transferStats.backpressureBounded).toBe(true);
      expect(res.transferStats.maxInFlightObserved).toBeLessThanOrEqual(2);
      expect(res.transferStats.framesRecycled).toBe(res.transferStats.framesSent);
    }
  }, 60_000);
});
