import { describe, it, expect } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { createMission } from '@battlelab/scenario-schema';
import { allSpace, matchedSpace } from '../tools/v3-panel/paired-space.js';
import { spaceSample } from '../tools/v3-panel/space.js';

describe('space observer', () => {
  const row = (id: number, t: number, n: number, ally: number) => ({
    id,
    t,
    n,
    ally,
    order: 'join' as const,
    far: ally,
    same: 0,
    other: 0,
    shared: 0,
    inside: 0,
    mixed: 0,
    stuck: false,
    error: n * 3,
  });
  it('gives both runs the same mass and keeps unmatched samples and interrupted pauses separate', () => {
    const report = matchedSpace(
      [row(1, 1, 100, 10), row(2, 1, 20, 0), { ...row(2, 121, 10, 5), order: 'reform' }],
      [row(1, 1, 10, 2), row(2, 121, 10, 1), row(1, 2, 40, 40)],
    );
    expect(report.matched.map((a) => a.members)).toEqual([20, 20]);
    expect(report.matched.map((a) => a.ally)).toEqual([0.3, 0.15]);
    expect(report.all.map((a) => a.members)).toEqual([130, 60]);
    expect(allSpace([row(1, 1, 10, 2), row(2, 121, 10, 1), row(1, 2, 40, 40)])).toEqual(report.all[1]);
    expect(allSpace([]).error).toBeNull();
    expect(report.reform.map((a) => a.ally)).toEqual([0.5, null]);
    expect(report.approach[0].ally).toBe(0.1);
    expect(report.later[0].ally).toBe(0.5);
    expect(() => matchedSpace([row(1, 1, 3, 0), row(1, 1, 1, 0)], [])).toThrow(/Duplicate/);
    expect(() => matchedSpace([row(1, 1, 1, 2)], [])).toThrow();
  });
  it('counts one nearest occupant, shared destinations and mixed bodies independently, without changing state', () => {
    const w = new BattleSimulation(createMission('grand'), false);
    const a = w.formations[0],
      b = w.formations.find((g) => g.armyId === a.armyId && g !== a)!,
      c = w.formations.find((g) => g.armyId !== a.armyId)!;
    const test = (g: typeof a, x: number, targetX: number) => ({
      x,
      z: -2.01,
      targetX,
      targetZ: -2.01,
      member: g.startAgentIdx,
      slot: 0,
      distance: Math.abs(x - targetX),
      seated: false,
    });
    // Across a grid boundary. Ignore a seated person even if closer.
    const subject = test(a, -5.99, -2),
      friend = test(b, -1.25, -1.25),
      rival = test(c, -2.1, -2.1);
    w.inspectSlots = (i) =>
      i === a.index ? [subject] : i === b.index ? [friend] : i === c.index ? [rival] : [];
    const before = w.getStateDigest();
    const observed = () => spaceSample(w).find((r) => r.id === a.index)!;
    expect(observed()).toMatchObject({ far: 0, ally: 0, other: 0, mixed: 0, shared: 1 });
    subject.x = -6;
    subject.distance = 4;
    expect(observed()).toMatchObject({ far: 1, ally: 0, other: 1, mixed: 0, shared: 1 });
    rival.seated = true;
    expect(observed()).toMatchObject({ far: 1, ally: 1, other: 0, mixed: 0, shared: 1 });
    const places = w.formations.map(() => [] as number[]);
    expect(spaceSample(w, places)).toEqual(spaceSample(w));
    expect(places[a.index]).toEqual([-32, -32, 3]);
    expect(places[b.index]).toEqual([-20, -32, 1]);
    expect(places[c.index]).toEqual([]);
    friend.x = friend.targetX = -1;
    expect(observed()).toMatchObject({ ally: 0, shared: 0 });
    friend.x = -5.6;
    expect(observed()).toMatchObject({ ally: 0, shared: 0, mixed: 1 });
    expect(w.getStateDigest()).toBe(before);
  });
});
