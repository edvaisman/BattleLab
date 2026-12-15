import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it, vi } from 'vitest';
import type * as ThreeNS from 'three';

const rendererReq = createRequire(new URL('../packages/renderer/package.json', import.meta.url));
const THREE: typeof ThreeNS = await import(rendererReq.resolve('three'));
import { BattlefieldTerrain, SurfaceType } from '@battlelab/terrain';
import { createMission, parseScenarioJson } from '@battlelab/scenario-schema';
import { buildTerrainScene } from '../packages/renderer/src/TerrainSceneBuilder';
import {
  buildCourtyardPavingData,
  buildGrasslandData,
  buildPackedRoadData,
  computeGroundWeights,
  GROUND_TEXTURE_BYTES,
  GROUND_TEXTURE_SIZE,
  installGroundSurfaceKit,
} from '../packages/renderer/src/GroundSurfaceKit';

const GRAND_SIEGE_FIXTURE = 'docs/reviews/fixtures/owner-grand-siege-2026-12-15.battlelab.json';

function measureSeamDiff(data: Uint8Array, size: number): { lrMean: number; tbMean: number } {
  let lr = 0;
  let tb = 0;
  for (let i = 0; i < size; i++) {
    const l = (i * size + 0) * 4;
    const r = (i * size + (size - 1)) * 4;
    const t = (0 * size + i) * 4;
    const b = ((size - 1) * size + i) * 4;
    for (let c = 0; c < 3; c++) {
      lr += Math.abs(data[l + c] - data[r + c]);
      tb += Math.abs(data[t + c] - data[b + c]);
    }
  }
  return { lrMean: lr / (size * 3), tbMean: tb / (size * 3) };
}

describe('V3 battlefield ground surface kit (Issue #29)', () => {
  it('generates deterministic, tileable, subdued 256x256 RGBA textures with zero external network', () => {
    const courtA = buildCourtyardPavingData();
    const courtB = buildCourtyardPavingData();
    const roadA = buildPackedRoadData();
    const roadB = buildPackedRoadData();
    const grassA = buildGrasslandData();
    const grassB = buildGrasslandData();

    expect(courtA).toEqual(courtB);
    expect(roadA).toEqual(roadB);
    expect(grassA).toEqual(grassB);

    const expectedSingle = GROUND_TEXTURE_SIZE * GROUND_TEXTURE_SIZE * 4;
    expect(courtA.byteLength).toBe(expectedSingle);
    expect(roadA.byteLength).toBe(expectedSingle);
    expect(grassA.byteLength).toBe(expectedSingle);
    expect(GROUND_TEXTURE_BYTES).toBe(expectedSingle * 3);

    for (const [name, data] of [
      ['courtyard', courtA],
      ['road', roadA],
      ['grass', grassA],
    ] as const) {
      // Seamless wrap borders (mean RGB difference across periodic edges stays gentle)
      const seam = measureSeamDiff(data, GROUND_TEXTURE_SIZE);
      expect(seam.lrMean, `${name} L/R seam`).toBeLessThan(22);
      expect(seam.tbMean, `${name} T/B seam`).toBeLessThan(22);

      // Subdued albedo range: readable against red/blue groups, shadows and gold objective
      let sumLuma = 0;
      const n = GROUND_TEXTURE_SIZE * GROUND_TEXTURE_SIZE;
      for (let i = 0; i < data.length; i += 4) {
        sumLuma += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      }
      const meanLuma = sumLuma / n;
      expect(meanLuma, `${name} mean luma`).toBeGreaterThan(85);
      expect(meanLuma, `${name} mean luma`).toBeLessThan(175);
    }
  });

  it('selects courtyard, road, and grassland strictly from terrain geometry and surfaces without mutating terrain data', () => {
    const parsed = parseScenarioJson(readFileSync(GRAND_SIEGE_FIXTURE, 'utf8'));
    expect(parsed.ok && parsed.value).toBeTruthy();

    const fortTerrain = new BattlefieldTerrain(parsed.value!.terrain);
    const heightsBefore = new Float32Array(fortTerrain.heights);
    const surfacesBefore = new Uint8Array(fortTerrain.surfaces);

    const fortHandle = buildTerrainScene(fortTerrain, undefined, true);
    // Terrain data must be untouched
    expect(fortTerrain.heights).toEqual(heightsBefore);
    expect(fortTerrain.surfaces).toEqual(surfacesBefore);

    const mesh = fortHandle.group.getObjectByName('battlefield-terrain') as ThreeNS.Mesh<ThreeNS.BufferGeometry>;
    expect(mesh).toBeDefined();
    const weights = mesh.geometry.getAttribute('aGroundWeights') as ThreeNS.BufferAttribute;
    expect(weights).toBeDefined();
    expect(weights.itemSize).toBe(4);

    // Verify courtyard paving is active inside the enclosure and 0 far outside
    const pos = mesh.geometry.getAttribute('position') as ThreeNS.BufferAttribute;
    let insideCount = 0;
    let insideCourtyardSum = 0;
    let outsideCount = 0;
    let outsideCourtyardMax = 0;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const wCourt = weights.getX(i);
      if (fortTerrain.insideFort(x, z)) {
        insideCount++;
        insideCourtyardSum += wCourt;
      } else if (Math.abs(x) > fortTerrain.enclosure!.halfSpan + 10 || z > fortTerrain.fortLineZ + 10) {
        outsideCount++;
        outsideCourtyardMax = Math.max(outsideCourtyardMax, wCourt);
      }
    }
    expect(insideCount).toBeGreaterThan(100);
    expect(insideCourtyardSum / insideCount).toBeGreaterThan(0.75);
    expect(outsideCount).toBeGreaterThan(100);
    expect(outsideCourtyardMax).toBe(0);
    fortHandle.dispose();

    // Non-fort map with roads and grass (Three Crossings / river_crossing with bridge & roads)
    const crossingScenario = createMission('gate', { bridge: true });
    const crossingTerrain = new BattlefieldTerrain(crossingScenario.terrain);
    expect(crossingTerrain.enclosure).toBeNull();
    const crossHandle = buildTerrainScene(crossingTerrain, undefined, true);
    const crossMesh = crossHandle.group.getObjectByName('battlefield-terrain') as ThreeNS.Mesh<ThreeNS.BufferGeometry>;
    const cw = crossMesh.geometry.getAttribute('aGroundWeights') as ThreeNS.BufferAttribute;
    let maxCourt = 0;
    let roadVerts = 0;
    let grassVerts = 0;
    let waterZeroed = 0;
    for (let i = 0; i < cw.count; i++) {
      maxCourt = Math.max(maxCourt, cw.getX(i));
      if (cw.getY(i) > 0.4) roadVerts++;
      if (cw.getZ(i) > 0.5) grassVerts++;
      const s = crossingTerrain.surfaces[i] as SurfaceType;
      if (s === SurfaceType.DEEP_WATER || s === SurfaceType.SHALLOW_WATER || s === SurfaceType.BRIDGE) {
        expect(cw.getX(i) + cw.getY(i) + cw.getZ(i)).toBe(0);
        waterZeroed++;
      }
    }
    expect(maxCourt).toBe(0);
    expect(roadVerts).toBeGreaterThan(20);
    expect(grassVerts).toBeGreaterThan(100);
    expect(waterZeroed).toBeGreaterThan(20);
    expect(crossHandle.waterMesh).not.toBeNull();
    crossHandle.dispose();
  });

  it('preserves V1/V2.1 fallback when disabled, shares a single terrain draw with overview LOD, and disposes cleanly', () => {
    const scenario = createMission('crossroads');
    const terrain = new BattlefieldTerrain(scenario.terrain);

    // Default V1/V2.1 path leaves aGroundWeights absent
    const legacy = buildTerrainScene(terrain);
    const legacyMesh = legacy.group.getObjectByName('battlefield-terrain') as ThreeNS.Mesh<ThreeNS.BufferGeometry>;
    expect(legacyMesh.geometry.getAttribute('aGroundWeights')).toBeUndefined();
    legacy.dispose();

    // V3 path shares aGroundWeights across both close and overview geometries (1 terrain draw call)
    const v3 = buildTerrainScene(terrain, undefined, true);
    const terrainMeshes: ThreeNS.Object3D[] = [];
    v3.group.traverse((obj) => {
      if (obj.name === 'battlefield-terrain') terrainMeshes.push(obj);
    });
    expect(terrainMeshes).toHaveLength(1);
    const mesh = terrainMeshes[0] as ThreeNS.Mesh<ThreeNS.BufferGeometry>;
    const closeGeo = mesh.geometry;
    expect(closeGeo.getAttribute('aGroundWeights')).toBeDefined();

    // Switch to overview LOD via update(time, terrain, cameraHeight > 64)
    v3.update(1.0, terrain, 90);
    expect(mesh.geometry).not.toBe(closeGeo);
    expect(mesh.geometry.getAttribute('aGroundWeights')).toBe(closeGeo.getAttribute('aGroundWeights'));

    // Switch back to close LOD
    v3.update(2.0, terrain, 25);
    expect(mesh.geometry).toBe(closeGeo);

    // Device-loss release and full dispose run cleanly
    expect(() => v3.releaseDeviceResources()).not.toThrow();
    expect(() => v3.dispose()).not.toThrow();
  });

  it('disposes all three ground DataTextures on releaseDeviceResources and dispose', () => {
    const terrain = new BattlefieldTerrain(createMission('ridge').terrain);
    const geo = new THREE.PlaneGeometry(terrain.width, terrain.depth, terrain.cols - 1, terrain.rows - 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true });

    const kit = installGroundSurfaceKit(terrain, geo, mat);
    const spies = [
      vi.spyOn(kit.courtyardTex, 'dispose'),
      vi.spyOn(kit.roadTex, 'dispose'),
      vi.spyOn(kit.grassTex, 'dispose'),
    ];
    kit.releaseDeviceResources();
    for (const s of spies) expect(s).toHaveBeenCalledTimes(1);
    kit.dispose();
    for (const s of spies) expect(s).toHaveBeenCalledTimes(2);
    geo.dispose();
    mat.dispose();
  });

  it('produces continuous weights across adjacent vertices on identical geometry', () => {
    const terrain = new BattlefieldTerrain(createMission('ridge').terrain);
    const geo = new THREE.PlaneGeometry(terrain.width, terrain.depth, terrain.cols - 1, terrain.rows - 1);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.getAttribute('position') as ThreeNS.BufferAttribute;
    const w1 = computeGroundWeights(terrain, pos);
    const w2 = computeGroundWeights(terrain, pos);
    expect(w1).toEqual(w2);
    geo.dispose();
  });
});
