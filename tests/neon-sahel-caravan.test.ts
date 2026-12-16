import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseScenarioJson } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { blockAt } from '@battlelab/terrain';
import { inspectSahelCaravanKit } from '../packages/renderer/src/SahelCaravanKit.js';

describe('Issue #49 · B2 · Sahel Caravan (West African textile rider & caparisoned mount + mounted relay)', () => {
  it('builds opt-in MIT LOD0 + LOD2 fallback kit and runs deterministic V3 scenario', () => {
    const m = inspectSahelCaravanKit();
    expect(m.license).toBe('MIT');
    expect(m.externalAssetBytes).toBe(0);
    expect(m.optIn).toBe(true);
    expect(m.lod0Triangles).toBeGreaterThan(m.lod2Triangles);

    const parsed = parseScenarioJson(fs.readFileSync(path.resolve(process.cwd(), 'content/scenarios/neon-sahel-caravan/sahel_caravan.battlelab.json'), 'utf8'));
    expect(parsed.ok).toBe(true);
    const simA = new BattleSimulation(parsed.value!);
    const simB = new BattleSimulation(parsed.value!);
    for (let i = 0; i < simA.agentCount; i++) {
      expect(blockAt(simA.terrain.blocks, simA.kinematicsA[i * 4], simA.kinematicsA[i * 4 + 1], 0.45)).toBeUndefined();
    }
    for (let t = 0; t < 180; t++) { simA.step(); simB.step(); }
    expect(simA.getStateDigest()).toBe(simB.getStateDigest());
  });
});
