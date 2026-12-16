import { describe, it, expect } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import { BattlefieldTerrain, type CrossingPoint } from '@battlelab/terrain';
import { BattleSimulation, LifecycleState, unpackLifecycle } from '@battlelab/simulation-core';
import {
  buildTerrainScene,
  buildRiverCrossingLayout,
  buildRiverCrossings,
  createTimberPlankTexture,
  createAbutmentStoneTexture,
  createFordCobbleTexture,
  CROSSING_SOLID_CLEARANCE,
} from '../packages/renderer/src/index';

describe('RiverCrossingKit (V3 modular timber bridge & shallow stone ford)', () => {
  it('maps Gate bridge and flanking fords deterministically from actual terrain data', () => {
    const scenario = createMission('gate', { bridge: true });
    const terrain = new BattlefieldTerrain(scenario.terrain);
    expect(terrain.hasRiver).toBe(true);
    expect(terrain.crossings.length).toBeGreaterThanOrEqual(3);

    const layoutA = buildRiverCrossingLayout(terrain);
    const layoutB = buildRiverCrossingLayout(terrain);
    expect(layoutA).toEqual(layoutB);

    expect(layoutA.bridges.length).toBe(terrain.crossings.filter((c) => c.isBridge).length);
    expect(layoutA.fords.length).toBe(terrain.crossings.filter((c) => !c.isBridge).length);

    for (const b of layoutA.bridges) {
      expect(b.crossing.isBridge).toBe(true);
      expect(b.playableMinX).toBeCloseTo(b.crossing.x - b.crossing.width * 0.5, 6);
      expect(b.playableMaxX).toBeCloseTo(b.crossing.x + b.crossing.width * 0.5, 6);
      expect(b.deckTopY).toBeGreaterThanOrEqual(0.65);
      expect(b.deckLength).toBeCloseTo(b.crossing.length, 6);
      expect(b.postZOffsets.length).toBeGreaterThanOrEqual(5);
      expect(b.pierZOffsets.length).toBeGreaterThanOrEqual(2);
      expect(b.abutmentZOffsets.length).toBe(2);

      // Every solid structure above deck must stay strictly outside the playable corridor
      for (const s of b.aboveDeckSolids) {
        const clearsLeft = s.maxX <= b.playableMinX - CROSSING_SOLID_CLEARANCE + 1e-6;
        const clearsRight = s.minX >= b.playableMaxX + CROSSING_SOLID_CLEARANCE - 1e-6;
        expect(clearsLeft || clearsRight).toBe(true);
      }
    }

    for (const f of layoutA.fords) {
      expect(f.crossing.isBridge).toBe(false);
      expect(f.waterLevel).toBe(terrain.waterLevel);
      expect(f.playableMinX).toBeCloseTo(f.crossing.x - f.crossing.width * 0.5, 6);
      expect(f.playableMaxX).toBeCloseTo(f.crossing.x + f.crossing.width * 0.5, 6);
      expect(f.bedWidth).toBeGreaterThan(f.crossing.width);
      expect(f.bedLength).toBeGreaterThan(f.crossing.length);
      expect(f.markerPosts.length).toBe(8);
      expect(f.shoreStones.length).toBe(12);

      for (const s of f.aboveGroundSolids) {
        const clearsLeft = s.maxX <= f.playableMinX - CROSSING_SOLID_CLEARANCE + 1e-6;
        const clearsRight = s.minX >= f.playableMaxX + CROSSING_SOLID_CLEARANCE - 1e-6;
        expect(clearsLeft || clearsRight).toBe(true);
      }
    }
  });

  it('adapts cleanly to different river widths and multiple custom crossings', () => {
    const narrow = new BattlefieldTerrain({
      preset: 'river_crossing',
      size: 'medium',
      seed: 42,
      hillHeight: 0.3,
      forestDensity: 0.1,
      riverWidth: 0.25,
      fortificationStrength: 0,
    });
    const wide = new BattlefieldTerrain({
      preset: 'river_crossing',
      size: 'large',
      seed: 42,
      hillHeight: 0.3,
      forestDensity: 0.1,
      riverWidth: 0.9,
      fortificationStrength: 0,
    });

    const narrowLayout = buildRiverCrossingLayout(narrow);
    const wideLayout = buildRiverCrossingLayout(wide);
    expect(wideLayout.bridges[0].deckLength).toBeGreaterThan(narrowLayout.bridges[0].deckLength);
    expect(wideLayout.bridges[0].pierZOffsets.length).toBeGreaterThanOrEqual(
      narrowLayout.bridges[0].pierZOffsets.length,
    );

    // Multi-crossing stress test with 5 crossings of varying widths (10..26)
    const customCrossings: CrossingPoint[] = [
      { id: 'b1', x: -120, z: wide.getRiverCenterZ(-120), width: 10, length: 42, isBridge: true },
      { id: 'f1', x: -60, z: wide.getRiverCenterZ(-60), width: 16, length: 44, isBridge: false },
      { id: 'b2', x: 0, z: wide.getRiverCenterZ(0), width: 22, length: 46, isBridge: true },
      { id: 'f2', x: 65, z: wide.getRiverCenterZ(65), width: 26, length: 44, isBridge: false },
      { id: 'b3', x: 130, z: wide.getRiverCenterZ(130), width: 14, length: 40, isBridge: true },
    ];
    const mockTerrain = Object.create(wide) as BattlefieldTerrain;
    Object.defineProperty(mockTerrain, 'crossings', { value: customCrossings });

    const built = buildRiverCrossings(mockTerrain);
    expect(built.layout.bridges.length).toBe(3);
    expect(built.layout.fords.length).toBe(2);
    for (const b of built.layout.bridges) {
      for (const s of b.aboveDeckSolids) {
        expect(s.maxX <= b.playableMinX || s.minX >= b.playableMaxX).toBe(true);
      }
    }
    for (const d of built.disposables) d.dispose();
  });

  it('keeps above-deck bridge solids clear of agents following the existing solver', () => {
    const scenario = createMission('gate', { bridge: true });
    const sim = new BattleSimulation(scenario, false);
    const layout = buildRiverCrossingLayout(sim.terrain);
    const allSolids = [
      ...layout.bridges.flatMap((b) => b.aboveDeckSolids),
    ];

    let crossedBridgeAgents = 0;
    let solidIntersections = 0;
    const bridge = layout.bridges[0];

    for (let tick = 0; tick < 1000; tick++) {
      sim.step();
      if (tick % 20 !== 0) continue;
      const a = sim.kinematicsA;
      for (let i = 0; i < sim.agentCount; i++) {
        if (unpackLifecycle(sim.identityPacked[i]) !== LifecycleState.ALIVE) continue;
        const x = a[i * 4];
        const z = a[i * 4 + 1];
        if (
          Math.abs(z - bridge.crossing.z) <= bridge.crossing.length * 0.48 &&
          Math.abs(x - bridge.crossing.x) <= bridge.crossing.width * 0.5
        ) {
          crossedBridgeAgents++;
        }
        for (const s of allSolids) {
          if (x > s.minX && x < s.maxX && z > s.minZ && z < s.maxZ) {
            solidIntersections++;
          }
        }
      }
    }

    expect(crossedBridgeAgents).toBeGreaterThan(0);
    expect(solidIntersections).toBe(0);
  });

  it('preserves V2.1 fallback when disabled, mounts kit in V3, and disposes cleanly on repeated loads', () => {
    const scenario = createMission('gate', { bridge: true });
    const terrain = new BattlefieldTerrain(scenario.terrain);

    const v2Scene = buildTerrainScene(terrain, undefined, false);
    expect(v2Scene.group.getObjectByName('river_crossings_kit')).toBeUndefined();
    v2Scene.dispose();

    for (let i = 0; i < 3; i++) {
      const v3Scene = buildTerrainScene(terrain, undefined, true);
      const kit = v3Scene.group.getObjectByName('river_crossings_kit');
      expect(kit).toBeDefined();
      expect(kit!.children.length).toBeGreaterThan(0);
      v3Scene.dispose();
    }
  });

  it('produces deterministic 256x256 RGBA procedural textures', () => {
    const t1 = createTimberPlankTexture(256);
    const t2 = createTimberPlankTexture(256);
    const s1 = createAbutmentStoneTexture(256);
    const s2 = createAbutmentStoneTexture(256);
    const c1 = createFordCobbleTexture(256);
    const c2 = createFordCobbleTexture(256);

    expect(t1.image.data).toEqual(t2.image.data);
    expect(s1.image.data).toEqual(s2.image.data);
    expect(c1.image.data).toEqual(c2.image.data);
    expect((t1.image.data as Uint8Array).byteLength).toBe(256 * 256 * 4);

    for (const tex of [t1, t2, s1, s2, c1, c2]) tex.dispose();
  });
});
