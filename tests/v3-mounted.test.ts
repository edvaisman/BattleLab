import { expect, it, vi, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createMission } from '@battlelab/scenario-schema';
import { AnimClipId, BattleSimulation } from '@battlelab/simulation-core';
import { packLoader } from '../packages/renderer/src/PackLoader.js';
import { bakeMounted, RIDER_ROWS } from '../packages/renderer/src/MountedModels.js';
import { disposeKit } from '../packages/renderer/src/HistoricalModels.js';
import { Crowd } from '../packages/renderer/src/Crowd.js';
const renderer = createRequire(new URL('../packages/renderer/package.json', import.meta.url));
const { DataUtils, PerspectiveCamera }: typeof import('three') = renderer('three');

afterEach(() => vi.unstubAllGlobals());
for (const name of ['warden', 'outrider']) {
  it(
    'samples the ' +
      name +
      ' articulated skins once for each detail tier including moving feet, cloth and cutout UVs',
    async () => {
      vi.stubGlobal('self', globalThis);
      vi.stubGlobal('createImageBitmap', async () => ({ width: 768, height: 512 }));
      const bytes = Uint8Array.from(readFileSync('assets/packs/mounted-v3/' + name + '.glb')).buffer;
      const gltf = await packLoader().parseAsync(bytes, '');
      let yields = 0;
      const models = await bakeMounted(gltf, async () => {
        yields++;
      });
      expect(yields).toBeGreaterThan(0);
      expect(models).toHaveLength(3);
      let vertices = 5000;
      for (const model of models) {
        const { data, width, height } = model.motion.image;
        expect(height).toBe(RIDER_ROWS);
        expect(width).toBeLessThan(vertices);
        vertices = width;
        expect(data).toHaveLength(4 * width * height);
        expect(model.atlas).not.toBe(model.hair);
        const uv = model.geometry.attributes.uv;
        let cards = 0;
        for (let i = 0; i < width; i++) if (uv.getX(i) < 0) cards++;
        expect(cards).toBeGreaterThan(10);
        expect(cards).toBeLessThan(0.4 * width);
        for (const [first, steps] of [
          [0, 8],
          [8, 16],
          [24, 16],
          [40, 8],
          [48, 16],
        ]) {
          let lower = 0,
            upper = 0,
            minY = 100,
            maxY = -1;
          for (let i = 0; i < width; i++) {
            const j = (first * width + i) * 4;
            const y = DataUtils.fromHalfFloat(data![j + 1]);
            minY = Math.min(y, minY);
            maxY = Math.max(y, maxY);
            for (let k = 1; k < steps; k++) {
              const next = j + 4 * k * width;
              const displacement =
                Math.abs(DataUtils.fromHalfFloat(data![next + 1]) - y) +
                Math.abs(DataUtils.fromHalfFloat(data![next + 2]) - DataUtils.fromHalfFloat(data![j + 2]));
              if (y < 0.52) lower = Math.max(lower, displacement);
              if (y > 2) upper = Math.max(upper, displacement);
            }
          }
          expect(minY).toBeGreaterThan(-0.03);
          expect(minY).toBeLessThan(0.2);
          expect(maxY).toBeGreaterThan(2.1);
          expect(upper).toBeGreaterThan(0.002);
          if (first !== 0) expect(lower).toBeGreaterThan(0.035);
        }
      }
      disposeKit(models);
    },
  );
}

it('advances each gait according to actual ground travel, including a turn', () => {
  const w = new BattleSimulation(createMission('court'), false);
  const first = w.formations[1].startAgentIdx;
  let tracked = 0;
  for (let t = 0; t < 290; t++) {
    const phases = w.animLive.slice();
    w.step();
    for (let i = first; i < first + 6; i++) {
      const j = i * 4,
        clip = w.animLive[j];
      const stride =
        clip === AnimClipId.MARCH
          ? 1.393
          : clip === AnimClipId.TROT
            ? 2.408
            : clip === AnimClipId.CHARGE
              ? 3.902
              : 0;
      if (!stride) continue;
      const ds = Math.hypot(w.kinematicsA[j] - w.prevPose[j], w.kinematicsA[j + 1] - w.prevPose[j + 1]);
      const dphase = (w.animLive[j + 1] - phases[j + 1] + 200 * Math.PI) % (200 * Math.PI);
      expect((dphase * stride) / (2 * Math.PI)).toBeCloseTo(ds, 4);
      tracked++;
    }
  }
  expect(tracked).toBeGreaterThan(400);
});

it('switches model families on dismount and rewind without duplicating individuals', () => {
  const w = new BattleSimulation(createMission('court'), false),
    camera = new PerspectiveCamera(65, 1, 0.1, 800);
  camera.position.set(0, 90, 156);
  camera.lookAt(0, 0, 0);
  const crowd = new Crowd();
  crowd.load(w, false);
  for (const riding of [true, false, true]) {
    for (const g of w.mission!.current.groups) if (g.profile.rider) g.riding = riding;
    crowd.sync(w, camera, 1, 'mobile', false);
    expect(crowd.submitted).toBe(48);
  }
  crowd.dispose();
});
