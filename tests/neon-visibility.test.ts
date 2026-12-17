import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../apps/web/src/battleSetup.js';
import { reverseTeamBlocks } from '../tools/neon-neural-transfer/control.js';
import { runOneTickControl } from '../tools/neon-neural-transfer/cell-control.js';
import { installQueryMode, TwoListCellIndex } from '../tools/neon-visibility/twoListGrid.js';
import { runPairCounterfactual, runPerformanceSmoke } from '../tools/neon-visibility/study.js';

describe('neon bounded roster-independent visibility (#102)', () => {
  it('reproduces the tick-352 sight fix in the one-tick counterfactual', () => {
    const res = runOneTickControl('neon_reed_crossing', 15_000_000);
    expect(res.runs[0].after).not.toBe(res.runs[1].after);
    expect(res.runs[2].after).toBe(res.runs[3].after);
    expect(res.runs[0].affectedCells).toBeGreaterThan(0);
  });

  it('proves capacity, count and within-team order invariants on sparse and dense mixed cells', () => {
    const game = loadGame('neon_reed_crossing')!;
    game.seed = 15_000_000;
    game.mission!.generals = ['fair', 'fair'];

    const wA = new BattleSimulation(structuredClone(game), false);
    const wB = new BattleSimulation(reverseTeamBlocks(game), false);
    while (wA.tick < 352 && wA.winnerArmyId < 0 && wB.winnerArmyId < 0) {
      wA.step();
      wB.step();
    }

    expect(wA.tick).toBe(352);
    const idxA = new TwoListCellIndex(wA.grid.cols * wA.grid.rows, wA.agentCount);
    const idxB = new TwoListCellIndex(wB.grid.cols * wB.grid.rows, wB.agentCount);
    idxA.rebuildFromWorld(wA);
    idxB.rebuildFromWorld(wB);

    // The engine indexes both active and routing members. Verify every cell.
    for (const [world, index] of [
      [wA, idxA],
      [wB, idxB],
    ] as const) {
      const totals = index.totals;
      expect(totals[0] + totals[1]).toBe(world.grid.cellCount.reduce((a, b) => a + b, 0));
      expect(Array.from(world.grid.cellCount).every((n, c) => index.count0[c] + index.count1[c] === n)).toBe(
        true,
      );
      expect(() =>
        new TwoListCellIndex(index.cellCount, world.agentCount - 1).rebuildFromWorld(world),
      ).toThrow(RangeError);
    }
    expect(idxA.totals).toEqual(idxB.totals);
    expect(idxA.extraBytes).toBeGreaterThan(0);

    // Find a sparse cell (1..3 agents, single army) and a dense mixed cell (>6 total, both armies)
    let sparseCell = -1;
    let denseMixedCell = -1;
    for (let c = 0; c < idxA.cellCount; c++) {
      const c0 = idxA.count0[c];
      const c1 = idxA.count1[c];
      if (sparseCell < 0 && c0 + c1 > 0 && c0 + c1 <= 3) sparseCell = c;
      if (denseMixedCell < 0 && c0 > 0 && c1 > 0 && c0 + c1 > 6) denseMixedCell = c;
    }
    expect(sparseCell).toBeGreaterThanOrEqual(0);
    expect(denseMixedCell).toBeGreaterThanOrEqual(0);

    const stableKey = (w: BattleSimulation, agentIdx: number) => {
      const f = w.formations.find(
        (x) => agentIdx >= x.startAgentIdx && agentIdx < x.startAgentIdx + x.initialCount,
      )!;
      return `${f.id}:${agentIdx - f.startAgentIdx}`;
    };

    let delivered = 0;
    for (const cell of [sparseCell, denseMixedCell]) {
      for (const mask of [1, 2] as const) {
        const visitedA: string[] = [];
        const visitedB: string[] = [];
        const resA = idxA.visitCell(cell, mask, 6, (i) => visitedA.push(stableKey(wA, i)));
        const resB = idxB.visitCell(cell, mask, 6, (i) => visitedB.push(stableKey(wB, i)));
        delivered += resA.delivered;
        expect(resA.scanned).toBe(resA.delivered);
        expect(resA.delivered).toBeLessThanOrEqual(6);
        expect(resB).toEqual(resA);
        expect(visitedA).toEqual(visitedB);
      }
    }
    expect(delivered).toBeGreaterThan(6);
    // Neither alternative can change a projectile, movement, occupant or
    // mixed-army query, even when a cell contains more than six members.
    const probe = (w: BattleSimulation) => {
      const seen: number[][] = [];
      for (const mask of [1, 2, 3])
        for (const cap of [3, 6, 12, 24, Infinity]) {
          if (mask !== 3 && cap === 6) continue;
          const ids: number[] = [];
          w.grid.forEachInRadius(0, 0, 500, mask, cap, (i) => ids.push(i));
          expect(ids.length).toBeGreaterThan(0);
          seen.push(ids);
        }
      return seen;
    };
    for (const [w, mode] of [
      [wA, 'two-list'],
      [wB, 'filter-sight'],
    ] as const) {
      const original = probe(w);
      const metrics = installQueryMode(w, mode);
      expect(probe(w)).toEqual(original);
      expect(metrics.sightQueries).toBe(0);
      w.grid.forEachInRadius(0, 0, 500, 1, 6, () => {});
      expect(metrics.sightQueries).toBe(1);
      expect(metrics.entriesDelivered).toBeGreaterThan(0);
    }
  });

  it('rejects reserved seeds and nonpositive smoke lengths', () => {
    expect(() => runOneTickControl('neon_reed_crossing', 20_000_000)).toThrow(/development seed/);
    expect(() => runPerformanceSmoke('v3_grand', 15_000_000, 0)).toThrow(/positive/);
  });

  it('passes literal duplicate control and removes wasted scans under two-list mode', () => {
    const dup = runPairCounterfactual('neon_reed_crossing', 15_000_000, 'two-list', {
      duplicateControl: true,
    });
    expect(dup.identical).toBe(true);
    expect(dup.normal.digest).toBe(dup.reordered.digest);
    expect(dup.normal.metrics.wastedScans).toBe(0);
  });

  it('measures dense and 10k smoke query work honestly', () => {
    const smoke10k = runPerformanceSmoke('v3_grand', 15_000_000, 3);
    expect(smoke10k.agents).toBe(10000);
    const twoList = smoke10k.results.find((r) => r.mode === 'two-list')!;
    expect(twoList.extraBytes).toBeGreaterThan(0);
    expect(twoList.wastedScans).toBe(0);
  });
});
