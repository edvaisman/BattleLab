import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseScenarioJson } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { blockAt } from '@battlelab/terrain';
import { inspectLateRomanCourierKit } from '../packages/renderer/src/LateRomanCourierKit.js';

describe('Issue #45 · Late Roman couriers kit, relay-house landmark, and junction scenario', () => {
  it('builds valid MIT procedural kit and runs deterministic V3 scenario with zero block overlaps', () => {
    const spec = inspectLateRomanCourierKit();
    expect(spec.license).toBe('MIT');
    expect(spec.externalAssetBytes).toBe(0);
    expect(spec.triangleCount).toBeGreaterThan(10);

    const raw = fs.readFileSync(path.resolve(process.cwd(), 'content/scenarios/neon-late-roman-couriers/late_roman_couriers.battlelab.json'), 'utf8');
    const parsed = parseScenarioJson(raw);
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
