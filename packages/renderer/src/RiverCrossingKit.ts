import * as THREE from 'three';
import type { BattlefieldTerrain, CrossingPoint } from '@battlelab/terrain';

/** Minimum lateral clearance (world units) between the playable crossing edge
 *  (|x - crossing.x| = crossing.width * 0.5) and any solid above-deck structure. */
export const CROSSING_SOLID_CLEARANCE = 0.14;

export interface SolidBoxSpan {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
  kind: 'curb' | 'post' | 'rail' | 'bollard' | 'abutment_wing' | 'ford_post' | 'shore_stone';
}

export interface BridgeLayout {
  crossing: CrossingPoint;
  deckTopY: number;
  deckThickness: number;
  deckWidth: number;
  deckLength: number;
  railHalfLength: number;
  playableMinX: number;
  playableMaxX: number;
  curbCenterOffset: number;
  curbHalfWidth: number;
  postZOffsets: number[];
  pierZOffsets: number[];
  abutmentZOffsets: [number, number];
  approachRampLength: number;
  aboveDeckSolids: SolidBoxSpan[];
}

export interface FordLayout {
  crossing: CrossingPoint;
  waterLevel: number;
  playableMinX: number;
  playableMaxX: number;
  bedWidth: number;
  bedLength: number;
  bankExtend: number;
  markerPosts: Array<{ x: number; y: number; z: number; radius: number; height: number }>;
  shoreStones: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; rotY: number }>;
  aboveGroundSolids: SolidBoxSpan[];
}

export interface RiverCrossingLayout {
  bridges: BridgeLayout[];
  fords: FordLayout[];
}

function hash2i(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) >>> 0;
  n = Math.imul(n, 1274126177) >>> 0;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise2D(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % period) + period) % period;
  const y0 = ((yi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const a = hash2i(x0, y0, seed);
  const b = hash2i(x1, y0, seed);
  const c = hash2i(x0, y1, seed);
  const d = hash2i(x1, y1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function makeDataTexture(data: Uint8Array, size: number, repeatX: number, repeatY: number): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Deterministic weathered transverse timber plank texture (MIT, 256x256 RGBA). */
export function createTimberPlankTexture(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const planks = 16;
  const plankH = size / planks;

  for (let y = 0; y < size; y++) {
    const plankIdx = Math.floor(y / plankH);
    const localY = (y % plankH) / plankH;
    const plankTone = (hash2i(plankIdx, 7, 101) - 0.5) * 26;
    const buttX = Math.floor(hash2i(plankIdx, 19, 103) * size);
    const isSeamY = localY < 0.085 || localY > 0.93;

    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const u = x / size;
      // Subtle center traffic wear along the carriageway
      const centerWear = Math.exp(-Math.pow((u - 0.5) / 0.28, 2)) * 18;
      // Edge dampness near curbs
      const edgeDamp = Math.pow(Math.abs(u - 0.5) * 2, 3) * 22;
      // Wood grain streaks running horizontally across the bridge width
      const grain =
        (valueNoise2D((x / size) * 14, (y / size) * 56 + plankIdx * 1.7, 64, 211) - 0.5) * 24 +
        (valueNoise2D((x / size) * 32, (y / size) * 96, 64, 223) - 0.5) * 10;
      const distButt = Math.min(Math.abs(x - buttX), size - Math.abs(x - buttX));
      const isButt = distButt < 1.5;

      let r = 132 + plankTone + grain + centerWear - edgeDamp;
      let g = 104 + plankTone * 0.85 + grain * 0.82 + centerWear * 0.85 - edgeDamp * 0.9;
      let b = 74 + plankTone * 0.65 + grain * 0.62 + centerWear * 0.65 - edgeDamp * 0.7;

      if (isSeamY || isButt) {
        r *= 0.44;
        g *= 0.42;
        b *= 0.4;
      }

      data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      data[idx + 3] = 255;
    }
  }
  return makeDataTexture(data, size, 1, 1);
}

/** Deterministic coursed river-stone masonry texture for abutments and piers (MIT, 256x256 RGBA). */
export function createAbutmentStoneTexture(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const rows = 8;
  const rowH = size / rows;

  for (let y = 0; y < size; y++) {
    const row = Math.floor(y / rowH);
    const ly = (y % rowH) / rowH;
    const cols = row % 2 === 0 ? 4 : 5;
    const colW = size / cols;
    const stagger = (row % 2) * (colW * 0.45);
    // Damp moss/waterline darkening toward the bottom of the texture
    const v = y / size;
    const damp = Math.max(0, 1 - v * 2.2) * 26;

    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const sx = (x + stagger) % size;
      const col = Math.floor(sx / colW);
      const lx = (sx % colW) / colW;
      const mortar = ly < 0.08 || ly > 0.93 || lx < 0.045 || lx > 0.955;

      const blockTint = (hash2i(col, row, 307) - 0.5) * 30;
      const grain = (valueNoise2D((x / size) * 20, (y / size) * 20, 32, 313) - 0.5) * 22;
      const moss =
        v < 0.38 ? Math.max(0, valueNoise2D((x / size) * 12, (y / size) * 12, 16, 331) - 0.55) * 55 : 0;

      let r = 138 + blockTint + grain - damp - moss * 0.4;
      let g = 133 + blockTint * 0.95 + grain - damp * 0.8 + moss * 0.35;
      let b = 122 + blockTint * 0.85 + grain - damp * 0.9 - moss * 0.35;

      if (mortar) {
        r = 78 + grain * 0.3 - damp * 0.5;
        g = 75 + grain * 0.3 - damp * 0.45;
        b = 68 + grain * 0.3 - damp * 0.5;
      }

      data[idx] = Math.max(0, Math.min(255, Math.round(r)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      data[idx + 3] = 255;
    }
  }
  return makeDataTexture(data, size, 1, 1);
}

/** Deterministic shallow river cobble & silt texture for ford beds (MIT, 256x256 RGBA). */
export function createFordCobbleTexture(size = 256): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const grid = 12;

  for (let y = 0; y < size; y++) {
    const gy = (y / size) * grid;
    const cy = Math.floor(gy);
    for (let x = 0; x < size; x++) {
      const gx = (x / size) * grid;
      const cx = Math.floor(gx);

      // Cellular Voronoi distance to nearest pebble center (periodic)
      let minD2 = 99;
      let bestId = 0;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const nx = ((cx + ox) % grid + grid) % grid;
          const ny = ((cy + oy) % grid + grid) % grid;
          const px = cx + ox + 0.2 + hash2i(nx, ny, 409) * 0.6;
          const py = cy + oy + 0.2 + hash2i(nx, ny, 419) * 0.6;
          const dx = gx - px;
          const dy = gy - py;
          const d2 = dx * dx + dy * dy;
          if (d2 < minD2) {
            minD2 = d2;
            bestId = nx * 31 + ny * 97;
          }
        }
      }

      const d = Math.sqrt(minD2);
      const stoneMask = Math.max(0, Math.min(1, (0.43 - d) / 0.14));
      const stoneShade = (hash2i(bestId, 3, 431) - 0.5) * 34;
      const micro = (valueNoise2D((x / size) * 24, (y / size) * 24, 32, 439) - 0.5) * 16;

      // Silt base vs rounded river cobbles
      const siltR = 112 + micro;
      const siltG = 102 + micro * 0.9;
      const siltB = 84 + micro * 0.75;

      const cobR = 158 + stoneShade + micro * 0.7;
      const cobG = 151 + stoneShade * 0.92 + micro * 0.7;
      const cobB = 137 + stoneShade * 0.8 + micro * 0.65;

      const idx = (y * size + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round(siltR + (cobR - siltR) * stoneMask)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(siltG + (cobG - siltG) * stoneMask)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(siltB + (cobB - siltB) * stoneMask)));
      data[idx + 3] = 255;
    }
  }
  return makeDataTexture(data, size, 1, 1);
}

/** Pure deterministic planner mapping BattlefieldTerrain crossings to bridge and ford layouts.
 *  Every above-deck / above-ground solid element is placed strictly outside the playable corridor
 *  [crossing.x - crossing.width * 0.5, crossing.x + crossing.width * 0.5]. */
export function buildRiverCrossingLayout(terrain: BattlefieldTerrain): RiverCrossingLayout {
  const bridges: BridgeLayout[] = [];
  const fords: FordLayout[] = [];
  if (!terrain.hasRiver || terrain.crossings.length === 0) {
    return { bridges, fords };
  }

  for (let idx = 0; idx < terrain.crossings.length; idx++) {
    const c = terrain.crossings[idx];
    const halfW = c.width * 0.5;
    const halfL = c.length * 0.5;
    const playableMinX = c.x - halfW;
    const playableMaxX = c.x + halfW;

    if (c.isBridge) {
      const centerH = terrain.getHeight(c.x, c.z);
      const deckTopY = Math.max(0.65, centerH) + 0.06;
      const deckThickness = 0.48;
      const curbHalfWidth = 0.28;
      // Inner face of curb is at halfW + CROSSING_SOLID_CLEARANCE
      const curbCenterOffset = halfW + CROSSING_SOLID_CLEARANCE + curbHalfWidth;
      const deckWidth = c.width + (CROSSING_SOLID_CLEARANCE + curbHalfWidth * 2) * 2;
      const approachRampLength = Math.min(5.2, Math.max(2.8, c.length * 0.14));
      // Keep above-deck railings and end bollards within the channel-constrained span so
      // formations fanning out on the dry bank never clip into solid posts or wing walls.
      const railHalfLength = Math.max(
        terrain.riverHalfWidth * 0.85,
        Math.min(halfL - 2.2, terrain.riverHalfWidth + 1.4),
      );

      const railLen = railHalfLength * 2;
      const postStep = Math.max(3.6, Math.min(5.2, railLen / Math.max(4, Math.round(railLen / 4.4))));
      const postCount = Math.max(4, Math.round(railLen / postStep));
      const postZOffsets: number[] = [];
      for (let i = 0; i <= postCount; i++) {
        postZOffsets.push(-railHalfLength + (i / postCount) * railLen);
      }

      const pierCount = Math.max(2, Math.min(5, Math.round(railLen / 10)));
      const pierZOffsets: number[] = [];
      for (let i = 0; i < pierCount; i++) {
        const t = pierCount === 1 ? 0 : (i / (pierCount - 1)) * 2 - 1;
        pierZOffsets.push(t * Math.min(halfL * 0.6, terrain.riverHalfWidth * 0.72));
      }

      const abutmentZOffsets: [number, number] = [-railHalfLength - 0.8, railHalfLength + 0.8];
      const aboveDeckSolids: SolidBoxSpan[] = [];

      for (const side of [-1, 1] as const) {
        const cx = c.x + side * curbCenterOffset;
        // Continuous timber wheel-curb + top railing outside playable corridor
        aboveDeckSolids.push({
          minX: cx - curbHalfWidth,
          maxX: cx + curbHalfWidth,
          minZ: c.z - railHalfLength,
          maxZ: c.z + railHalfLength,
          minY: deckTopY,
          maxY: deckTopY + 1.12,
          kind: 'curb',
        });

        // Distinct stone entry bollards at both ends of the channel span (strictly outside playable X)
        for (const endSign of [-1, 1] as const) {
          const bollardHalfW = 0.52;
          const bollardX = c.x + side * (halfW + CROSSING_SOLID_CLEARANCE + bollardHalfW + 0.18);
          const bollardZ = c.z + endSign * (railHalfLength + 0.62);
          aboveDeckSolids.push({
            minX: bollardX - bollardHalfW,
            maxX: bollardX + bollardHalfW,
            minZ: bollardZ - 0.62,
            maxZ: bollardZ + 0.62,
            minY: terrain.waterLevel - 2.2,
            maxY: deckTopY + 1.55,
            kind: 'bollard',
          });
        }
      }

      bridges.push({
        crossing: c,
        deckTopY,
        deckThickness,
        deckWidth,
        deckLength: c.length,
        railHalfLength,
        playableMinX,
        playableMaxX,
        curbCenterOffset,
        curbHalfWidth,
        postZOffsets,
        pierZOffsets,
        abutmentZOffsets,
        approachRampLength,
        aboveDeckSolids,
      });
    } else {
      const bankExtend = 5.5;
      const bedWidth = c.width + 2.4;
      const bedLength = c.length + bankExtend * 2;
      const markerPosts: FordLayout['markerPosts'] = [];
      const shoreStones: FordLayout['shoreStones'] = [];
      const aboveGroundSolids: SolidBoxSpan[] = [];

      const postRadius = 0.2;
      const postOffset = halfW + CROSSING_SOLID_CLEARANCE + postRadius + 0.35;
      const postZFractions = [-0.46, -0.16, 0.16, 0.46];

      for (const side of [-1, 1] as const) {
        for (const zf of postZFractions) {
          const px = c.x + side * postOffset;
          const pz = c.z + zf * c.length;
          const groundY = terrain.getHeight(px, pz);
          const baseY = Math.min(groundY, terrain.waterLevel - 0.4);
          const topY = Math.max(terrain.waterLevel + 1.45, groundY + 1.25);
          const height = Math.max(1.8, topY - baseY);
          markerPosts.push({ x: px, y: baseY + height * 0.5, z: pz, radius: postRadius, height });
          aboveGroundSolids.push({
            minX: px - postRadius,
            maxX: px + postRadius,
            minZ: pz - postRadius,
            maxZ: pz + postRadius,
            minY: baseY,
            maxY: topY,
            kind: 'ford_post',
          });
        }

        // Flanking wet river boulders outside the playable ford edge
        const stoneCount = 6;
        for (let s = 0; s < stoneCount; s++) {
          const t = (s / (stoneCount - 1)) * 2 - 1;
          const jitterX = hash2i(idx * 17 + s, side > 0 ? 1 : 2, 503) * 1.1;
          const jitterZ = (hash2i(idx * 23 + s, side > 0 ? 3 : 4, 509) - 0.5) * 2.2;
          const sx = 0.45 + hash2i(s, idx, 521) * 0.55;
          const sy = 0.3 + hash2i(s, idx + 7, 523) * 0.32;
          const sz = 0.45 + hash2i(s, idx + 13, 541) * 0.55;
          const rx = c.x + side * (halfW + CROSSING_SOLID_CLEARANCE + sx + 0.45 + jitterX);
          const rz = c.z + t * (halfL + 1.8) + jitterZ;
          const ry = terrain.getHeight(rx, rz);
          const rotY = hash2i(s, idx + 29, 547) * Math.PI * 2;
          shoreStones.push({ x: rx, y: ry + sy * 0.25, z: rz, sx, sy, sz, rotY });
          aboveGroundSolids.push({
            minX: rx - sx,
            maxX: rx + sx,
            minZ: rz - sz,
            maxZ: rz + sz,
            minY: ry - sy * 0.2,
            maxY: ry + sy * 0.85,
            kind: 'shore_stone',
          });
        }
      }

      fords.push({
        crossing: c,
        waterLevel: terrain.waterLevel,
        playableMinX,
        playableMaxX,
        bedWidth,
        bedLength,
        bankExtend,
        markerPosts,
        shoreStones,
        aboveGroundSolids,
      });
    }
  }

  return { bridges, fords };
}

function buildFordBedGeometry(terrain: BattlefieldTerrain, ford: FordLayout): THREE.BufferGeometry {
  const segX = Math.max(10, Math.round(ford.bedWidth * 0.8));
  const segZ = Math.max(16, Math.round(ford.bedLength * 0.65));
  const geo = new THREE.PlaneGeometry(ford.bedWidth, ford.bedLength, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const c = ford.crossing;
  const halfPlayW = c.width * 0.5;
  const halfPlayL = c.length * 0.5;

  const col = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const lz = pos.getZ(i);
    // Slightly narrow the ford footprint organically at the ends so it blends into banks
    const endNorm = Math.min(1, Math.abs(lz) / (ford.bedLength * 0.5));
    const taper = 1 - 0.12 * endNorm * endNorm;
    const wx = c.x + lx * taper;
    const wz = c.z + lz;
    const groundY = terrain.getHeight(wx, wz);

    // Conform closely to the riverbed and dip below terrain at the outer perimeter so no hard slab edges show
    const lateralFrac = Math.min(1, Math.abs(lx) / (ford.bedWidth * 0.5));
    const endFrac = Math.max(0, (Math.abs(lz) - halfPlayL * 0.85) / Math.max(1.0, ford.bankExtend + halfPlayL * 0.15));
    const edgeFade = Math.max(0, 1 - Math.max(Math.pow(lateralFrac, 2.4), Math.pow(endFrac, 1.8)));
    const lift = 0.06 * edgeFade - 0.18 * (1 - edgeFade);

    pos.setXYZ(i, wx, groundY + lift, wz);
    uv.setXY(i, (lx + ford.bedWidth * 0.5) / 3.8, (lz + ford.bedLength * 0.5) / 3.8);

    // Color transition: shallow submerged cobbles -> dark wet shoreline -> damp bank approach
    const depthBelowWater = ford.waterLevel - groundY;
    if (depthBelowWater > -0.05) {
      // Submerged shallow stone causeway (pale river stones visible under translucent water)
      col.setRGB(0.84, 0.82, 0.74);
    } else if (depthBelowWater > -0.65) {
      // Wet darkened shoreline gravel/silt
      const t = (depthBelowWater + 0.65) / 0.6;
      col.setRGB(0.45 + t * 0.28, 0.43 + t * 0.27, 0.37 + t * 0.24);
    } else {
      // Damp earth/gravel bank approach blending back toward grassy bank tone
      const t = Math.min(1, (-depthBelowWater - 0.65) / 1.4);
      col.setRGB(0.52 + t * 0.12, 0.5 + t * 0.14, 0.41 + t * 0.08);
    }

    if (Math.abs(lx) > halfPlayW) {
      col.multiplyScalar(0.88);
    }
    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildApproachRampGeometry(
  terrain: BattlefieldTerrain,
  bridge: BridgeLayout,
  endSign: -1 | 1,
): THREE.BufferGeometry {
  const segX = 8;
  const segZ = 6;
  const w = bridge.crossing.width + 1.0;
  const len = bridge.approachRampLength;
  const geo = new THREE.PlaneGeometry(w, len, segX, segZ);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const c = bridge.crossing;
  const startZ = c.z + endSign * (bridge.deckLength * 0.5);

  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const lz = pos.getZ(i);
    // t = 0 at bridge deck edge, t = 1 at outer bank edge
    const t = endSign > 0 ? (lz + len * 0.5) / len : (len * 0.5 - lz) / len;
    const wx = c.x + lx;
    const wz = startZ + endSign * t * len;
    const bankY = terrain.getHeight(wx, wz) + 0.04;
    const deckEdgeY = bridge.deckTopY - 0.01;
    const smooth = t * t * (3 - 2 * t);
    const wy = deckEdgeY * (1 - smooth) + bankY * smooth;

    pos.setXYZ(i, wx, wy, wz);
    uv.setXY(i, (lx + w * 0.5) / 4.5, t * (len / 4.5));
  }
  geo.computeVertexNormals();
  return geo;
}

export interface RiverCrossingBuildResult {
  group: THREE.Group;
  layout: RiverCrossingLayout;
  disposables: Array<{ dispose(): void }>;
}

/** Builds modular timber bridges (weathered planks, curbs, railings, cutwater piers,
 *  stone abutments, distinct flared ends) and shallow stone + wet-ground fords. */
export function buildRiverCrossings(terrain: BattlefieldTerrain): RiverCrossingBuildResult {
  const group = new THREE.Group();
  group.name = 'river_crossings_kit';
  const disposables: Array<{ dispose(): void }> = [];
  const layout = buildRiverCrossingLayout(terrain);

  if (layout.bridges.length === 0 && layout.fords.length === 0) {
    return { group, layout, disposables };
  }

  // Shared procedural textures & materials
  const plankTex = createTimberPlankTexture(256);
  const stoneTex = createAbutmentStoneTexture(256);
  const cobbleTex = createFordCobbleTexture(256);
  disposables.push(plankTex, stoneTex, cobbleTex);

  const darkTimberMat = new THREE.MeshStandardMaterial({
    color: '#5a422b',
    roughness: 0.91,
    metalness: 0.02,
  });
  const warmTimberMat = new THREE.MeshStandardMaterial({
    color: '#755739',
    roughness: 0.89,
    metalness: 0.02,
  });
  const stoneMat = new THREE.MeshStandardMaterial({
    map: stoneTex,
    color: '#c9c2b6',
    roughness: 0.93,
    metalness: 0.02,
  });
  const capstoneMat = new THREE.MeshStandardMaterial({
    color: '#b6afa2',
    roughness: 0.88,
    metalness: 0.02,
  });
  const bandMat = new THREE.MeshStandardMaterial({
    color: '#d9ceb8',
    roughness: 0.84,
    metalness: 0.02,
  });
  const rampMat = new THREE.MeshStandardMaterial({
    map: cobbleTex,
    color: '#a39278',
    roughness: 0.94,
    metalness: 0.01,
  });
  const fordBedMat = new THREE.MeshStandardMaterial({
    map: cobbleTex,
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.05,
  });
  const boulderMat = new THREE.MeshStandardMaterial({
    color: '#7a756b',
    roughness: 0.92,
    flatShading: true,
  });
  disposables.push(
    darkTimberMat,
    warmTimberMat,
    stoneMat,
    capstoneMat,
    bandMat,
    rampMat,
    fordBedMat,
    boulderMat,
  );

  // Collect instanced transforms across all bridges and fords
  const darkTimberBoxes: THREE.Matrix4[] = [];
  const warmTimberBoxes: THREE.Matrix4[] = [];
  const stoneBoxes: THREE.Matrix4[] = [];
  const capstoneBoxes: THREE.Matrix4[] = [];
  const postCylinders: THREE.Matrix4[] = [];
  const postBands: THREE.Matrix4[] = [];
  const boulderTransforms: THREE.Matrix4[] = [];
  const dummy = new THREE.Object3D();

  const pushBox = (
    list: THREE.Matrix4[],
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    ry = 0,
  ) => {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, ry, 0);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    list.push(dummy.matrix.clone());
  };

  for (const bridge of layout.bridges) {
    const c = bridge.crossing;
    const halfL = bridge.deckLength * 0.5;
    const deckCenterY = bridge.deckTopY - bridge.deckThickness * 0.5;

    // 1. Weathered timber plank deck (tiled proportionally to actual crossing dimensions)
    const deckTex = plankTex.clone();
    deckTex.repeat.set(Math.max(1, bridge.deckWidth / 6), Math.max(2, bridge.deckLength / 5.5));
    deckTex.needsUpdate = true;
    const deckMat = new THREE.MeshStandardMaterial({
      map: deckTex,
      roughness: 0.89,
      metalness: 0.02,
    });
    const deckGeo = new THREE.BoxGeometry(bridge.deckWidth, bridge.deckThickness, bridge.deckLength);
    const deckMesh = new THREE.Mesh(deckGeo, deckMat);
    deckMesh.position.set(c.x, deckCenterY, c.z);
    deckMesh.castShadow = true;
    deckMesh.receiveShadow = true;
    group.add(deckMesh);
    disposables.push(deckTex, deckMat, deckGeo);

    // 2. Longitudinal timber stringer beams beneath deck
    const beamCount = Math.max(3, Math.round(bridge.deckWidth / 3.8));
    for (let b = 0; b < beamCount; b++) {
      const frac = beamCount === 1 ? 0 : (b / (beamCount - 1)) * 2 - 1;
      const bx = c.x + frac * (bridge.deckWidth * 0.42);
      pushBox(darkTimberBoxes, bx, deckCenterY - bridge.deckThickness * 0.5 - 0.24, c.z, 0.38, 0.48, bridge.deckLength + 0.8);
    }

    // 3. Outer curbs, rail posts, top & mid rails strictly outside playable corridor
    const railLen = bridge.railHalfLength * 2;
    for (const side of [-1, 1] as const) {
      const rx = c.x + side * bridge.curbCenterOffset;
      // Low timber wheel-curb
      pushBox(warmTimberBoxes, rx, bridge.deckTopY + 0.14, c.z, bridge.curbHalfWidth * 1.9, 0.28, railLen);
      // Top handrail & mid-rail
      pushBox(darkTimberBoxes, rx, bridge.deckTopY + 1.02, c.z, 0.2, 0.16, railLen);
      pushBox(darkTimberBoxes, rx, bridge.deckTopY + 0.58, c.z, 0.15, 0.12, railLen);

      for (const pz of bridge.postZOffsets) {
        // Vertical timber post
        pushBox(darkTimberBoxes, rx, bridge.deckTopY + 0.56, c.z + pz, 0.28, 1.16, 0.28);
        // Subtle post cap
        pushBox(warmTimberBoxes, rx, bridge.deckTopY + 1.17, c.z + pz, 0.34, 0.08, 0.34);
      }

      // 4. Distinct bridge ends: stone entry bollards + flush embankment abutments
      for (const endSign of [-1, 1] as const) {
        const bollardX = c.x + side * (c.width * 0.5 + CROSSING_SOLID_CLEARANCE + 0.52 + 0.18);
        const bollardZ = c.z + endSign * (bridge.railHalfLength + 0.62);
        const bollardBaseY = terrain.waterLevel - 2.2;
        const bollardTopY = bridge.deckTopY + 1.42;
        const bollardH = bollardTopY - bollardBaseY;
        pushBox(stoneBoxes, bollardX, bollardBaseY + bollardH * 0.5, bollardZ, 1.04, bollardH, 1.24);
        pushBox(capstoneBoxes, bollardX, bollardTopY + 0.12, bollardZ, 1.2, 0.24, 1.4);

        // Flush stone abutment shoulder seated at deck height (below walking clearance)
        const shoulderX = c.x + side * (c.width * 0.5 + CROSSING_SOLID_CLEARANCE + 1.15);
        const shoulderZ = c.z + endSign * (halfL - 1.1);
        const shoulderTopY = bridge.deckTopY - 0.08;
        const shoulderH = Math.max(1.2, shoulderTopY - bollardBaseY);
        pushBox(stoneBoxes, shoulderX, bollardBaseY + shoulderH * 0.5, shoulderZ, 1.6, shoulderH, 3.6);
      }
    }

    // Distinct flush transverse threshold beams at north and south deck ends
    for (const endSign of [-1, 1] as const) {
      pushBox(
        darkTimberBoxes,
        c.x,
        bridge.deckTopY - 0.01,
        c.z + endSign * (halfL - 0.22),
        bridge.deckWidth + 0.2,
        0.1,
        0.55,
      );
    }

    // 5. Under-deck stone bank abutments (seated beneath deck ends, full width)
    const underTopY = deckCenterY - bridge.deckThickness * 0.5 - 0.1;
    const pierBaseY = terrain.waterLevel - 3.2;
    const abutH = Math.max(1.8, underTopY - pierBaseY);
    for (const az of bridge.abutmentZOffsets) {
      pushBox(stoneBoxes, c.x, pierBaseY + abutH * 0.5, c.z + az, bridge.deckWidth + 1.6, abutH, 2.2);
    }

    // 6. Submerged stone river piers with upstream/downstream cutwaters
    for (const pz of bridge.pierZOffsets) {
      pushBox(stoneBoxes, c.x, pierBaseY + abutH * 0.5, c.z + pz, bridge.deckWidth + 0.8, abutH, 1.9);
      // Cutwater prows on both river sides
      for (const side of [-1, 1] as const) {
        pushBox(
          stoneBoxes,
          c.x + side * (bridge.deckWidth * 0.5 + 0.55),
          pierBaseY + abutH * 0.48,
          c.z + pz,
          1.25,
          abutH * 0.94,
          1.25,
          Math.PI / 4,
        );
      }
    }

    // 7. Distinct sloped approach aprons at north and south bridge ends
    for (const endSign of [-1, 1] as const) {
      const rampGeo = buildApproachRampGeometry(terrain, bridge, endSign);
      const rampMesh = new THREE.Mesh(rampGeo, rampMat);
      rampMesh.receiveShadow = true;
      group.add(rampMesh);
      disposables.push(rampGeo);
    }
  }

  for (const ford of layout.fords) {
    // 1. Terrain-conforming shallow stone causeway + wet ground shoreline transition
    const bedGeo = buildFordBedGeometry(terrain, ford);
    const bedMesh = new THREE.Mesh(bedGeo, fordBedMat);
    bedMesh.receiveShadow = true;
    group.add(bedMesh);
    disposables.push(bedGeo);

    // 2. Flanking timber ford marker posts + pale readability bands
    for (const post of ford.markerPosts) {
      dummy.position.set(post.x, post.y, post.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(post.radius, post.height, post.radius);
      dummy.updateMatrix();
      postCylinders.push(dummy.matrix.clone());

      dummy.position.set(post.x, post.y + post.height * 0.36, post.z);
      dummy.scale.set(post.radius * 1.12, 0.24, post.radius * 1.12);
      dummy.updateMatrix();
      postBands.push(dummy.matrix.clone());
    }

    // 3. Flanking shoreline river boulders
    for (const s of ford.shoreStones) {
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.set(0.18, s.rotY, 0.12);
      dummy.scale.set(s.sx, s.sy, s.sz);
      dummy.updateMatrix();
      boulderTransforms.push(dummy.matrix.clone());
    }
  }

  const addInstanced = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    matrices: THREE.Matrix4[],
    castShadow: boolean,
  ) => {
    if (matrices.length === 0) {
      geo.dispose();
      return;
    }
    const mesh = new THREE.InstancedMesh(geo, mat, matrices.length);
    for (let i = 0; i < matrices.length; i++) {
      mesh.setMatrixAt(i, matrices[i]);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
    disposables.push(mesh, geo);
  };

  addInstanced(new THREE.BoxGeometry(1, 1, 1), darkTimberMat, darkTimberBoxes, true);
  addInstanced(new THREE.BoxGeometry(1, 1, 1), warmTimberMat, warmTimberBoxes, true);
  addInstanced(new THREE.BoxGeometry(1, 1, 1), stoneMat, stoneBoxes, true);
  addInstanced(new THREE.BoxGeometry(1, 1, 1), capstoneMat, capstoneBoxes, true);
  addInstanced(new THREE.CylinderGeometry(0.85, 1.05, 1, 7), darkTimberMat, postCylinders, true);
  addInstanced(new THREE.CylinderGeometry(1.0, 1.0, 1, 7), bandMat, postBands, false);
  addInstanced(new THREE.DodecahedronGeometry(1, 0), boulderMat, boulderTransforms, false);

  return { group, layout, disposables };
}
