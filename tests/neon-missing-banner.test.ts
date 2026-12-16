import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseScenarioJson } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { blockAt, SurfaceType } from '@battlelab/terrain';

describe('D2 · The Missing Banner (Issue #51)', () => {
  it('validates both difficulties, spawns cleanly without water/block overlap, and replays deterministically', () => {
    for (const f of ['content/scenarios/neon-missing-banner/missing_banner_standard.battlelab.json', 'content/scenarios/neon-missing-banner/missing_banner_hard.battlelab.json']) {
      const parsed = parseScenarioJson(fs.readFileSync(path.resolve(process.cwd(), f), 'utf8'));
      expect(parsed.ok, f).toBe(true);
      const simA = new BattleSimulation(parsed.value!);
      const simB = new BattleSimulation(parsed.value!);
      for (let i = 0; i < simA.agentCount; i++) {
        const x = simA.kinematicsA[i * 4], z = simA.kinematicsA[i * 4 + 1];
        expect(blockAt(simA.terrain.blocks, x, z, 0.45)).toBeUndefined();
        expect(simA.terrain.getSurfaceAt(x, z)).not.toBe(SurfaceType.DEEP_WATER);
      }
      for (let t = 0; t < 180; t++) { simA.step(); simB.step(); }
      expect(simA.getStateDigest()).toBe(simB.getStateDigest());
    }
  });
});
