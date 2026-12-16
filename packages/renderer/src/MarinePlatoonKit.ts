import * as THREE from 'three';
import type { Model } from './HistoricalModels.js';
import type { FormationPlacement } from '@battlelab/scenario-schema';

export function marineEligible(f: FormationPlacement) {
  return f.unitType === 'modern_light_infantry' && (!f.model || f.model === 'auto');
}

/**
 * Original MIT procedural Marine Platoon visual family (Issue #38 / #39).
 * - Zero runtime downloads (0 external asset bytes).
 * - Two cohesive silhouette variants (`marine_a`: high-cut visor helmet + compact coastal pack;
 *   `marine_b`: comms-rail helmet + twin-pouch radio pack + asymmetric shoulder pad).
 * - Four restrained geometric squad marks readable without color:
 *   0: Chevron (^), 1: Twin Bars (=), 2: Diamond (<>), 3: Cross (+).
 * - Produces standard 3-LOD Model[] with 32-row baked VAT motion compatible with `installPose`:
 *   rows 0..7 = idle, 8..15 = walk/march, 16..23 = action/brace, 24..31 = fall.
 */

export type MarineVariant = 'marine_a' | 'marine_b';
export const MARINE_SQUAD_SYMBOLS = ['chevron', 'bars', 'diamond', 'cross'] as const;
export type MarineSquadSymbol = (typeof MARINE_SQUAD_SYMBOLS)[number];

interface PartSpec {
  geo: THREE.BufferGeometry;
  bone: 'torso' | 'head' | 'leftArm' | 'rightArm' | 'leftLeg' | 'rightLeg' | 'pack';
  uvRect: [number, number, number, number]; // [u0, v0, u1, v1] into atlas
}

function boxPart(
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  bone: PartSpec['bone'],
  uvRect: [number, number, number, number],
  rx = 0,
  ry = 0,
  rz = 0,
): PartSpec {
  const geo = new THREE.BoxGeometry(w, h, d);
  if (rx || ry || rz) {
    geo.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)));
  }
  geo.translate(x, y, z);
  return { geo, bone, uvRect };
}

/**
 * Creates a crisp 128x128 coastal-palette RGBA DataTexture atlas.
 * Alpha channel encodes team-tint mask (alpha < 1 blends `aTeamTint` in `installPose` shader:
 * `mix(cloth.rgb, vec3(1.0), tex.a)` -> low alpha = strong team tint, alpha=255 = fixed coastal cloth).
 */
function createMarineAtlas(variant: MarineVariant): THREE.DataTexture {
  const size = 128;
  const data = new Uint8Array(size * size * 4);

  const fillRect = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    r: number,
    g: number,
    b: number,
    a: number,
    foldAmp = 6,
  ) => {
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        // Subtle fabric fold / seam shading
        const fold = Math.round(Math.sin((x + y * 0.5) * 0.35) * foldAmp);
        const off = (y * size + x) * 4;
        data[off] = Math.max(0, Math.min(255, r + fold));
        data[off + 1] = Math.max(0, Math.min(255, g + fold));
        data[off + 2] = Math.max(0, Math.min(255, b + fold));
        data[off + 3] = a;
      }
    }
  };

  // Quadrant (0,0)-(64,64): Coastal slate-olive fatigues (subtle team tint blend, alpha=215)
  const baseR = variant === 'marine_a' ? 88 : 80;
  const baseG = variant === 'marine_a' ? 104 : 98;
  const baseB = variant === 'marine_a' ? 102 : 94;
  fillRect(0, 0, 64, 64, baseR, baseG, baseB, 215, 7);

  // Quadrant (64,0)-(128,64): Team-tinted shoulder/chest tactical panels (strong team tint, alpha=38)
  fillRect(64, 0, 128, 64, 232, 236, 238, 38, 4);
  // Crisp high-contrast fictional geometric patch on shoulder tile (white ink, alpha=255 so readable without color)
  for (let i = 0; i < 16; i++) {
    // Diagonal chevron / bar motif in center of panel
    const px = 88 + i;
    const py = variant === 'marine_a' ? 24 + Math.abs(i - 8) : 28 + (i % 4 < 2 ? 0 : 8);
    fillRect(px, py, px + 2, py + 3, 245, 244, 238, 255, 0);
  }

  // Quadrant (0,64)-(64,128): Matte coastal-grey helmet, boots, and polymer pack (alpha=255)
  fillRect(0, 64, 64, 128, 62, 70, 74, 255, 4);

  // Quadrant (64,64)-(128,128): Warm skin tone & dark visor band (alpha=255)
  fillRect(64, 64, 128, 96, 198, 162, 134, 255, 2);
  fillRect(64, 96, 128, 128, 42, 48, 54, 255, 2);

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const UV_FATIGUE: [number, number, number, number] = [0.04, 0.04, 0.46, 0.46];
const UV_TEAM_PANEL: [number, number, number, number] = [0.54, 0.04, 0.96, 0.46];
const UV_GEAR: [number, number, number, number] = [0.04, 0.54, 0.46, 0.96];
const UV_FACE: [number, number, number, number] = [0.54, 0.54, 0.96, 0.72];
const UV_VISOR: [number, number, number, number] = [0.54, 0.78, 0.96, 0.96];

function buildMarineParts(variant: MarineVariant, lod: number): PartSpec[] {
  const parts: PartSpec[] = [];

  // Torso & coastal plate vest
  parts.push(boxPart(0.42, 0.54, 0.24, 0, 1.12, 0, 'torso', UV_FATIGUE));
  parts.push(boxPart(0.38, 0.36, 0.28, 0, 1.16, 0.01, 'torso', UV_TEAM_PANEL));

  // Legs (grounded cleanly at y >= 0)
  parts.push(boxPart(0.16, 0.76, 0.18, -0.12, 0.42, 0, 'leftLeg', UV_FATIGUE));
  parts.push(boxPart(0.16, 0.76, 0.18, 0.12, 0.42, 0, 'rightLeg', UV_FATIGUE));
  if (lod < 2) {
    parts.push(boxPart(0.17, 0.16, 0.24, -0.12, 0.08, 0.03, 'leftLeg', UV_GEAR));
    parts.push(boxPart(0.17, 0.16, 0.24, 0.12, 0.08, 0.03, 'rightLeg', UV_GEAR));
  }

  // Arms + shoulder pads (team-tinted panel on shoulders for overhead & 3/4 readability)
  parts.push(boxPart(0.13, 0.52, 0.14, -0.28, 1.10, 0.04, 'leftArm', UV_FATIGUE, 0.22, 0, 0));
  parts.push(boxPart(0.13, 0.52, 0.14, 0.28, 1.10, 0.08, 'rightArm', UV_FATIGUE, 0.32, 0, 0));
  parts.push(boxPart(0.16, 0.14, 0.18, -0.28, 1.32, 0, 'leftArm', UV_TEAM_PANEL));
  parts.push(boxPart(0.16, 0.14, 0.18, 0.28, 1.32, 0, 'rightArm', UV_TEAM_PANEL));

  // Head + distinct coastal helmet silhouette per variant
  parts.push(boxPart(0.22, 0.22, 0.22, 0, 1.54, 0, 'head', UV_FACE));
  if (variant === 'marine_a') {
    // High-cut coastal helmet with recessed dark visor & forward brim
    parts.push(boxPart(0.28, 0.16, 0.29, 0, 1.66, -0.01, 'head', UV_GEAR));
    if (lod < 2) {
      parts.push(boxPart(0.24, 0.07, 0.08, 0, 1.57, 0.12, 'head', UV_VISOR));
      parts.push(boxPart(0.28, 0.05, 0.10, 0, 1.62, 0.14, 'head', UV_TEAM_PANEL));
    }
    // Compact angular coastal assault pack
    parts.push(boxPart(0.30, 0.42, 0.18, 0, 1.15, -0.20, 'pack', UV_GEAR));
  } else {
    // Comms-rail helmet with side ear-pro & short vertical antenna mast
    parts.push(boxPart(0.29, 0.15, 0.27, 0, 1.65, 0, 'head', UV_GEAR));
    parts.push(boxPart(0.34, 0.09, 0.10, 0, 1.56, 0, 'head', UV_TEAM_PANEL));
    // Twin-pouch radio pack + short comms whip
    parts.push(boxPart(0.34, 0.46, 0.20, 0, 1.16, -0.21, 'pack', UV_GEAR));
    if (lod < 2) {
      parts.push(boxPart(0.04, 0.46, 0.04, -0.14, 1.56, -0.22, 'pack', UV_VISOR));
      parts.push(boxPart(0.16, 0.16, 0.22, 0.26, 1.34, 0.02, 'rightArm', UV_TEAM_PANEL, 0, 0, -0.18));
    }
  }

  return parts;
}

function transformBonePoint(
  bone: PartSpec['bone'],
  x: number,
  y: number,
  z: number,
  row: number,
): [number, number, number] {
  const band = Math.floor(row / 8); // 0=idle, 1=walk, 2=action, 3=fall
  const phase = ((row % 8) / 8) * Math.PI * 2;
  let rx = x;
  let ry = y;
  let rz = z;

  if (band === 0) {
    // Idle: subtle breathing bob
    const breath = Math.sin(phase) * 0.015;
    if (bone !== 'leftLeg' && bone !== 'rightLeg') ry += breath;
  } else if (band === 1) {
    // Walk/march: crisp leg & arm counter-swing + slight stride bob
    const swing = Math.sin(phase);
    const bob = Math.abs(Math.cos(phase)) * 0.035;
    if (bone === 'leftLeg' || bone === 'rightLeg') {
      const sign = bone === 'leftLeg' ? 1 : -1;
      const a = swing * 0.52 * sign;
      const py = 0.78;
      const dy = ry - py;
      const dz = rz;
      ry = py + dy * Math.cos(a) - dz * Math.sin(a);
      rz = dy * Math.sin(a) + dz * Math.cos(a);
    } else if (bone === 'leftArm' || bone === 'rightArm') {
      const sign = bone === 'leftArm' ? -1 : 1;
      const a = swing * 0.36 * sign;
      const py = 1.32;
      const dy = ry - py;
      const dz = rz;
      ry = py + dy * Math.cos(a) - dz * Math.sin(a) + bob;
      rz = dy * Math.sin(a) + dz * Math.cos(a);
    } else {
      ry += bob;
    }
  } else if (band === 2) {
    // Action/brace: forward tactical lean & raised arms
    const pulse = Math.sin(phase) * 0.06;
    if (bone === 'leftArm' || bone === 'rightArm') {
      rz += 0.14 + pulse;
      ry += 0.08;
    } else if (bone === 'torso' || bone === 'head' || bone === 'pack') {
      rz += 0.06 + pulse * 0.4;
      ry -= 0.04;
    }
  } else {
    // Fall: progressive drop to ground (clamped y >= 0.04)
    const t = (row % 8) / 7;
    const angle = t * (Math.PI * 0.48);
    const py = 0.08;
    const dy = ry - py;
    const dz = rz;
    ry = Math.max(0.04, py + dy * Math.cos(angle) - dz * Math.sin(angle));
    rz = dy * Math.sin(angle) + dz * Math.cos(angle) - t * 0.35;
  }

  return [rx, Math.max(0, ry), rz];
}

function buildMarineLod(variant: MarineVariant, lod: number, atlas: THREE.DataTexture): Model {
  const parts = buildMarineParts(variant, lod);
  let totalVerts = 0;
  let totalIndices = 0;
  const cached: { pos: Float32Array; norm: Float32Array; uv: Float32Array; idx: Uint32Array | null; bone: PartSpec['bone']; uvRect: [number, number, number, number] }[] = [];

  for (const p of parts) {
    const pos = p.geo.getAttribute('position').array as Float32Array;
    const norm = p.geo.getAttribute('normal').array as Float32Array;
    const uv = p.geo.getAttribute('uv').array as Float32Array;
    const idxAttr = p.geo.getIndex();
    const vCount = pos.length / 3;
    const idx = idxAttr ? Uint32Array.from(idxAttr.array) : null;
    totalVerts += vCount;
    totalIndices += idx ? idx.length : vCount;
    cached.push({ pos, norm, uv, idx, bone: p.bone, uvRect: p.uvRect });
    p.geo.dispose();
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const indices = new Uint32Array(totalIndices);
  const bones: PartSpec['bone'][] = new Array(totalVerts);

  let vOff = 0;
  let iOff = 0;
  for (const c of cached) {
    const vCount = c.pos.length / 3;
    positions.set(c.pos, vOff * 3);
    normals.set(c.norm, vOff * 3);
    const [u0, v0, u1, v1] = c.uvRect;
    for (let i = 0; i < vCount; i++) {
      uvs[(vOff + i) * 2] = u0 + c.uv[i * 2] * (u1 - u0);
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

  // Bake 32-row HalfFloat VAT motion texture (exact `installPose` contract)
  const rows = 32;
  const motionData = new Uint16Array(totalVerts * rows * 4);
  for (let row = 0; row < rows; row++) {
    for (let v = 0; v < totalVerts; v++) {
      const [tx, ty, tz] = transformBonePoint(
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
  const motion = new THREE.DataTexture(motionData, totalVerts, rows, THREE.RGBAFormat, THREE.HalfFloatType);
  motion.needsUpdate = true;

  return { geometry, atlas, motion };
}

export function buildMarineKit(variant: MarineVariant): Model[] {
  const atlas = createMarineAtlas(variant);
  return [0, 1, 2].map((lod) => buildMarineLod(variant, lod, atlas));
}

/**
 * Builds a single high-contrast monochrome geometric squad badge texture
 * (readable without color: 0=Chevron, 1=Twin Bars, 2=Diamond, 3=Cross).
 */
export function createSquadBadgeTexture(symbol: MarineSquadSymbol): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const setPx = (x: number, y: number, r: number, g: number, b: number, a = 255) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const o = (y * size + x) * 4;
    data[o] = r;
    data[o + 1] = g;
    data[o + 2] = b;
    data[o + 3] = a;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const border = x < 4 || y < 4 || x >= size - 4 || y >= size - 4;
      if (border) {
        setPx(x, y, 240, 240, 236, 255);
      } else {
        setPx(x, y, 32, 38, 44, 235);
      }
    }
  }
  const cx = 32;
  const cy = 32;
  for (let y = 8; y < 56; y++) {
    for (let x = 8; x < 56; x++) {
      let mark = false;
      if (symbol === 'chevron') {
        const dy = Math.abs(x - cx) - (y - 20);
        mark = Math.abs(dy) < 5 && y >= 18 && y <= 46;
      } else if (symbol === 'bars') {
        mark = (Math.abs(y - 24) < 4 || Math.abs(y - 40) < 4) && x >= 14 && x <= 50;
      } else if (symbol === 'diamond') {
        const d = Math.abs(x - cx) + Math.abs(y - cy);
        mark = d <= 18 && d >= 10;
      } else if (symbol === 'cross') {
        mark = (Math.abs(x - cx) < 5 && y >= 14 && y <= 50) || (Math.abs(y - cy) < 5 && x >= 14 && x <= 50);
      }
      if (mark) setPx(x, y, 246, 245, 240, 255);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Restrained world-space geometric squad badges for the 4 Marine squads (readable without color).
 * Rendered in 4 tiny billboarded/overhead quads (one per squad, zero gameplay impact).
 */
export class MarineSquadMarkers {
  readonly group = new THREE.Group();
  private readonly textures: THREE.DataTexture[];
  private readonly materials: THREE.MeshBasicMaterial[];
  private readonly geometry: THREE.PlaneGeometry;
  private readonly meshes: THREE.Mesh[] = [];

  constructor() {
    this.group.name = 'Marine squad geometric marks';
    this.group.visible = false;
    this.geometry = new THREE.PlaneGeometry(1.15, 1.15);
    this.textures = MARINE_SQUAD_SYMBOLS.map((s) => createSquadBadgeTexture(s));
    this.materials = this.textures.map(
      (map) =>
        new THREE.MeshBasicMaterial({
          map,
          transparent: true,
          side: THREE.FrontSide,
          depthWrite: false,
          toneMapped: false,
        }),
    );
  }

  update(entries: readonly { x: number; y: number; z: number; squadIndex: number; active?: boolean }[], visible: boolean): void {
    this.group.visible = visible && entries.length > 0;
    if (!this.group.visible) return;
    while (this.meshes.length < entries.length) {
      const idx = this.meshes.length % 4;
      const m = new THREE.Mesh(this.geometry, this.materials[idx]);
      m.name = `Marine squad badge (${MARINE_SQUAD_SYMBOLS[idx]})`;
      this.group.add(m);
      this.meshes.push(m);
    }
    for (let i = 0; i < this.meshes.length; i++) {
      const m = this.meshes[i];
      if (i < entries.length) {
        const e = entries[i];
        const slot = e.squadIndex % this.materials.length;
        if (m.material !== this.materials[slot]) {
          m.material = this.materials[slot];
          m.name = `Marine squad badge (${MARINE_SQUAD_SYMBOLS[slot]})`;
        }
        m.position.set(e.x, e.y + 3.1, e.z);
        m.visible = e.active ?? true;
      } else {
        m.visible = false;
      }
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const m of this.meshes) m.removeFromParent();
    this.meshes.length = 0;
    this.geometry.dispose();
    for (const mat of this.materials) mat.dispose();
    for (const tex of this.textures) tex.dispose();
  }
}
