import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseScenarioJson, type ScenarioV1 } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { SurfaceType } from '@battlelab/terrain';

const DIR = path.resolve(process.cwd(), 'content/scenarios/neon-stonebridge');

function load(file: string): ScenarioV1 {
  const parsed = parseScenarioJson(fs.readFileSync(path.join(DIR, file), 'utf8'));
  expect(parsed.ok, `${file}: ${parsed.ok ? '' : parsed.errors.join('; ')}`).toBe(true);
  return parsed.value!;
}

describe('A1 · Stonebridge Fair (Issue #48)', () => {
  it('imports both bridge and ford comparisons, keeps all 290 agents dry at spawn, and proves crossing progress and replay determinism', () => {
    const bridge = load('stonebridge_fair_bridge.battlelab.json');
    const ford = load('stonebridge_fair_ford.battlelab.json');

    expect(bridge.id).not.toBe(ford.id);
    expect(bridge.seed).toBe(ford.seed);
    expect(bridge.terrain).toEqual(ford.terrain);
    expect(bridge.armies).toEqual(ford.armies);
    expect(bridge.mission!.seconds).toBe(ford.mission!.seconds);
    expect(bridge.mission!.radius).toBe(ford.mission!.radius);
    expect(bridge.mission!.x).toBe(0);
    expect(ford.mission!.x).toBe(-94);

    for (const sc of [bridge, ford]) {
      const simA = new BattleSimulation(sc);
      const simB = new BattleSimulation(sc);

      // Every single spawned agent must start clear of water
      for (let i = 0; i < simA.agentCount; i++) {
        const x = simA.kinematicsA[i * 4];
        const z = simA.kinematicsA[i * 4 + 1];
        const surf = simA.terrain.getSurfaceAt(x, z);
        expect(surf).not.toBe(SurfaceType.DEEP_WATER);
        expect(surf).not.toBe(SurfaceType.SHALLOW_WATER);
      }

      // Objective center must sit on dry clear ground north of the river
      const objSurf = simA.terrain.getSurfaceAt(sc.mission!.x, sc.mission!.z);
      expect(objSurf).not.toBe(SurfaceType.DEEP_WATER);
      expect(objSurf).not.toBe(SurfaceType.SHALLOW_WATER);
      expect(sc.mission!.z).toBeLessThan(simA.terrain.getRiverCenterZ(sc.mission!.x));

      for (let t = 0; t < 450; t++) {
        simA.step();
        simB.step();
      }
      expect(simA.getStateDigest()).toBe(simB.getStateDigest());

      // Prove actual crossing progress north of riverCenterZ(x)
      let crossed = 0;
      for (const f of simA.formations) {
        if (f.armyId !== 0) continue;
        for (let j = 0; j < f.initialCount; j++) {
          const id = f.startAgentIdx + j;
          const x = simA.kinematicsA[id * 4];
          const z = simA.kinematicsA[id * 4 + 1];
          if (z < simA.terrain.getRiverCenterZ(x)) crossed++;
        }
      }
      expect(crossed).toBeGreaterThan(20);
    }
  });
});
