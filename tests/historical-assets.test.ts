import { readFileSync } from 'node:fs';
import { FOOT_STRIDE_METRES } from '@battlelab/simulation-core';
import { createRequire } from 'node:module';
import { inflateSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BufferGeometry, Mesh, MeshStandardMaterial } from 'three';
import metrics from '../assets/packs/0ad/lod.json';

// Use the renderer's exact Three dependency without asking the root package to
// add another version. The loader reads GLB buffers, animations and blob URLs.
const renderer = createRequire(new URL('../packages/renderer/package.json', import.meta.url));
const { GLTFLoader }: typeof import('three/examples/jsm/loaders/GLTFLoader.js') = await import(
  renderer.resolve('three/addons/loaders/GLTFLoader.js')
);

const { DataUtils }: Pick<typeof import('three'), 'DataUtils'> = await import(
  renderer.resolve('three/src/extras/DataUtils.js')
);

// 0 A.D. uses inverse alpha for cloth color. Premultiplied PNG resampling
// blackens those texels. The Han and Egyptian body swatches both have
// fully tinted cloth in their first row. Above-row predictors are zero
// there, so decoding the first scanline needs only a left-hand value.
function hasTintableCloth(png: Buffer) {
  const chunks = [];
  for (let i = 8; i < png.length; ) {
    const length = png.readUInt32BE(i);
    if (png.toString('ascii', i + 4, i + 8) === 'IDAT') chunks.push(png.subarray(i + 8, i + 8 + length));
    i += length + 12;
  }
  const row = inflateSync(Buffer.concat(chunks));
  const rgba = [0, 0, 0, 0];
  for (let x = 0; x < 256; x++) {
    for (let c = 0; c < 4; c++) {
      const left = rgba[c];
      const predictor = row[0] === 3 ? left >> 1 : row[0] === 1 || row[0] === 4 ? left : 0;
      rgba[c] = (row[1 + 4 * x + c] + predictor) & 255;
    }
    if (rgba[3] === 0 && rgba[0] + rgba[1] + rgba[2] > 120) return true;
  }
  return false;
}

describe('Cached CC BY-SA characters', () => {
  afterEach(() => vi.unstubAllGlobals());
  const kits = [
    'rome',
    'athens',
    'carthage',
    'medieval',
    'egyptian',
    'hittite',
    'han',
    'han_archer',
    'medieval_archer',
    'medieval_foot_guard',
    'modern_light',
    'modern_heavy',
  ] as const;
  it('includes a measurement for every distributed model', () => {
    expect(Object.keys(metrics).sort()).toEqual([...kits].sort());
  });
  it.each(kits)(
    'loads %s with matching geometry and poses at every LOD',
    async (name) => {
      vi.stubGlobal('self', globalThis);
      // The browser decodes the full texture. Check the embedded PNG and tint
      // here, so CI catches missing maps even when GLTFLoader swallows the error.
      vi.stubGlobal('createImageBitmap', async (blob: Blob) => {
        const bytes = Buffer.from(await blob.arrayBuffer());
        expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
        expect(bytes[25]).toBe(6);
        if (name === 'han' || name === 'egyptian') expect(hasTintableCloth(bytes)).toBe(true);
        return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
      });
      const bytes = readFileSync(`assets/packs/0ad/${name}.glb`);
      const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
      expect(gltf.animations.map((a) => a.name)).toEqual(['idle', 'march', 'attack', 'fall']);
      expect(gltf.parser.json.asset.copyright).toContain('CC BY-SA 3.0');
      if (name === 'egyptian' || name === 'hittite') {
        expect(gltf.parser.json.asset.copyright).toContain('Aristeia');
      }
      if (name.startsWith('modern_')) {
        expect(gltf.parser.json.asset.copyright).toContain('BattleLab Contributors');
      }
      expect(gltf.parser.json.images).toHaveLength(1);
      expect(gltf.parser.json.images[0].uri).toBeUndefined();
      expect(metrics[name]).toHaveLength(3);
      let previousCount = Infinity;
      for (const [lod, measured] of metrics[name].entries()) {
        const model = gltf.scene.getObjectByName(`LOD${lod}`) as Mesh<BufferGeometry, MeshStandardMaterial>;
        expect(model.material.map?.image).toMatchObject({ width: 768, height: 512 });
        const geometry = model.geometry;
        expect(geometry.index?.count).toBe(measured.triangles * 3);
        expect(measured.triangles).toBeLessThan(previousCount);
        previousCount = measured.triangles;
        expect(measured.errorMetresP50P95Max[1]).toBeLessThan([0.001, 0.03, 0.06][lod]);
        const position = geometry.getAttribute('position');
        expect(position.count).toBe(measured.vertices);
        expect(position.count).toBeLessThanOrEqual(2048);
        for (const attr of ['uv', 'normal']) expect(geometry.getAttribute(attr).count).toBe(position.count);
        const normals = geometry.getAttribute('normal');
        let normalError = 0;
        for (let i = 0; i < position.count; i++) {
          const length = Math.hypot(normals.getX(i), normals.getY(i), normals.getZ(i));
          normalError = Math.max(normalError, Math.abs(length - 1));
        }
        expect(normalError).toBeLessThan(1e-5);
        expect(geometry.morphTargetsRelative).toBe(true);
        const poses = geometry.morphAttributes.position!;
        expect(poses).toHaveLength(32);
        if (name.startsWith('modern_')) {
          // Profile the silhouette above the waist. A single wrist rises
          // for light infantry and two for heavy, even on the coarsest mesh.
          const reach = (frame: number, side: number) => {
            const pose = poses[frame];
            let front = -Infinity;
            for (let i = 0; i < position.count; i++) {
              const x = position.getX(i) + pose.getX(i);
              const y = position.getY(i) + pose.getY(i);
              if (side * x > 0.03 && y > 0.85) front = Math.max(front, position.getZ(i) + pose.getZ(i));
            }
            return front;
          };
          const peak = name === 'modern_light' ? 19 : 20;
          expect(reach(peak, 1) - reach(16, 1)).toBeGreaterThan(0.2);
          const otherSide = reach(peak, -1) - reach(16, -1);
          if (name === 'modern_heavy') expect(otherSide).toBeGreaterThan(0.2);
          else expect(Math.abs(otherSide)).toBeLessThan(0.1);
        }
        if (lod === 0) {
          // Estimate stride from the median backward displacement of vertices
          // within 8 cm of the ground in two consecutive walk frames.
          let stride = 0;
          for (let t = 0; t < 8; t++) {
            const a = poses[8 + t],
              b = poses[8 + ((t + 1) % 8)];
            const offsets = [];
            for (let i = 0; i < position.count; i++) {
              if (position.getY(i) + Math.max(a.getY(i), b.getY(i)) < 0.08)
                offsets.push(a.getZ(i) - b.getZ(i));
            }
            offsets.sort((x, y) => x - y);
            stride += offsets[Math.floor(offsets.length / 2)];
          }
          expect(Math.abs(stride - FOOT_STRIDE_METRES)).toBeLessThan(0.03);
        }
        // Reproduce the absolute XYZ half-float samples consumed by the VAT
        // shader. Include the loop seam and clamp the final fallen pose.
        let quantizationError = 0;
        const packed = (value: number) => {
          const sample = DataUtils.fromHalfFloat(DataUtils.toHalfFloat(value));
          quantizationError = Math.max(quantizationError, Math.abs(value - sample));
          return sample;
        };
        for (const [frame, pose] of poses.entries()) {
          expect(pose.count).toBe(position.count);
          const next = poses[frame === 31 ? 31 : frame % 8 === 7 ? frame - 7 : frame + 1];
          let foot = Infinity,
            midFoot = Infinity,
            top = -Infinity,
            movement = 0,
            extent = 0;
          const start = poses[frame - (frame % 8)];
          for (let i = 0; i < position.count; i++) {
            const y = packed(position.getY(i) + pose.getY(i));
            foot = Math.min(foot, y);
            midFoot = Math.min(midFoot, (y + packed(position.getY(i) + next.getY(i))) / 2);
            top = Math.max(top, y);
            extent = Math.max(
              extent,
              Math.abs(packed(position.getX(i) + pose.getX(i))),
              Math.abs(packed(position.getZ(i) + pose.getZ(i))),
            );
            movement = Math.max(movement, Math.abs(pose.getY(i) - start.getY(i)));
          }
          expect(extent).toBeLessThan(3);
          expect(foot).toBeCloseTo(0, 4);
          expect(midFoot).toBeLessThan(frame < 24 ? 0.03 : 0.04);
          if (frame < 24) expect(top).toBeGreaterThan(1.25);
          if (frame % 8 === 4) expect(movement).toBeGreaterThan(0.001);
          if (frame === 31) expect(top).toBeLessThan(0.6);
        }
        expect(quantizationError).toBeLessThan(0.002);
      }
    },
  );
});
