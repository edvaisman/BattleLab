import type { ScenarioV1 } from '@battlelab/scenario-schema';
import type { BattlefieldTerrain } from './terrain.js';

export interface RouteOverlay {
  id: string;
  label: string;
  waypoints: Array<{ x: number; z: number; elevation: number; cover: number; surface: number }>;
  minElevation: number;
  maxElevation: number;
  meanCover: number;
  hasWater: boolean;
  blockedByStructure: boolean;
}

export interface TheaterOverlay {
  theaterId: string;
  seed: number;
  terrainSeed: number;
  symmetryMode: string;
  dimensions: { width: number; depth: number; cellSize: number };
  heightSummary: {
    min: number;
    max: number;
    mean: number;
    symmetryMaxDelta: number;
  };
  coverSummary: {
    treeCount: number;
    rockCount: number;
    maxCover: number;
    meanCover: number;
    symmetryMaxCoverDelta: number;
  };
  crossings: Array<{
    id: string;
    x: number;
    z: number;
    width: number;
    length: number;
    isBridge: boolean;
    elevation: number;
    northBankCover: number;
    southBankCover: number;
  }>;
  blocks: {
    count: number;
    pinchedBlocks: number;
    xExtent: [number, number] | null;
    zExtent: [number, number] | null;
  };
  objective: {
    x: number;
    z: number;
    radius: number;
    elevation: number;
    cover: number;
    surface: number;
  };
  routes: RouteOverlay[];
  coarseGrid: {
    nx: number;
    nz: number;
    heights: number[];
    covers: number[];
    surfaces: number[];
  };
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function sampleRoute(
  terrain: BattlefieldTerrain,
  id: string,
  label: string,
  x: number,
  zStart: number,
  zEnd: number,
  steps = 9,
): RouteOverlay {
  const waypoints = [];
  let minE = Infinity;
  let maxE = -Infinity;
  let sumC = 0;
  let hasWater = false;
  let blocked = false;
  for (let i = 0; i < steps; i++) {
    const t = steps === 1 ? 0.5 : i / (steps - 1);
    const z = zStart + (zEnd - zStart) * t;
    const elev = terrain.getHeight(x, z);
    const cover = terrain.getForestCover(x, z);
    const surface = terrain.getSurfaceAt(x, z);
    if (elev < minE) minE = elev;
    if (elev > maxE) maxE = elev;
    sumC += cover;
    if (surface === 3 || surface === 4) hasWater = true;
    for (const b of terrain.blocks) {
      if (Math.abs(x - b.x) < b.halfX + 1.0 && Math.abs(z - b.z) < b.halfZ + 1.0) {
        blocked = true;
      }
    }
    waypoints.push({ x: round4(x), z: round4(z), elevation: round4(elev), cover: round4(cover), surface });
  }
  return {
    id,
    label,
    waypoints,
    minElevation: round4(minE),
    maxElevation: round4(maxE),
    meanCover: round4(sumC / steps),
    hasWater,
    blockedByStructure: blocked,
  };
}

/**
 * Exports a compact JSON-serializable terrain, route, cover, crossing, and
 * objective overlay for planning, diagnostics, and visualization.
 */
export function exportTheaterOverlay(
  terrain: BattlefieldTerrain,
  scenario: ScenarioV1,
  gridSize = 17,
): TheaterOverlay {
  if (!Number.isSafeInteger(gridSize) || gridSize < 2 || gridSize > 129)
    throw RangeError('Invalid terrain grid');
  const nx = gridSize;
  const nz = gridSize;
  const heights: number[] = [];
  const covers: number[] = [];
  const surfaces: number[] = [];

  let hMin = Infinity;
  let hMax = -Infinity;
  let hSum = 0;
  let cMax = 0;
  let cSum = 0;
  let maxSymH = 0;
  let maxSymC = 0;

  const symMode = scenario.terrain.layout === 'rotation-v1' ? 'rot180' : 'none';

  for (let iz = 0; iz < nz; iz++) {
    const z = -terrain.halfD + (terrain.depth * iz) / (nz - 1);
    for (let ix = 0; ix < nx; ix++) {
      const x = -terrain.halfW + (terrain.width * ix) / (nx - 1);
      const h = terrain.getHeight(x, z);
      const c = terrain.getForestCover(x, z);
      const s = terrain.getSurfaceAt(x, z);
      heights.push(round4(h));
      covers.push(round4(c));
      surfaces.push(s);
      if (h < hMin) hMin = h;
      if (h > hMax) hMax = h;
      hSum += h;
      if (c > cMax) cMax = c;
      cSum += c;

      const px = -x;
      const pz = -z;
      const dh = Math.abs(h - terrain.getHeight(px, pz));
      const dc = Math.abs(c - terrain.getForestCover(px, pz));
      if (dh > maxSymH) maxSymH = dh;
      if (dc > maxSymC) maxSymC = dc;
    }
  }

  const total = nx * nz;
  const crossings = terrain.crossings.map((cr) => ({
    id: cr.id,
    x: round4(cr.x),
    z: round4(cr.z),
    width: cr.width,
    length: round4(cr.length),
    isBridge: cr.isBridge,
    elevation: round4(terrain.getHeight(cr.x, cr.z)),
    northBankCover: round4(terrain.getForestCover(cr.x, cr.z - terrain.riverHalfWidth - 12)),
    southBankCover: round4(terrain.getForestCover(cr.x, cr.z + terrain.riverHalfWidth + 12)),
  }));

  let xExtent: [number, number] | null = null;
  let zExtent: [number, number] | null = null;
  let pinchedBlocks = 0;
  if (terrain.blocks.length > 0) {
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    for (const b of terrain.blocks) {
      if (b.x - b.halfX < minX) minX = b.x - b.halfX;
      if (b.x + b.halfX > maxX) maxX = b.x + b.halfX;
      if (b.z - b.halfZ < minZ) minZ = b.z - b.halfZ;
      if (b.z + b.halfZ > maxZ) maxZ = b.z + b.halfZ;
      if (b.halfX !== 15 || b.halfZ !== 15) pinchedBlocks += 1;
    }
    xExtent = [minX, maxX];
    zExtent = [minZ, maxZ];
  }

  const ox = scenario.mission?.x ?? 0;
  const oz = scenario.mission?.z ?? 0;
  const or = scenario.mission?.radius ?? 64;

  const flankX = terrain.blocks.length > 0 ? 210 : terrain.hasRiver ? terrain.width * 0.18 : 140;
  const routes: RouteOverlay[] = [
    sampleRoute(terrain, 'west_route', 'West Approach', -flankX, 200, -200),
    sampleRoute(terrain, 'center_route', 'Center Approach', 0, 200, -200),
    sampleRoute(terrain, 'east_route', 'East Approach', flankX, 200, -200),
  ];

  return {
    theaterId: scenario.id,
    seed: scenario.seed,
    terrainSeed: scenario.terrain.seed,
    symmetryMode: symMode,
    dimensions: { width: terrain.width, depth: terrain.depth, cellSize: terrain.cellSize },
    heightSummary: {
      min: round4(hMin),
      max: round4(hMax),
      mean: round4(hSum / total),
      symmetryMaxDelta: round4(maxSymH),
    },
    coverSummary: {
      treeCount: terrain.trees.length,
      rockCount: terrain.rocks.length,
      maxCover: round4(cMax),
      meanCover: round4(cSum / total),
      symmetryMaxCoverDelta: round4(maxSymC),
    },
    crossings,
    blocks: {
      count: terrain.blocks.length,
      pinchedBlocks,
      xExtent,
      zExtent,
    },
    objective: {
      x: ox,
      z: oz,
      radius: or,
      elevation: round4(terrain.getHeight(ox, oz)),
      cover: round4(terrain.getForestCover(ox, oz)),
      surface: terrain.getSurfaceAt(ox, oz),
    },
    routes,
    coarseGrid: { nx, nz, heights, covers, surfaces },
  };
}
