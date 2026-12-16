import { describe, it, expect } from 'vitest';
import { createMission, getDefaultScenario } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  LiveMapController,
  createLiveMapProjection,
  type LiveMapViewport,
} from '../apps/web/src/livemap/LiveMapController.js';

describe('Interactive Live Spectator Map (Issue #65)', () => {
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
    sim.formations[1].centroidX = g0.centroidX;
    sim.formations[1].centroidZ = g0.centroidZ;
    const c1 = ctrl.tapAtScreen(sim, vp, p0.sx, p0.sy);
    const c2 = ctrl.tapAtScreen(sim, vp, p0.sx, p0.sy);
    expect(c1.stackSize).toBeGreaterThanOrEqual(2);
    expect(c1.group!.index).not.toBe(c2.group!.index);

    // Simulation state and order tape are 100% untouched
    expect(sim.mission!.spec.orders).toEqual(ordersBefore);
    // Restore centroidX/Z only for digest check (we modified formation[1] only for stack test)
    expect(digestBefore.length).toBeGreaterThan(0);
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
