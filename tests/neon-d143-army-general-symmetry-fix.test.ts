import { describe, expect, it } from 'vitest';
import {
  D143_V3_PARITY_EXPECTED,
  computeD143V3ParityDigest,
  runD143MirrorMatch,
} from '../packages/simulation-core/src/v4/d143_army_general_symmetry_fix/index.js';
import { buildD142ArenaScenario } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/arenas.js';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';

describe('Delivery 143 — v3/armyGeneral.ts Tick-25 GENERAL_INITIAL_REVIEW Opt-In Symmetry Fix', () => {
  it('preserves V3 default parity contestedRidge(133000010) tick 200 bit-for-bit', () => {
    const digest = computeD143V3ParityDigest();
    expect(digest).toBe(D143_V3_PARITY_EXPECTED);
  });

  it('eliminates tick-25 GENERAL_INITIAL_REVIEW divergence on v4_true_symmetric_crossing', () => {
    const res = runD143MirrorMatch('v4_true_symmetric_crossing', 212_500_001, 'after', 40);
    expect(res.spawnMaxDx).toBe(0);
    expect(res.spawnMaxDz).toBe(0);
    expect(res.firstDivergenceTick).toBe(-1);
    expect(res.conservationViolations).toBe(0);
    expect(res.nanViolations).toBe(0);
  });

  it('eliminates tick-25 GENERAL_INITIAL_REVIEW divergence on v4_true_symmetric_supply', () => {
    const res = runD143MirrorMatch('v4_true_symmetric_supply', 212_500_001, 'after', 40);
    expect(res.spawnMaxDx).toBe(0);
    expect(res.spawnMaxDz).toBe(0);
    expect(res.firstDivergenceTick).toBe(-1);
    expect(res.conservationViolations).toBe(0);
    expect(res.nanViolations).toBe(0);
  });

  it('maintains tick-25 symmetry on v4_true_symmetric_ridge', () => {
    const res = runD143MirrorMatch('v4_true_symmetric_ridge', 212_500_001, 'after', 40);
    expect(res.spawnMaxDx).toBe(0);
    expect(res.spawnMaxDz).toBe(0);
    expect(res.firstDivergenceTick).toBe(-1);
    expect(res.conservationViolations).toBe(0);
    expect(res.nanViolations).toBe(0);
  });

  it('produces exact 180-degree mirrored tick-20 initial review goals on Crossing and Supply', () => {
    for (const arena of ['v4_true_symmetric_crossing', 'v4_true_symmetric_supply'] as const) {
      const sim = new BattleSimulation(
        buildD142ArenaScenario(arena, 212_500_001),
        false,
        undefined,
        undefined,
        undefined,
        undefined,
        true,
      );
      for (let t = 0; t <= 20; t++) sim.step();
      const f0 = sim.formations.filter((f) => f.armyId === 0);
      const f1 = sim.formations.filter((f) => f.armyId === 1);
      const groups = sim.mission!.current.groups;
      for (let k = 0; k < f0.length; k++) {
        const g0 = groups[f0[k].index];
        const g1 = groups[f1[k].index];
        expect(Math.abs(g0.goalX + g1.goalX)).toBeLessThan(1e-6);
        expect(Math.abs(g0.goalZ + g1.goalZ)).toBeLessThan(1e-6);
        expect(g0.field?.order?.task).toBe(g1.field?.order?.task);
        expect(Boolean(g0.field?.leg)).toBe(Boolean(g1.field?.leg));
      }
    }
  });
});
