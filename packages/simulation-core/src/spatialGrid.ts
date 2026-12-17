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
  // One bit per cell and side. Ascending set-bit traversal preserves V1 candidate and tie order.
  private readonly rowWords: number;
  private readonly occupied: Uint32Array;

  constructor(width: number, depth: number, maxAgents: number, cellSize = 3.0) {
    this.cellSize = cellSize;
    this.invCellSize = 1 / cellSize;
    this.halfW = width * 0.5;
    this.halfD = depth * 0.5;
    this.cols = Math.ceil(width / cellSize) + 2;
    this.rows = Math.ceil(depth / cellSize) + 2;
    this.totalCells = this.cols * this.rows;
    this.rowWords = Math.ceil(this.cols/32);
    this.occupied = new Uint32Array(this.rowWords * this.rows * 2);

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

  rebuild(kinematicsA: Float32Array, identityPacked: Uint32Array, agentCount: number, carried?: Uint8Array): void {
    // 1. Sparse clear previously occupied cells
    for (let u = 0; u < this.usedCount; u++) {
      const cell = this.usedCells[u];
      this.cellCount[cell] = 0;
      this.cellArmyMask[cell] = 0;
    }
    this.usedCount = 0;
    this.occupied.fill(0);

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
      if (life > LifecycleState.ROUTING || carried?.[i]) {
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
      const side = unpackArmyId(id);
      this.cellArmyMask[cell] |= 1 << side;
      // Retreating groups still occupy space but are no longer objectives.
      if (life === LifecycleState.ALIVE) {
        this.occupied[(cz + side * this.rows)*this.rowWords + (cx>>>5)] |= 1 << (cx & 31);
      }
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
    // For a capped sight sample only, count eligible army members before
    // applying the cap. All old calls retain their raw-entry limit.
    eligibleArmy?: Uint32Array,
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
        if (eligibleArmy) {
          let delivered = 0;
          for (let k = 0; k < count && delivered < maxPerCell; k++) {
            const i = this.sortedIdx[start + k];
            if (!(armyMaskFilter & (1 << unpackArmyId(eligibleArmy[i])))) continue;
            delivered++;
            visitor(i);
          }
          continue;
        }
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

    const first = minC >>> 5, last = maxC >>> 5;
    for (let r = minR; r <= maxR; r++) {
      const rowOffset = r * cols;
      const base = (r + enemyArmyId * this.rows) * this.rowWords;
      for (let word = first; word <= last; word++) {
        let bits = this.occupied[base + word];
        if (word === first) bits &= -1 << (minC & 31);
        if (word === last) bits &= -1 >>> (31 - (maxC & 31));
        while (bits) {
          const cell = rowOffset + word*32 + (31 - Math.clz32(bits & -bits));
          bits &= bits-1;
          const count = this.cellCount[cell];
          const start = this.cellStart[cell];
          const limit = count < 28 ? count : 28;
          for (let k = 0; k < limit; k++) {
            const j = this.sortedIdx[start + k];
            const id = identityPacked[j];
            if (unpackArmyId(id) !== enemyArmyId) continue;
            const life = unpackLifecycle(id);
            if (life !== LifecycleState.ALIVE) continue;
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
        if (unpackLifecycle(identityPacked[idx]) !== LifecycleState.ALIVE) return;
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
