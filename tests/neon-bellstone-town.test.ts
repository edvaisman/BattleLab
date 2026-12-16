import fs from 'node:fs';
import path from 'node:path';
import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { parseScenarioJson, type ScenarioV1 } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { blockAt } from '@battlelab/terrain';
import {
  buildBellHouseGeometry,
  buildClothExchangeGeometry,
  buildCourierLodgeGeometry,
} from '../packages/renderer/src/MarketBuildings.js';
import { MissionView } from '../packages/renderer/src/MissionView.js';

const SCENARIO_DIR = path.resolve(process.cwd(), 'content/scenarios/neon-bellstone');

function loadScenario(filename: string): ScenarioV1 {
  const raw = fs.readFileSync(path.join(SCENARIO_DIR, filename), 'utf8');
  const parsed = parseScenarioJson(raw);
  expect(parsed.ok, `${filename}: ${parsed.ok ? '' : parsed.errors.join('; ')}`).toBe(true);
  if (!parsed.ok || !parsed.value) throw new Error(`Failed to parse ${filename}`);
  return parsed.value;
}

function assertUnitFootprint(geom: THREE.BufferGeometry) {
  geom.computeBoundingBox();
  const box = geom.boundingBox!;
  expect(box.min.x).toBeGreaterThanOrEqual(-0.5 - 1e-5);
  expect(box.max.x).toBeLessThanOrEqual(0.5 + 1e-5);
  expect(box.min.z).toBeGreaterThanOrEqual(-0.5 - 1e-5);
  expect(box.max.z).toBeLessThanOrEqual(0.5 + 1e-5);
  expect(box.max.x - box.min.x).toBeGreaterThanOrEqual(0.98);
  expect(box.max.z - box.min.z).toBeGreaterThanOrEqual(0.98);
  expect(box.min.y).toBeLessThan(0);
  expect(box.max.y).toBeGreaterThanOrEqual(0.95);
}

describe('Bellstone Watch & North Market (Issue #41)', () => {
  it('builds Bellstone landmarks strictly within unit collision footprints and toggles bounds debug cleanly', () => {
    const bell = buildBellHouseGeometry();
    const exchange = buildClothExchangeGeometry();
    const lodge = buildCourierLodgeGeometry();

    assertUnitFootprint(bell);
    assertUnitFootprint(exchange);
    assertUnitFootprint(lodge);

    expect(bell.attributes.position.count).not.toBe(exchange.attributes.position.count);
    expect(exchange.attributes.position.count).not.toBe(lodge.attributes.position.count);

    bell.dispose();
    exchange.dispose();
    lodge.dispose();

    const sim = new BattleSimulation(loadScenario('bellstone_watch_250.battlelab.json'));
    const view = new MissionView(sim);
    expect(view.buildings.stats.variants.bell_house).toBe(1);
    expect(view.buildings.stats.variants.cloth_exchange).toBe(1);
    expect(view.buildings.stats.variants.courier_lodge).toBe(2);

    expect(view.buildings.debugBounds.visible).toBe(false);
    view.buildings.setBoundsDebug(true);
    expect(view.buildings.debugBounds.visible).toBe(true);
    expect(view.buildings.debugBounds.children).toHaveLength(24);
    view.buildings.setBoundsDebug(false);
    expect(view.buildings.debugBounds.visible).toBe(false);

    view.dispose();
    expect(view.buildings.debugBounds.children).toHaveLength(0);
  });

  it('pairs each district map with an exact open-field control having zero blocks', () => {
    const pairs: [string, string, number][] = [
      ['bellstone_watch_250.battlelab.json', 'bellstone_watch_open_control.battlelab.json', 24],
      ['north_market_peer_40v40.battlelab.json', 'north_market_peer_open_control.battlelab.json', 48],
      ['north_market_mounted_1000.battlelab.json', 'north_market_mounted_open_control.battlelab.json', 48],
    ];

    const seenIds = new Set<string>();
    for (const [districtFile, openFile, expectedBlocks] of pairs) {
      const d = loadScenario(districtFile);
      const o = loadScenario(openFile);
      expect(seenIds.has(d.id)).toBe(false);
      expect(seenIds.has(o.id)).toBe(false);
      seenIds.add(d.id);
      seenIds.add(o.id);

      expect(d.seed).toBe(o.seed);
      expect(d.terrain).toEqual(o.terrain);
      expect(d.armies).toEqual(o.armies);
      expect(d.formations).toEqual(o.formations);

      const dm = d.mission!;
      const om = o.mission!;
      expect(dm.district).toBe(true);
      expect(om.district).toBe(false);
      expect(om.expanded).toBeUndefined();
      expect({
        kind: dm.kind,
        seconds: dm.seconds,
        sustain: dm.sustain,
        x: dm.x,
        z: dm.z,
        radius: dm.radius,
        stock: dm.stock,
        opening: dm.opening,
        orders: dm.orders,
      }).toEqual({
        kind: om.kind,
        seconds: om.seconds,
        sustain: om.sustain,
        x: om.x,
        z: om.z,
        radius: om.radius,
        stock: om.stock,
        opening: om.opening,
        orders: om.orders,
      });

      const simD = new BattleSimulation(d);
      const simO = new BattleSimulation(o);
      expect(simD.terrain.blocks).toHaveLength(expectedBlocks);
      expect(simO.terrain.blocks).toHaveLength(0);

      // Confirm zero invisible blocks on open control
      const viewO = new MissionView(simO);
      expect(viewO.buildings.count).toBe(0);
      expect(viewO.buildings.stats.drawCalls).toBe(0);
      viewO.dispose();
    }
  });

  it('verifies zero spawn overlaps, objective movement progress, and bit-identical replay across all 6 scenarios', () => {
    const files = [
      'bellstone_watch_250.battlelab.json',
      'bellstone_watch_open_control.battlelab.json',
      'north_market_peer_40v40.battlelab.json',
      'north_market_peer_open_control.battlelab.json',
      'north_market_mounted_1000.battlelab.json',
      'north_market_mounted_open_control.battlelab.json',
    ];

    for (const file of files) {
      const sc = loadScenario(file);
      const simA = new BattleSimulation(sc);
      const simB = new BattleSimulation(sc);

      // Check every individual spawned agent footprint against actual collision blocks
      for (let i = 0; i < simA.agentCount; i++) {
        const x = simA.kinematicsA[i * 4];
        const z = simA.kinematicsA[i * 4 + 1];
        expect(blockAt(simA.terrain.blocks, x, z, 0.45)).toBeUndefined();
      }

      const startDist = simA.formations
        .filter((f) => f.armyId === 0)
        .reduce((acc, f) => acc + Math.hypot(f.centroidX - sc.mission!.x, f.centroidZ - sc.mission!.z), 0);

      for (let t = 0; t < 240; t++) {
        simA.step();
        simB.step();
      }

      expect(simA.tick).toBe(240);
      expect(simA.getStateDigest()).toBe(simB.getStateDigest());

      const endDist = simA.formations
        .filter((f) => f.armyId === 0)
        .reduce((acc, f) => acc + Math.hypot(f.centroidX - sc.mission!.x, f.centroidZ - sc.mission!.z), 0);
      expect(endDist).toBeLessThan(startDist);
    }
  });
});
