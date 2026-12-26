import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ASSUMPTIONS,
  contestedRidge,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  LifecycleState,
  unpackLifecycle,
  withLifecycle,
} from '@battlelab/simulation-core';
import { auditConservation } from '../packages/simulation-core/src/v4/s3/reliability/redTeam.js';

function makeScaledScenario(
  seed: number,
  totalAgents: number,
  preset: 'open_plains' | 'river_crossing',
): ScenarioV1 {
  const half = Math.floor(totalAgents / 2);
  const inf = Math.floor(half * 0.6);
  const arch = half - inf;
  return {
    schemaVersion: 1,
    id: `d65_${preset}_${totalAgents}_${seed}`,
    name: `D65 Conservation ${preset} (${totalAgents})`,
    description: 'Conservation invariant verification scenario for Neon Delivery 65',
    era: 'medieval',
    seed,
    terrain: {
      preset,
      size: 'large',
      seed: seed % 99_999,
      hillHeight: 0.2,
      forestDensity: 0.12,
      riverWidth: preset === 'river_crossing' ? 0.5 : 0,
      fortificationStrength: 0,
    },
    armies: [
      { id: 0, name: 'Blue', factionId: 'high_medieval', primaryColor: '#2563eb', secondaryColor: '#bfdbfe' },
      { id: 1, name: 'Red', factionId: 'steppe_nomads', primaryColor: '#dc2626', secondaryColor: '#fecaca' },
    ],
    formations: [
      {
        id: 'b_inf',
        name: 'Blue Infantry',
        armyId: 0,
        unitType: 'sword_cohort',
        count: inf,
        x: -30,
        z: 0,
        facing: Math.PI / 2,
        shape: 'line',
        stance: 'advance',
      },
      {
        id: 'b_arch',
        name: 'Blue Archers',
        armyId: 0,
        unitType: 'archers',
        count: arch,
        x: -55,
        z: 0,
        facing: Math.PI / 2,
        shape: 'line',
        stance: 'skirmish',
      },
      {
        id: 'r_inf',
        name: 'Red Infantry',
        armyId: 1,
        unitType: 'sword_cohort',
        count: inf,
        x: 30,
        z: 0,
        facing: -Math.PI / 2,
        shape: 'line',
        stance: 'advance',
      },
      {
        id: 'r_arch',
        name: 'Red Archers',
        armyId: 1,
        unitType: 'archers',
        count: arch,
        x: 55,
        z: 0,
        facing: -Math.PI / 2,
        shape: 'line',
        stance: 'skirmish',
      },
    ],
    assumptions: { ...DEFAULT_ASSUMPTIONS },
  };
}

describe('Neon D65: Upstream Death & Alive-Count Conservation Fix', () => {
  it('synthetic simultaneous lethal hits count exactly 1 death and decrement aliveCount immediately', () => {
    const sim = BattleSimulation.forV4(makeScaledScenario(133000100, 40, 'open_plains'), false);
    const victimIdx = 0;
    const vicForm = sim.formations[0];
    const initialAlive = vicForm.aliveCount;
    const initialDeaths = vicForm.deaths;
    const killerForm = sim.formations[2];
    const applyDamage = (
      sim as unknown as {
        applyDamage: (victimIdx: number, damage: number, killerIdx: number, killerForm: unknown) => void;
      }
    ).applyDamage.bind(sim);

    // Simultaneous lethal hits in the same tick (e.g. melee + arrow + siege splash)
    applyDamage(victimIdx, 10_000, sim.formations[2].startAgentIdx, killerForm);
    applyDamage(victimIdx, 10_000, -1, killerForm);
    applyDamage(victimIdx, 10_000, -1, killerForm);

    expect(unpackLifecycle(sim.identityPacked[victimIdx])).toBe(LifecycleState.DYING);
    expect(vicForm.deaths).toBe(initialDeaths + 1);
    expect(vicForm.aliveCount).toBe(initialAlive - 1);
    expect(vicForm.aliveCount + vicForm.deaths).toBe(vicForm.initialCount);
    expect(auditConservation(sim).ok).toBe(true);
  });

  it('decrements routingCount atomically when a ROUTING agent dies', () => {
    const sim = BattleSimulation.forV4(makeScaledScenario(133000101, 40, 'open_plains'), false);
    const victimIdx = 0;
    const vicForm = sim.formations[0];
    sim.identityPacked[victimIdx] = withLifecycle(sim.identityPacked[victimIdx], LifecycleState.ROUTING);
    vicForm.routingCount = 1;
    const applyDamage = (
      sim as unknown as {
        applyDamage: (victimIdx: number, damage: number, killerIdx: number, killerForm: unknown) => void;
      }
    ).applyDamage.bind(sim);

    applyDamage(victimIdx, 10_000, -1, sim.formations[2]);
    expect(vicForm.routingCount).toBe(0);
    expect(vicForm.deaths).toBe(1);
    expect(vicForm.aliveCount).toBe(vicForm.initialCount - 1);
    expect(auditConservation(sim).ok).toBe(true);
  });

  it('preserves 0 conservation violations every tick across open_plains and river_crossing soaks (dev + sealed)', () => {
    const cases: Array<['open_plains' | 'river_crossing', number, number]> = [
      ['open_plains', 300, 133000001],
      ['open_plains', 300, 133850001],
      ['open_plains', 1200, 133000002],
      ['open_plains', 1200, 133850002],
      ['open_plains', 2400, 133000004],
      ['open_plains', 2400, 133850004],
      ['river_crossing', 300, 133000003],
      ['river_crossing', 300, 133850003],
    ];
    for (const [preset, agents, seed] of cases) {
      const sim = BattleSimulation.forV4(makeScaledScenario(seed, agents, preset), false);
      for (let t = 1; t <= 400; t++) {
        sim.step(1 / 20, false);
        const audit = auditConservation(sim);
        if (!audit.ok) {
          throw new Error(
            `${preset} n=${agents} seed=${seed} tick=${sim.tick}: ${audit.violations.slice(0, 3).join('; ')}`,
          );
        }
        let trueDead = 0;
        for (let i = 0; i < sim.agentCount; i++) {
          const life = unpackLifecycle(sim.identityPacked[i]);
          if (life > LifecycleState.ROUTING && life !== LifecycleState.WITHDRAWN) trueDead++;
        }
        const sumDeaths = sim.formations.reduce((acc, f) => acc + f.deaths, 0);
        expect(sumDeaths).toBe(trueDead);
      }
    }
  }, 60_000);

  it('preserves bit-exact V3 contestedRidge digest on seed 133000010 at tick 200', () => {
    const sim = new BattleSimulation(contestedRidge(133000010), false);
    for (let t = 0; t < 200; t++) sim.step(1 / 20, false);
    expect(sim.getStateDigest()).toBe('261fe2f9743dce02');
    expect(sim.getStateHash()).toBe('65104672');
  }, 30_000);
});
