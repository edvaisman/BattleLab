import { BattleSimulation } from '@battlelab/simulation-core';
import { unpackArmyId } from '../../packages/simulation-core/src/types.js';

export type VisibilityQueryMode = 'current' | 'filter-sight' | 'two-list';

export interface QueryMetrics {
  mode: VisibilityQueryMode;
  queries: number;
  sightQueries: number;
  /** Entry counts below cover only the six-member sight queries. */
  entriesScanned: number;
  maxCellScans: number;
  entriesDelivered: number;
  wastedScans: number;
  rebuilds: number;
  extraBytes: number;
}

/** Bounded two-list per-cell index separating army 0 and army 1 entries.
 * Single-army queries scan only that army's slice up to min(count, cap),
 * eliminating cross-army truncation and wasted scans while preserving
 * exact within-team insertion order. */
export class TwoListCellIndex {
  readonly cellCount: number;
  readonly maxAgents: number;
  readonly start0: Int32Array;
  readonly count0: Int32Array;
  readonly idx0: Int32Array;
  readonly start1: Int32Array;
  readonly count1: Int32Array;
  readonly idx1: Int32Array;
  readonly extraBytes: number;
  private total0 = 0;
  private total1 = 0;

  constructor(cellCount: number, maxAgents: number) {
    this.cellCount = cellCount;
    this.maxAgents = maxAgents;
    this.start0 = new Int32Array(cellCount);
    this.count0 = new Int32Array(cellCount);
    this.idx0 = new Int32Array(maxAgents);
    this.start1 = new Int32Array(cellCount);
    this.count1 = new Int32Array(cellCount);
    this.idx1 = new Int32Array(maxAgents);
    this.extraBytes =
      this.start0.byteLength +
      this.count0.byteLength +
      this.idx0.byteLength +
      this.start1.byteLength +
      this.count1.byteLength +
      this.idx1.byteLength;
  }

  rebuildFromWorld(w: BattleSimulation): void {
    const grid = w.grid;
    const n = w.agentCount;
    if (n > this.maxAgents || grid.cols * grid.rows !== this.cellCount)
      throw new RangeError('World does not fit the two-list index');
    const idPacked = w.identityPacked;
    // Preserve the original grid membership, including routed members.
    // Sight applies its own life-state and line-of-sight checks after the cap.
    const agentCell = grid.agentCell;

    this.count0.fill(0);
    this.count1.fill(0);

    for (let i = 0; i < n; i++) {
      const packed = idPacked[i];
      const cell = agentCell[i];
      if (cell < 0 || cell >= this.cellCount) continue;
      if (unpackArmyId(packed) === 0) this.count0[cell]++;
      else this.count1[cell]++;
    }

    let off0 = 0;
    let off1 = 0;
    for (let c = 0; c < this.cellCount; c++) {
      this.start0[c] = off0;
      off0 += this.count0[c];
      this.count0[c] = 0;
      this.start1[c] = off1;
      off1 += this.count1[c];
      this.count1[c] = 0;
    }
    this.total0 = off0;
    this.total1 = off1;

    for (let i = 0; i < n; i++) {
      const packed = idPacked[i];
      const cell = agentCell[i];
      if (cell < 0 || cell >= this.cellCount) continue;
      if (unpackArmyId(packed) === 0) {
        this.idx0[this.start0[cell] + this.count0[cell]++] = i;
      } else {
        this.idx1[this.start1[cell] + this.count1[cell]++] = i;
      }
    }
  }

  get totals(): [number, number] {
    return [this.total0, this.total1];
  }

  visitCell(
    cell: number,
    armyMaskFilter: number,
    maxPerCell: number,
    visitor: (agentIdx: number) => void,
  ): { scanned: number; delivered: number } {
    if (armyMaskFilter !== 1 && armyMaskFilter !== 2)
      throw new RangeError('This index handles only single-army sight');
    const red = armyMaskFilter === 1;
    const count = red ? this.count0[cell] : this.count1[cell];
    const start = red ? this.start0[cell] : this.start1[cell];
    const members = red ? this.idx0 : this.idx1;
    const scanned = Math.min(count, maxPerCell);
    for (let i = 0; i < scanned; i++) visitor(members[start + i]);
    return { scanned, delivered: scanned };
  }
}

/** Install a disposable offline query counterfactual on a BattleSimulation instance.
 * Never mutates prototypes or production code. */
export function installQueryMode(w: BattleSimulation, mode: VisibilityQueryMode): QueryMetrics {
  const grid = w.grid;
  const origRebuild = grid.rebuild.bind(grid);
  const origVisit = grid.forEachInRadius.bind(grid);
  const totalCells = grid.cols * grid.rows;

  const twoList = mode === 'two-list' ? new TwoListCellIndex(totalCells, w.agentCount) : null;
  const metrics: QueryMetrics = {
    mode,
    queries: 0,
    sightQueries: 0,
    entriesScanned: 0,
    maxCellScans: 0,
    entriesDelivered: 0,
    wastedScans: 0,
    rebuilds: 0,
    extraBytes: twoList ? twoList.extraBytes : 0,
  };

  twoList?.rebuildFromWorld(w);
  grid.rebuild = (...args) => {
    origRebuild(...args);
    twoList?.rebuildFromWorld(w);
    metrics.rebuilds++;
  };

  grid.forEachInRadius = (x, z, radius, armyMaskFilter, maxPerCell, visitor) => {
    metrics.queries++;
    // sight.ts is the only six-entry single-army query in this revision.
    // Dispatch every other query, including projectiles, unchanged.
    if (maxPerCell !== 6 || (armyMaskFilter !== 1 && armyMaskFilter !== 2))
      return origVisit(x, z, radius, armyMaskFilter, maxPerCell, visitor);
    metrics.sightQueries++;
    const matches = (i: number) => !!(armyMaskFilter & (1 << unpackArmyId(w.identityPacked[i])));
    if (mode === 'current') {
      let last = -1,
        seen = 0;
      return origVisit(x, z, radius, armyMaskFilter, maxPerCell, (i) => {
        const cell = grid.agentCell[i];
        if (cell !== last) {
          last = cell;
          seen = 0;
        }
        metrics.entriesScanned++;
        metrics.maxCellScans = Math.max(metrics.maxCellScans, ++seen);
        if (matches(i)) metrics.entriesDelivered++;
        else metrics.wastedScans++;
        visitor(i);
      });
    }

    // Use the original row/column order and cell masks. Count every entry
    // touched, stopping only after six eligible entries or the end of a cell.
    const inv = 1 / grid.cellSize;
    const rCells = Math.ceil(radius * inv);
    const cx = Math.floor((x + grid.halfW) * inv) + 1;
    const cz = Math.floor((z + grid.halfD) * inv) + 1;
    const minC = Math.max(0, cx - rCells);
    const maxC = Math.min(grid.cols - 1, cx + rCells);
    const minR = Math.max(0, cz - rCells);
    const maxR = Math.min(grid.rows - 1, cz + rCells);

    for (let r = minR; r <= maxR; r++) {
      const rowOffset = r * grid.cols;
      for (let c = minC; c <= maxC; c++) {
        const cell = rowOffset + c;
        if (grid.cellCount[cell] === 0) continue;
        if ((grid.cellArmyMask[cell] & armyMaskFilter) === 0) continue;
        if (twoList) {
          const { scanned, delivered } = twoList.visitCell(cell, armyMaskFilter, maxPerCell, visitor);
          metrics.entriesScanned += scanned;
          metrics.entriesDelivered += delivered;
          metrics.maxCellScans = Math.max(metrics.maxCellScans, scanned);
          continue;
        }
        const start = grid.cellStart[cell];
        let scanned = 0,
          eligible = 0;
        while (scanned < grid.cellCount[cell] && eligible < maxPerCell) {
          const i = grid.sortedIdx[start + scanned++];
          if (!matches(i)) continue;
          eligible++;
          visitor(i);
        }
        metrics.entriesScanned += scanned;
        metrics.entriesDelivered += eligible;
        metrics.wastedScans += scanned - eligible;
        metrics.maxCellScans = Math.max(metrics.maxCellScans, scanned);
      }
    }
  };

  return metrics;
}
