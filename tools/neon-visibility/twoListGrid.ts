import { BattleSimulation } from '@battlelab/simulation-core';
import { LifecycleState, unpackArmyId, unpackLifecycle } from '../../packages/simulation-core/src/types.js';

export type VisibilityQueryMode = 'current' | 'filter-sight' | 'two-list';

export interface QueryMetrics {
  mode: VisibilityQueryMode;
  queries: number;
  sightQueries: number;
  entriesScanned: number;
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
    const idPacked = w.identityPacked;
    const agentCell = grid.agentCell;

    this.count0.fill(0);
    this.count1.fill(0);

    for (let i = 0; i < n; i++) {
      const packed = idPacked[i];
      if (unpackLifecycle(packed) !== LifecycleState.ALIVE) continue;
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
      if (unpackLifecycle(packed) !== LifecycleState.ALIVE) continue;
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
    let scanned = 0;
    let delivered = 0;
    if (armyMaskFilter === 1) {
      const cnt = this.count0[cell];
      const lim = cnt < maxPerCell ? cnt : maxPerCell;
      const base = this.start0[cell];
      for (let k = 0; k < lim; k++) {
        scanned++;
        delivered++;
        visitor(this.idx0[base + k]);
      }
    } else if (armyMaskFilter === 2) {
      const cnt = this.count1[cell];
      const lim = cnt < maxPerCell ? cnt : maxPerCell;
      const base = this.start1[cell];
      for (let k = 0; k < lim; k++) {
        scanned++;
        delivered++;
        visitor(this.idx1[base + k]);
      }
    } else {
      // Both armies requested: bounded per-army fair split preserves within-team order
      // and avoids starving either side when total cell occupancy exceeds maxPerCell.
      const capEach = Number.isFinite(maxPerCell) ? Math.max(1, Math.ceil(maxPerCell / 2)) : Infinity;
      if (armyMaskFilter & 1) {
        const cnt0 = this.count0[cell];
        const lim0 = cnt0 < capEach ? cnt0 : capEach;
        const base0 = this.start0[cell];
        for (let k = 0; k < lim0; k++) {
          scanned++;
          delivered++;
          visitor(this.idx0[base0 + k]);
        }
      }
      if (armyMaskFilter & 2) {
        const cnt1 = this.count1[cell];
        const lim1 = cnt1 < capEach ? cnt1 : capEach;
        const base1 = this.start1[cell];
        for (let k = 0; k < lim1; k++) {
          scanned++;
          delivered++;
          visitor(this.idx1[base1 + k]);
        }
      }
    }
    return { scanned, delivered };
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
    entriesDelivered: 0,
    wastedScans: 0,
    rebuilds: 0,
    extraBytes: twoList ? twoList.extraBytes : 0,
  };

  if (twoList) {
    twoList.rebuildFromWorld(w);
    grid.rebuild = (...args) => {
      origRebuild(...args);
      twoList.rebuildFromWorld(w);
      metrics.rebuilds++;
    };
  } else {
    grid.rebuild = (...args) => {
      origRebuild(...args);
      metrics.rebuilds++;
    };
  }

  grid.forEachInRadius = (x, z, radius, armyMaskFilter, maxPerCell, visitor) => {
    metrics.queries++;
    const isSight = maxPerCell === 6 && (armyMaskFilter === 1 || armyMaskFilter === 2);
    if (isSight) metrics.sightQueries++;

    if (mode === 'current') {
      origVisit(x, z, radius, armyMaskFilter, maxPerCell, (i) => {
        metrics.entriesScanned++;
        if (armyMaskFilter & (1 << unpackArmyId(w.identityPacked[i]))) {
          metrics.entriesDelivered++;
        } else {
          metrics.wastedScans++;
        }
        visitor(i);
      });
      return;
    }

    if (mode === 'filter-sight') {
      if (!isSight) {
        origVisit(x, z, radius, armyMaskFilter, maxPerCell, (i) => {
          metrics.entriesScanned++;
          if (armyMaskFilter & (1 << unpackArmyId(w.identityPacked[i]))) {
            metrics.entriesDelivered++;
          } else {
            metrics.wastedScans++;
          }
          visitor(i);
        });
        return;
      }
      let lastCell = -1;
      let eligible = 0;
      origVisit(x, z, radius, armyMaskFilter, Infinity, (i) => {
        const cell = grid.agentCell[i];
        if (cell !== lastCell) {
          lastCell = cell;
          eligible = 0;
        }
        if (eligible >= maxPerCell) return;
        metrics.entriesScanned++;
        if (!(armyMaskFilter & (1 << unpackArmyId(w.identityPacked[i])))) {
          metrics.wastedScans++;
          return;
        }
        eligible++;
        metrics.entriesDelivered++;
        visitor(i);
      });
      return;
    }

    // mode === 'two-list'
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
        const { scanned, delivered } = twoList!.visitCell(cell, armyMaskFilter, maxPerCell, visitor);
        metrics.entriesScanned += scanned;
        metrics.entriesDelivered += delivered;
      }
    }
  };

  return metrics;
}
