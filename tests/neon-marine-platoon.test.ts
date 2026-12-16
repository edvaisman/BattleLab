import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createMission, parseScenarioJson, validateScenario } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { Crowd } from '../packages/renderer/src/Crowd.js';
import { buildMarineKit, createSquadBadgeTexture, MARINE_SQUAD_SYMBOLS } from '../packages/renderer/src/MarinePlatoonKit.js';

describe('Bellstone 01 — Marine Platoon visual family (Issue #38 / #39)', () => {
  it('builds two distinct coastal silhouette variants with 3 LODs, 32-row VAT motion, grounded feet, and 4 color-independent squad marks', () => {
    const a = buildMarineKit('marine_a');
    const b = buildMarineKit('marine_b');
    expect(a).toHaveLength(3);
    expect(b).toHaveLength(3);

    // Distinct silhouette vertex counts between variant A and B
    expect(a[0].geometry.attributes.position.count).not.toBe(b[0].geometry.attributes.position.count);

    for (const kit of [a, b]) {
      for (const m of kit) {
        const box = m.geometry.boundingBox!;
        expect(box.min.y).toBeGreaterThanOrEqual(-1e-4);
        expect(m.motion.image.height).toBe(32);
        expect(m.motion.image.width).toBe(m.geometry.attributes.position.count);
      }
      for (const m of kit) {
        m.geometry.dispose();
        m.motion.dispose();
      }
      kit[0].atlas.dispose();
    }

    // 4 distinct color-independent geometric marks
    const hashes = new Set<string>();
    for (const sym of MARINE_SQUAD_SYMBOLS) {
      const tex = createSquadBadgeTexture(sym);
      const data = tex.image.data as Uint8Array;
      let sum = 0;
      for (let i = 0; i < data.length; i += 4) sum += data[i] * ((i % 97) + 1);
      hashes.add(String(sum));
      tex.dispose();
    }
    expect(hashes.size).toBe(4);
  });

  it('opts in explicitly without altering stock default or simulation hashes, and supports fallback/toggle-off/reset', () => {
    const scenario = createMission('relay', { opponent: 'peer' });
    scenario.mission!.engine = 'command-v1';

    const simStock = new BattleSimulation(scenario, false);
    const simMarine = new BattleSimulation(scenario, false);
    const crowdStock = new Crowd();
    const crowdMarine = new Crowd();

    expect(crowdStock.getAppearanceCast()).toBe('stock');
    crowdStock.load(simStock, true);

    crowdMarine.setAppearanceCast('marine_platoon');
    expect(crowdMarine.getAppearanceCast()).toBe('marine_platoon');
    crowdMarine.load(simMarine, true);

    for (let t = 0; t < 40; t++) {
      simStock.step();
      simMarine.step();
    }
    // Bit-identical simulation state with Marine appearance enabled vs disabled
    expect(simMarine.getStateDigest()).toBe(simStock.getStateDigest());

    // Toggle back to stock & procedural fallback cleanly
    crowdMarine.setAppearanceCast('stock', simMarine);
    expect(crowdMarine.getAppearanceCast()).toBe('stock');
    expect(crowdMarine.squadMarkers.group.visible).toBe(false);
    crowdMarine.load(simMarine, false); // low-end fallback (canAnimate=false)

    crowdStock.dispose();
    crowdMarine.dispose();
  });

  it('validates the saved 40 vs 40 Marine platoon peer V3 scenario and replays bit-identically', () => {
    const raw = readFileSync('content/scenarios/neon/marine_platoon_peer.battlelab.json', 'utf8');
    const parsed = parseScenarioJson(raw);
    expect(parsed.errors).toEqual([]);
    const scenario = parsed.value!;
    expect(scenario.id).toBe('neon_marine_platoon_peer');
    expect(scenario.mission?.engine).toBe('command-v1');
    expect(validateScenario(scenario).errors).toEqual([]);

    const sim1 = new BattleSimulation(scenario, false);
    expect(sim1.agentCount).toBe(80);
    for (let i = 0; i < 120 && sim1.winnerArmyId < 0; i++) sim1.step();
    const d1 = sim1.getStateDigest();

    const sim2 = new BattleSimulation(scenario, false);
    for (let i = 0; i < sim1.tick; i++) sim2.step();
    expect(sim2.getStateDigest()).toBe(d1);
  });
});
