import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import type * as ThreeNS from 'three';
const THREE: typeof ThreeNS = createRequire(new URL('../packages/renderer/package.json', import.meta.url))('three');
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { GatehouseArt, classifyFortState } from '../packages/renderer/src/GatehouseArt.js';

describe('Modular Gatehouse Art & Tower Caps (Issue #34C)', () => {
  it('renders dressed stone arch, timber relief, painted crest, and tower caps for closed/worn/open states and clears passage on breach + seek', () => {
    const sim = new BattleSimulation(createMission('court'), false);
    const digestBefore = sim.getStateDigest();
    const gate = sim.terrain.fortifications.find((f) => f.isGate)!;
    const tower = sim.terrain.fortifications.find((f) => f.isTower)!;
    expect(gate).toBeDefined();
    expect(tower).toBeDefined();

    const art = new GatehouseArt();
    art.update(sim.terrain, '#2754a2');
    expect(classifyFortState(gate)).toBe('closed');
    expect(art.stats.closedGates).toBeGreaterThanOrEqual(1);
    expect(art.stats.towers).toBeGreaterThanOrEqual(1);
    const closedDrawCalls = art.stats.drawCalls;
    expect(closedDrawCalls).toBeGreaterThan(0);

    // Worn state (< 72% HP, not breached)
    gate.hp = gate.maxHp * 0.5;
    art.update(sim.terrain, '#2754a2');
    expect(classifyFortState(gate)).toBe('worn');
    expect(art.stats.wornGates).toBeGreaterThanOrEqual(1);

    // Open/breached state: central doorway floor must be visibly clear (no blocking meshes near gate center)
    gate.hp = 0;
    gate.breached = true;
    tower.hp = 0;
    tower.breached = true;
    art.update(sim.terrain, '#2754a2');
    expect(classifyFortState(gate)).toBe('open');
    expect(art.stats.openGates).toBeGreaterThanOrEqual(1);
    expect(art.stats.drawCalls).toBeLessThan(closedDrawCalls);

    art.group.updateMatrixWorld(true);
    const gateGroup = art.group.children.find((c) => c.name.includes(`#${gate.id} (open)`))!;
    expect(gateGroup).toBeDefined();
    for (const child of gateGroup.children) {
      const box = new THREE.Box3().setFromObject(child);
      const centerDist = Math.hypot((box.min.x + box.max.x) * 0.5 - gate.centerX, (box.min.z + box.max.z) * 0.5 - gate.centerZ);
      // Every breached jamb stub stays at the outer flanks, never blocking the central passage
      expect(centerDist).toBeGreaterThan(gate.length * 0.25);
    }

    // Rewind / seek back to intact closed state: restores exact closed geometry cleanly with no floating trim
    gate.hp = gate.maxHp;
    gate.breached = false;
    tower.hp = tower.maxHp;
    tower.breached = false;
    art.update(sim.terrain, '#2754a2');
    expect(art.stats.drawCalls).toBe(closedDrawCalls);
    expect(sim.getStateDigest()).toBe(digestBefore);

    art.dispose();
    expect(art.group.children).toHaveLength(0);
  });
});
