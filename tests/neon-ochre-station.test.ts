import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseScenarioJson } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { blockAt } from '@battlelab/terrain';
import { OchreStationLandmark } from '../packages/renderer/src/OchreStationLandmark.js';

describe('Issue #50 · C4 · Ochre Station (terracotta depot & roof clock inside district block + cart escort)', () => {
  it('builds opt-in landmark within declared bounds, disposes cleanly, and runs deterministic V3 scenario', () => {
    const lm = new OchreStationLandmark();
    expect(lm.stats.license).toBe('MIT');
    expect(lm.stats.externalAssetBytes).toBe(0);
    expect(lm.stats.triangles).toBeGreaterThan(10);
    const bounds = lm.getLocalBounds();
    expect(bounds.min.x).toBeGreaterThanOrEqual(-0.5 - 1e-4);
    expect(bounds.max.x).toBeLessThanOrEqual(0.5 + 1e-4);
    expect(bounds.min.z).toBeGreaterThanOrEqual(-0.5 - 1e-4);
    expect(bounds.max.z).toBeLessThanOrEqual(0.5 + 1e-4);
    lm.dispose();
    expect(lm.group.children).toHaveLength(0);

    const parsed = parseScenarioJson(fs.readFileSync(path.resolve(process.cwd(), 'content/scenarios/neon-ochre-station/ochre_station.battlelab.json'), 'utf8'));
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
