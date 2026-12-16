import { describe, it, expect } from 'vitest';
import { createMission, getDefaultScenario } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { resizeTerrain } from '../apps/web/src/livemap/terrainPixels.js';
import { groundView } from '../apps/web/src/livemap/cameraView.js';
import {
  LiveMapController,
  createLiveMapProjection,
  type LiveMapViewport,
} from '../apps/web/src/livemap/LiveMapController.js';

describe('Interactive Live Spectator Map (Issue #65)', () => {
  it('preserves the four terrain corners and the center across map sizes', () => {
    const pixels = (width: number, height: number) =>
      ({ width, height, data: new Uint8ClampedArray(width * height * 4) }) as ImageData;
    const source = pixels(3, 3);
    source.data.set(Array.from({ length: 36 }, (_, i) => 10 + i));
    for (const [w, h] of [
      [126, 126],
      [512, 357],
      [2, 3],
    ]) {
      const target = pixels(w, h);
      resizeTerrain(source, target);
      for (const [dst, src] of [
        [0, 0],
        [w - 1, 2],
        [w * (h - 1), 6],
        [w * h - 1, 8],
      ]) {
        expect(target.data.slice(4 * dst, 4 * dst + 4)).toEqual(source.data.slice(4 * src, 4 * src + 4));
      }
    }
    const tiny = pixels(1, 1);
    resizeTerrain(source, tiny);
    expect(tiny.data).toEqual(source.data.slice(16, 20));
  });

  it('clips the active perspective to the board even when no upper rays land', () => {
    // x in [-20,20], z in [4,44], viewed from above.
    const matrix = [0.05, 0, 0, 0, 0, 0, 0.02, 0, 0, 0.05, 0, 0, 0, -1.2, 0, 1];
    const bounded = groundView(matrix, 80, 36, 0)!;
    expect(bounded.centerZ).toBeCloseTo(20);
    expect(bounded.halfD).toBeCloseTo(16);
    expect(bounded.halfW).toBeCloseTo(20);
    expect(groundView(matrix, 80, 36, 90)).toBeNull();
    // A forward-facing projection has w=z. Its far two map corners remain visible.
    const forward = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, -1, 0, 0];
    const region = groundView(forward, 8, 24, 0)!;
    expect(region.outline).toContainEqual({ x: 8, z: 24 });
    expect(region.outline!.every((p) => p.z >= 1 - 1e-7)).toBe(true);
  });

  it('ignores taps in the letterbox and clears selections and camera state on a match change', () => {
    const sim = new BattleSimulation(createMission('ridge'), false);
    const jumps: number[] = [];
    const ctrl = new LiveMapController({ onJumpCamera: (x) => jumps.push(x) });
    ctrl.tapAtScreen(sim, { width: 1000, height: 100, dpr: 2 }, 10, 50);
    expect(jumps).toEqual([]);
    ctrl.syncSelection(0, 0);
    ctrl.toggleExpanded();
    ctrl.setViewFootprint({ centerX: 0, centerZ: 0, halfW: 30, halfD: 40 });
    ctrl.resetViewState();
    expect(ctrl.buildSnapshot(sim)).toMatchObject({
      expanded: false,
      selectedGroupIndex: null,
      followingGroupIndex: null,
      viewFootprint: null,
    });
  });

  it('identifies groups on tap, cycles overlapping stacks, jumps camera, recenters, and never mutates simulation state', () => {
    const sc = createMission('bellstone');
    sc.mission!.engine = 'command-v1';
    const sim = new BattleSimulation(sc, true);
    for (let i = 0; i < 20; i++) sim.step(0.05);

    const digestBefore = sim.getStateDigest();
    const ordersBefore = structuredClone(sim.mission!.spec.orders);

    const jumped: Array<[number, number]> = [];
    const selected: number[] = [];
    const followed: Array<number | null> = [];
    let recentered = 0;

    const ctrl = new LiveMapController({
      onSelectGroup: (i) => selected.push(i),
      onJumpCamera: (x, z) => jumped.push([x, z]),
      onFollowGroup: (i) => followed.push(i),
      onRecenter: () => recentered++,
    });

    ctrl.setViewFootprint({ centerX: 0, centerZ: 0, halfW: 60, halfD: 40 });
    const vp: LiveMapViewport = { width: 390, height: 240, dpr: 2, cameraYawRad: 0 };
    const proj = createLiveMapProjection(sim.terrain.width, sim.terrain.depth, vp);

    const g0 = sim.formations[0];
    const p0 = proj.worldToScreen(g0.centroidX, g0.centroidZ);
    const tap1 = ctrl.tapAtScreen(sim, vp, p0.sx, p0.sy);
    expect(tap1.hit).toBe(true);
    expect(tap1.group!.index).toBe(g0.index);
    expect(selected).toContain(g0.index);
    expect(jumped.length).toBe(1);

    // Follow, recenter, return to follow, expand/collapse
    expect(ctrl.returnToFollow()).toBe(true);
    expect(ctrl.following).toBe(g0.index);
    ctrl.recenter();
    expect(ctrl.following).toBeNull();
    expect(recentered).toBe(1);
    expect(ctrl.toggleExpanded()).toBe(true);
    ctrl.collapseToPlay();
    expect(ctrl.isExpanded).toBe(false);

    // Stack cycling when two groups share coordinates
    const { centroidX, centroidZ } = sim.formations[1];
    sim.formations[1].centroidX = g0.centroidX;
    sim.formations[1].centroidZ = g0.centroidZ;
    const c1 = ctrl.tapAtScreen(sim, vp, p0.sx, p0.sy);
    const c2 = ctrl.tapAtScreen(sim, vp, p0.sx, p0.sy);
    expect(c1.stackSize).toBeGreaterThanOrEqual(2);
    expect(c1.group!.index).not.toBe(c2.group!.index);

    // Simulation state and order tape are 100% untouched
    expect(sim.mission!.spec.orders).toEqual(ordersBefore);
    // Restore centroidX/Z only for digest check (we modified formation[1] only for stack test)
    Object.assign(sim.formations[1], { centroidX, centroidZ });
    expect(sim.getStateDigest()).toBe(digestBefore);
  });

  it('renders objective markers accurately across occupation, withdraw exits, untimed deathmatch, and legacy V2.1 without leaking hidden data', () => {
    // 1. Untimed deathmatch has NO hidden score circles
    const dm = createMission('bellstone');
    dm.mission!.kind = 'deathmatch';
    dm.mission!.engine = 'command-v1';
    dm.mission!.seconds = 1800;
    dm.mission!.sustain = 1;
    const dmSim = new BattleSimulation(dm, false);
    const ctrl = new LiveMapController();
    const dmSnap = ctrl.buildSnapshot(dmSim, 'all');
    expect(dmSnap.mode).toBe('v3-deathmatch');
    expect(dmSnap.objectives).toEqual([]);
    expect(dmSnap.groups.some((g) => g.shapeToken === 'circle')).toBe(true);
    expect(dmSnap.groups.some((g) => g.shapeToken === 'diamond')).toBe(true);
    expect(dmSnap.legend.length).toBeGreaterThanOrEqual(2);

    // Restricted single-side view never leaks opposing-side goalX/goalZ or unseen enemies
    const restrictedSnap = ctrl.buildSnapshot(dmSim, 0);
    const hidden = dmSim.formations.find((f) => f.armyId === 1)!;
    ctrl.syncSelection(hidden.index, hidden.index);
    const restricted = ctrl.buildSnapshot(dmSim, 0);
    expect(restricted.groups.every((g) => g.armyId === 0)).toBe(true);
    expect(restricted.selectedGroupIndex).toBeNull();
    expect(restricted.followingGroupIndex).toBeNull();
    for (const g of restrictedSnap.groups) {
      if (g.armyId === 1) {
        expect(g.goalX).toBeUndefined();
        expect(g.goalZ).toBeUndefined();
      }
    }

    // 2. Withdraw mission exposes real exitBounds markers
    const wd = createMission('ridge');
    wd.mission!.kind = 'withdraw';
    const wdSim = new BattleSimulation(wd, false);
    const wdSnap = ctrl.buildSnapshot(wdSim, 'all');
    expect(wdSnap.objectives.some((o) => o.kind === 'exit')).toBe(true);

    // 3. Legacy V2.1 scenario works cleanly
    const legacySim = new BattleSimulation(getDefaultScenario(), false);
    const legacySnap = ctrl.buildSnapshot(legacySim, 'all');
    expect(legacySnap.mode).toBe('legacy-v2');
    expect(legacySnap.groups.length).toBeGreaterThan(0);
  });

  it('survives resize, DPR, letterboxing, north-up, and rotated cameras in shared projection', () => {
    const viewports: LiveMapViewport[] = [
      { width: 184, height: 184, dpr: 1, cameraYawRad: 0 },
      { width: 390, height: 220, dpr: 3, cameraYawRad: Math.PI / 4 },
      { width: 1280, height: 720, dpr: 2, cameraYawRad: -Math.PI * 0.75 },
    ];
    for (const vp of viewports) {
      const proj = createLiveMapProjection(420, 300, vp);
      const s = proj.worldToScreen(73.5, -48.25);
      const w = proj.screenToWorld(s.sx, s.sy);
      expect(w.wx).toBeCloseTo(73.5, 4);
      expect(w.wz).toBeCloseTo(-48.25, 4);
    }
  });
});
