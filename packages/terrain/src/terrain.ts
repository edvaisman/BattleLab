import { NavigationGrid, type SearchBudget } from './navigation.js';
import { blockAt, districtBlocks, segmentBox, type Block } from './blocks.js';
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
  face: 'front' | 'back' | 'west' | 'east';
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
  readonly enclosure: { halfSpan: number; rearZ: number } | null;

  insideFort(x: number, z: number) {
    const box = this.enclosure;
    return !!box && Math.abs(x) < box.halfSpan && z > box.rearZ && z < this.fortLineZ;
  }
  readonly hasFortifications: boolean;

  private readonly forestGridCell = 4.0;
  private readonly forestCols: number;
  private readonly forestRows: number;
  private readonly forestCover: Float32Array;
  private readonly riverPhase: number;
  private readonly riverAmp: number;

  readonly blocks: Block[];
  constructor(
    config: TerrainConfig,
    district = false,
    expanded = false,
    readonly streets?: 'regular',
  ) {
    this.blocks = district ? districtBlocks(expanded, streets) : [];
    this.config = { ...config };
    const dims = BATTLEFIELD_DIMENSIONS[config.size];
    this.width = dims.width;
    this.depth = dims.depth;
    // The large enclosure accommodates the complete 10k benchmark garrison.
    this.enclosure =
      config.preset === 'hilltop_fortress'
        ? {
            halfSpan: config.size === 'large' ? 266 : config.size === 'medium' ? 130 : 102,
            rearZ: -Math.round(this.depth * 0.35),
          }
        : null;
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
    const rotated = this.config.layout === 'rotation-v1';
    this.riverPhase = rotated ? 0 : rng.range(0, Math.PI * 2);
    this.riverAmp = Math.min(26, this.depth * 0.055);
    this.hasRiver = config.preset === 'river_crossing' || config.riverWidth > 0.05;
    this.riverHalfWidth = this.hasRiver ? 8 + Math.max(0.25, config.riverWidth) * 14 : 0;
    this.hasFortifications = config.preset === 'hilltop_fortress' || config.fortificationStrength > 0.1;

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
    if (this.config.layout === 'rotation-v1') return 0;
    return (
      (this.enclosure ? this.riverHalfWidth + this.riverAmp * 1.25 + 4 : 0) +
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
    const rotated = this.config.layout === 'rotation-v1';
    const hillScale = rotated && this.config.hillHeight === 0 ? 0 : 0.35 + this.config.hillHeight * 1.4;
    const nx = rotated ? Math.abs(x) : x;
    const nz = rotated ? Math.abs(z) : z;
    let h = fbm2D(nx * 0.0045, nz * 0.0045, seed, 4) * 5.0 * hillScale;
    h += fbm2D(nx * 0.015, nz * 0.015, seed + 31, 3) * 1.15 * hillScale;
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
      if (rotated) {
        const northRidge = Math.exp(-Math.pow((z + 84) / 58, 2)) * 15.5 * hillScale;
        const southRidge = Math.exp(-Math.pow((z - 84) / 58, 2)) * 15.5 * hillScale;
        const westKnoll = Math.exp(-(Math.pow((x + 112.5) / 58, 2) + Math.pow(z / 68, 2))) * 10.5 * hillScale;
        const eastKnoll = Math.exp(-(Math.pow((x - 112.5) / 58, 2) + Math.pow(z / 68, 2))) * 10.5 * hillScale;
        h += northRidge + southRidge + westKnoll + eastKnoll;
      } else {
        const northRidge = Math.exp(-Math.pow((z + 82) / 56, 2)) * 16.5 * hillScale;
        const southRidge = Math.exp(-Math.pow((z - 86) / 60, 2)) * 14.5 * hillScale;
        const westKnoll = Math.exp(-(Math.pow((x + 110) / 58, 2) + Math.pow(z / 68, 2))) * 11 * hillScale;
        const eastKnoll =
          Math.exp(-(Math.pow((x - 115) / 58, 2) + Math.pow((z + 10) / 68, 2))) * 10 * hillScale;
        h += northRidge + southRidge + westKnoll + eastKnoll;
      }
    } else if (this.config.preset === 'forested_valley') {
      // Winding road down center (x near 0), forested ridges rising steeply on both flanks
      const roadX = rotated ? 0 : Math.sin(z * 0.014 + seed * 0.1) * 14;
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
      if (Math.abs(z - this.fortLineZ) < 12 && Math.abs(x) < this.enclosure!.halfSpan + 6) {
        const targetPlateau = 11.2 * Math.max(0.55, hillScale);
        const blend = 1 - Math.abs(z - this.fortLineZ) / 12;
        h = h * (1 - blend * 0.75) + targetPlateau * (blend * 0.75);
        surface = SurfaceType.DIRT;
      }
      const box = this.enclosure!;
      // Continuous foundations along the two side walls and across the rear.
      const side = Math.abs(Math.abs(x) - box.halfSpan);
      const rear = Math.abs(z - box.rearZ);
      if (z < this.fortLineZ + 8 && z > box.rearZ - 8 && Math.abs(x) < box.halfSpan + 8) {
        const blend = Math.max(0, 1 - Math.min(side, rear) / 8);
        const level = 11.2 + 4.3 * Math.min(1, Math.max(0, (this.fortLineZ - z) / 50));
        h += (level * Math.max(0.55, hillScale) - h) * blend;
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
      else if (Math.abs(fbm2D(nx * 0.024, nz * 0.024, seed + 503, 2)) > 0.48) surface = SurfaceType.DIRT;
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
    const half = this.enclosure?.halfSpan ?? Math.min(130, this.width * 0.24);
    const front = this.fortLineZ;
    const add = (
      face: FortificationSegment['face'],
      x0: number,
      z0: number,
      x1: number,
      z1: number,
      isGate: boolean,
      isTower: boolean,
    ) => {
      const centerX = (x0 + x1) / 2,
        centerZ = (z0 + z1) / 2;
      const maxHp = Math.round((isGate ? 1450 : isTower ? 3200 : 2300) * strength);
      this.fortifications.push({
        id: this.fortifications.length,
        face,
        x0,
        z0,
        x1,
        z1,
        centerX,
        centerZ,
        baseY: this.getHeight(centerX, centerZ),
        length: Math.hypot(x1 - x0, z1 - z0),
        thickness: isTower ? 7.2 : 4.8,
        height: isTower ? 10.5 : isGate ? 7.2 : 7.8,
        hp: maxHp,
        maxHp,
        isGate,
        isTower,
        breached: false,
      });
    };
    // Preserve the original front segment IDs, including gate 4. The full
    // perimeter fits the existing 32-bit breach mask used by grid routing.
    const at = (i: number) => -half + (2 * half * i) / 9;
    for (let i = 0; i < 9; i++)
      add('front', at(i), front, at(i + 1), front, i === 4, [0, 3, 5, 8].includes(i));
    if (!this.enclosure) return;
    const { rearZ } = this.enclosure;
    for (let i = 0; i < 9; i++) add('back', at(i), rearZ, at(i + 1), rearZ, false, i === 0 || i === 8);
    const z = (i: number) => rearZ + ((front - rearZ) * i) / 6;
    for (const x of [-half, half]) {
      for (let i = 0; i < 6; i++) add(x < 0 ? 'west' : 'east', x, z(i), x, z(i + 1), false, i === 3);
    }
  }

  private nearWall(x: number, z: number, r: number) {
    const box = this.enclosure;
    if (Math.abs(z - this.fortLineZ) <= r) return true;
    return !!box && (Math.abs(z - box.rearZ) <= r || Math.abs(Math.abs(x) - box.halfSpan) <= r);
  }

  private overlaps(seg: FortificationSegment, x: number, z: number, r: number) {
    if (seg.breached) return false;
    return seg.x0 === seg.x1
      ? z >= seg.z0 - r && z <= seg.z1 + r && Math.abs(x - seg.centerX) <= seg.thickness / 2 + r
      : x >= seg.x0 - r && x <= seg.x1 + r && Math.abs(z - seg.centerZ) <= seg.thickness / 2 + r;
  }

  private populateVegetationAndRocks(rng: TerrainRng): void {
    const rotated = this.config.layout === 'rotation-v1';
    const density = this.config.forestDensity;
    const maxTrees = Math.floor(((this.width * this.depth) / 420) * density);

    const splatTree = (tx: number, tz: number) => {
      // Splat cover onto fast 4m forest density lookup grid
      const fc = rotated
        ? pairedCell(tx, this.forestCols, this.forestGridCell)
        : Math.floor((tx + this.halfW) / this.forestGridCell);
      const fr = rotated
        ? pairedCell(tz, this.forestRows, this.forestGridCell)
        : Math.floor((tz + this.halfD) / this.forestGridCell);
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
      const gc = rotated
        ? pairedCell(tx, this.cols, this.cellSize)
        : Math.round((tx + this.halfW) / this.cellSize);
      const gr = rotated
        ? pairedCell(tz, this.rows, this.cellSize)
        : Math.round((tz + this.halfD) / this.cellSize);
      if (gc >= 0 && gc < this.cols && gr >= 0 && gr < this.rows) {
        const sIdx = gr * this.cols + gc;
        if (this.surfaces[sIdx] === SurfaceType.GRASS) {
          this.surfaces[sIdx] = SurfaceType.FOREST_FLOOR;
        }
      }
    };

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
      const gx = rotated ? Math.abs(x) : x;
      const gz = rotated ? Math.abs(z) : z;
      const groveNoise = fbm2D(gx * 0.014, gz * 0.014, this.config.seed + 811, 3);
      if (this.config.preset === 'forested_valley') {
        const roadX = rotated ? 0 : Math.sin(z * 0.014 + this.config.seed * 0.1) * 14;
        if (Math.abs(x - roadX) < 19) continue;
        if (groveNoise < -0.25) continue;
      } else {
        const radial = Math.hypot(x / (this.halfW * 0.72), z / (this.halfD * 0.72));
        if (radial < 0.65 && groveNoise < 0.26) continue;
        if (groveNoise < 0.02) continue;
      }

      // Keep clear of fortifications
      if (this.hasFortifications && (this.insideFort(x, z) || this.nearWall(x, z, 18))) continue;

      const y = this.getHeight(x, z);
      const height = rng.range(6.0, 12.5);
      const canopyRadius = rng.range(2.6, 4.6);
      const variant = rng.next() < 0.55 ? 0 : rng.next() < 0.75 ? 1 : 2;
      const trunkRadius = rng.range(0.32, 0.55);

      const pair = rotated && (x !== 0 || z !== 0);
      if (pair && this.trees.length + 2 > maxTrees) break;
      this.trees.push({ x, y, z, trunkRadius, height, canopyRadius, variant });
      splatTree(x, z);
      if (pair) {
        this.trees.push({
          x: -x,
          y: this.getHeight(-x, -z),
          z: -z,
          trunkRadius,
          height,
          canopyRadius,
          variant,
        });
        splatTree(-x, -z);
      }
    }

    // Battlefield boulders / rocky outcrops for visual richness
    const rockCount = Math.floor(45 + this.config.hillHeight * 85);
    for (let i = 0; i < rockCount; i++) {
      const x = rng.range(-this.halfW + 16, this.halfW - 16);
      const z = rng.range(-this.halfD + 16, this.halfD - 16);
      const surface = this.getSurfaceAt(x, z);
      if (
        surface === SurfaceType.DEEP_WATER ||
        surface === SurfaceType.BRIDGE ||
        surface === SurfaceType.ROAD
      ) {
        continue;
      }
      if (this.enclosure && (this.insideFort(x, z) || this.nearWall(x, z, 6))) continue;
      const slope = this.getSlopeMagnitude(x, z);
      if (slope < 0.08 && Math.hypot(x, z) < this.halfW * 0.55) continue;
      const scaleX = rng.range(1.2, 3.8);
      const scaleY = rng.range(0.7, 2.4);
      const scaleZ = rng.range(1.2, 3.6);
      const rotY = rng.range(0, Math.PI * 2);
      this.rocks.push({
        x,
        y: this.getHeight(x, z),
        z,
        scaleX,
        scaleY,
        scaleZ,
        rotY,
      });
      if (rotated && (Math.abs(x) > 1e-6 || Math.abs(z) > 1e-6)) {
        this.rocks.push({
          x: -x,
          y: this.getHeight(-x, -z),
          z: -z,
          scaleX,
          scaleY,
          scaleZ,
          rotY: (rotY + Math.PI) % (Math.PI * 2),
        });
      }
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
    if (this.config.layout === 'rotation-v1') {
      const c = pairedCell(x, this.cols, this.cellSize);
      const r = pairedCell(z, this.rows, this.cellSize);
      return this.surfaces[r * this.cols + c] as SurfaceType;
    }
    const c = Math.max(0, Math.min(this.cols - 1, Math.round((x + this.halfW) / this.cellSize)));
    const r = Math.max(0, Math.min(this.rows - 1, Math.round((z + this.halfD) / this.cellSize)));
    return this.surfaces[r * this.cols + c] as SurfaceType;
  }

  getForestCover(x: number, z: number): number {
    if (this.config.layout === 'rotation-v1') {
      const c = pairedCell(x, this.forestCols, this.forestGridCell);
      const r = pairedCell(z, this.forestRows, this.forestGridCell);
      return this.forestCover[r * this.forestCols + c];
    }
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
      this.navigation = undefined;
      return true;
    }
    return false;
  }

  findFortificationHit(x: number, y: number, z: number, radius = 0.6): FortificationSegment | null {
    if (!this.hasFortifications || !this.nearWall(x, z, 4 + radius)) return null;
    for (let i = 0; i < this.fortifications.length; i++) {
      const seg = this.fortifications[i];
      if (seg.breached) continue;
      if (this.overlaps(seg, x, z, radius) && y <= seg.baseY + seg.height + radius) {
        return seg;
      }
    }
    return null;
  }

  getIntactFortifications(): FortificationSegment[] {
    return this.fortifications.filter((f) => !f.breached);
  }

  /** The game map, collision solver and marker game share the same horizontal footprint. */
  barrierTime(x: number, z: number, toX: number, toZ: number, r = 0) {
    const dx = toX - x,
      dz = toZ - z;
    let first = Infinity;
    for (const b of this.blocks)
      first = Math.min(first, segmentBox(x, z, dx, dz, b.x, b.z, b.halfX + r, b.halfZ + r));
    for (const w of this.fortifications) {
      if (w.breached) continue;
      const vertical = w.x0 === w.x1;
      first = Math.min(
        first,
        segmentBox(
          x,
          z,
          dx,
          dz,
          w.centerX,
          w.centerZ,
          (vertical ? w.thickness : w.length) / 2 + r,
          (vertical ? w.length : w.thickness) / 2 + r,
        ),
      );
    }
    return first;
  }

  private navigation?: NavigationGrid;

  private buildNavigation() {
    const blocked = new Uint8Array(this.surfaces.length);
    for (let r = 0; r < this.rows; r++)
      for (let c = 0; c < this.cols; c++) {
        const i = r * this.cols + c;
        const x = c * this.cellSize - this.halfW,
          z = r * this.cellSize - this.halfD;
        if (
          this.surfaces[i] === SurfaceType.DEEP_WATER ||
          blockAt(this.blocks, x, z, 1) ||
          Math.abs(x) >= this.halfW - 8 ||
          Math.abs(z) >= this.halfD - 8 ||
          (this.nearWall(x, z, 5) && this.fortifications.some((f) => this.overlaps(f, x, z, 1)))
        )
          blocked[i] = 1;
      }
    return new NavigationGrid(this.cols, this.rows, blocked, 2);
  }

  private cellIndex(x: number, z: number) {
    // Rounding translated coordinates always gives a half-cell tie to
    // the positive side. Resolve it away from the middle on regular boards.
    if (this.streets) {
      x = Math.sign(x) * Math.round(Math.abs(x) / this.cellSize) * this.cellSize;
      z = Math.sign(z) * Math.round(Math.abs(z) / this.cellSize) * this.cellSize;
    }
    return (
      Math.max(0, Math.min(this.cols - 1, Math.round((x + this.halfW) / this.cellSize))) +
      this.cols * Math.max(0, Math.min(this.rows - 1, Math.round((z + this.halfD) / this.cellSize)))
    );
  }

  traceRoute(fromX: number, fromZ: number, toX: number, toZ: number, budget?: SearchBudget) {
    const grid = (this.navigation ??= this.buildNavigation());
    // The regular district is an open plain with identical walkable cells
    // across its centre. Break equal-cost path ties in the same local frame
    // for both approaches. Never reflect paths over asymmetric obstacles.
    if (
      this.streets &&
      this.blocks.length &&
      !this.hasRiver &&
      !this.hasFortifications &&
      (fromZ < 0 || (fromZ === 0 && toZ < 0))
    ) {
      const path = grid.trace(this.cellIndex(fromX, -fromZ), this.cellIndex(toX, -toZ), budget);
      for (let i = 0; i < path.length; i++) {
        const cell = path[i];
        path[i] = (cell % this.cols) + (this.rows - 1 - Math.floor(cell / this.cols)) * this.cols;
      }
      return path;
    }
    return grid.trace(this.cellIndex(fromX, fromZ), this.cellIndex(toX, toZ), budget);
  }

  routeClearance(cell: number) {
    const grid = (this.navigation ??= this.buildNavigation());
    return Math.max(0, (Math.sqrt(grid.distanceSquared[cell]) - 1) * this.cellSize);
  }

  computeRouteWaypoint(fromX: number, fromZ: number, targetX: number, targetZ: number) {
    if (!this.hasRiver && !this.hasFortifications && !this.blocks.length)
      return { x: targetX, z: targetZ, viaChokepoint: false, width: Infinity };
    const grid = (this.navigation ??= this.buildNavigation());
    const goal = this.cellIndex(targetX, targetZ);
    const route = grid.route(this.cellIndex(fromX, fromZ), goal);
    if (!route) return { x: fromX, z: fromZ, viaChokepoint: true, width: 0 };
    const width = Math.max(2, (route.clearance - 1) * 2 * this.cellSize);
    const direct = route.next === goal;
    return {
      x: direct ? targetX : (route.next % this.cols) * this.cellSize - this.halfW,
      z: direct ? targetZ : Math.floor(route.next / this.cols) * this.cellSize - this.halfD,
      viaChokepoint: width < 24,
      width,
    };
  }

  /**
   * Clamps agent coordinates inside playable borders and pushes them smoothly out of
   * deep water and intact fortification walls.
   */
  resolveObstacles(
    x: number,
    z: number,
    radius: number,
    prevZ: number,
    prevX = x,
    continuous = false,
  ): TerrainCollisionResult {
    return this.resolveObstaclesInto(x, z, radius, prevZ, prevX, continuous, {
      x: 0,
      z: 0,
      hitObstacle: false,
    });
  }

  /** Allocation-free variant of resolveObstacles for hot simulation loops. */
  resolveObstaclesInto(
    x: number,
    z: number,
    radius: number,
    prevZ: number,
    prevX: number,
    continuous: boolean,
    out: TerrainCollisionResult,
  ): TerrainCollisionResult {
    const margin = 8 + radius;
    let nx = Math.max(-this.halfW + margin, Math.min(this.halfW - margin, x));
    let nz = Math.max(-this.halfD + margin, Math.min(this.halfD - margin, z));
    let hitObstacle = nx !== x || nz !== z;

    if (this.blocks.length) {
      const block = blockAt(this.blocks, nx, nz, radius);
      if (block) {
        const edgeX = block.halfX + radius,
          edgeZ = block.halfZ + radius;
        const px = prevX - block.x,
          pz = prevZ - block.z;
        if (Math.abs(px) - edgeX > Math.abs(pz) - edgeZ) nx = block.x + (px >= 0 ? 1 : -1) * (edgeX + 0.001);
        else nz = block.z + (pz >= 0 ? 1 : -1) * (edgeZ + 0.001);
        hitObstacle = true;
      }
    }

    // Deep water barrier
    if (this.hasRiver) {
      const surface = this.getSurfaceAt(nx, nz);
      if (surface === SurfaceType.DEEP_WATER) {
        if (continuous) {
          // Slide along the local grid boundary. Never snap across an entire
          // shallow band on a curved bank just because a step touches water.
          if (this.getSurfaceAt(nx, prevZ) !== SurfaceType.DEEP_WATER) nz = prevZ;
          else if (this.getSurfaceAt(prevX, nz) !== SurfaceType.DEEP_WATER) nx = prevX;
          else {
            nx = prevX;
            nz = prevZ;
          }
        } else {
          const rz = this.getRiverCenterZ(nx);
          const side = prevZ >= rz ? 1 : -1;
          nz = rz + side * (this.riverHalfWidth + radius + 0.4);
        }
        hitObstacle = true;
      }
    }

    // Resolve on the entry side of the wall. At a corner, pushing along
    // one wall can move a point beyond the end of the perpendicular one.
    if (this.hasFortifications && this.nearWall(nx, nz, radius + 4)) {
      for (const seg of this.fortifications) {
        if (!this.overlaps(seg, nx, nz, radius + 0.2499)) continue;
        const halfT = seg.thickness * 0.5 + radius + 0.25;
        const vertical = seg.x0 === seg.x1;
        let endFace = false;
        const extent = seg.length * 0.5 + radius + 0.25;
        if (continuous) {
          // The edge of an open segment is a short end face. Select the
          // last slab entered in this step. Resolving only on the broad
          // face used to snap people across up to half a wall's thickness.
          const fromAlong = vertical ? prevZ - seg.centerZ : prevX - seg.centerX;
          const alongGap = Math.abs(fromAlong) - extent;
          if (alongGap >= -0.0001) {
            const fromAcross = vertical ? prevX - seg.centerX : prevZ - seg.centerZ;
            const acrossGap = Math.abs(fromAcross) - halfT;
            const dalong = Math.abs(vertical ? nz - prevZ : nx - prevX);
            const dacross = Math.abs(vertical ? nx - prevX : nz - prevZ);
            endFace = acrossGap < -0.0001 || alongGap * dacross >= acrossGap * dalong;
          }
        }
        const limit = endFace ? extent : halfT;
        if (vertical !== endFace) nx = seg.centerX + (prevX >= seg.centerX ? limit : -limit);
        else nz = seg.centerZ + (prevZ >= seg.centerZ ? limit : -limit);
        hitObstacle = true;
      }
    }

    out.x = nx;
    out.z = nz;
    out.hitObstacle = hitObstacle;
    return out;
  }

  cloneFortificationHp(): Float64Array {
    const out = new Float64Array(this.fortifications.length);
    for (let i = 0; i < this.fortifications.length; i++) {
      out[i] = this.fortifications[i].hp;
    }
    return out;
  }

  restoreFortificationHp(hpArr: Float64Array): void {
    this.navigation = undefined;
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

// Neon's paired field uses odd grids with a sample at the origin. Round
// ties away from the origin on both axes (JS rounds -0.5 towards zero).
function pairedCell(x: number, count: number, size: number) {
  const cell = (count - 1) / 2 + Math.sign(x) * Math.floor(Math.abs(x) / size + 0.5);
  return Math.max(0, Math.min(count - 1, cell));
}
