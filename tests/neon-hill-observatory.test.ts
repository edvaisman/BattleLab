import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseScenarioJson } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { blockAt } from '@battlelab/terrain';
import { HillObservatoryLandmark } from '../packages/renderer/src/HillObservatoryLandmark.js';

describe('Issue #50 · C3 · Hill Observatory (distant domed observatory, wind vane & survey stones + hill relay)', () => {
  it('builds opt-in landmark within declared bounds, disposes cleanly, and runs deterministic V3 scenario', () => {
    const lm = new HillObservatoryLandmark();
    expect(lm.stats.license).toBe('MIT');
    expect(lm.stats.externalAssetBytes).toBe(0);
    expect(lm.stats.triangles).toBeGreaterThan(10);
    const bounds = lm.getLocalBounds();
    expect(bounds.max.y).toBeGreaterThan(5);
    lm.dispose();
    expect(lm.group.children).toHaveLength(0);

    const parsed = parseScenarioJson(fs.readFileSync(path.resolve(process.cwd(), 'content/scenarios/neon-hill-observatory/hill_observatory.battlelab.json'), 'utf8'));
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
