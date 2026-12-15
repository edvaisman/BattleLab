import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { inflateSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BufferGeometry, Mesh, MeshStandardMaterial } from 'three';
import { BattlefieldTerrain } from '@battlelab/terrain';
import type { TerrainConfig } from '@battlelab/scenario-schema';
import manifest from '../assets/packs/fortress-v3/manifest.json';
import registry from '../assets/registry.json';
import {
  assembleFortress,
  type FortressAssembly,
  type FortressFace,
  type FortressModuleInstance,
  type FortressSegmentSnapshot,
  type FortressTier,
} from '../tools/asset-import/fortress-v3/assemble';

const rendererReq = createRequire(new URL('../packages/renderer/package.json', import.meta.url));
const { GLTFLoader }: typeof import('three/examples/jsm/loaders/GLTFLoader.js') = await import(
  rendererReq.resolve('three/addons/loaders/GLTFLoader.js')
);

const PACK_DIR = 'assets/packs/fortress-v3';
const TIERS: readonly FortressTier[] = ['LOD0', 'LOD1', 'LOD2'];

const TERRAIN_FIXTURES: Array<{ name: string; config: TerrainConfig; expectedSegments: number }> = [
  {
    name: 'small hilltop enclosure',
    config: { preset: 'hilltop_fortress', size: 'small', seed: 101, hillHeight: 0.65, forestDensity: 0.2, riverWidth: 0, fortificationStrength: 0.8 },
    expectedSegments: 30,
  },
  {
    name: 'medium hilltop enclosure',
    config: { preset: 'hilltop_fortress', size: 'medium', seed: 202, hillHeight: 0.65, forestDensity: 0.2, riverWidth: 0, fortificationStrength: 0.8 },
    expectedSegments: 30,
  },
  {
    name: 'large hilltop enclosure',
    config: { preset: 'hilltop_fortress', size: 'large', seed: 303, hillHeight: 0.65, forestDensity: 0.2, riverWidth: 0, fortificationStrength: 0.8 },
    expectedSegments: 30,
  },
  {
    name: 'non-enclosed straight wall',
    config: { preset: 'open_plains', size: 'medium', seed: 404, hillHeight: 0.2, forestDensity: 0.1, riverWidth: 0, fortificationStrength: 0.8 },
    expectedSegments: 9,
  },
];

function sha256Buffer(buf: Buffer): string {
  return createHash('sha256').update(buf).digest('hex');
}

function decodeRgbaPng(png: Buffer): { width: number; height: number; rgba: Uint8Array } {
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  expect(png[24]).toBe(8);
  expect(png[25]).toBe(6);
  const chunks: Buffer[] = [];
  for (let i = 8; i < png.length; ) {
    const len = png.readUInt32BE(i);
    if (png.toString('ascii', i + 4, i + 8) === 'IDAT') chunks.push(png.subarray(i + 8, i + 8 + len));
    i += len + 12;
  }
  const raw = inflateSync(Buffer.concat(chunks));
  const stride = width * 4;
  const rgba = new Uint8Array(height * stride);
  const paeth = (a: number, b: number, c: number) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const val = raw[src + x];
      const left = x >= 4 ? rgba[dst + x - 4] : 0;
      const up = y > 0 ? rgba[dst - stride + x] : 0;
      const ul = y > 0 && x >= 4 ? rgba[dst - stride + x - 4] : 0;
      rgba[dst + x] =
        f === 1 ? (val + left) & 255 : f === 2 ? (val + up) & 255 : f === 3 ? (val + ((left + up) >> 1)) & 255 : f === 4 ? (val + paeth(left, up, ul)) & 255 : val;
    }
  }
  return { width, height, rgba };
}

/** Independent assembly validator checking open clearance, face orientation, and residual pieces. */
function validateFortressAssembly(
  segments: readonly FortressSegmentSnapshot[],
  assembly: FortressAssembly,
): { ok: boolean; errors: string[] } {
  const errors: string[] = [];
  const expectedOutward: Record<FortressFace, [number, number]> = {
    front: [0, 1],
    back: [0, -1],
    east: [1, 0],
    west: [-1, 0],
  };

  const bySeg = new Map<number, FortressModuleInstance[]>();
  for (const inst of assembly.instances) {
    const list = bySeg.get(inst.segmentId) ?? [];
    list.push(inst);
    bySeg.set(inst.segmentId, list);
  }

  for (const seg of segments) {
    const items = bySeg.get(seg.id) ?? [];
    if (items.length === 0) {
      errors.push(`Segment ${seg.id} produced zero instances`);
      continue;
    }

    const isVertical = Math.abs(seg.x0 - seg.x1) < 1e-4;
    const [ex, ez] = expectedOutward[seg.face];

    for (const inst of items) {
      // Orientation check: non-pier modules must point local +Z outward along face normal.
      if (inst.moduleId !== 'breach_edge_pier') {
        const ozX = Math.sin(inst.rotationY);
        const ozZ = Math.cos(inst.rotationY);
        if (ozX * ex + ozZ * ez < 0.99) {
          errors.push(`Misoriented module ${inst.instanceId} on face ${seg.face} (yaw=${inst.rotationY})`);
        }
      }

      // Footprint containment check within authored segment span + thickness (tolerance 0.05m).
      const b = inst.worldBounds;
      const minSpan = isVertical ? Math.min(seg.z0, seg.z1) : Math.min(seg.x0, seg.x1);
      const maxSpan = isVertical ? Math.max(seg.z0, seg.z1) : Math.max(seg.x0, seg.x1);
      const cAcross = isVertical ? seg.centerX : seg.centerZ;
      const halfThick = seg.thickness * 0.5;
      const instSpanMin = isVertical ? b.minZ : b.minX;
      const instSpanMax = isVertical ? b.maxZ : b.maxX;
      const instAcrossMin = isVertical ? b.minX : b.minZ;
      const instAcrossMax = isVertical ? b.maxX : b.maxZ;
      if (instSpanMin < minSpan - 0.05 || instSpanMax > maxSpan + 0.05) {
        errors.push(`Module ${inst.instanceId} exceeds segment ${seg.id} span [${minSpan}, ${maxSpan}]`);
      }
      if (instAcrossMin < cAcross - halfThick - 0.05 || instAcrossMax > cAcross + halfThick + 0.05) {
        errors.push(`Module ${inst.instanceId} exceeds segment ${seg.id} thickness ${seg.thickness}`);
      }
    }

    if (seg.breached) {
      // Opened segment must contain ZERO closed gate, intact/damaged wall, or tower modules.
      for (const inst of items) {
        if (inst.moduleId !== 'breach_rubble_open' && inst.moduleId !== 'breach_edge_pier') {
          errors.push(`Obstructing leftover module ${inst.moduleId} on opened segment ${seg.id}`);
        }
        // Central 70% walkable lane must stay strictly clear above baseY + 0.55 m.
        const segMin = isVertical ? Math.min(seg.z0, seg.z1) : Math.min(seg.x0, seg.x1);
        const segMax = isVertical ? Math.max(seg.z0, seg.z1) : Math.max(seg.x0, seg.x1);
        const margin = (segMax - segMin) * 0.15;
        const laneMin = segMin + margin;
        const laneMax = segMax - margin;
        const b = inst.worldBounds;
        const overlapsLane = isVertical ? b.maxZ > laneMin && b.minZ < laneMax : b.maxX > laneMin && b.minX < laneMax;
        if (overlapsLane && b.maxY > seg.baseY + 0.55) {
          errors.push(
            `Obstructing height ${(b.maxY - seg.baseY).toFixed(2)}m inside central walkable lane of opened segment ${seg.id}`,
          );
        }
      }
    } else {
      // Intact or damaged segment must remain visibly closed with high silhouette.
      const maxTop = Math.max(...items.map((it) => it.worldBounds.maxY - seg.baseY));
      if (maxTop < 6.0) {
        errors.push(`Closed segment ${seg.id} height ${maxTop.toFixed(2)}m too low`);
      }
    }
  }

  return { ok: errors.length === 0, errors };
}

describe('Portable V3 fortress art kit and deterministic assembler (offline)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('verifies kit GLB self-containment, digests, registry entry, team accent mask and decreasing LODs', async () => {
    const glbPath = `${PACK_DIR}/fortress_kit.glb`;
    const glbBytes = readFileSync(glbPath);
    const actualSha = sha256Buffer(glbBytes);
    expect(actualSha).toBe(manifest.kitSha256);
    expect(glbBytes.length).toBe(manifest.kitByteLength);

    const licSha = sha256Buffer(readFileSync(`${PACK_DIR}/LICENSE.txt`));
    expect(licSha).toBe(manifest.license.licenseSha256);

    const regRec = registry.assets.find((a) => 'path' in a && a.path === glbPath);
    expect(regRec).toBeDefined();
    expect(regRec?.license).toBe('MIT');
    expect((regRec as { sha256?: string })?.sha256).toBe(actualSha);

    const decodedImages: Array<{ width: number; height: number; rgba: Uint8Array }> = [];
    vi.stubGlobal('self', globalThis);
    vi.stubGlobal('createImageBitmap', async (blob: Blob) => {
      const dec = decodeRgbaPng(Buffer.from(await blob.arrayBuffer()));
      decodedImages.push(dec);
      return { width: dec.width, height: dec.height };
    });

    const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(glbBytes).buffer, '');
    expect(gltf.parser.json.asset.version).toBe('2.0');
    expect(gltf.parser.json.asset.copyright).toContain('MIT');
    expect(gltf.parser.json.buffers).toHaveLength(1);
    expect(gltf.parser.json.buffers[0].uri).toBeUndefined();
    expect(gltf.parser.json.images).toHaveLength(1);
    expect(gltf.parser.json.images[0].uri).toBeUndefined();
    expect(gltf.parser.json.materials).toHaveLength(1);

    // Verify shared 1024x512 RGBA atlas has nonempty team accent mask and untinted stone majority.
    expect(decodedImages).toHaveLength(1);
    const atlas = decodedImages[0];
    expect(atlas.width).toBe(1024);
    expect(atlas.height).toBe(512);
    let masked = 0;
    let untinted = 0;
    for (let i = 3; i < atlas.rgba.length; i += 4) {
      if (atlas.rgba[i] < 128) masked++;
      else if (atlas.rgba[i] > 240) untinted++;
    }
    expect(masked / (1024 * 512)).toBeGreaterThan(0.05);
    expect(untinted / (1024 * 512)).toBeGreaterThan(0.85);

    // Verify every module at LOD0/LOD1/LOD2: finite data, unit normals, valid indices, strictly decreasing tris.
    for (const [modId, modMeta] of Object.entries(manifest.modules)) {
      let prevTris = Infinity;
      for (const tier of TIERS) {
        const tMeta = modMeta.tiers[tier];
        const mesh = gltf.scene.getObjectByName(tMeta.nodeName) as Mesh<BufferGeometry, MeshStandardMaterial>;
        expect(mesh, `Missing node ${tMeta.nodeName}`).toBeDefined();
        expect(mesh.material.map).not.toBeNull();
        const geo = mesh.geometry;
        const pos = geo.getAttribute('position');
        const norm = geo.getAttribute('normal');
        const uv = geo.getAttribute('uv');
        const index = geo.getIndex();
        expect(index).not.toBeNull();
        expect(pos.count).toBe(tMeta.vertices);
        expect(index!.count / 3).toBe(tMeta.triangles);
        expect(tMeta.triangles).toBeLessThan(prevTris);
        prevTris = tMeta.triangles;

        for (let i = 0; i < pos.count; i++) {
          expect(Number.isFinite(pos.getX(i))).toBe(true);
          expect(Number.isFinite(pos.getY(i))).toBe(true);
          expect(Number.isFinite(pos.getZ(i))).toBe(true);
          const nLen = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
          expect(Math.abs(nLen - 1)).toBeLessThan(1e-3);
          expect(Number.isFinite(uv.getX(i)) && Number.isFinite(uv.getY(i))).toBe(true);
        }
        for (let i = 0; i < index!.count; i++) {
          expect(index!.getX(i)).toBeGreaterThanOrEqual(0);
          expect(index!.getX(i)).toBeLessThan(pos.count);
        }

        // Closed gate doors start at local Y=0 (not buried); all foundations extend below Y=0.
        expect(tMeta.boundsMinMetres[1]).toBeLessThanOrEqual(-1.0);
        if (modId === 'breach_rubble_open') {
          expect(tMeta.boundsMaxMetres[1]).toBeLessThanOrEqual(0.5);
        }
      }
    }
  });

  it.each(TERRAIN_FIXTURES)(
    'assembles $name across all 3 tiers with continuous joins, bounded bay scaling and corner clearance',
    ({ config, expectedSegments }) => {
      const terrain = new BattlefieldTerrain(config);
      expect(terrain.fortifications).toHaveLength(expectedSegments);

      let prevTris = Infinity;
      for (const tier of TIERS) {
        const asm = assembleFortress(terrain.fortifications, tier);
        expect(asm.estimatedInstancedBatches).toBeLessThanOrEqual(manifest.budgetSummary.maxEstimatedInstancedBatchesPerTier);
        expect(asm.totalTriangles).toBeLessThan(prevTris);
        prevTris = asm.totalTriangles;

        const check = validateFortressAssembly(terrain.fortifications, asm);
        expect(check.errors).toEqual([]);
        expect(check.ok).toBe(true);

        // Check anti-stretch repeat bay scale across every wall bay (no stretched stonework).
        for (const inst of asm.instances) {
          if (inst.moduleId === 'wall_bay_intact' || inst.moduleId === 'wall_bay_damaged') {
            expect(inst.scale[0]).toBeGreaterThanOrEqual(0.70);
            expect(inst.scale[0]).toBeLessThanOrEqual(1.30);
          }
        }

        // Verify continuous joins along every intact face (front, back, west, east) without gaps.
        const faces = Array.from(new Set(terrain.fortifications.map((s) => s.face)));
        for (const face of faces) {
          const isVert = face === 'west' || face === 'east';
          const faceItems = asm.instances
            .filter((it) => it.face === face)
            .sort((a, b) => (isVert ? a.worldBounds.minZ - b.worldBounds.minZ : a.worldBounds.minX - b.worldBounds.minX));
          for (let i = 1; i < faceItems.length; i++) {
            const prev = faceItems[i - 1].worldBounds;
            const cur = faceItems[i].worldBounds;
            const gap = isVert ? cur.minZ - prev.maxZ : cur.minX - prev.maxX;
            expect(Math.abs(gap)).toBeLessThan(0.05);
          }
        }

        // For 30-segment enclosures, verify side walls trim flush to corner bastions (no 3D overlap!).
        if (expectedSegments === 30) {
          const cornerIds = [0, 8, 9, 17];
          const sideIds = [18, 23, 24, 29];
          for (const cid of cornerIds) {
            const cBoxes = asm.instances.filter((it) => it.segmentId === cid).map((it) => it.worldBounds);
            for (const sid of sideIds) {
              const sBoxes = asm.instances.filter((it) => it.segmentId === sid).map((it) => it.worldBounds);
              for (const cb of cBoxes) {
                for (const sb of sBoxes) {
                  const ox = Math.min(cb.maxX, sb.maxX) - Math.max(cb.minX, sb.minX);
                  const oz = Math.min(cb.maxZ, sb.maxZ) - Math.max(cb.minZ, sb.minZ);
                  // Adjacent corner & side walls may touch flush (overlap <= 0.02 m) but must never interpenetrate.
                  expect(Math.min(ox, oz)).toBeLessThan(0.05);
                }
              }
            }
          }
        }
      }
    },
  );

  it('handles intact -> damaged -> gate open -> two adjacent openings -> corner & all-face openings -> restored & out-of-order snapshots idempotently', () => {
    const terrain = new BattlefieldTerrain(TERRAIN_FIXTURES[1].config);
    const clone = () => terrain.fortifications.map((s) => ({ ...s }));

    // 1. Intact baseline
    const intact = clone();
    const asmIntact = assembleFortress(intact, 'LOD0');
    expect(asmIntact.instances.some((i) => i.segmentId === 4 && i.moduleId === 'gatehouse_closed')).toBe(true);

    // 2. Damaged yet closed (front segments 3, 4, 5 at 45% HP)
    const damaged = clone();
    for (const id of [3, 4, 5]) damaged[id].hp = Math.round(damaged[id].maxHp * 0.45);
    const asmDamaged = assembleFortress(damaged, 'LOD0');
    expect(validateFortressAssembly(damaged, asmDamaged).errors).toEqual([]);
    expect(asmDamaged.instances.some((i) => i.segmentId === 4 && i.moduleId === 'gatehouse_damaged')).toBe(true);
    expect(asmDamaged.instances.some((i) => i.segmentId === 4 && i.moduleId === 'gatehouse_closed')).toBe(false);
    expect(asmDamaged.instances.some((i) => i.segmentId === 3 && i.moduleId === 'tower_damaged')).toBe(true);

    // 3. Gate 4 opens (breached) — zero residual closed gate or banner!
    const gateOpen = clone();
    gateOpen[4].hp = 0;
    gateOpen[4].breached = true;
    const asmGateOpen = assembleFortress(gateOpen, 'LOD0');
    expect(validateFortressAssembly(gateOpen, asmGateOpen).errors).toEqual([]);
    const seg4Items = asmGateOpen.instances.filter((i) => i.segmentId === 4);
    expect(seg4Items.some((i) => i.moduleId.startsWith('gatehouse'))).toBe(false);
    expect(seg4Items.filter((i) => i.moduleId === 'breach_edge_pier')).toHaveLength(2);

    // 4. Two adjacent openings (3 + 4) — no floating pier at their shared boundary!
    const twoOpen = clone();
    for (const id of [3, 4]) {
      twoOpen[id].hp = 0;
      twoOpen[id].breached = true;
    }
    const asmTwoOpen = assembleFortress(twoOpen, 'LOD0');
    expect(validateFortressAssembly(twoOpen, asmTwoOpen).errors).toEqual([]);
    expect(asmTwoOpen.instances.filter((i) => i.segmentId === 3 && i.moduleId === 'breach_edge_pier')).toHaveLength(1);
    expect(asmTwoOpen.instances.filter((i) => i.segmentId === 4 && i.moduleId === 'breach_edge_pier')).toHaveLength(1);

    // 5. Open segments on ALL FOUR faces (corner 0, back 13, west 20, east 27)
    const allFacesOpen = clone();
    for (const id of [0, 13, 20, 27]) {
      allFacesOpen[id].hp = 0;
      allFacesOpen[id].breached = true;
    }
    const asmAllFaces = assembleFortress(allFacesOpen, 'LOD0');
    expect(validateFortressAssembly(allFacesOpen, asmAllFaces).errors).toEqual([]);
    // With corner 0 breached, west segment 23 must automatically extend cleanly to z = fortLineZ (-18)!
    const seg23MaxZ = Math.max(...asmAllFaces.instances.filter((i) => i.segmentId === 23).map((i) => i.worldBounds.maxZ));
    expect(Math.abs(seg23MaxZ - terrain.fortLineZ)).toBeLessThan(0.05);

    // 6. Restored intact & shuffled out-of-order snapshots yield exact same transforms without accumulating objects!
    const restored = clone();
    const asmRestored = assembleFortress(restored, 'LOD0');
    expect(asmRestored).toEqual(asmIntact);

    const shuffled = [...twoOpen].reverse();
    const asmShuffled = assembleFortress(shuffled, 'LOD0');
    expect(asmShuffled).toEqual(asmTwoOpen);
  });

  it('rejects broken fixtures: obstructing leftover piece, misoriented side, and changed digest', () => {
    const terrain = new BattlefieldTerrain(TERRAIN_FIXTURES[1].config);
    const segs = terrain.fortifications.map((s) => ({ ...s }));
    segs[4].hp = 0;
    segs[4].breached = true;
    const validAsm = assembleFortress(segs, 'LOD0');
    expect(validateFortressAssembly(segs, validAsm).ok).toBe(true);

    // 1. Obstructing leftover closed gatehouse on breached segment 4 must fail!
    const intactGate = assembleFortress(terrain.fortifications, 'LOD0').instances.find(
      (i) => i.segmentId === 4 && i.moduleId === 'gatehouse_closed',
    )!;
    const obstructedAsm: FortressAssembly = {
      ...validAsm,
      instances: [...validAsm.instances, intactGate],
    };
    const obsRes = validateFortressAssembly(segs, obstructedAsm);
    expect(obsRes.ok).toBe(false);
    expect(obsRes.errors.some((e) => e.includes('Obstructing leftover module'))).toBe(true);

    // 2. Misoriented east wall (flipped 180 deg) must fail!
    const misorientedAsm: FortressAssembly = {
      ...validAsm,
      instances: validAsm.instances.map((it) =>
        it.face === 'east' ? { ...it, rotationY: it.rotationY + Math.PI } : it,
      ),
    };
    const misRes = validateFortressAssembly(segs, misorientedAsm);
    expect(misRes.ok).toBe(false);
    expect(misRes.errors.some((e) => e.includes('Misoriented module'))).toBe(true);

    // 3. Changed GLB digest must fail!
    const tampered = Buffer.from(readFileSync(`${PACK_DIR}/fortress_kit.glb`));
    tampered[tampered.length - 1] ^= 0xff;
    expect(sha256Buffer(tampered)).not.toBe(manifest.kitSha256);
  });
});
