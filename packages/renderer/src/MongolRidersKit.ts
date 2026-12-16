import * as THREE from 'three';
import type { Model } from './HistoricalModels.js';
import { RIDER_ROWS } from './MountedModels.js';

/**
 * Original MIT procedural 13th-century steppe Mongol mounted host visual family (Issue #38 / #40).
 * - Zero runtime downloads (0 external asset bytes).
 * - Two visibly distinct silhouettes matching the existing `outrider` and `warden` roles:
 *   1. `mongol_outrider`: agile steppe horse, belted deel wrap coat, fur-trimmed conical brimmed hat,
 *      slung recurve bow/quiver, and woven team-trimmed saddle blanket.
 *   2. `mongol_warden`: broader steppe warhorse with chest barding, lamellar cuirass over deel,
 *      crested pointed helmet with aventail neck guard, round shield, and heavy saddle cloth.
 * - Produces standard 3-LOD Model[] with 64-row HalfFloat VAT motion matching `mountedPose`
 *   (0..7 idle, 8..23 trot, 24..39 gallop, 40..47 settle, 48..63 walk) and a mane/tail cutout
 *   texture (`hair`) so `installPose` activates `mountedPose` automatically.
 * - Deterministic per-rider coat variation flows through `aTeamTint.a` without extra draw calls.
 */

export type MongolRole = 'mongol_outrider' | 'mongol_warden';

interface MountedPart {
  geo: THREE.BufferGeometry;
  bone: 'horseBody' | 'horseHead' | 'flLeg' | 'frLeg' | 'blLeg' | 'brLeg' | 'riderTorso' | 'riderHead' | 'riderArm' | 'mane';
  uvRect: [number, number, number, number];
  isHair?: boolean;
}

function boxPart(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  bone: MountedPart['bone'],
  uvRect: [number, number, number, number],
  rx = 0,
  ry = 0,
  rz = 0,
  isHair = false,
): MountedPart {
  const geo = new THREE.BoxGeometry(w, h, d);
  if (rx || ry || rz) {
    geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  }
  geo.translate(x, y, z);
  return { geo, bone, uvRect, isHair };
}

function createMongolAtlas(role: MongolRole): { atlas: THREE.DataTexture; hair: THREE.DataTexture } {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  const fill = (x0: number, y0: number, x1: number, y1: number, r: number, g: number, b: number, a: number, stripe = 0) => {
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const mod = stripe ? ((x + y) % stripe === 0 ? 12 : -4) : Math.round(Math.sin((x + y) * 0.25) * 5);
        const o = (y * size + x) * 4;
        data[o] = Math.max(0, Math.min(255, r + mod));
        data[o + 1] = Math.max(0, Math.min(255, g + mod));
        data[o + 2] = Math.max(0, Math.min(255, b + mod));
        data[o + 3] = a;
      }
    }
  };

  // (0,0)-(64,64): Horse coat (warm steppe bay/dun base; alpha=225 allows subtle deterministic shade variation via aTeamTint.a)
  if (role === 'mongol_outrider') {
    fill(0, 0, 64, 64, 148, 108, 74, 228);
  } else {
    fill(0, 0, 64, 64, 118, 92, 68, 228);
  }

  // (64,0)-(128,64): Team-tinted woven saddle blanket & deel trim (low alpha=42 -> vivid team trim)
  fill(64, 0, 128, 64, 236, 228, 212, 42, 6);

  // (0,64)-(64,128): Rider deel wool/felt coat (outrider: warm ochre-tan; warden: dark iron lamellar scales)
  if (role === 'mongol_outrider') {
    fill(0, 64, 64, 128, 154, 132, 98, 240, 8);
  } else {
    fill(0, 64, 64, 128, 92, 96, 102, 248, 4);
  }

  // (64,64)-(128,128): Fur brim / leather tack / skin face
  fill(64, 64, 128, 96, 198, 162, 130, 255);
  fill(64, 96, 128, 128, 68, 52, 38, 255);

  const atlas = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.magFilter = THREE.LinearFilter;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  atlas.generateMipmaps = true;
  atlas.needsUpdate = true;

  // Mane & tail dark hair cutout texture (alpha >= 0.45 where solid)
  const hSize = 32;
  const hData = new Uint8Array(hSize * hSize * 4);
  for (let y = 0; y < hSize; y++) {
    for (let x = 0; x < hSize; x++) {
      const o = (y * hSize + x) * 4;
      const strand = (x % 3 === 0 ? 18 : 0);
      hData[o] = 44 + strand;
      hData[o + 1] = 34 + strand;
      hData[o + 2] = 28 + strand;
      hData[o + 3] = 245;
    }
  }
  const hair = new THREE.DataTexture(hData, hSize, hSize, THREE.RGBAFormat);
  hair.colorSpace = THREE.SRGBColorSpace;
  hair.needsUpdate = true;

  return { atlas, hair };
}

const UV_COAT: [number, number, number, number] = [0.04, 0.04, 0.46, 0.46];
const UV_TEAM_TRIM: [number, number, number, number] = [0.54, 0.04, 0.96, 0.46];
const UV_DEEL: [number, number, number, number] = [0.04, 0.54, 0.46, 0.96];
const UV_SKIN: [number, number, number, number] = [0.54, 0.54, 0.96, 0.72];
const UV_TACK: [number, number, number, number] = [0.54, 0.78, 0.96, 0.96];
const UV_HAIR: [number, number, number, number] = [0.1, 0.1, 0.9, 0.9];

function buildMongolParts(role: MongolRole, lod: number): MountedPart[] {
  const parts: MountedPart[] = [];
  const heavy = role === 'mongol_warden';

  // Steppe horse barrel & croup
  parts.push(boxPart(heavy ? 0.62 : 0.54, 0.58, 1.48, 0, 1.18, 0, 'horseBody', UV_COAT));
  // Coordinated woven saddle blanket with team trim
  parts.push(boxPart(heavy ? 0.68 : 0.60, 0.36, 0.74, 0, 1.32, -0.04, 'horseBody', UV_TEAM_TRIM));
  if (heavy) {
    // Lamellar chest barding on warden warhorse
    parts.push(boxPart(0.66, 0.48, 0.42, 0, 1.16, 0.62, 'horseBody', UV_DEEL));
  }

  // Horse neck, head, mane, and tail
  parts.push(boxPart(0.28, 0.56, 0.38, 0, 1.56, 0.74, 'horseHead', UV_COAT, 0.36, 0, 0));
  parts.push(boxPart(0.24, 0.28, 0.46, 0, 1.76, 1.04, 'horseHead', UV_COAT, 0.25, 0, 0));
  if (lod < 2) {
    parts.push(boxPart(0.10, 0.52, 0.18, 0, 1.66, 0.62, 'mane', UV_HAIR, 0.36, 0, 0, true));
    parts.push(boxPart(0.14, 0.66, 0.14, 0, 0.94, -0.82, 'mane', UV_HAIR, -0.24, 0, 0, true));
  }

  // Four animated horse legs (grounded at y >= 0)
  const legW = heavy ? 0.16 : 0.13;
  parts.push(boxPart(legW, 0.94, legW, -0.20, 0.48, 0.52, 'flLeg', UV_COAT));
  parts.push(boxPart(legW, 0.94, legW, 0.20, 0.48, 0.52, 'frLeg', UV_COAT));
  parts.push(boxPart(legW, 0.94, legW, -0.20, 0.48, -0.52, 'blLeg', UV_COAT));
  parts.push(boxPart(legW, 0.94, legW, 0.20, 0.48, -0.52, 'brLeg', UV_COAT));

  // Rider seated firmly in saddle (y = 1.48..2.22, attached to horseBody bounce)
  parts.push(boxPart(heavy ? 0.48 : 0.40, 0.56, 0.28, 0, 1.78, -0.05, 'riderTorso', UV_DEEL));
  // Team-tinted sash / collar & shoulder trim
  parts.push(boxPart(heavy ? 0.52 : 0.44, 0.18, 0.32, 0, 1.94, -0.05, 'riderTorso', UV_TEAM_TRIM));
  parts.push(boxPart(0.22, 0.22, 0.22, 0, 2.18, -0.04, 'riderHead', UV_SKIN));

  if (!heavy) {
    // Outrider: fur-trimmed conical steppe hat + slung recurve bow & hip quiver
    parts.push(boxPart(0.36, 0.08, 0.36, 0, 2.28, -0.04, 'riderHead', UV_TACK));
    parts.push(boxPart(0.22, 0.18, 0.22, 0, 2.38, -0.04, 'riderHead', UV_TEAM_TRIM));
    parts.push(boxPart(0.11, 0.44, 0.12, -0.26, 1.80, 0.08, 'riderArm', UV_DEEL, 0.45, 0, 0));
    parts.push(boxPart(0.11, 0.44, 0.12, 0.26, 1.80, 0.10, 'riderArm', UV_DEEL, 0.55, 0, 0));
    if (lod < 2) {
      // Slung quiver + curved bow silhouette on flank
      parts.push(boxPart(0.12, 0.46, 0.12, 0.26, 1.62, -0.22, 'riderTorso', UV_TACK, -0.35, 0, 0.15));
      parts.push(boxPart(0.06, 0.78, 0.16, -0.28, 1.88, -0.18, 'riderTorso', UV_TACK, 0.2, 0, 0.22));
    }
  } else {
    // Warden: pointed lamellar helmet with crest + round bossed shield + polearm/lance accent
    parts.push(boxPart(0.29, 0.18, 0.29, 0, 2.32, -0.04, 'riderHead', UV_DEEL));
    parts.push(boxPart(0.12, 0.18, 0.12, 0, 2.48, -0.04, 'riderHead', UV_TEAM_TRIM));
    parts.push(boxPart(0.32, 0.14, 0.10, 0, 2.16, -0.16, 'riderHead', UV_DEEL)); // aventail neck guard
    parts.push(boxPart(0.13, 0.46, 0.13, -0.30, 1.82, 0.08, 'riderArm', UV_DEEL, 0.35, 0, 0));
    parts.push(boxPart(0.13, 0.46, 0.13, 0.30, 1.82, 0.14, 'riderArm', UV_DEEL, 0.55, 0, 0));
    if (lod < 2) {
      // Round shield on left flank + short bannered lance shaft on right
      parts.push(boxPart(0.10, 0.52, 0.52, -0.38, 1.78, 0.04, 'riderArm', UV_TEAM_TRIM));
      parts.push(boxPart(0.06, 1.55, 0.06, 0.36, 2.18, 0.18, 'riderArm', UV_TACK, 0.18, 0, 0));
      parts.push(boxPart(0.04, 0.26, 0.32, 0.36, 2.74, 0.26, 'riderArm', UV_TEAM_TRIM));
    }
  }

  return parts;
}

function sampleMountedPoint(
  bone: MountedPart['bone'],
  x: number,
  y: number,
  z: number,
  row: number,
): [number, number, number] {
  // Match MountedModels.ts row layout:
  // 0..7 idle (8), 8..23 trot (16), 24..39 gallop (16), 40..47 settle (8), 48..63 walk (16)
  let phase = 0;
  let ampLeg = 0;
  let bounce = 0;
  let pitch = 0;
  let settleDrop = 0;

  if (row < 8) {
    phase = (row / 8) * Math.PI * 2;
    bounce = Math.sin(phase) * 0.015;
  } else if (row < 24) {
    phase = ((row - 8) / 16) * Math.PI * 2;
    ampLeg = 0.42;
    bounce = Math.abs(Math.sin(phase)) * 0.07;
  } else if (row < 40) {
    phase = ((row - 24) / 16) * Math.PI * 2;
    ampLeg = 0.68;
    bounce = Math.sin(phase) * 0.11;
    pitch = Math.cos(phase) * 0.08;
  } else if (row < 48) {
    const t = (row - 40) / 7;
    settleDrop = t * 0.22;
    bounce = -settleDrop;
  } else {
    phase = ((row - 48) / 16) * Math.PI * 2;
    ampLeg = 0.28;
    bounce = Math.abs(Math.sin(phase)) * 0.035;
  }

  let rx = x;
  let ry = y;
  let rz = z;

  if (bone === 'flLeg' || bone === 'frLeg' || bone === 'blLeg' || bone === 'brLeg') {
    const offset = bone === 'flLeg' ? 0 : bone === 'brLeg' ? 0.4 : bone === 'frLeg' ? Math.PI : Math.PI + 0.4;
    const swing = Math.sin(phase + offset) * ampLeg;
    const hipY = 0.94;
    const hipZ = bone === 'flLeg' || bone === 'frLeg' ? 0.52 : -0.52;
    const dy = ry - hipY;
    const dz = rz - hipZ;
    ry = hipY + dy * Math.cos(swing) - dz * Math.sin(swing) - settleDrop * 0.4;
    rz = hipZ + dy * Math.sin(swing) + dz * Math.cos(swing);
  } else {
    // Horse body, head, mane, AND seated rider share the exact same vertical bounce & pitch so the rider stays attached!
    ry += bounce;
    if (pitch !== 0) {
      const cy = 1.18;
      const dy = ry - cy;
      ry = cy + dy * Math.cos(pitch) - rz * Math.sin(pitch);
      rz = dy * Math.sin(pitch) + rz * Math.cos(pitch);
    }
    if (bone === 'horseHead') {
      rz += Math.sin(phase) * (ampLeg * 0.08);
    } else if (bone === 'riderTorso' || bone === 'riderHead' || bone === 'riderArm') {
      // Subtle forward lean in gallop while remaining solidly seated on the saddle
      rz += ampLeg * 0.09;
    }
  }

  return [rx, Math.max(0, ry), rz];
}

function buildMongolLod(role: MongolRole, lod: number, atlas: THREE.DataTexture, hair: THREE.DataTexture): Model {
  const parts = buildMongolParts(role, lod);
  let totalVerts = 0;
  let totalIndices = 0;
  const cached: {
    pos: Float32Array;
    norm: Float32Array;
    uv: Float32Array;
    idx: Uint32Array | null;
    bone: MountedPart['bone'];
    uvRect: [number, number, number, number];
    isHair: boolean;
  }[] = [];

  for (const p of parts) {
    const pos = p.geo.getAttribute('position').array as Float32Array;
    const norm = p.geo.getAttribute('normal').array as Float32Array;
    const uv = p.geo.getAttribute('uv').array as Float32Array;
    const idxAttr = p.geo.getIndex();
    const vCount = pos.length / 3;
    const idx = idxAttr ? Uint32Array.from(idxAttr.array) : null;
    totalVerts += vCount;
    totalIndices += idx ? idx.length : vCount;
    cached.push({ pos, norm, uv, idx, bone: p.bone, uvRect: p.uvRect, isHair: Boolean(p.isHair) });
    p.geo.dispose();
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint32Array(totalIndices);
  const bones: MountedPart['bone'][] = new Array(totalVerts);

  let vOff = 0;
  let iOff = 0;
  for (const c of cached) {
    const vCount = c.pos.length / 3;
    positions.set(c.pos, vOff * 3);
    normals.set(c.norm, vOff * 3);
    const [u0, v0, u1, v1] = c.uvRect;
    const hairShift = c.isHair ? -2 : 0; // matches MountedModels.ts mane UV convention
    for (let i = 0; i < vCount; i++) {
      uvs[(vOff + i) * 2] = u0 + c.uv[i * 2] * (u1 - u0) + hairShift;
      uvs[(vOff + i) * 2 + 1] = v0 + c.uv[i * 2 + 1] * (v1 - v0);
      bones[vOff + i] = c.bone;
    }
    if (c.idx) {
      for (let i = 0; i < c.idx.length; i++) indices[iOff + i] = c.idx[i] + vOff;
      iOff += c.idx.length;
    } else {
      for (let i = 0; i < vCount; i++) indices[iOff + i] = vOff + i;
      iOff += vCount;
    }
    vOff += vCount;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();

  const motionData = new Uint16Array(totalVerts * RIDER_ROWS * 4);
  for (let row = 0; row < RIDER_ROWS; row++) {
    for (let v = 0; v < totalVerts; v++) {
      const [tx, ty, tz] = sampleMountedPoint(
        bones[v],
        positions[v * 3],
        positions[v * 3 + 1],
        positions[v * 3 + 2],
        row,
      );
      const off = (row * totalVerts + v) * 4;
      motionData[off] = THREE.DataUtils.toHalfFloat(tx);
      motionData[off + 1] = THREE.DataUtils.toHalfFloat(ty);
      motionData[off + 2] = THREE.DataUtils.toHalfFloat(tz);
      motionData[off + 3] = THREE.DataUtils.toHalfFloat(1);
    }
  }
  const motion = new THREE.DataTexture(motionData, totalVerts, RIDER_ROWS, THREE.RGBAFormat, THREE.HalfFloatType);
  motion.needsUpdate = true;

  return { geometry, atlas, hair, motion };
}

export function buildMongolKit(role: MongolRole): Model[] {
  const { atlas, hair } = createMongolAtlas(role);
  return [0, 1, 2].map((lod) => buildMongolLod(role, lod, atlas, hair));
}
