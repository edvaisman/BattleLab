import { readFileSync } from 'node:fs';
import { FOOT_STRIDE_METRES } from '@battlelab/simulation-core';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BufferGeometry, Mesh, MeshStandardMaterial } from 'three';
import metrics from '../assets/packs/0ad/lod.json';

// Use the renderer's exact Three dependency without asking the root package to
// add another version. The loader reads GLB buffers, animations and blob URLs.
const renderer = createRequire(new URL('../packages/renderer/package.json', import.meta.url));
const { GLTFLoader }: typeof import('three/examples/jsm/loaders/GLTFLoader.js') = await import(
  renderer.resolve('three/addons/loaders/GLTFLoader.js')
);

describe('Cached CC BY-SA historical characters', () => {
  afterEach(() => vi.unstubAllGlobals());
  const kits = ['rome', 'athens', 'carthage', 'medieval', 'egyptian', 'hittite', 'han', 'han_archer'] as const;
  it('includes a measurement for every distributed model', () => {
    expect(Object.keys(metrics).sort()).toEqual([...kits].sort());
  });
  it.each(kits)(
    'loads %s with matching geometry and poses at every LOD',
    async (name) => {
      vi.stubGlobal('self', globalThis);
      // Only the browser decodes pixels. Verify the embedded PNG and RGBA format
      // here, so CI catches missing maps even when GLTFLoader swallows the error.
      vi.stubGlobal('createImageBitmap', async (blob: Blob) => {
        const bytes = Buffer.from(await blob.arrayBuffer());
        expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
        expect(bytes[25]).toBe(6);
        return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
      });
      const bytes = readFileSync(`assets/packs/0ad/${name}.glb`);
      const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
      expect(gltf.animations.map((a) => a.name)).toEqual(['idle', 'march', 'attack', 'fall']);
      expect(gltf.parser.json.asset.copyright).toContain('CC BY-SA 3.0');
      if (name === 'egyptian' || name === 'hittite') {
        expect(gltf.parser.json.asset.copyright).toContain('Aristeia');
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
        for (const [frame, pose] of poses.entries()) {
          expect(pose.count).toBe(position.count);
          let foot = Infinity,
            top = -Infinity,
            movement = 0,
            extent = 0;
          const start = poses[frame - (frame % 8)];
          for (let i = 0; i < position.count; i++) {
            const y = position.getY(i) + pose.getY(i);
            foot = Math.min(foot, y);
            top = Math.max(top, y);
            extent = Math.max(
              extent,
              Math.abs(position.getX(i) + pose.getX(i)),
              Math.abs(position.getZ(i) + pose.getZ(i)),
            );
            movement = Math.max(movement, Math.abs(pose.getY(i) - start.getY(i)));
          }
          expect(extent).toBeLessThan(3);
          expect(foot).toBeCloseTo(0, 4);
          if (frame < 24) expect(top).toBeGreaterThan(1.25);
          if (frame % 8 === 4) expect(movement).toBeGreaterThan(0.001);
          if (frame === 31) expect(top).toBeLessThan(0.6);
        }
      }
    },
  );
});
