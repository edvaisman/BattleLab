import * as THREE from 'three';
import type { Block } from '@battlelab/terrain';

export type MarketBuildingVariant = 'market_hall' | 'tiled_workshop' | 'dyers_yard' | 'long_granary' | 'civic_hall' | 'loggia_hall' | 'recessed_workshop' | 'bell_house' | 'cloth_exchange' | 'courier_lodge';

export interface MarketBuildingPlacement {
  index: number;
  variant: MarketBuildingVariant;
  rotationY: number;
  tint: number;
  x: number;
  y: number;
  z: number;
  width: number;
  height: number;
  depth: number;
}

export interface MarketBuildingStats {
  blocks: number;
  drawCalls: number;
  triangles: number;
  externalAssetBytes: number;
  variants: Record<MarketBuildingVariant, number>;
  usingFallback: boolean;
}

// Restrained warm plaster/stone variation tints (high luminance so vertex colors stay natural
// and never compete with army team colors or yellow objective rings).
const INSTANCE_TINTS = [0xf7f1e6, 0xefe7da, 0xf4ecdf, 0xeae1d4, 0xf8f3ea, 0xebe8e1, 0xf2e7d5, 0xe6e2da] as const;

/**
 * Pure deterministic 32-bit hash derived solely from block geometry and world placement.
 * Independent of map name, array order, or global RNG state.
 */
export function hashBlockGeometry(block: Block): number {
  let h = 2166136261 >>> 0;
  const values = [
    Math.round(block.x * 10),
    Math.round(block.z * 10),
    Math.round(block.halfX * 10),
    Math.round(block.halfZ * 10),
    Math.round(block.height * 10),
  ];
  for (const v of values) {
    h ^= v & 0xff;
    h = Math.imul(h, 16777619) >>> 0;
    h ^= (v >>> 8) & 0xff;
    h = Math.imul(h, 16777619) >>> 0;
    h ^= (v >>> 16) & 0xff;
    h = Math.imul(h, 16777619) >>> 0;
  }
  // Murmur3 32-bit avalanche finalizer so low bits mix evenly across regular street lattices
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * Deterministic variant, orientation, and tint selection from block geometry alone.
 * Rectangular pinch blocks naturally receive the broad `market_hall`; square blocks
 * alternate cleanly between `market_hall` and `tiled_workshop` with 90-degree rotations.
 */
export function planMarketBuilding(
  block: Block,
  index: number,
  groundY: number,
  bellstone = false,
): MarketBuildingPlacement {
  const h = hashBlockGeometry(block);
  const isRectangular = block.halfX !== block.halfZ;
  const squarePool: readonly MarketBuildingVariant[] = [
    'market_hall',
    'tiled_workshop',
    'dyers_yard',
    'long_granary',
    'civic_hall',
    'loggia_hall',
    'recessed_workshop',
  ];
  const districtVariant: MarketBuildingVariant = isRectangular
    ? (h & 1) === 0
      ? 'long_granary'
      : 'market_hall'
    : squarePool[h % squarePool.length];
  const isBellHouse = !isRectangular && Math.abs(block.x + 30) < 1 && Math.abs(block.z + 30) < 1;
  const isClothExchange = !isRectangular && Math.abs(block.x - 30) < 1 && Math.abs(block.z + 30) < 1;
  const variant: MarketBuildingVariant = !bellstone ? districtVariant : isRectangular
    ? 'courier_lodge'
    : isBellHouse
      ? 'bell_house'
      : isClothExchange
        ? 'cloth_exchange'
        : (h & 1) === 0
          ? 'market_hall'
          : 'tiled_workshop';
  const quarterTurns = isRectangular ? ((h >>> 1) & 1) * 2 : (h >>> 1) & 3;
  const tint = INSTANCE_TINTS[(h >>> 3) % INSTANCE_TINTS.length];
  return {
    index,
    variant,
    rotationY: quarterTurns * (Math.PI * 0.5),
    tint,
    x: block.x,
    y: groundY,
    z: block.z,
    width: block.halfX * 2,
    height: block.height,
    depth: block.halfZ * 2,
  };
}

/**
 * Lightweight low-poly mesh builder with strict unit footprint clamping
 * (x in [-0.5, 0.5], z in [-0.5, 0.5]) so buildings never protrude into streets.
 */
class LowPolyBuilder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly colors: number[] = [];
  private readonly c = new THREE.Color();

  private pushTri(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
    hex: number,
    shade = 1,
  ) {
    const ux = bx - ax,
      uy = by - ay,
      uz = bz - az;
    const vx = cx - ax,
      vy = cy - ay,
      vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;

    this.c.setHex(hex);
    const r = Math.min(1, this.c.r * shade);
    const g = Math.min(1, this.c.g * shade);
    const b = Math.min(1, this.c.b * shade);

    this.positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    this.normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    // Planar UV projection for subtle tile/plaster surface grain
    if (Math.abs(ny) > 0.55) {
      this.uvs.push(ax * 4, az * 4, bx * 4, bz * 4, cx * 4, cz * 4);
    } else if (Math.abs(nx) > 0.55) {
      this.uvs.push(az * 4, ay * 4, bz * 4, by * 4, cz * 4, cy * 4);
    } else {
      this.uvs.push(ax * 4, ay * 4, bx * 4, by * 4, cx * 4, cy * 4);
    }
    this.colors.push(r, g, b, r, g, b, r, g, b);
  }

  quad(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
    dx: number,
    dy: number,
    dz: number,
    hex: number,
    shade = 1,
  ) {
    this.pushTri(ax, ay, az, bx, by, bz, cx, cy, cz, hex, shade);
    this.pushTri(ax, ay, az, cx, cy, cz, dx, dy, dz, hex, shade);
  }

  tri(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
    hex: number,
    shade = 1,
  ) {
    this.pushTri(ax, ay, az, bx, by, bz, cx, cy, cz, hex, shade);
  }

  /** Axis-aligned box clamped strictly to [-0.5, 0.5] in X and Z. */
  box(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    hex: number,
    topHex = hex,
    skipBottom = true,
  ) {
    const minX = Math.max(-0.5, Math.min(0.5, x0));
    const maxX = Math.max(-0.5, Math.min(0.5, x1));
    const minZ = Math.max(-0.5, Math.min(0.5, z0));
    const maxZ = Math.max(-0.5, Math.min(0.5, z1));
    if (maxX <= minX || y1 <= y0 || maxZ <= minZ) return;

    // +Y top
    this.quad(minX, y1, maxZ, maxX, y1, maxZ, maxX, y1, minZ, minX, y1, minZ, topHex, 1.02);
    // -Y bottom (optional, e.g. overhanging eaves)
    if (!skipBottom) {
      this.quad(minX, y0, minZ, maxX, y0, minZ, maxX, y0, maxZ, minX, y0, maxZ, hex, 0.62);
    }
    // +Z front
    this.quad(minX, y0, maxZ, maxX, y0, maxZ, maxX, y1, maxZ, minX, y1, maxZ, hex, 0.96);
    // -Z back
    this.quad(maxX, y0, minZ, minX, y0, minZ, minX, y1, minZ, maxX, y1, minZ, hex, 0.84);
    // +X right
    this.quad(maxX, y0, maxZ, maxX, y0, minZ, maxX, y1, minZ, maxX, y1, maxZ, hex, 0.9);
    // -X left
    this.quad(minX, y0, minZ, minX, y0, maxZ, minX, y1, maxZ, minX, y1, minZ, hex, 0.82);
  }

  /**
   * Gable roof spanning [x0, x1] x [z0, z1] with ridge running along the X axis
   * at z = (z0 + z1) / 2, from eave height yEave to ridge height yRidge.
   */
  gableRoofX(
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    yEave: number,
    yRidge: number,
    roofHex: number,
    gableHex: number,
    trimHex: number,
  ) {
    const minX = Math.max(-0.5, Math.min(0.5, x0));
    const maxX = Math.max(-0.5, Math.min(0.5, x1));
    const minZ = Math.max(-0.5, Math.min(0.5, z0));
    const maxZ = Math.max(-0.5, Math.min(0.5, z1));
    const midZ = (minZ + maxZ) * 0.5;

    // South (+Z) roof slope
    this.quad(minX, yEave, maxZ, maxX, yEave, maxZ, maxX, yRidge, midZ, minX, yRidge, midZ, roofHex, 1.04);
    // North (-Z) roof slope
    this.quad(maxX, yEave, minZ, minX, yEave, minZ, minX, yRidge, midZ, maxX, yRidge, midZ, roofHex, 0.86);
    // Shaded eaves underside
    this.quad(minX, yEave, minZ, maxX, yEave, minZ, maxX, yEave, maxZ, minX, yEave, maxZ, trimHex, 0.58);
    // Gable end triangles (+X and -X)
    this.tri(maxX, yEave, maxZ, maxX, yEave, minZ, maxX, yRidge, midZ, gableHex, 0.92);
    this.tri(minX, yEave, minZ, minX, yEave, maxZ, minX, yRidge, midZ, gableHex, 0.84);
    // Ridge beam cap
    this.box(minX, yRidge - 0.015, midZ - 0.025, maxX, yRidge + 0.025, midZ + 0.025, trimHex, trimHex);
  }

  /**
   * Hipped roof spanning [x0, x1] x [z0, z1] tapering to an X-aligned ridge [rx0, rx1].
   */
  hippedRoof(
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    rx0: number,
    rx1: number,
    yEave: number,
    yRidge: number,
    roofHex: number,
    trimHex: number,
  ) {
    const minX = Math.max(-0.5, Math.min(0.5, x0));
    const maxX = Math.max(-0.5, Math.min(0.5, x1));
    const minZ = Math.max(-0.5, Math.min(0.5, z0));
    const maxZ = Math.max(-0.5, Math.min(0.5, z1));
    const midZ = (minZ + maxZ) * 0.5;

    // +Z slope
    this.quad(minX, yEave, maxZ, maxX, yEave, maxZ, rx1, yRidge, midZ, rx0, yRidge, midZ, roofHex, 1.05);
    // -Z slope
    this.quad(maxX, yEave, minZ, minX, yEave, minZ, rx0, yRidge, midZ, rx1, yRidge, midZ, roofHex, 0.85);
    // +X hip slope
    this.tri(maxX, yEave, maxZ, maxX, yEave, minZ, rx1, yRidge, midZ, roofHex, 0.94);
    // -X hip slope
    this.tri(minX, yEave, minZ, minX, yEave, maxZ, rx0, yRidge, midZ, roofHex, 0.82);
    // Shaded eaves underside
    this.quad(minX, yEave, minZ, maxX, yEave, minZ, maxX, yEave, maxZ, minX, yEave, maxZ, trimHex, 0.56);
  }

  /**
   * Single-pitch lean-to shed roof sloping from yHigh at x0 down to yLow at x1.
   */
  leanToRoof(
    x0: number,
    x1: number,
    z0: number,
    z1: number,
    yHigh: number,
    yLow: number,
    roofHex: number,
    wallHex: number,
    trimHex: number,
  ) {
    const minX = Math.max(-0.5, Math.min(0.5, x0));
    const maxX = Math.max(-0.5, Math.min(0.5, x1));
    const minZ = Math.max(-0.5, Math.min(0.5, z0));
    const maxZ = Math.max(-0.5, Math.min(0.5, z1));

    // Top pitched roof plane
    this.quad(minX, yHigh, maxZ, maxX, yLow, maxZ, maxX, yLow, minZ, minX, yHigh, minZ, roofHex, 1.0);
    // Underside shade
    this.quad(minX, yLow, minZ, maxX, yLow, minZ, maxX, yLow, maxZ, minX, yLow, maxZ, trimHex, 0.58);
    // +Z and -Z triangular gable cheeks
    this.tri(minX, yLow, maxZ, maxX, yLow, maxZ, minX, yHigh, maxZ, wallHex, 0.92);
    this.tri(maxX, yLow, minZ, minX, yLow, minZ, minX, yHigh, minZ, wallHex, 0.82);
    // Outer fascia trim
    this.box(maxX - 0.025, yLow - 0.025, minZ, maxX, yLow + 0.015, maxZ, trimHex, trimHex);
  }

  build(): THREE.BufferGeometry {
    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geom.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geom.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2));
    geom.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geom.computeBoundingBox();
    geom.computeBoundingSphere();
    return geom;
  }
}

/**
 * Variant 1: Low Market Hall
 * Broad hipped terracotta roof with raised clerestory monitor ridge, recessed ochre plaster
 * hall walls, shaded timber colonnade piers (backed by solid walls—no fake pass-throughs),
 * and a flush solid timber double-door entrance.
 */
export function buildMarketHallGeometry(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const plinth = 0x8e8475;
  const plaster = 0xd6c4a5;
  const plasterShade = 0xbba88a;
  const timber = 0x76583f;
  const doorWood = 0x5b402d;
  const roofTerracotta = 0xa95a3f;
  const roofRidge = 0x7d3f2b;
  const louver = 0x4b4039;

  // 1. Stone foundation skirt & plinth (sits firmly into sloped ground)
  b.box(-0.495, -0.22, -0.495, 0.495, 0.13, 0.495, plinth, 0x9b9081);

  // 2. Main solid plaster hall body (inset slightly so roof eaves and arcade piers read with shade)
  b.box(-0.445, 0.13, -0.435, 0.445, 0.62, 0.435, plaster, plasterShade);

  // 3. Timber corner posts and recessed arcade piers along front (+Z) & back (-Z) facades
  const pierXs = [-0.475, -0.24, 0.0, 0.24, 0.475];
  for (const px of pierXs) {
    for (const sz of [-1, 1]) {
      b.box(px - 0.022, 0.13, sz * 0.468 - 0.022, px + 0.022, 0.61, sz * 0.468 + 0.022, timber, timber);
    }
  }
  // Timber cornice / eaves lintel beams around all four sides
  b.box(-0.49, 0.56, 0.445, 0.49, 0.62, 0.49, timber, timber, false);
  b.box(-0.49, 0.56, -0.49, 0.49, 0.62, -0.445, timber, timber, false);
  b.box(-0.49, 0.56, -0.45, -0.445, 0.62, 0.45, timber, timber, false);
  b.box(0.445, 0.56, -0.45, 0.49, 0.62, 0.45, timber, timber, false);

  // 4. Recessed solid timber market entrance on +Z facade (flush inside footprint, clearly closed)
  b.box(-0.14, 0.13, 0.435, 0.14, 0.48, 0.472, plinth, plinth);
  b.box(-0.105, 0.13, 0.44, 0.105, 0.44, 0.48, doorWood, doorWood);
  // Center door mullion + horizontal timber brace
  b.box(-0.012, 0.13, 0.475, 0.012, 0.44, 0.488, timber, timber);
  b.box(-0.145, 0.44, 0.435, 0.145, 0.49, 0.488, timber, timber, false);

  // Shuttered side market windows on -X / +X facades
  for (const sx of [-1, 1]) {
    for (const wz of [-0.18, 0.18]) {
      b.box(
        sx * 0.445 - (sx < 0 ? 0.022 : 0),
        0.32,
        wz - 0.065,
        sx * 0.445 + (sx > 0 ? 0.022 : 0),
        0.48,
        wz + 0.065,
        doorWood,
        timber,
      );
    }
  }

  // 5. Broad hipped terracotta roof with overhanging eaves strictly at [-0.50, 0.50]
  b.hippedRoof(-0.5, 0.5, -0.5, 0.5, -0.26, 0.26, 0.61, 0.87, roofTerracotta, roofRidge);

  // 6. Raised clerestory monitor lantern along the ridge (signature overhead hall silhouette)
  b.box(-0.27, 0.83, -0.11, 0.27, 0.94, 0.11, plasterShade, plaster);
  b.box(-0.24, 0.87, -0.118, 0.24, 0.925, 0.118, louver, louver);
  b.gableRoofX(-0.3, 0.3, -0.15, 0.15, 0.935, 1.03, roofTerracotta, plasterShade, roofRidge);

  return b.build();
}

/**
 * Variant 2: Tiled Workshop
 * Asymmetric two-part building: taller timber-framed gabled workshop hall on the west half
 * with a stone hearth chimney, paired with a lower lean-to craft shed and shaded timber awning
 * on the east half—all strictly inside [-0.5, 0.5].
 */
export function buildTiledWorkshopGeometry(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const stone = 0x827a6f;
  const stoneLight = 0x968d80;
  const plaster = 0xcbbba0;
  const timber = 0x573f2d;
  const shutter = 0x453428;
  const roofMain = 0x8a5844;
  const roofShed = 0x735244;
  const roofTrim = 0x5c3a2b;
  const awning = 0xb98d5c;

  // 1. Continuous rough-stone foundation & lower masonry course
  b.box(-0.495, -0.22, -0.495, 0.495, 0.14, 0.495, stone, stoneLight);

  // 2. Taller main workshop block (left/west half: x in [-0.47, 0.08])
  b.box(-0.465, 0.14, -0.455, 0.08, 0.38, 0.455, stoneLight, stone);
  b.box(-0.455, 0.38, -0.445, 0.075, 0.68, 0.445, plaster, plaster);

  // Exposed dark timber framing on main workshop
  for (const fx of [-0.465, -0.19, 0.07]) {
    for (const fz of [-0.45, 0.45]) {
      b.box(fx - 0.018, 0.36, fz - 0.018, fx + 0.018, 0.68, fz + 0.018, timber, timber);
    }
  }
  b.box(-0.47, 0.36, -0.46, 0.085, 0.405, 0.46, timber, timber);
  b.box(-0.47, 0.645, -0.46, 0.085, 0.685, 0.46, timber, timber);

  // Main workshop pitched gable roof (ridge along X, eaves at +-0.50 in Z)
  b.gableRoofX(-0.5, 0.12, -0.5, 0.5, 0.675, 0.98, roofMain, plaster, roofTrim);

  // 3. Stone hearth chimney rising cleanly above the north slope
  b.box(-0.36, 0.72, -0.34, -0.2, 1.07, -0.18, stone, 0x676058);
  b.box(-0.375, 1.03, -0.355, -0.185, 1.08, -0.165, stoneLight, 0x3b3632);

  // 4. Lower lean-to craft shed wing (right/east half: x in [0.075, 0.465])
  b.box(0.075, 0.14, -0.44, 0.46, 0.48, 0.44, plaster, stoneLight);
  b.leanToRoof(0.075, 0.5, -0.495, 0.495, 0.64, 0.47, roofShed, plaster, roofTrim);

  // 5. Recessed solid workshop door on +Z facade + shaded craft awning tucked inside footprint
  b.box(-0.34, 0.14, 0.445, -0.14, 0.46, 0.482, shutter, timber);
  b.box(-0.355, 0.445, 0.445, -0.125, 0.485, 0.495, timber, timber, false);
  // Shuttered upper workshop window (+Z and -Z)
  b.box(-0.33, 0.48, 0.44, -0.15, 0.6, 0.472, shutter, timber);
  b.box(-0.33, 0.48, -0.472, -0.15, 0.6, -0.44, shutter, timber);
  // Lean-to front window & sloped ochre canvas awning strictly within z <= 0.495
  b.box(0.18, 0.24, 0.435, 0.37, 0.39, 0.465, shutter, timber);
  b.leanToRoof(0.14, 0.42, 0.44, 0.495, 0.44, 0.38, awning, timber, timber);

  return b.build();
}

/**
 * Cloth Dyer's Yard (Issue #34A): L-shaped timber/plaster work sheds framing an open
 * flagstone vat courtyard with hanging muted indigo cloth racks.
 */
export function buildDyersYardGeometry(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const plinth = 0x7b7267;
  const yardStone = 0x999083;
  const plaster = 0xded4c3;
  const timber = 0x523f2e;
  const roof = 0x8f4e39;
  const trim = 0x453528;
  const vatStone = 0x67615a;
  const indigoVat = 0x364a63;
  const indigoClothA = 0x3b5370;
  const indigoClothB = 0x4b6482;
  const ochreCloth = 0xa98552;

  // Full-footprint foundation skirt + flagstone courtyard floor
  b.box(-0.5, -0.22, -0.5, 0.5, 0.12, 0.5, plinth, yardStone);
  // Low courtyard perimeter curb walls along open east/south edges
  b.box(-0.5, 0.12, 0.44, 0.5, 0.30, 0.5, plaster, trim);
  b.box(0.44, 0.12, -0.5, 0.5, 0.30, 0.5, plaster, trim);

  // North dye-house shed wing
  b.box(-0.48, 0.12, -0.48, 0.46, 0.62, -0.10, plaster, plaster);
  b.gableRoofX(-0.5, 0.48, -0.5, -0.06, 0.62, 0.96, roof, plaster, trim);

  // West storage wing
  b.box(-0.48, 0.12, -0.10, -0.14, 0.56, 0.44, plaster, plaster);
  b.gableRoofX(-0.5, -0.12, -0.12, 0.46, 0.56, 0.84, roof, plaster, trim);

  // Open-yard stone dye vats
  b.box(-0.04, 0.12, 0.02, 0.16, 0.28, 0.22, vatStone, indigoVat);
  b.box(0.20, 0.12, 0.02, 0.38, 0.28, 0.22, vatStone, ochreCloth);

  // Twin timber cloth-drying racks with draped muted indigo & linen bolts
  for (const rz of [0.27, 0.37]) {
    b.box(-0.04, 0.12, rz - 0.015, -0.01, 0.66, rz + 0.015, timber, timber);
    b.box(0.36, 0.12, rz - 0.015, 0.39, 0.66, rz + 0.015, timber, timber);
    b.box(-0.05, 0.62, rz - 0.015, 0.40, 0.66, rz + 0.015, timber, timber);
  }
  b.box(0.01, 0.32, 0.255, 0.14, 0.62, 0.285, indigoClothA, indigoClothA);
  b.box(0.18, 0.34, 0.255, 0.33, 0.62, 0.285, indigoClothB, indigoClothB);
  b.box(0.03, 0.36, 0.355, 0.18, 0.62, 0.385, indigoClothB, indigoClothB);
  b.box(0.22, 0.33, 0.355, 0.34, 0.62, 0.385, ochreCloth, ochreCloth);

  return b.build();
}

/**
 * Long Granary (Issue #34A): elevated stone plinth, heavy timber buttress bays,
 * high recessed ventilation louvers, and a long stepped terracotta gable roof.
 */
export function buildLongGranaryGeometry(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const plinth = 0x766e64;
  const wall = 0xd9cebc;
  const timber = 0x4f3c2b;
  const louver = 0x312821;
  const roof = 0x9b543b;
  const ridge = 0x5c3728;

  // Elevated stone plinth occupying full block footprint
  b.box(-0.5, -0.22, -0.5, 0.5, 0.22, 0.5, plinth, plinth);
  // Main granary storage body
  b.box(-0.46, 0.22, -0.44, 0.46, 0.68, 0.44, wall, wall);

  // External timber buttress posts along north/south flanks
  for (const x of [-0.44, -0.22, 0, 0.22, 0.44]) {
    b.box(x - 0.025, 0.20, 0.43, x + 0.025, 0.68, 0.47, timber, timber);
    b.box(x - 0.025, 0.20, -0.47, x + 0.025, 0.68, -0.43, timber, timber);
  }
  // High recessed ventilation louver band under the eaves
  b.box(-0.42, 0.56, 0.435, 0.42, 0.64, 0.455, louver, louver);
  b.box(-0.42, 0.56, -0.455, 0.42, 0.64, -0.435, louver, louver);
  // Loading door bay on +X end
  b.box(0.45, 0.22, -0.11, 0.48, 0.52, 0.11, timber, timber);

  // Steep gable roof + ventilated ridge monitor
  b.gableRoofX(-0.5, 0.5, -0.5, 0.5, 0.68, 0.96, roof, wall, ridge);
  b.box(-0.34, 0.93, -0.06, 0.34, 1.02, 0.06, louver, ridge);

  return b.build();
}

/**
 * Civic Hall (Issue #34A): dressed limestone hall with a recessed arched stone portico,
 * stepped tiled hipped ridge, and central timber cupola.
 */
export function buildCivicHallGeometry(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const plinth = 0x827a70;
  const stone = 0xe3dac9;
  const shadow = 0x3b3530;
  const trim = 0x5c4b3b;
  const roof = 0x8d4c3b;
  const ridge = 0x543429;

  // Stepped stone foundation occupying full footprint
  b.box(-0.5, -0.22, -0.5, 0.5, 0.16, 0.5, plinth, stone);
  // Main civic hall volume (set back slightly on +Z for recessed arch portico)
  b.box(-0.46, 0.16, -0.46, 0.46, 0.68, 0.34, stone, stone);

  // Recessed arched portico on +Z front
  b.box(-0.46, 0.16, 0.34, -0.32, 0.68, 0.48, stone, stone);
  b.box(0.32, 0.16, 0.34, 0.46, 0.68, 0.48, stone, stone);
  // Arch spandrel lintel & stepped arch stones
  b.box(-0.32, 0.54, 0.34, 0.32, 0.68, 0.48, stone, stone);
  b.box(-0.32, 0.44, 0.36, -0.22, 0.54, 0.47, stone, stone);
  b.box(0.22, 0.44, 0.36, 0.32, 0.54, 0.47, stone, stone);
  // Deep recessed portal shadow + entry steps
  b.box(-0.24, 0.18, 0.32, 0.24, 0.48, 0.36, shadow, shadow);
  b.box(-0.30, 0.14, 0.44, 0.30, 0.19, 0.50, plinth, stone);

  // High tiled hipped roof + raised tiled ridge + central cupola
  b.hippedRoof(-0.5, 0.5, -0.5, 0.5, -0.24, 0.24, 0.68, 0.96, roof, ridge);
  b.box(-0.10, 0.94, -0.10, 0.10, 1.04, 0.10, stone, trim);
  b.hippedRoof(-0.13, 0.13, -0.13, 0.13, -0.02, 0.02, 1.04, 1.12, roof, ridge);

  return b.build();
}

/**
 * Raised Loggia Hall (Issue #34B): second neutral material set (pale limestone plaster,
 * weathered slate-clay roof trim, dark timber shutters) with a raised stone loggia arcade.
 */
export function buildLoggiaHallGeometry(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const plinth = 0x797671;
  const limestone = 0xe5e0d5;
  const shutter = 0x433b33;
  const roof = 0x73635a;
  const trim = 0x4f453e;
  const shadow = 0x35312d;

  // Raised stone foundation + front loggia terrace
  b.box(-0.5, -0.22, -0.5, 0.5, 0.22, 0.5, plinth, limestone);
  // Main upper hall set back behind the raised +Z loggia walkway
  b.box(-0.48, 0.22, -0.48, 0.48, 0.68, 0.26, limestone, limestone);
  // Recessed loggia shadow wall
  b.box(-0.42, 0.22, 0.25, 0.42, 0.52, 0.28, shadow, shadow);
  // Five stone arcade piers along the raised loggia edge (+Z)
  for (const x of [-0.46, -0.23, 0, 0.23, 0.46]) {
    b.box(x - 0.035, 0.22, 0.42, x + 0.035, 0.66, 0.49, limestone, trim);
  }
  // Loggia entablature beam & dark timber shuttered upper windows on flanks
  b.box(-0.48, 0.60, 0.40, 0.48, 0.68, 0.49, trim, limestone);
  for (const z of [-0.26, 0.02]) {
    b.box(-0.495, 0.36, z - 0.07, -0.475, 0.54, z + 0.07, shutter, shutter);
    b.box(0.475, 0.36, z - 0.07, 0.495, 0.54, z + 0.07, shutter, shutter);
  }
  // Hipped weathered slate-clay roof with light limestone ridge trim
  b.hippedRoof(-0.5, 0.5, -0.5, 0.5, -0.26, 0.26, 0.68, 0.98, roof, trim);
  return b.build();
}

/**
 * Recessed Workshop Frontage (Issue #34B): ochre-wash plaster, timber lintel bay,
 * recessed street-facing workbench alcove, and louvered dark shutters.
 */
export function buildRecessedWorkshopGeometry(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const plinth = 0x766d62;
  const ochrePlaster = 0xdfd0b7;
  const timber = 0x4c3b2c;
  const shutter = 0x3f362d;
  const shadow = 0x2f2924;
  const roof = 0x7d5846;
  const trim = 0x4a392d;

  // Full footprint plinth
  b.box(-0.5, -0.22, -0.5, 0.5, 0.14, 0.5, plinth, plinth);
  // Main workshop rear mass
  b.box(-0.48, 0.14, -0.48, 0.48, 0.66, 0.28, ochrePlaster, ochrePlaster);
  // Flanking side cheek walls framing the recessed shopfront (+Z)
  b.box(-0.48, 0.14, 0.28, -0.34, 0.66, 0.48, ochrePlaster, ochrePlaster);
  b.box(0.34, 0.14, 0.28, 0.48, 0.66, 0.48, ochrePlaster, ochrePlaster);
  // Recessed timber shopfront alcove + counter + overhead lintel
  b.box(-0.34, 0.14, 0.26, 0.34, 0.48, 0.30, shadow, shadow);
  b.box(-0.32, 0.14, 0.30, 0.32, 0.30, 0.42, timber, ochrePlaster);
  b.box(-0.36, 0.48, 0.28, 0.36, 0.66, 0.48, ochrePlaster, timber);
  b.box(-0.36, 0.46, 0.44, 0.36, 0.51, 0.49, timber, timber);

  // Shuttered windows on back and sides
  for (const x of [-0.24, 0.24]) {
    b.box(x - 0.08, 0.34, -0.495, x + 0.08, 0.52, -0.475, shutter, shutter);
  }
  b.box(-0.495, 0.34, -0.14, -0.475, 0.52, 0.06, shutter, shutter);
  b.box(0.475, 0.34, -0.14, 0.495, 0.52, 0.06, shutter, shutter);

  // Gable roof with second neutral roof trim
  b.gableRoofX(-0.5, 0.5, -0.5, 0.5, 0.66, 0.98, roof, ochrePlaster, trim);
  return b.build();
}

/**
 * Bellstone Watch — Low Bell House (Issue #41): solid stone hall with a low bell-gable
 * lantern and a single warm terracotta-amber roof accent marking the objective square from above.
 */
export function buildBellHouseGeometry(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const plinth = 0x7b746a;
  const limestone = 0xe4dccb;
  const warmAccentRoof = 0xc5693c; // single warm roof accent identifying the town square from overhead
  const ridge = 0x5c3626;
  const timber = 0x4d3a2a;
  const bellBronze = 0xb58f48;

  b.box(-0.5, -0.22, -0.5, 0.5, 0.18, 0.5, plinth, limestone);
  b.box(-0.48, 0.18, -0.48, 0.48, 0.68, 0.48, limestone, limestone);
  // Blind recessed wall piers (strictly opaque solid volume, never implying a passage)
  for (const x of [-0.36, 0, 0.36]) {
    b.box(x - 0.05, 0.18, 0.47, x + 0.05, 0.68, 0.50, plinth, plinth);
  }
  b.hippedRoof(-0.5, 0.5, -0.5, 0.5, -0.22, 0.22, 0.68, 0.96, warmAccentRoof, ridge);
  // Low central bell-gable lantern
  b.box(-0.14, 0.92, -0.14, 0.14, 1.06, 0.14, limestone, timber);
  b.box(-0.06, 0.95, -0.06, 0.06, 1.03, 0.06, bellBronze, bellBronze);
  b.hippedRoof(-0.18, 0.18, -0.18, 0.18, -0.03, 0.03, 1.06, 1.16, warmAccentRoof, ridge);
  return b.build();
}

/**
 * Bellstone Watch — Arcaded Cloth Exchange (Issue #41): solid limestone hall with blind
 * recessed arcade bays along the square frontage and muted linen-trim cornice.
 */
export function buildClothExchangeGeometry(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const plinth = 0x797268;
  const stone = 0xe1d8c6;
  const recess = 0x403932;
  const roof = 0x8e503b;
  const trim = 0x54392b;
  const awning = 0xb99d73;

  b.box(-0.5, -0.22, -0.5, 0.5, 0.16, 0.5, plinth, stone);
  b.box(-0.48, 0.16, -0.48, 0.48, 0.68, 0.44, stone, stone);
  // Blind arcade piers & shadowed niches on +Z frontage (solid wall directly behind)
  for (const x of [-0.46, -0.23, 0, 0.23, 0.46]) {
    b.box(x - 0.04, 0.16, 0.42, x + 0.04, 0.68, 0.50, stone, trim);
  }
  for (const x of [-0.345, -0.115, 0.115, 0.345]) {
    b.box(x - 0.075, 0.20, 0.43, x + 0.075, 0.52, 0.46, recess, recess);
  }
  b.box(-0.48, 0.54, 0.44, 0.48, 0.62, 0.50, awning, trim);
  b.gableRoofX(-0.5, 0.5, -0.5, 0.5, 0.68, 0.98, roof, stone, trim);
  return b.build();
}

/**
 * Bellstone Watch — Terraced Courier Lodge (Issue #41): stepped stone plinth terrace
 * with timber upper balustrade occupying the central pinch blocks cleanly.
 */
export function buildCourierLodgeGeometry(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  const plinth = 0x766e64;
  const plaster = 0xddd3c1;
  const timber = 0x4f3c2c;
  const roof = 0x94523b;
  const ridge = 0x563628;

  b.box(-0.5, -0.22, -0.5, 0.5, 0.20, 0.5, plinth, plinth);
  // Stepped lower terrace & main lodge core
  b.box(-0.48, 0.20, -0.48, 0.48, 0.54, 0.48, plaster, plinth);
  b.box(-0.44, 0.54, -0.40, 0.44, 0.72, 0.38, plaster, plaster);
  // Timber balustrade posts along the terrace ledge
  for (const x of [-0.44, -0.22, 0, 0.22, 0.44]) {
    b.box(x - 0.02, 0.54, 0.44, x + 0.02, 0.66, 0.48, timber, timber);
  }
  b.box(-0.46, 0.63, 0.44, 0.46, 0.67, 0.48, timber, timber);
  b.gableRoofX(-0.48, 0.48, -0.44, 0.44, 0.72, 0.99, roof, plaster, ridge);
  return b.build();
}

export function buildFallbackBuildingGeometry(): THREE.BufferGeometry {
  const b = new LowPolyBuilder();
  b.box(-0.49, -0.2, -0.49, 0.49, 0.72, 0.49, 0xcab99f, 0xb8a68c);
  b.gableRoofX(-0.5, 0.5, -0.5, 0.5, 0.71, 1.0, 0x9a5c44, 0xb8a68c, 0x6e4130);
  return b.build();
}

/**
 * Generates a tiny deterministic 64x64 procedural masonry/tile grain DataTexture
 * with zero DOM/canvas usage and zero network requests.
 */
function createSubtleGrainTexture(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Subtle horizontal course / tile line every 8 texels + deterministic micro-grain
      const courseLine = y % 8 === 0 ? -14 : 0;
      const jointLine = (x + (Math.floor(y / 8) % 2) * 8) % 16 === 0 ? -8 : 0;
      const h = (Math.imul(x * 73856093 ^ y * 19349663, 2654435761) >>> 24) & 0xff;
      const grain = ((h / 255) - 0.5) * 14;
      const v = Math.max(205, Math.min(255, Math.round(244 + courseLine + jointLine + grain)));
      const off = (y * size + x) * 4;
      data[off] = v;
      data[off + 1] = v;
      data[off + 2] = Math.max(200, v - 2);
      data[off + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export interface MarketBuildingsOptions {
  bellstone?: boolean;
  forceFallback?: boolean;
}

/**
 * Reusable instanced market-building layer.
 * - Zero geometry/texture allocation when `blocks.length === 0` (open-field maps).
 * - Renders all district blocks in at most 7 InstancedMesh draw calls (one per variant).
 * - Matches every block's exact occupied rectangle [x +- halfX, z +- halfZ] and height.
 */
export class MarketBuildings {
  readonly group = new THREE.Group();
  readonly count: number;
  readonly placements: readonly MarketBuildingPlacement[];
  readonly stats: MarketBuildingStats;
  private readonly meshes: THREE.InstancedMesh[] = [];
  readonly debugBounds = new THREE.Group();
  private debugBuilt = false;
  private readonly material: THREE.MeshStandardMaterial | null;
  private readonly texture: THREE.DataTexture | null;

  constructor(
    blocks: readonly Block[],
    getHeight: (x: number, z: number) => number,
    options: MarketBuildingsOptions = {},
  ) {
    this.group.name = 'Market buildings';
    this.debugBounds.name = 'District collision bounds overlay';
    this.debugBounds.visible = false;
    this.group.add(this.debugBounds);
    this.count = blocks.length;

    if (!blocks.length) {
      this.placements = [];
      this.material = null;
      this.texture = null;
      this.stats = {
        blocks: 0,
        drawCalls: 0,
        triangles: 0,
        externalAssetBytes: 0,
        variants: { market_hall: 0, tiled_workshop: 0, dyers_yard: 0, long_granary: 0, civic_hall: 0, loggia_hall: 0, recessed_workshop: 0, bell_house: 0, cloth_exchange: 0, courier_lodge: 0 },
        usingFallback: false,
      };
      return;
    }

    const placements = blocks.map((b, i) => planMarketBuilding(b, i, getHeight(b.x, b.z), options.bellstone));
    this.placements = placements;

    const byVariant: Record<MarketBuildingVariant, MarketBuildingPlacement[]> = {
      market_hall: [],
      tiled_workshop: [],
      dyers_yard: [],
      long_granary: [],
      civic_hall: [],
      loggia_hall: [],
      recessed_workshop: [],
      bell_house: [],
      cloth_exchange: [],
      courier_lodge: [],
    };
    for (const p of placements) byVariant[p.variant].push(p);

    this.texture = createSubtleGrainTexture();
    this.material = new THREE.MeshStandardMaterial({
      map: this.texture,
      vertexColors: true,
      roughness: 0.87,
      metalness: 0.02,
    });

    let usingFallback = Boolean(options.forceFallback);
    const geometries = new Map<MarketBuildingVariant, THREE.BufferGeometry>();
    if (!usingFallback) {
      try {
        if (byVariant.market_hall.length) geometries.set('market_hall', buildMarketHallGeometry());
        if (byVariant.tiled_workshop.length) geometries.set('tiled_workshop', buildTiledWorkshopGeometry());
        if (byVariant.dyers_yard.length) geometries.set('dyers_yard', buildDyersYardGeometry());
        if (byVariant.long_granary.length) geometries.set('long_granary', buildLongGranaryGeometry());
        if (byVariant.civic_hall.length) geometries.set('civic_hall', buildCivicHallGeometry());
        if (byVariant.loggia_hall.length) geometries.set('loggia_hall', buildLoggiaHallGeometry());
        if (byVariant.recessed_workshop.length) geometries.set('recessed_workshop', buildRecessedWorkshopGeometry());
        if (byVariant.bell_house.length) geometries.set('bell_house', buildBellHouseGeometry());
        if (byVariant.cloth_exchange.length) geometries.set('cloth_exchange', buildClothExchangeGeometry());
        if (byVariant.courier_lodge.length) geometries.set('courier_lodge', buildCourierLodgeGeometry());
      } catch {
        for (const geometry of geometries.values()) geometry.dispose();
        usingFallback = true;
      }
    }

    const tmp = new THREE.Object3D();
    const tintColor = new THREE.Color();
    let totalTriangles = 0;

    if (usingFallback) {
      const fallbackGeom = buildFallbackBuildingGeometry();
      const mesh = new THREE.InstancedMesh(fallbackGeom, this.material, placements.length);
      mesh.name = 'Market buildings (fallback)';
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      for (let i = 0; i < placements.length; i++) {
        const p = placements[i];
        tmp.position.set(p.x, p.y, p.z);
        tmp.rotation.set(0, p.rotationY, 0);
        tmp.scale.set(p.width, p.height, p.depth);
        tmp.updateMatrix();
        mesh.setMatrixAt(i, tmp.matrix);
        mesh.setColorAt(i, tintColor.setHex(p.tint));
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.meshes.push(mesh);
      this.group.add(mesh);
      totalTriangles = (fallbackGeom.attributes.position.count / 3) * placements.length;
    } else {
      const labels: Record<MarketBuildingVariant, string> = {
        market_hall: 'Low market halls',
        tiled_workshop: 'Tiled workshops',
        dyers_yard: 'Cloth dyers yards',
        long_granary: 'Long granaries',
        civic_hall: 'Civic halls',
        loggia_hall: 'Raised loggia halls',
        recessed_workshop: 'Recessed workshops',
        bell_house: 'Bellstone bell house',
        cloth_exchange: 'Arcaded cloth exchange',
        courier_lodge: 'Terraced courier lodges',
      };
      for (const variant of Object.keys(labels) as MarketBuildingVariant[]) {
        const list = byVariant[variant];
        if (!list.length) continue;
        const geom = geometries.get(variant)!;
        const mesh = new THREE.InstancedMesh(geom, this.material, list.length);
        mesh.name = labels[variant];
        mesh.frustumCulled = false;
        mesh.receiveShadow = true;
        mesh.castShadow = true;
        for (let i = 0; i < list.length; i++) {
          const p = list[i];
          tmp.position.set(p.x, p.y, p.z);
          tmp.rotation.set(0, p.rotationY, 0);
          tmp.scale.set(p.width, p.height, p.depth);
          tmp.updateMatrix();
          mesh.setMatrixAt(i, tmp.matrix);
          mesh.setColorAt(i, tintColor.setHex(p.tint));
        }
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        this.meshes.push(mesh);
        this.group.add(mesh);
        totalTriangles += (geom.attributes.position.count / 3) * list.length;
      }
    }

    this.stats = {
      blocks: placements.length,
      drawCalls: this.meshes.length,
      triangles: Math.round(totalTriangles),
      externalAssetBytes: 0,
      variants: {
        market_hall: byVariant.market_hall.length,
        tiled_workshop: byVariant.tiled_workshop.length,
        dyers_yard: byVariant.dyers_yard.length,
        long_granary: byVariant.long_granary.length,
        civic_hall: byVariant.civic_hall.length,
        loggia_hall: byVariant.loggia_hall.length,
        recessed_workshop: byVariant.recessed_workshop.length,
        bell_house: byVariant.bell_house.length,
        cloth_exchange: byVariant.cloth_exchange.length,
        courier_lodge: byVariant.courier_lodge.length,
      },
      usingFallback,
    };
  }

  setBoundsDebug(visible: boolean) {
    if (visible && !this.debugBuilt && this.placements.length > 0) {
      this.debugBuilt = true;
      const mat = new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.85 });
      for (const p of this.placements) {
        const box = new THREE.BoxGeometry(p.width, p.height, p.depth);
        const edges = new THREE.EdgesGeometry(box);
        box.dispose();
        const line = new THREE.LineSegments(edges, mat);
        line.position.set(p.x, p.y + p.height * 0.5, p.z);
        this.debugBounds.add(line);
      }
    }
    this.debugBounds.visible = visible;
  }

  get instancedMeshes(): readonly THREE.InstancedMesh[] {
    return this.meshes;
  }

  dispose() {
    this.group.removeFromParent();
    for (const mesh of this.meshes) {
      mesh.dispose();
      mesh.geometry.dispose();
    }
    this.material?.dispose();
    this.texture?.dispose();
    const mats = new Set<THREE.Material>();
    for (const c of this.debugBounds.children) {
      const ls = c as THREE.LineSegments;
      ls.geometry.dispose();
      mats.add(ls.material as THREE.Material);
    }
    for (const m of mats) m.dispose();
    this.debugBounds.clear();
  }
}

export function measureInstanceWorldFootprint(
  mesh: THREE.InstancedMesh,
  instanceIndex: number,
): { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number; finite: boolean } {
  const mat = new THREE.Matrix4();
  mesh.getMatrixAt(instanceIndex, mat);
  const finite = mat.elements.every(Number.isFinite);
  mesh.geometry.computeBoundingBox();
  const worldBox = mesh.geometry.boundingBox!.clone().applyMatrix4(mat);
  return {
    minX: worldBox.min.x,
    maxX: worldBox.max.x,
    minY: worldBox.min.y,
    maxY: worldBox.max.y,
    minZ: worldBox.min.z,
    maxZ: worldBox.max.z,
    finite,
  };
}
