import { BATTLEFIELD_DIMENSIONS, type TerrainConfig } from '@battlelab/scenario-schema';
import { fbm2D, TerrainRng } from './noise.js';

export const enum SurfaceType {
  GRASS = 0,
  DIRT = 1,
  ROCK = 2,
  SHALLOW_WATER = 3,
  DEEP_WATER = 4,
  BRIDGE = 5,
  ROAD = 6,
  FOREST_FLOOR = 7,
}

export interface CrossingPoint {
  id: string;
  x: number;
  z: number;
  width: number;
  length: number;
  isBridge: boolean;
}

export interface TreeInstance {
  x: number;
  y: number;
  z: number;
  trunkRadius: number;
  height: number;
  canopyRadius: number;
  variant: number; // 0 = oak, 1 = pine, 2 = cypress
}

export interface RockInstance {
  x: number;
  y: number;
  z: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  rotY: number;
}

export interface FortificationSegment {
  id: number;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  centerX: number;
  centerZ: number;
  baseY: number;
  length: number;
  thickness: number;
  height: number;
  hp: number;
  maxHp: number;
  isGate: boolean;
  isTower: boolean;
  breached: boolean;
}

export interface TerrainCollisionResult {
  x: number;
  z: number;
  hitObstacle: boolean;
}

export class BattlefieldTerrain {
  readonly config: TerrainConfig;
  readonly width: number;
  readonly depth: number;
  readonly halfW: number;
  readonly halfD: number;
  readonly cellSize = 2.0;
  readonly cols: number;
  readonly rows: number;
  readonly heights: Float32Array;
  readonly surfaces: Uint8Array;

  readonly hasRiver: boolean;
  readonly waterLevel = -1.6;
  readonly riverHalfWidth: number;
  readonly crossings: CrossingPoint[] = [];

  readonly trees: TreeInstance[] = [];
  readonly rocks: RockInstance[] = [];
  readonly fortifications: FortificationSegment[] = [];
  readonly fortLineZ = -18;
  readonly hasFortifications: boolean;

  private readonly forestGridCell = 4.0;
  private readonly forestCols: number;
  private readonly forestRows: number;
  private readonly forestCover: Float32Array;
  private readonly riverPhase: number;
  private readonly riverAmp: number;

  constructor(config: TerrainConfig) {
    this.config = { ...config };
    const dims = BATTLEFIELD_DIMENSIONS[config.size];
    this.width = dims.width;
    this.depth = dims.depth;
    this.halfW = this.width * 0.5;
    this.halfD = this.depth * 0.5;
    this.cols = Math.floor(this.width / this.cellSize) + 1;
    this.rows = Math.floor(this.depth / this.cellSize) + 1;
    this.heights = new Float32Array(this.cols * this.rows);
    this.surfaces = new Uint8Array(this.cols * this.rows);

    this.forestCols = Math.ceil(this.width / this.forestGridCell) + 1;
    this.forestRows = Math.ceil(this.depth / this.forestGridCell) + 1;
    this.forestCover = new Float32Array(this.forestCols * this.forestRows);

    const rng = new TerrainRng(config.seed * 7919 + 17);
    this.riverPhase = rng.range(0, Math.PI * 2);
    this.riverAmp = Math.min(26, this.depth * 0.055);
    this.hasRiver = config.preset === 'river_crossing' || config.riverWidth > 0.05;
    this.riverHalfWidth = this.hasRiver ? 8 + Math.max(0.25, config.riverWidth) * 14 : 0;
    this.hasFortifications =
      config.preset === 'hilltop_fortress' || config.fortificationStrength > 0.1;

    if (this.hasRiver) {
      this.buildCrossings();
    }

    this.bakeHeightfield();

    if (this.hasFortifications) {
      this.buildFortifications();
    }

    this.populateVegetationAndRocks(rng);
  }

  getRiverCenterZ(x: number): number {
    return (
      Math.sin((x / this.width) * Math.PI * 2.2 + this.riverPhase) * this.riverAmp +
      Math.cos((x / this.width) * Math.PI * 4.5 + this.riverPhase * 0.5) * (this.riverAmp * 0.25)
    );
  }

  private buildCrossings(): void {
    const offsets = [-this.width * 0.18, 0, this.width * 0.18];
    for (let i = 0; i < offsets.length; i++) {
      const cx = offsets[i];
      const cz = this.getRiverCenterZ(cx);
      const isBridge = i === 1;
      this.crossings.push({
        id: isBridge ? 'central_bridge' : i === 0 ? 'west_ford' : 'east_ford',
        x: cx,
        z: cz,
        width: isBridge ? 14 : 20,
        length: this.riverHalfWidth * 2.4 + 6,
        isBridge,
      });
    }
  }

  private sampleAnalyticHeightAndSurface(x: number, z: number): { h: number; surface: SurfaceType } {
    const seed = this.config.seed;
    const hillScale = 0.35 + this.config.hillHeight * 1.4;
    let h = fbm2D(x * 0.0045, z * 0.0045, seed, 4) * 5.0 * hillScale;
    h += fbm2D(x * 0.015, z * 0.015, seed + 31, 3) * 1.15 * hillScale;
    let surface: SurfaceType = SurfaceType.GRASS;

    if (this.config.preset === 'open_plains') {
      h *= 0.42;
      // Gentle framing hills near far borders
      const edgeDist = Math.max(Math.abs(x) / this.halfW, Math.abs(z) / this.halfD);
      if (edgeDist > 0.78) {
        h += (edgeDist - 0.78) * 18.0 * hillScale;
      }
    } else if (this.config.preset === 'rolling_hills') {
      // Two commanding tactical ridges separated by a central valley
      const northRidge = Math.exp(-Math.pow((z + 82) / 56, 2)) * 16.5 * hillScale;
      const southRidge = Math.exp(-Math.pow((z - 86) / 60, 2)) * 14.5 * hillScale;
      const westKnoll = Math.exp(-(Math.pow((x + 110) / 58, 2) + Math.pow(z / 68, 2))) * 11 * hillScale;
      const eastKnoll = Math.exp(-(Math.pow((x - 115) / 58, 2) + Math.pow((z + 10) / 68, 2))) * 10 * hillScale;
      h += northRidge + southRidge + westKnoll + eastKnoll;
    } else if (this.config.preset === 'forested_valley') {
      // Winding road down center (x near 0), forested ridges rising steeply on both flanks
      const roadX = Math.sin(z * 0.014 + seed * 0.1) * 14;
      const dx = Math.abs(x - roadX);
      const valleyWall = Math.min(1, Math.max(0, (dx - 24) / 85));
      h += valleyWall * valleyWall * 22 * hillScale;
      if (dx < 9.5) {
        h *= 0.35;
        surface = SurfaceType.ROAD;
      }
    } else if (this.config.preset === 'hilltop_fortress') {
      // Elevated northern fortress plateau behind z = fortLineZ (-18)
      const ramp = 1 / (1 + Math.exp((z - (this.fortLineZ + 22)) / 24));
      h = h * 0.45 + ramp * 15.5 * Math.max(0.55, hillScale);
      // Flatten plateau right around the fortification curtain wall
      if (Math.abs(z - this.fortLineZ) < 12 && Math.abs(x) < this.width * 0.27) {
        const targetPlateau = 11.2 * Math.max(0.55, hillScale);
        const blend = 1 - Math.abs(z - this.fortLineZ) / 12;
        h = h * (1 - blend * 0.75) + targetPlateau * (blend * 0.75);
        surface = SurfaceType.DIRT;
      }
      // Approach road up to the central gate
      if (Math.abs(x) < 9 && z > this.fortLineZ - 26 && z < this.halfD * 0.75) {
        surface = SurfaceType.ROAD;
      }
    } else if (this.config.preset === 'river_crossing') {
      // Gentle rises behind each bank
      const bankSlope = Math.min(1, Math.abs(z) / 95);
      h = h * 0.55 + bankSlope * 7.5 * hillScale;
    }

    // River carving & crossings
    if (this.hasRiver) {
      const rz = this.getRiverCenterZ(x);
      const dist = Math.abs(z - rz);
      const bankOuter = this.riverHalfWidth + 14;

      if (dist < bankOuter) {
        let onBridge = false;
        let onFord = false;
        for (const c of this.crossings) {
          if (Math.abs(x - c.x) <= c.width * 0.5) {
            if (c.isBridge) onBridge = true;
            else onFord = true;
            break;
          }
        }

        if (dist < this.riverHalfWidth) {
          const t = dist / this.riverHalfWidth;
          if (onBridge) {
            h = 0.65;
            surface = SurfaceType.BRIDGE;
          } else if (onFord) {
            h = this.waterLevel - 0.15 + t * t * 0.55;
            surface = SurfaceType.SHALLOW_WATER;
          } else {
            h = this.waterLevel - 2.6 * (1 - t * t) - 0.35;
            surface = dist < this.riverHalfWidth * 0.78 ? SurfaceType.DEEP_WATER : SurfaceType.SHALLOW_WATER;
          }
        } else {
          // Smooth riverbank transition
          const bt = smoothBlend((dist - this.riverHalfWidth) / 14);
          const edgeH = onBridge ? 0.65 : this.waterLevel + 0.55;
          h = edgeH * (1 - bt) + h * bt;
          if (bt < 0.35 && surface === SurfaceType.GRASS) {
            surface = onBridge ? SurfaceType.ROAD : SurfaceType.DIRT;
          }
        }
      }
    }

    if (surface === SurfaceType.GRASS) {
      if (h > 13.5) surface = SurfaceType.ROCK;
      else if (Math.abs(fbm2D(x * 0.024, z * 0.024, seed + 503, 2)) > 0.48) surface = SurfaceType.DIRT;
    }

    return { h, surface };
  }

  private bakeHeightfield(): void {
    for (let r = 0; r < this.rows; r++) {
      const z = -this.halfD + r * this.cellSize;
      for (let c = 0; c < this.cols; c++) {
        const x = -this.halfW + c * this.cellSize;
        const { h, surface } = this.sampleAnalyticHeightAndSurface(x, z);
        const idx = r * this.cols + c;
        this.heights[idx] = h;
        this.surfaces[idx] = surface;
      }
    }
  }

  private buildFortifications(): void {
    const strength = Math.max(0.35, this.config.fortificationStrength);
    const totalSpan = Math.min(260, this.width * 0.48);
    const segCount = 9; // odd so center index 4 is gatehouse
    const segLen = totalSpan / segCount;
    const startX = -totalSpan * 0.5;
    const z = this.fortLineZ;

    for (let i = 0; i < segCount; i++) {
      const x0 = startX + i * segLen;
      const x1 = x0 + segLen;
      const cx = (x0 + x1) * 0.5;
      const isGate = i === Math.floor(segCount / 2);
      const isTower = i === 0 || i === segCount - 1 || i === Math.floor(segCount / 2) - 1 || i === Math.floor(segCount / 2) + 1;
      const maxHp = isGate ? Math.round(1450 * strength) : isTower ? Math.round(3200 * strength) : Math.round(2300 * strength);
      const height = isTower ? 10.5 : isGate ? 7.2 : 7.8;
      const thickness = isTower ? 7.2 : 4.8;
      this.fortifications.push({
        id: i,
        x0,
        z0: z,
        x1,
        z1: z,
        centerX: cx,
        centerZ: z,
        baseY: this.getHeight(cx, z),
        length: segLen,
        thickness,
        height,
        hp: maxHp,
        maxHp,
        isGate,
        isTower,
        breached: false,
      });
    }
  }

  private populateVegetationAndRocks(rng: TerrainRng): void {
    const density = this.config.forestDensity;
    const maxTrees = Math.floor((this.width * this.depth) / 420 * density);

    for (let i = 0; i < maxTrees * 2.2 && this.trees.length < maxTrees; i++) {
      const x = rng.range(-this.halfW + 14, this.halfW - 14);
      const z = rng.range(-this.halfD + 14, this.halfD - 14);
      const surface = this.getSurfaceAt(x, z);
      if (
        surface === SurfaceType.DEEP_WATER ||
        surface === SurfaceType.SHALLOW_WATER ||
        surface === SurfaceType.BRIDGE ||
        surface === SurfaceType.ROAD
      ) {
        continue;
      }

      // Keep center battlefield clearer on non-forest presets while clustering woods organically
      const groveNoise = fbm2D(x * 0.014, z * 0.014, this.config.seed + 811, 3);
      if (this.config.preset === 'forested_valley') {
        const roadX = Math.sin(z * 0.014 + this.config.seed * 0.1) * 14;
        if (Math.abs(x - roadX) < 19) continue;
        if (groveNoise < -0.25) continue;
      } else {
        const radial = Math.hypot(x / (this.halfW * 0.72), z / (this.halfD * 0.72));
        if (radial < 0.65 && groveNoise < 0.26) continue;
        if (groveNoise < 0.02) continue;
      }

      // Keep clear of fortifications
      if (this.hasFortifications && Math.abs(z - this.fortLineZ) < 18) continue;

      const y = this.getHeight(x, z);
      const height = rng.range(6.0, 12.5);
      const canopyRadius = rng.range(2.6, 4.6);
      const variant = rng.next() < 0.55 ? 0 : rng.next() < 0.75 ? 1 : 2;
      this.trees.push({
        x,
        y,
        z,
        trunkRadius: rng.range(0.32, 0.55),
        height,
        canopyRadius,
        variant,
      });

      // Splat cover onto fast 4m forest density lookup grid
      const fc = Math.floor((x + this.halfW) / this.forestGridCell);
      const fr = Math.floor((z + this.halfD) / this.forestGridCell);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nc = fc + dx;
          const nr = fr + dz;
          if (nc >= 0 && nc < this.forestCols && nr >= 0 && nr < this.forestRows) {
            const idx = nr * this.forestCols + nc;
            const add = dx === 0 && dz === 0 ? 0.55 : 0.25;
            this.forestCover[idx] = Math.min(1, this.forestCover[idx] + add);
          }
        }
      }
      // Tint ground surface under groves
      const gc = Math.round((x + this.halfW) / this.cellSize);
      const gr = Math.round((z + this.halfD) / this.cellSize);
      if (gc >= 0 && gc < this.cols && gr >= 0 && gr < this.rows) {
        const sIdx = gr * this.cols + gc;
        if (this.surfaces[sIdx] === SurfaceType.GRASS) {
          this.surfaces[sIdx] = SurfaceType.FOREST_FLOOR;
        }
      }
    }

    // Battlefield boulders / rocky outcrops for visual richness
    const rockCount = Math.floor(45 + this.config.hillHeight * 85);
    for (let i = 0; i < rockCount; i++) {
      const x = rng.range(-this.halfW + 16, this.halfW - 16);
      const z = rng.range(-this.halfD + 16, this.halfD - 16);
      const surface = this.getSurfaceAt(x, z);
      if (surface === SurfaceType.DEEP_WATER || surface === SurfaceType.BRIDGE || surface === SurfaceType.ROAD) {
        continue;
      }
      const slope = this.getSlopeMagnitude(x, z);
      if (slope < 0.08 && Math.hypot(x, z) < this.halfW * 0.55) continue;
      this.rocks.push({
        x,
        y: this.getHeight(x, z),
        z,
        scaleX: rng.range(1.2, 3.8),
        scaleY: rng.range(0.7, 2.4),
        scaleZ: rng.range(1.2, 3.6),
        rotY: rng.range(0, Math.PI * 2),
      });
    }
  }

  getHeight(x: number, z: number): number {
    const gx = (x + this.halfW) / this.cellSize;
    const gz = (z + this.halfD) / this.cellSize;
    const c0 = Math.max(0, Math.min(this.cols - 2, Math.floor(gx)));
    const r0 = Math.max(0, Math.min(this.rows - 2, Math.floor(gz)));
    const fx = Math.max(0, Math.min(1, gx - c0));
    const fz = Math.max(0, Math.min(1, gz - r0));

    const idx = r0 * this.cols + c0;
    const h00 = this.heights[idx];
    const h10 = this.heights[idx + 1];
    const h01 = this.heights[idx + this.cols];
    const h11 = this.heights[idx + this.cols + 1];

    const h0 = h00 + (h10 - h00) * fx;
    const h1 = h01 + (h11 - h01) * fx;
    return h0 + (h1 - h0) * fz;
  }

  getSurfaceAt(x: number, z: number): SurfaceType {
    const c = Math.max(0, Math.min(this.cols - 1, Math.round((x + this.halfW) / this.cellSize)));
    const r = Math.max(0, Math.min(this.rows - 1, Math.round((z + this.halfD) / this.cellSize)));
    return this.surfaces[r * this.cols + c] as SurfaceType;
  }

  getForestCover(x: number, z: number): number {
    const c = Math.max(0, Math.min(this.forestCols - 1, Math.floor((x + this.halfW) / this.forestGridCell)));
    const r = Math.max(0, Math.min(this.forestRows - 1, Math.floor((z + this.halfD) / this.forestGridCell)));
    return this.forestCover[r * this.forestCols + c];
  }

  getDirectionalSlope(x: number, z: number, dirX: number, dirZ: number): number {
    const eps = 2.0;
    const hAhead = this.getHeight(x + dirX * eps, z + dirZ * eps);
    const hBehind = this.getHeight(x - dirX * eps, z - dirZ * eps);
    return (hAhead - hBehind) / (2 * eps);
  }

  getSlopeMagnitude(x: number, z: number): number {
    const eps = 2.0;
    const dx = (this.getHeight(x + eps, z) - this.getHeight(x - eps, z)) / (2 * eps);
    const dz = (this.getHeight(x, z + eps) - this.getHeight(x, z - eps)) / (2 * eps);
    return Math.hypot(dx, dz);
  }

  damageFortification(segmentId: number, damage: number): boolean {
    const seg = this.fortifications[segmentId];
    if (!seg || seg.breached) return false;
    seg.hp = Math.max(0, seg.hp - damage);
    if (seg.hp <= 0) {
      seg.breached = true;
      return true;
    }
    return false;
  }

  findFortificationHit(x: number, y: number, z: number, radius = 0.6): FortificationSegment | null {
    if (!this.hasFortifications) return null;
    for (let i = 0; i < this.fortifications.length; i++) {
      const seg = this.fortifications[i];
      if (seg.breached) continue;
      if (
        x >= seg.x0 - radius &&
        x <= seg.x1 + radius &&
        Math.abs(z - seg.centerZ) <= seg.thickness * 0.5 + radius &&
        y <= seg.baseY + seg.height + radius
      ) {
        return seg;
      }
    }
    return null;
  }

  getIntactFortifications(): FortificationSegment[] {
    return this.fortifications.filter((f) => !f.breached);
  }

  /**
   * Computes an intermediate waypoint when crossing a river or intact fortification line
   * so formations funnel naturally across bridges, fords, or rubble breaches.
   */
  computeRouteWaypoint(
    fromX: number,
    fromZ: number,
    targetX: number,
    targetZ: number,
  ): { x: number; z: number; viaChokepoint: boolean } {
    // 1. River barrier check
    if (this.hasRiver && this.crossings.length > 0) {
      const fromSide = fromZ - this.getRiverCenterZ(fromX);
      const targetSide = targetZ - this.getRiverCenterZ(targetX);
      if (fromSide * targetSide < 0 && Math.abs(fromSide) > this.riverHalfWidth * 0.5) {
        let best = this.crossings[0];
        let bestCost = Infinity;
        for (const c of this.crossings) {
          const cost = Math.hypot(fromX - c.x, fromZ - c.z) + Math.hypot(targetX - c.x, targetZ - c.z) * 0.7;
          if (cost < bestCost) {
            bestCost = cost;
            best = c;
          }
        }
        const distToCrossing = Math.hypot(fromX - best.x, fromZ - best.z);
        if (distToCrossing > best.width * 0.55) {
          return { x: best.x, z: best.z, viaChokepoint: true };
        }
      }
    }

    // 2. Fortification barrier check
    if (this.hasFortifications && this.fortifications.length > 0) {
      const fz = this.fortLineZ;
      const crossesWall = (fromZ - fz) * (targetZ - fz) < 0;
      if (crossesWall) {
        const first = this.fortifications[0];
        const last = this.fortifications[this.fortifications.length - 1];
        const midX = (fromX + targetX) * 0.5;
        if (midX >= first.x0 - 4 && midX <= last.x1 + 4) {
          // Prefer nearest breached segment
          let bestX: number | null = null;
          let bestDist = Infinity;
          for (const seg of this.fortifications) {
            if (seg.breached) {
              const d = Math.abs(fromX - seg.centerX) + Math.abs(targetX - seg.centerX) * 0.5;
              if (d < bestDist) {
                bestDist = d;
                bestX = seg.centerX;
              }
            }
          }
          if (bestX !== null) {
            if (Math.hypot(fromX - bestX, fromZ - fz) > 10) {
              return { x: bestX, z: fz, viaChokepoint: true };
            }
          } else {
            // No breach yet: route around nearest fortress wing OR hold just outside gate
            const leftWingX = first.x0 - 16;
            const rightWingX = last.x1 + 16;
            const wingX = Math.abs(fromX - leftWingX) < Math.abs(fromX - rightWingX) ? leftWingX : rightWingX;
            return { x: wingX, z: fz, viaChokepoint: true };
          }
        }
      }
    }

    return { x: targetX, z: targetZ, viaChokepoint: false };
  }

  /**
   * Clamps agent coordinates inside playable borders and pushes them smoothly out of
   * deep water and intact fortification walls.
   */
  resolveObstacles(x: number, z: number, radius: number, prevZ: number): TerrainCollisionResult {
    const margin = 8 + radius;
    let nx = Math.max(-this.halfW + margin, Math.min(this.halfW - margin, x));
    let nz = Math.max(-this.halfD + margin, Math.min(this.halfD - margin, z));
    let hitObstacle = nx !== x || nz !== z;

    // Deep water barrier
    if (this.hasRiver) {
      const surface = this.getSurfaceAt(nx, nz);
      if (surface === SurfaceType.DEEP_WATER) {
        const rz = this.getRiverCenterZ(nx);
        const side = prevZ >= rz ? 1 : -1;
        nz = rz + side * (this.riverHalfWidth + radius + 0.4);
        hitObstacle = true;
      }
    }

    // Intact fortifications
    if (this.hasFortifications) {
      for (let i = 0; i < this.fortifications.length; i++) {
        const seg = this.fortifications[i];
        if (seg.breached) continue;
        const halfT = seg.thickness * 0.5 + radius + 0.25;
        if (nx >= seg.x0 - radius && nx <= seg.x1 + radius && Math.abs(nz - seg.centerZ) < halfT) {
          const side = prevZ >= seg.centerZ ? 1 : -1;
          nz = seg.centerZ + side * halfT;
          hitObstacle = true;
        }
      }
    }

    return { x: nx, z: nz, hitObstacle };
  }

  cloneFortificationHp(): Float64Array {
    const out = new Float64Array(this.fortifications.length);
    for (let i = 0; i < this.fortifications.length; i++) {
      out[i] = this.fortifications[i].hp;
    }
    return out;
  }

  restoreFortificationHp(hpArr: Float64Array): void {
    for (let i = 0; i < this.fortifications.length && i < hpArr.length; i++) {
      this.fortifications[i].hp = hpArr[i];
      this.fortifications[i].breached = hpArr[i] <= 0;
    }
  }
}

function smoothBlend(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}
