import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseScenarioJson } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { blockAt } from '@battlelab/terrain';

const DIR = path.resolve(process.cwd(), 'content/scenarios/neon-old-courthouse');

describe('A5 · Old Courthouse (40 vs 100 mounted courtyard · open vs double entrance) (Issue #48)', () => {
  it('validates, spawns cleanly, and replays bit-identically across both paired scenarios', () => {
    const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.battlelab.json')).sort();
    expect(files).toHaveLength(2);
    for (const f of files) {
      const parsed = parseScenarioJson(fs.readFileSync(path.join(DIR, f), 'utf8'));
      expect(parsed.ok, f).toBe(true);
      const simA = new BattleSimulation(parsed.value!);
      const simB = new BattleSimulation(parsed.value!);
      for (let i = 0; i < simA.agentCount; i++) {
        expect(blockAt(simA.terrain.blocks, simA.kinematicsA[i * 4], simA.kinematicsA[i * 4 + 1], 0.45)).toBeUndefined();
      }
      for (let t = 0; t < 180; t++) { simA.step(); simB.step(); }
      expect(simA.getStateDigest()).toBe(simB.getStateDigest());
    }
  });
});
