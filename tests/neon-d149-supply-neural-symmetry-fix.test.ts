import { describe, expect, it } from 'vitest';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import {
  D149_SEED_MAX,
  D149_SEED_MIN,
  assertD149Seed,
  runD149SupplyMirrorMatch,
} from '../packages/simulation-core/src/v4/d149_supply_neural_symmetry_fix/index.js';

describe('D149: Supply Neural Symmetry Fix (v3/tactics.ts + v3/orders.ts)', () => {
  it('enforces the D149 seed partition [218_000_000, 218_999_999]', () => {
    expect(() => assertD149Seed(D149_SEED_MIN)).not.toThrow();
    expect(() => assertD149Seed(D149_SEED_MAX)).not.toThrow();
    expect(() => assertD149Seed(D149_SEED_MIN - 1)).toThrow();
    expect(() => assertD149Seed(D149_SEED_MAX + 1)).toThrow();
    expect(() => assertD149Seed(67_000_000)).toThrow();
  });

  it('keeps tick-446 circle goal rotationally symmetric under symmetricExecution=true (v2 mirror)', () => {
    const res = runD149SupplyMirrorMatch({
      commanderId: 'attention_memory_v2',
      seed: 218_500_001,
      symmetricExecution: true,
      maxTicks: 460,
    });
    expect(Math.abs(res.tick446GoalSumX)).toBeLessThan(1e-2);
    expect(Math.abs(res.tick446GoalSumZ)).toBeLessThan(1e-2);
    expect(res.firstDivTick).toBe(-1);
  });

  it('keeps tick-446 circle goal rotationally symmetric under symmetricExecution=true (rules mirror)', () => {
    const res = runD149SupplyMirrorMatch({
      commanderId: 'rules_baseline',
      seed: 218_500_001,
      symmetricExecution: true,
      maxTicks: 460,
    });
    expect(Math.abs(res.tick446GoalSumX)).toBeLessThan(1e-2);
    expect(Math.abs(res.tick446GoalSumZ)).toBeLessThan(1e-2);
    expect(res.firstDivTick).toBe(-1);
  });

  it('keeps default symmetricExecution=false behavior unchanged (reproduces un-mirrored circle goal)', () => {
    const res = runD149SupplyMirrorMatch({
      commanderId: 'attention_memory_v2',
      seed: 218_500_001,
      symmetricExecution: false,
      maxTicks: 460,
    });
    expect(Math.abs(res.tick446GoalSumX)).toBeGreaterThan(10);
  });

  it('preserves V3 parity digest contestedRidge(133000010) tick 200 bit-for-bit', () => {
    const scenario = contestedRidge(133_000_010);
    const sim = new BattleSimulation(scenario);
    for (let i = 0; i < 200; i += 1) {
      sim.step(undefined, false);
    }
    expect(sim.getStateDigest()).toBe('261fe2f9743dce02');
  });
});
