import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { inflateSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  AnimationClip,
  BufferGeometry,
  MeshStandardMaterial,
  Object3D,
  SkinnedMesh,
  Vector3,
} from 'three';
import manifest from '../assets/packs/mounted-v3/manifest.json';
import sources from '../assets/packs/mounted-v3/sources.json';
import registry from '../assets/registry.json';

// Use the renderer's exact Three.js dependency without adding root dependencies.
const rendererReq = createRequire(new URL('../packages/renderer/package.json', import.meta.url));
const THREE: typeof import('three') = await import(rendererReq.resolve('three'));
const { GLTFLoader }: typeof import('three/examples/jsm/loaders/GLTFLoader.js') = await import(
  rendererReq.resolve('three/addons/loaders/GLTFLoader.js')
);

const PACK_DIR = 'assets/packs/mounted-v3';
const VARIANTS = ['outrider', 'warden'] as const;
const LODS = ['LOD0', 'LOD1', 'LOD2'] as const;
const CLIPS = ['idle', 'walk', 'trot', 'gallop', 'settle'] as const;
const HOOF_NODES = ['hoof_fl', 'hoof_fr', 'hoof_bl', 'hoof_br'] as const;

type VariantName = (typeof VARIANTS)[number];
type ClipName = (typeof CLIPS)[number];

interface DecodedPng {
  width: number;
  height: number;
  rgba: Uint8Array;
}

/** Pure-Node RGBA8 PNG decoder supporting all 5 standard PNG scanline filters (0..4). */
function decodeRgbaPng(png: Buffer): DecodedPng {
  expect(png.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
  const width = png.readUInt32BE(16);
  const height = png.readUInt32BE(20);
  const bitDepth = png[24];
  const colorType = png[25];
  expect(bitDepth).toBe(8);
  expect(colorType).toBe(6); // RGBA

  const idat: Buffer[] = [];
  for (let i = 8; i < png.length; ) {
    const len = png.readUInt32BE(i);
    const kind = png.toString('ascii', i + 4, i + 8);
    if (kind === 'IDAT') idat.push(png.subarray(i + 8, i + 8 + len));
    i += len + 12;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const bpp = 4;
  const stride = width * bpp;
  const rgba = new Uint8Array(height * stride);

  const paeth = (a: number, b: number, c: number) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  };

  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const srcOff = y * (stride + 1) + 1;
    const dstOff = y * stride;
    for (let x = 0; x < stride; x++) {
      const val = raw[srcOff + x];
      const left = x >= bpp ? rgba[dstOff + x - bpp] : 0;
      const up = y > 0 ? rgba[dstOff - stride + x] : 0;
      const upLeft = y > 0 && x >= bpp ? rgba[dstOff - stride + x - bpp] : 0;
      let recon = val;
      if (filter === 1) recon = (val + left) & 255;
      else if (filter === 2) recon = (val + up) & 255;
      else if (filter === 3) recon = (val + ((left + up) >> 1)) & 255;
      else if (filter === 4) recon = (val + paeth(left, up, upLeft)) & 255;
      rgba[dstOff + x] = recon;
    }
  }
  return { width, height, rgba };
}

function sha256File(filePath: string): string {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex');
}

interface MotionReport {
  peakRiderToSeatDev: number;
  maxFloorPenetration: Record<string, number>;
  peakPlantedHoofDrift: number;
  loopSeamError: number;
  hoofLift: Record<string, number>;
}

interface AssetHealthResult {
  ok: boolean;
  errors: string[];
  report?: MotionReport;
}

function cyclicTrueRuns(flags: boolean[]): number[][] {
  const m = flags.length;
  if (!flags.some(Boolean)) return [];
  if (flags.every(Boolean)) return [Array.from({ length: m }, (_, i) => i)];
  const start = flags.indexOf(false);
  const runs: number[][] = [];
  let cur: number[] = [];
  for (let k = 0; k < m; k++) {
    const idx = (start + k) % m;
    if (flags[idx]) cur.push(idx);
    else if (cur.length > 0) {
      runs.push(cur);
      cur = [];
    }
  }
  if (cur.length > 0) runs.push(cur);
  return runs;
}

/**
 * Evaluate animated transforms at keyframes AND midpoints between keyframes
 * for every geometry tier (LOD0, LOD1, LOD2) using Three.js AnimationMixer
 * and SkinnedMesh.getVertexPosition.
 */
function evaluateAnimatedClip(
  scene: Object3D,
  clip: AnimationClip,
  clipName: ClipName,
  loop: boolean,
  strideMetres: number,
  keyframeCount: number,
): MotionReport {
  const saddle = scene.getObjectByName('saddle_seat');
  const riderSeat = scene.getObjectByName('rider_seat');
  if (!saddle || !riderSeat) throw new Error('Missing saddle_seat or rider_seat reference node');
  const hooves = HOOF_NODES.map((name) => {
    const node = scene.getObjectByName(name);
    if (!node) throw new Error(`Missing hoof reference node: ${name}`);
    return node;
  });

  const tierMeshes: Record<string, SkinnedMesh[]> = {};
  for (const lod of LODS) {
    const grp = scene.getObjectByName(lod);
    if (!grp) throw new Error(`Missing tier node ${lod}`);
    const list: SkinnedMesh[] = [];
    grp.traverse((obj) => {
      if ((obj as SkinnedMesh).isSkinnedMesh) list.push(obj as SkinnedMesh);
    });
    tierMeshes[lod] = list;
  }

  const mixer = new THREE.AnimationMixer(scene);
  const action = mixer.clipAction(clip);
  action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();

  const duration = clip.duration;
  const intervals = Math.max(1, keyframeCount - 1);
  const dt = duration / intervals;
  // Evaluate every keyframe AND every midpoint between consecutive keyframes.
  const sampleTimes: number[] = [];
  for (let i = 0; i < intervals; i++) {
    sampleTimes.push(i * dt);
    sampleTimes.push((i + 0.5) * dt);
  }
  sampleTimes.push(duration);

  const vTmp = new THREE.Vector3();
  const sadW = new THREE.Vector3();
  const seatW = new THREE.Vector3();
  const sadSeries: Vector3[] = [];
  const seatSeries: Vector3[] = [];
  const hoofSeries: Record<string, Vector3[]> = Object.fromEntries(HOOF_NODES.map((h) => [h, []]));
  const maxFloorPenetration: Record<string, number> = Object.fromEntries(LODS.map((l) => [l, 0]));
  let peakRiderToSeatDev = 0;

  for (const t of sampleTimes) {
    // Clamp slightly below exact duration on LoopOnce so mixer evaluates the end pose cleanly.
    mixer.setTime(Math.min(t, duration));
    scene.updateMatrixWorld(true);

    saddle.getWorldPosition(sadW);
    riderSeat.getWorldPosition(seatW);
    sadSeries.push(sadW.clone());
    seatSeries.push(seatW.clone());
    peakRiderToSeatDev = Math.max(peakRiderToSeatDev, sadW.distanceTo(seatW));

    for (let h = 0; h < HOOF_NODES.length; h++) {
      const hp = new THREE.Vector3();
      hooves[h].getWorldPosition(hp);
      hoofSeries[HOOF_NODES[h]].push(hp);
    }

    for (const lod of LODS) {
      let minY = Infinity;
      for (const sm of tierMeshes[lod]) {
        sm.skeleton.update();
        const pos = sm.geometry.getAttribute('position');
        for (let vi = 0; vi < pos.count; vi++) {
          sm.getVertexPosition(vi, vTmp);
          vTmp.applyMatrix4(sm.matrixWorld);
          if (vTmp.y < minY) minY = vTmp.y;
        }
      }
      maxFloorPenetration[lod] = Math.max(maxFloorPenetration[lod], Math.max(0, -minY));
    }
  }

  let loopSeamError = 0;
  if (loop) {
    loopSeamError = Math.max(
      sadSeries[0].distanceTo(sadSeries.at(-1)!),
      seatSeries[0].distanceTo(seatSeries.at(-1)!),
      ...HOOF_NODES.map((h) => hoofSeries[h][0].distanceTo(hoofSeries[h].at(-1)!)),
    );
  }

  const vGait = loop && strideMetres > 0 ? strideMetres / duration : 0;
  let peakPlantedHoofDrift = 0;
  const hoofLift: Record<string, number> = {};
  for (const h of HOOF_NODES) {
    const pts = hoofSeries[h];
    const ys = pts.map((p) => p.y);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    hoofLift[h] = maxY - minY;

    if (loop && strideMetres > 0) {
      const periodicPts = pts.slice(0, -1);
      const periodicTs = sampleTimes.slice(0, -1);
      const planted = periodicPts.map((p) => p.y <= minY + 0.012);
      for (const run of cyclicTrueRuns(planted)) {
        if (run.length < 2) continue;
        let elapsed = 0;
        const xs: number[] = [];
        const wzs: number[] = [];
        for (let k = 0; k < run.length; k++) {
          if (k > 0) {
            let stepDt = periodicTs[run[k]] - periodicTs[run[k - 1]];
            if (stepDt < 0) stepDt += duration;
            elapsed += stepDt;
          }
          const pt = periodicPts[run[k]];
          xs.push(pt.x);
          wzs.push(pt.z + vGait * elapsed);
        }
        const dx = Math.max(...xs) - Math.min(...xs);
        const dz = Math.max(...wzs) - Math.min(...wzs);
        peakPlantedHoofDrift = Math.max(peakPlantedHoofDrift, Math.hypot(dx, dz));
      }
    } else if (clipName === 'idle') {
      for (const pt of pts) {
        peakPlantedHoofDrift = Math.max(peakPlantedHoofDrift, Math.hypot(pt.x - pts[0].x, pt.z - pts[0].z));
      }
    }
  }

  mixer.stopAllAction();
  return {
    peakRiderToSeatDev,
    maxFloorPenetration,
    peakPlantedHoofDrift,
    loopSeamError,
    hoofLift,
  };
}

function validateMotionAgainstTolerances(
  scene: Object3D,
  animations: AnimationClip[],
  clipName: ClipName,
): AssetHealthResult {
  const errors: string[] = [];
  const clip = animations.find((a) => a.name === clipName);
  if (!clip) return { ok: false, errors: [`Missing required animation clip "${clipName}"`] };

  const meta = manifest.clips[clipName];
  const report = evaluateAnimatedClip(
    scene,
    clip,
    clipName,
    meta.loop,
    meta.strideMetres,
    meta.keyframeCount,
  );

  const tol = manifest.motionQaTolerances;
  const maxSeatDev = tol.peakRiderToSeatDeviation[clipName];
  if (report.peakRiderToSeatDev > maxSeatDev) {
    errors.push(`Rider-to-seat deviation ${report.peakRiderToSeatDev.toFixed(4)}m exceeds ${maxSeatDev}m`);
  }
  for (const lod of LODS) {
    if (report.maxFloorPenetration[lod] > tol.maxFloorPenetrationMetres.allTiersAndClips) {
      errors.push(
        `${lod} floor penetration ${report.maxFloorPenetration[lod].toFixed(4)}m exceeds ${tol.maxFloorPenetrationMetres.allTiersAndClips}m`,
      );
    }
  }
  if (meta.loop && report.loopSeamError > tol.maxLoopSeamErrorMetres.loopedClips) {
    errors.push(`Loop seam error ${report.loopSeamError.toFixed(5)}m exceeds ${tol.maxLoopSeamErrorMetres.loopedClips}m`);
  }
  if (clipName in tol.peakPlantedHoofDriftMetres) {
    const maxDrift = tol.peakPlantedHoofDriftMetres[clipName as keyof typeof tol.peakPlantedHoofDriftMetres];
    if (typeof maxDrift === 'number' && report.peakPlantedHoofDrift > maxDrift) {
      errors.push(`Planted-hoof drift ${report.peakPlantedHoofDrift.toFixed(4)}m exceeds ${maxDrift}m`);
    }
  }
  if (clipName in tol.minHoofLiftMetres) {
    const minLift = tol.minHoofLiftMetres[clipName as keyof typeof tol.minHoofLiftMetres];
    if (typeof minLift === 'number') {
      for (const h of HOOF_NODES) {
        if (report.hoofLift[h] < minLift) {
          errors.push(`Hoof ${h} lift ${report.hoofLift[h].toFixed(4)}m below minimum articulation ${minLift}m`);
        }
      }
    }
  }
  return { ok: errors.length === 0, errors, report };
}

function validateDigestIntegrity(
  glbBytes: Buffer,
  expectedSha256: string,
): { ok: boolean; actual: string } {
  const actual = createHash('sha256').update(glbBytes).digest('hex');
  return { ok: actual === expectedSha256, actual };
}

async function loadVariantGltf(variant: VariantName) {
  const decodedTextures: DecodedPng[] = [];
  vi.stubGlobal('self', globalThis);
  vi.stubGlobal('createImageBitmap', async (blob: Blob) => {
    const png = Buffer.from(await blob.arrayBuffer());
    const decoded = decodeRgbaPng(png);
    decodedTextures.push(decoded);
    return { width: decoded.width, height: decoded.height };
  });
  const filePath = `${PACK_DIR}/${variant}.glb`;
  const bytes = readFileSync(filePath);
  const gltf = await new GLTFLoader().parseAsync(Uint8Array.from(bytes).buffer, '');
  return { gltf, bytes, decodedTextures };
}

function measureIdleVariantSilhouette(scene: Object3D, lod: (typeof LODS)[number]) {
  scene.updateMatrixWorld(true);
  const grp = scene.getObjectByName(lod)!;
  const v = new THREE.Vector3();
  let minY = Infinity,
    maxY = -Infinity,
    maxAbsXUpper = 0,
    riderRearMinZ = Infinity,
    tackMinZ = Infinity;
  grp.traverse((obj) => {
    if (!(obj as SkinnedMesh).isSkinnedMesh) return;
    const sm = obj as SkinnedMesh;
    sm.skeleton.update();
    const pos = sm.geometry.getAttribute('position');
    const isTack = sm.name.startsWith('horse_tack');
    const isRider = sm.name.startsWith('rider_');
    for (let i = 0; i < pos.count; i++) {
      sm.getVertexPosition(i, v);
      v.applyMatrix4(sm.matrixWorld);
      if (v.y < minY) minY = v.y;
      if (v.y > maxY) maxY = v.y;
      if (v.y > 1.85) maxAbsXUpper = Math.max(maxAbsXUpper, Math.abs(v.x));
      if (isRider && v.y > 1.45) riderRearMinZ = Math.min(riderRearMinZ, v.z);
      if (isTack && v.y > 0.7 && v.y < 1.8) tackMinZ = Math.min(tackMinZ, v.z);
    }
  });
  return { minY, maxY, maxAbsXUpper, riderRearMinZ, tackMinZ };
}

describe('Portable V3 mounted character pack (offline)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('registers every distributed mounted GLB in assets/registry.json with matching digests and license segregation', () => {
    const diskGlbs = readdirSync(PACK_DIR)
      .filter((name) => name.endsWith('.glb'))
      .sort();
    expect(diskGlbs).toEqual(['outrider.glb', 'warden.glb']);

    const licenseSha = sha256File(`${PACK_DIR}/LICENSE.txt`);
    expect(sources.sha256['LICENSE.txt']).toBe(licenseSha);
    expect(Object.keys(sources.provenance).sort()).toEqual(Object.keys(sources.sha256).sort());

    for (const v of VARIANTS) {
      const path = `${PACK_DIR}/${v}.glb`;
      const actualSha = sha256File(path);
      expect(manifest.variants[v].sha256).toBe(actualSha);
      expect(manifest.variants[v].byteLength).toBe(readFileSync(path).length);

      const rec = registry.assets.find((a) => 'path' in a && a.path === path);
      expect(rec).toBeDefined();
      expect(rec?.license).toBe('CC-BY-SA-3.0');
      expect((rec as { sha256?: string })?.sha256).toBe(actualSha);
      expect((rec as { sourceManifest?: string })?.sourceManifest).toBe(`${PACK_DIR}/sources.json`);
    }
  });

  it.each(VARIANTS)(
    'loads %s self-contained GLB with valid rig, geometry, team masks, color alternatives and decreasing LODs',
    async (variant) => {
      const { gltf, decodedTextures } = await loadVariantGltf(variant);
      const vMeta = manifest.variants[variant];

      // 1. Self-containment & license metadata
      expect(gltf.parser.json.asset.version).toBe('2.0');
      expect(gltf.parser.json.asset.copyright).toContain('Wildfire Games');
      expect(gltf.parser.json.asset.copyright).toContain('CC BY-SA 3.0');
      expect(gltf.parser.json.asset.copyright).toContain('BattleLab Contributors');
      expect(gltf.parser.json.buffers).toHaveLength(1);
      expect(gltf.parser.json.buffers[0].uri).toBeUndefined();
      expect(gltf.parser.json.images).toHaveLength(2);
      for (const img of gltf.parser.json.images) {
        expect(img.uri).toBeUndefined();
        expect(img.bufferView).toBeTypeOf('number');
      }
      expect(gltf.parser.json.materials).toHaveLength(2);

      // 2. Nonempty team masks & working color alternatives on the opaque atlas
      expect(decodedTextures).toHaveLength(2);
      const opaqueTex = decodedTextures.find((t) => t.width === 768 && t.height === 512);
      const hairTex = decodedTextures.find((t) => t.width === 256 && t.height === 128);
      expect(opaqueTex).toBeDefined();
      expect(hairTex).toBeDefined();

      let maskedCount = 0;
      let nonBlackMaskedCount = 0;
      let colorDiffAccum = 0;
      const teamA = [0.17, 0.44, 0.91]; // Cobalt blue
      const teamB = [0.84, 0.21, 0.22]; // Crimson red
      const rgba = opaqueTex!.rgba;
      for (let i = 0; i < rgba.length; i += 4) {
        const r = rgba[i] / 255;
        const b = rgba[i + 2] / 255;
        const a = rgba[i + 3] / 255;
        if (a < 0.5) {
          maskedCount++;
          if (rgba[i] + rgba[i + 1] + rgba[i + 2] > 180) nonBlackMaskedCount++;
          const aR = r * (teamA[0] * (1 - a) + a);
          const aB = b * (teamA[2] * (1 - a) + a);
          const bR = r * (teamB[0] * (1 - a) + a);
          const bB = b * (teamB[2] * (1 - a) + a);
          colorDiffAccum += Math.abs(aR - bR) + Math.abs(aB - bB);
        }
      }
      const maskFraction = maskedCount / (768 * 512);
      expect(maskFraction).toBeGreaterThan(0.10);
      expect(nonBlackMaskedCount / maskedCount).toBeGreaterThan(0.85);
      // Mean red+blue channel separation on tinted pixels proves working team color alternatives.
      expect(colorDiffAccum / maskedCount).toBeGreaterThan(0.5);

      // Hair cutout texture must contain both opaque hair strands and transparent cutout pixels.
      let hairOpaque = 0;
      let hairCutout = 0;
      for (let i = 3; i < hairTex!.rgba.length; i += 4) {
        if (hairTex!.rgba[i] > 180) hairOpaque++;
        else if (hairTex!.rgba[i] < 64) hairCutout++;
      }
      expect(hairOpaque).toBeGreaterThan(1000);
      expect(hairCutout).toBeGreaterThan(1000);

      // 3. Required named skeleton, saddle/seat and hoof reference nodes
      for (const reqNode of [
        'mounted_root',
        'Horse_root',
        'Horse_Spine_1',
        'saddle_seat',
        'rider_root',
        'rider_hip',
        'rider_seat',
        ...HOOF_NODES,
        ...LODS,
      ]) {
        expect(gltf.scene.getObjectByName(reqNode)).toBeDefined();
      }
      // Verify documented saddle_seat -> rider_root parenting and exact local offset
      const saddle = gltf.scene.getObjectByName('saddle_seat')!;
      const riderRoot = gltf.scene.getObjectByName('rider_root')!;
      expect(riderRoot.parent).toBe(saddle);
      const docT = manifest.conventions.saddleToRiderTransform.saddleSeatToRiderRoot.translationMetres;
      expect(riderRoot.position.x).toBeCloseTo(docT[0], 5);
      expect(riderRoot.position.y).toBeCloseTo(docT[1], 5);
      expect(riderRoot.position.z).toBeCloseTo(docT[2], 5);

      // 4. Required clips & visibly distinct timing
      expect(gltf.animations.map((a) => a.name)).toEqual([...CLIPS]);
      const dur = Object.fromEntries(gltf.animations.map((a) => [a.name, a.duration]));
      expect(dur.idle).toBeGreaterThan(dur.walk);
      expect(dur.walk).toBeGreaterThan(dur.trot);
      expect(dur.trot).toBeGreaterThan(dur.gallop);
      expect(dur.settle).toBeGreaterThan(0.5);
      for (const clip of gltf.animations) {
        expect(clip.tracks.length).toBeGreaterThan(40);
        for (const tr of clip.tracks) {
          for (let i = 0; i < tr.times.length; i++) expect(Number.isFinite(tr.times[i])).toBe(true);
          for (let i = 0; i < tr.values.length; i++) expect(Number.isFinite(tr.values[i])).toBe(true);
        }
      }

      // 5. Geometry, finite attributes, valid indices, valid normalized skin weights, decreasing LODs
      let prevTris = Infinity;
      let prevPrims = Infinity;
      for (const lod of LODS) {
        const lodMeta = vMeta.lods[lod];
        const grp = gltf.scene.getObjectByName(lod)!;
        const meshes: SkinnedMesh[] = [];
        grp.traverse((o) => {
          if ((o as SkinnedMesh).isSkinnedMesh) meshes.push(o as SkinnedMesh);
        });
        expect(meshes.map((m) => m.name)).toEqual(lodMeta.parts);
        expect(meshes.length).toBe(lodMeta.drawPrimitives);
        expect(meshes.length).toBeLessThan(prevPrims);
        prevPrims = meshes.length;

        let totalVerts = 0;
        let totalTris = 0;
        for (const sm of meshes) {
          const geo = sm.geometry as BufferGeometry;
          const pos = geo.getAttribute('position');
          const norm = geo.getAttribute('normal');
          const uv = geo.getAttribute('uv');
          const skinIdx = geo.getAttribute('skinIndex');
          const skinWt = geo.getAttribute('skinWeight');
          const index = geo.getIndex();
          expect(index).not.toBeNull();
          expect(pos.count).toBe(norm.count);
          expect(pos.count).toBe(uv.count);
          expect(pos.count).toBe(skinIdx.count);
          expect(pos.count).toBe(skinWt.count);

          totalVerts += pos.count;
          totalTris += index!.count / 3;

          // Finite positions, unit normals, valid UVs, valid bone indices and normalized skin weights
          const boneCount = sm.skeleton.bones.length;
          for (let i = 0; i < pos.count; i++) {
            expect(Number.isFinite(pos.getX(i))).toBe(true);
            expect(Number.isFinite(pos.getY(i))).toBe(true);
            expect(Number.isFinite(pos.getZ(i))).toBe(true);
            const nLen = Math.hypot(norm.getX(i), norm.getY(i), norm.getZ(i));
            expect(Math.abs(nLen - 1)).toBeLessThan(1e-3);
            expect(Number.isFinite(uv.getX(i)) && Number.isFinite(uv.getY(i))).toBe(true);

            let wSum = 0;
            for (let k = 0; k < 4; k++) {
              const ji = skinIdx.getComponent(i, k);
              const w = skinWt.getComponent(i, k);
              expect(ji).toBeGreaterThanOrEqual(0);
              expect(ji).toBeLessThan(boneCount);
              expect(w).toBeGreaterThanOrEqual(0);
              wSum += w;
            }
            expect(Math.abs(wSum - 1)).toBeLessThan(1e-3);
          }
          for (let i = 0; i < index!.count; i++) {
            const idxVal = index!.getX(i);
            expect(idxVal).toBeGreaterThanOrEqual(0);
            expect(idxVal).toBeLessThan(pos.count);
          }

          // Check material map presence
          const mat = sm.material as MeshStandardMaterial;
          expect(mat.map).not.toBeNull();
        }
        expect(totalVerts).toBe(lodMeta.vertices);
        expect(totalTris).toBe(lodMeta.triangles);
        expect(totalTris).toBeLessThan(prevTris);
        prevTris = totalTris;
      }

      // 6. Reasonable adult-on-horse dimensions (metres, ground at Y = 0)
      const [sx, sy, sz] = vMeta.boundingBoxIdleMetres.size;
      expect(sx).toBeGreaterThan(0.65);
      expect(sx).toBeLessThan(1.4);
      expect(sy).toBeGreaterThan(2.3);
      expect(sy).toBeLessThan(2.9);
      expect(sz).toBeGreaterThan(2.4);
      expect(sz).toBeLessThan(3.1);
      expect(Math.abs(vMeta.boundingBoxIdleMetres.min[1])).toBeLessThan(0.01);
    },
  );

  it('produces genuinely distinct silhouettes between outrider and warden across every LOD tier', async () => {
    const out = await loadVariantGltf('outrider');
    const war = await loadVariantGltf('warden');

    for (const lod of LODS) {
      const sOut = measureIdleVariantSilhouette(out.gltf.scene, lod);
      const sWar = measureIdleVariantSilhouette(war.gltf.scene, lod);
      // Warden has taller crested brimmed headwear (+>=12 cm), broader shoulder mantle, and sweeping back cloak.
      expect(sWar.maxY - sOut.maxY).toBeGreaterThan(0.12);
      expect(sWar.maxAbsXUpper - sOut.maxAbsXUpper).toBeGreaterThan(0.06);
      expect(sOut.riderRearMinZ - sWar.riderRearMinZ).toBeGreaterThan(0.15);
      // At LOD0 and LOD1 where horse_tack is separate, warden's full-back caparison extends farther back.
      if (lod !== 'LOD2') {
        expect(sOut.tackMinZ - sWar.tackMinZ).toBeGreaterThan(0.25);
      }
    }
  });

  it.each(VARIANTS)(
    'passes animated motion QA at keys and midpoints across all 5 clips and all 3 LOD tiers for %s',
    async (variant) => {
      const { gltf } = await loadVariantGltf(variant);
      const reports: Record<string, MotionReport> = {};

      for (const clipName of CLIPS) {
        const res = validateMotionAgainstTolerances(gltf.scene, gltf.animations, clipName);
        expect(res.errors, `${variant} ${clipName} failed QA: ${res.errors.join('; ')}`).toEqual([]);
        expect(res.ok).toBe(true);
        reports[clipName] = res.report!;
      }

      // Dynamic gaits should exhibit non-rigid organic rider seat motion while remaining bounded.
      expect(reports.trot.peakRiderToSeatDev).toBeGreaterThan(0.002);
      expect(reports.gallop.peakRiderToSeatDev).toBeGreaterThan(0.005);

      // Faster gaits should lift hooves higher than walk.
      expect(Math.min(...Object.values(reports.gallop.hoofLift))).toBeGreaterThan(
        Math.max(...Object.values(reports.walk.hoofLift)),
      );

      // Verify settle clip ends on exact idle keyframe 0 pose (seamless stop -> idle handoff).
      const mixer = new THREE.AnimationMixer(gltf.scene);
      const settleClip = gltf.animations.find((a) => a.name === 'settle')!;
      const idleClip = gltf.animations.find((a) => a.name === 'idle')!;
      const sampleRefs = (clip: AnimationClip, t: number) => {
        mixer.stopAllAction();
        const act = mixer.clipAction(clip);
        act.setLoop(THREE.LoopOnce, 1);
        act.clampWhenFinished = true;
        act.play();
        mixer.setTime(t);
        gltf.scene.updateMatrixWorld(true);
        return ['saddle_seat', 'rider_seat', ...HOOF_NODES].map((n) => {
          const p = new THREE.Vector3();
          gltf.scene.getObjectByName(n)!.getWorldPosition(p);
          return p;
        });
      };
      const settleStart = sampleRefs(settleClip, 0);
      const settleEnd = sampleRefs(settleClip, settleClip.duration);
      const idleStart = sampleRefs(idleClip, 0);
      const settleMotion = Math.max(...settleStart.map((p, i) => p.distanceTo(settleEnd[i])));
      const settleEndErr = Math.max(...settleEnd.map((p, i) => p.distanceTo(idleStart[i])));
      expect(settleMotion).toBeGreaterThan(0.08); // Settle actually moves hooves/body into rest
      expect(settleEndErr).toBeLessThan(0.002); // Settle finishes seamlessly at idle frame 0
    },
  );

  it('rejects broken fixtures: corrupted digest, missing clip, detached rider, frozen gait and floor penetration', async () => {
    const { gltf, bytes } = await loadVariantGltf('outrider');

    // 1. Corrupted digest must fail
    const tamperedBytes = Buffer.from(bytes);
    tamperedBytes[tamperedBytes.length - 1] ^= 0xff;
    expect(validateDigestIntegrity(tamperedBytes, manifest.variants.outrider.sha256).ok).toBe(false);

    // 2. Missing animation clip must fail
    const missingGallop = gltf.animations.filter((a) => a.name !== 'gallop');
    const missingRes = validateMotionAgainstTolerances(gltf.scene, missingGallop, 'gallop');
    expect(missingRes.ok).toBe(false);
    expect(missingRes.errors[0]).toContain('Missing required animation clip');

    // 3. Detached rider fixture (shift rider_root +0.35 m vertically off the saddle) must fail
    const riderRoot = gltf.scene.getObjectByName('rider_root')!;
    const origY = riderRoot.position.y;
    riderRoot.position.y += 0.35;
    const detachedRes = validateMotionAgainstTolerances(gltf.scene, gltf.animations, 'walk');
    riderRoot.position.y = origY;
    expect(detachedRes.ok).toBe(false);
    expect(detachedRes.errors.some((e) => e.includes('Rider-to-seat deviation'))).toBe(true);

    // 4. Frozen gait fixture (replace all walk track values with frame 0) must fail articulation check
    const walkClip = gltf.animations.find((a) => a.name === 'walk')!;
    const frozenClip = walkClip.clone();
    frozenClip.tracks = walkClip.tracks.map((tr) => {
      const cloned = tr.clone();
      const stride = tr.getValueSize();
      for (let i = stride; i < cloned.values.length; i++) {
        cloned.values[i] = cloned.values[i % stride];
      }
      return cloned;
    });
    const frozenRes = validateMotionAgainstTolerances(gltf.scene, [frozenClip], 'walk');
    expect(frozenRes.ok).toBe(false);
    expect(frozenRes.errors.some((e) => e.includes('below minimum articulation'))).toBe(true);

    // 5. Floor-penetrating fixture (shift Horse_root track down by -0.20 m) must fail floor check
    const sunkenClip = walkClip.clone();
    sunkenClip.tracks = walkClip.tracks.map((tr) => {
      const cloned = tr.clone();
      if (cloned.name === 'Horse_root.position') {
        for (let i = 1; i < cloned.values.length; i += 3) {
          cloned.values[i] -= 0.2;
        }
      }
      return cloned;
    });
    const sunkenRes = validateMotionAgainstTolerances(gltf.scene, [sunkenClip], 'walk');
    expect(sunkenRes.ok).toBe(false);
    expect(sunkenRes.errors.some((e) => e.includes('floor penetration'))).toBe(true);
  });
});
