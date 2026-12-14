import { LifecycleState, unpackArmyId, unpackLifecycle } from './types.js';

/**
 * Sparse dirty-cell counting-sort uniform spatial grid.
 * Matches the O(N) counting-sort indirection contract used in V3 WebGPU compute
 * (stable agent indices, zero per-tick struct permutation, sparse cell clearing).
 */
export class SpatialGrid {
  readonly cellSize: number;
  readonly invCellSize: number;
  readonly halfW: number;
  readonly halfD: number;
  readonly cols: number;
  readonly rows: number;
  readonly totalCells: number;

  readonly cellCount: Uint32Array;
  readonly cellStart: Uint32Array;
  readonly cellArmyMask: Uint8Array;
  readonly agentCell: Int32Array;
  readonly sortedIdx: Uint32Array;
  readonly usedCells: Uint32Array;
  private usedCount = 0;

  constructor(width: number, depth: number, maxAgents: number, cellSize = 3.0) {
    this.cellSize = cellSize;
    this.invCellSize = 1 / cellSize;
    this.halfW = width * 0.5;
    this.halfD = depth * 0.5;
    this.cols = Math.ceil(width / cellSize) + 2;
    this.rows = Math.ceil(depth / cellSize) + 2;
    this.totalCells = this.cols * this.rows;

    this.cellCount = new Uint32Array(this.totalCells);
    this.cellStart = new Uint32Array(this.totalCells);
    this.cellArmyMask = new Uint8Array(this.totalCells);
    this.agentCell = new Int32Array(maxAgents);
    this.sortedIdx = new Uint32Array(maxAgents);
    this.usedCells = new Uint32Array(Math.min(this.totalCells, maxAgents + 1));
  }

  cellCoords(x: number, z: number): { cx: number; cz: number } {
    const cx = Math.max(0, Math.min(this.cols - 1, Math.floor((x + this.halfW) * this.invCellSize) + 1));
    const cz = Math.max(0, Math.min(this.rows - 1, Math.floor((z + this.halfD) * this.invCellSize) + 1));
    return { cx, cz };
  }

  rebuild(kinematicsA: Float32Array, identityPacked: Uint32Array, agentCount: number): void {
    // 1. Sparse clear previously occupied cells
    for (let u = 0; u < this.usedCount; u++) {
      const cell = this.usedCells[u];
      this.cellCount[cell] = 0;
      this.cellArmyMask[cell] = 0;
    }
    this.usedCount = 0;

    // 2. Count living agents per cell
    const inv = this.invCellSize;
    const hw = this.halfW;
    const hd = this.halfD;
    const cols = this.cols;
    const maxC = cols - 1;
    const maxR = this.rows - 1;

    for (let i = 0; i < agentCount; i++) {
      const id = identityPacked[i];
      const life = unpackLifecycle(id);
      if (life === LifecycleState.DYING || life === LifecycleState.DEAD) {
        this.agentCell[i] = -1;
        continue;
      }
      const x = kinematicsA[i * 4];
      const z = kinematicsA[i * 4 + 1];
      let cx = Math.floor((x + hw) * inv) + 1;
      let cz = Math.floor((z + hd) * inv) + 1;
      if (cx < 0) cx = 0;
      else if (cx > maxC) cx = maxC;
      if (cz < 0) cz = 0;
      else if (cz > maxR) cz = maxR;

      const cell = cz * cols + cx;
      this.agentCell[i] = cell;
      if (this.cellCount[cell] === 0) {
        this.usedCells[this.usedCount++] = cell;
      }
      this.cellCount[cell]++;
      this.cellArmyMask[cell] |= 1 << unpackArmyId(id);
    }

    // 3. Prefix sum only over occupied cells (compact scatter layout)
    let cursor = 0;
    for (let u = 0; u < this.usedCount; u++) {
      const cell = this.usedCells[u];
      const count = this.cellCount[cell];
      this.cellStart[cell] = cursor;
      cursor += count;
      this.cellCount[cell] = 0; // Reuse as write cursor during scatter
    }

    // 4. Scatter stable agent indices into sortedIdx
    for (let i = 0; i < agentCount; i++) {
      const cell = this.agentCell[i];
      if (cell < 0) continue;
      const offset = this.cellStart[cell] + this.cellCount[cell]++;
      this.sortedIdx[offset] = i;
    }
  }

  /**
   * Visits neighbors within world radius around (x, z), capped per cell to bound dense clumps.
   */
  forEachInRadius(
    x: number,
    z: number,
    radius: number,
    armyMaskFilter: number,
    maxPerCell: number,
    visitor: (agentIdx: number) => void,
  ): void {
    const rCells = Math.ceil(radius * this.invCellSize);
    const cx = Math.floor((x + this.halfW) * this.invCellSize) + 1;
    const cz = Math.floor((z + this.halfD) * this.invCellSize) + 1;
    const minC = Math.max(0, cx - rCells);
    const maxC = Math.min(this.cols - 1, cx + rCells);
    const minR = Math.max(0, cz - rCells);
    const maxR = Math.min(this.rows - 1, cz + rCells);

    const cols = this.cols;
    for (let r = minR; r <= maxR; r++) {
      const rowOffset = r * cols;
      for (let c = minC; c <= maxC; c++) {
        const cell = rowOffset + c;
        const count = this.cellCount[cell];
        if (count === 0) continue;
        if ((this.cellArmyMask[cell] & armyMaskFilter) === 0) continue;
        const start = this.cellStart[cell];
        const limit = count < maxPerCell ? count : maxPerCell;
        for (let k = 0; k < limit; k++) {
          visitor(this.sortedIdx[start + k]);
        }
      }
    }
  }

  /**
   * Finds the nearest living enemy agent within maxRange using cell-mask pruning.
   */
  findNearestEnemy(
    x: number,
    z: number,
    maxRange: number,
    enemyArmyId: number,
    kinematicsA: Float32Array,
    identityPacked: Uint32Array,
  ): number {
    const enemyMask = 1 << enemyArmyId;
    const rCells = Math.ceil(maxRange * this.invCellSize);
    const cx = Math.floor((x + this.halfW) * this.invCellSize) + 1;
    const cz = Math.floor((z + this.halfD) * this.invCellSize) + 1;
    const minC = Math.max(0, cx - rCells);
    const maxC = Math.min(this.cols - 1, cx + rCells);
    const minR = Math.max(0, cz - rCells);
    const maxR = Math.min(this.rows - 1, cz + rCells);

    let bestIdx = -1;
    let bestD2 = maxRange * maxRange;
    const cols = this.cols;

    for (let r = minR; r <= maxR; r++) {
      const rowOffset = r * cols;
      for (let c = minC; c <= maxC; c++) {
        const cell = rowOffset + c;
        const count = this.cellCount[cell];
        if (count === 0 || (this.cellArmyMask[cell] & enemyMask) === 0) continue;
        const start = this.cellStart[cell];
        const limit = count < 28 ? count : 28;
        for (let k = 0; k < limit; k++) {
          const j = this.sortedIdx[start + k];
          const id = identityPacked[j];
          if (unpackArmyId(id) !== enemyArmyId) continue;
          const life = unpackLifecycle(id);
          if (life === LifecycleState.DYING || life === LifecycleState.DEAD) continue;
          const dx = kinematicsA[j * 4] - x;
          const dz = kinematicsA[j * 4 + 1] - z;
          const d2 = dx * dx + dz * dz;
          if (d2 < bestD2) {
            bestD2 = d2;
            bestIdx = j;
          }
        }
      }
    }

    return bestIdx;
  }

  /**
   * Samples 8 directional sectors around (cx, cz) at probeRadius to quantify flank/encirclement pressure.
   * Inspired by FLANKS's 8-probe flank ring.
   */
  computeFlankFactor(
    cx: number,
    cz: number,
    probeRadius: number,
    ownArmyId: number,
    enemyArmyId: number,
    identityPacked: Uint32Array,
  ): number {
    const enemyMask = 1 << enemyArmyId;
    const ownMask = 1 << ownArmyId;
    let hostileBits = 0;
    const sampleRadius = Math.max(6, probeRadius * 0.45);

    for (let s = 0; s < 8; s++) {
      const angle = (s * Math.PI) / 4;
      const px = cx + Math.sin(angle) * probeRadius;
      const pz = cz + Math.cos(angle) * probeRadius;
      let enemies = 0;
      let friends = 0;

      this.forEachInRadius(px, pz, sampleRadius, enemyMask | ownMask, 20, (idx) => {
        const a = unpackArmyId(identityPacked[idx]);
        if (a === enemyArmyId) enemies++;
        else if (a === ownArmyId) friends++;
      });

      if (enemies >= 3 && enemies > friends * 1.15) {
        hostileBits |= 1 << s;
      }
    }

    if (hostileBits === 0) return 0;

    // Longest contiguous safe arc across the 8 circular sectors
    let longestSafe = 0;
    let run = 0;
    for (let i = 0; i < 16; i++) {
      const bit = (hostileBits >>> (i & 7)) & 1;
      if (bit === 0) {
        run++;
        if (run > longestSafe) longestSafe = run;
      } else {
        run = 0;
      }
    }
    if (longestSafe > 8) longestSafe = 8;
    const safeArcDeg = longestSafe * 45;
    // Pure single-front contact leaves >= 225 deg safe (factor = 0); full encirclement gives 1.0
    return Math.max(0, Math.min(1, (225 - safeArcDeg) / 225));
  }
}
