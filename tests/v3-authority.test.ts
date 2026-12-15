import { it, expect, describe } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation, unpackLifecycle, LifecycleState } from '@battlelab/simulation-core';
import { blockAt, segmentBox } from '@battlelab/terrain';
import { firstTouch, canPlay, panelCovers } from '../packages/simulation-core/src/v3/markers.js';
import { observe, report, MEMORY_TICKS } from '../packages/simulation-core/src/v3/knowledge.js';

function advance(w: BattleSimulation, target: number) {
  while (w.tick < target && w.winnerArmyId === -1) w.step();
}
function accounting(w: BattleSimulation) {
  const s = w.mission!.current;
  for (const f of w.formations) {
    const g = s.groups[f.index];
    let stock = 0,
      active = 0,
      inside = 0;
    for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
      stock += w.ammo[i];
      if (unpackLifecycle(w.identityPacked[i]) <= LifecycleState.ROUTING) active++;
      if (w.mission!.flags[i] & 1) inside++;
    }
    expect(g.stats.spent + stock).toBe(
      f.initialCount * Math.round((g.profile.stock * w.mission!.spec.stock) / 100),
    );
    expect(active).toBe(f.aliveCount);
    expect(f.deaths + active + f.movement.withdrawn).toBe(f.initialCount);
    expect(inside).toBeLessThanOrEqual(s.score.arrived[f.armyId]);
  }
}
describe('playable objective encounter', () => {
  it('moves, opens a real gap, uses both riders, guards, releases reserves and explains a result', () => {
    const w = new BattleSimulation(createMission('court'));
    const s = w.mission!.current;
    let entered = false,
      guard = false,
      prepared = false,
      committed = false,
      recovered = false,
      shifted = false;
    while (w.winnerArmyId < 0 && w.tick < 3600) {
      w.step();
      const state = s.groups.map((g) => g.intent);
      prepared ||= state.includes('prepare');
      committed ||= state.includes('commit');
      recovered ||= state.includes('recover');
      shifted ||= state.includes('circle');
      if (state[0] === 'guard') {
        // The first person may already be out. Check every surviving member
        // of the named group, and require at least one to show the pose.
        const f = w.formations[0];
        let covered = 0;
        for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
          if (unpackLifecycle(w.identityPacked[i]) !== LifecycleState.ALIVE) continue;
          if (Math.hypot(w.kinematicsA[4 * i + 2], w.kinematicsA[4 * i + 3]) > 0.8) continue;
          if (w.animLive[4 * i] !== 4) throw Error('Missing guard pose on an active member');
          covered++;
        }
        guard ||= covered > 0;
      }
      if (s.score.inside[0] > 0) {
        if (!w.terrain.fortifications[4].breached) throw Error('premature entry');
        entered = true;
      }
      if (w.tick % 400 === 0) accounting(w);
    }
    expect([entered, guard, prepared, committed, recovered, shifted]).toEqual(Array(6).fill(true));
    expect(s.groups[0].stats.blocks).toBeGreaterThan(0);
    expect(s.activated).toEqual([1, 1]);
    expect(s.groups[1].stats.spent).toBeGreaterThan(0);
    expect(s.gateChanged).toBeGreaterThan(200);
    expect(s.entries.at(-1)?.kind).toBe('result');
    expect(s.score.reason).toBeTruthy();
    expect(w.winnerArmyId).toBe(s.score.winner);
    expect(s.score.arrived[0]).toBeLessThanOrEqual(s.initial[0]);
    expect(s.queue.maxServed).toBeLessThanOrEqual(8);
    expect(s.unserved).toBe(0);
    accounting(w);
    const end = w.tick,
      h = w.getStateDigest();
    w.seek(end - 65);
    w.seek(end);
    expect(w.getStateDigest()).toBe(h);
    w.step();
    expect(w.tick).toBe(end);
  }, 15000);
  it('keeps every visitor out on a sealed map and does not treat waiting as a draw', () => {
    const sc = createMission('court');
    sc.mission!.opening = 'sealed';
    sc.mission!.seconds = 100;
    const w = new BattleSimulation(sc, false);
    advance(w, 2000);
    expect(w.mission!.current.score).toMatchObject({ winner: 1, reason: 'denied', arrived: [0, 24] });
    expect(w.tick).toBe(2000);
  });
  it('opens a replacement before switching after the original clears, then replays across the change', () => {
    const sc = createMission('court');
    sc.mission!.opening = 'switch';
    const w = new BattleSimulation(sc);
    advance(w, 1600);
    const h = w.getStateDigest();
    expect(w.terrain.fortifications[5].breached).toBe(true);
    expect(w.mission!.current.routeVersion).toBe(3);
    w.seek(789);
    expect(w.terrain.fortifications[5].breached).toBe(false);
    w.seek(1600);
    expect(w.getStateDigest()).toBe(h);
  });
  it('replays interruption, explicit release and a command branch without stale player inputs', () => {
    const w = new BattleSimulation(createMission('court'));
    advance(w, 55);
    expect(w.mission!.queue(w, 1, 'hold')).toBe(true);
    advance(w, 125);
    expect(w.mission!.current.groups[1].lock).toBe('hold');
    expect(w.mission!.queue(w, 1, 'release')).toBe(true);
    advance(w, 217);
    expect(w.mission!.current.groups[1].lock).toBeNull();
    const h = w.getStateDigest(),
      replay = new BattleSimulation(w.scenario, false);
    advance(replay, 217);
    expect(replay.getStateDigest()).toBe(h);
    w.seek(108);
    w.branchHere();
    expect(w.scenario.mission?.orders).toHaveLength(1);
    advance(w, 217);
    expect(w.mission!.current.groups[1].lock).toBe('hold');
    expect(w.getStateDigest()).not.toBe(h);
  });
  it('restores and deep copies all policy, progress and active marker state', () => {
    const w = new BattleSimulation(createMission('court'));
    advance(w, 570);
    const snap = w.captureSnapshot(),
      before = w.getStateDigest();
    expect(snap.mission!.queue.reviews).toBeGreaterThan(0);
    advance(w, 761);
    const after = w.getStateDigest();
    w.restoreSnapshot(snap);
    expect(w.getStateDigest()).toBe(before);
    w.branchHere();
    advance(w, 761);
    expect(w.getStateDigest()).toBe(after);
    snap.mission!.groups[0].reason = 'other';
    snap.missionFlags!.fill(0);
    expect(w.getStateDigest()).toBe(after);
  });
});
describe('local information contract', () => {
  it('changes hidden positions and names without changing a visible order or any local stream', () => {
    const a = createMission('court'),
      b = structuredClone(a);
    for (const f of b.formations)
      if (f.armyId === 1) {
        f.x += 24;
        f.z -= 22;
        f.name = 'Unseen';
      }
    const left = new BattleSimulation(a, false),
      right = new BattleSimulation(b, false);
    for (let i = 0; i < 280; i++) {
      left.step();
      right.step();
      if (i % 10 === 0) {
        const visible = left.mission!.current.groups.slice(0, 4);
        expect(visible).toEqual(right.mission!.current.groups.slice(0, 4));
        expect(visible.every((g) => g.contact === null)).toBe(true);
      }
    }
  });
  it('retains an old position without tracking through a wall or refreshing it from a report', () => {
    const w = new BattleSimulation(createMission('court'), false);
    const s = w.mission!.current,
      f = w.formations[0],
      other = w.formations[4],
      g = s.groups[0];
    f.centroidZ = -6;
    other.centroidZ = 1;
    w.tick = 40;
    observe(w, s, f);
    report(w, s);
    const before = g.contact!;
    expect(s.reports[0]).toBeNull();
    expect(s.pendingReports[0]?.tick).toBe(40);
    other.centroidZ = -41;
    w.tick = 50;
    observe(w, s, f);
    expect(g.contact).toMatchObject({ seen: false, x: before.x, z: 1, tick: 40 });
    other.centroidX = 40;
    w.tick = 60;
    report(w, s);
    expect(s.pendingReports[0]).toBeNull();
    expect(s.reports[0]).toMatchObject({ tick: 40, received: 60, z: 1 });
    w.tick += MEMORY_TICKS;
    observe(w, s, f);
    report(w, s);
    expect(g.contact).toBeNull();
    expect(s.reports[0]).toBeNull();
  });
});
describe('board geometry and token integrity', () => {
  it('checks fast, close, tangent, backtracking and simultaneous touching', () => {
    expect(firstTouch(-10, 0, 40, 0, 1)).toBeCloseTo(0.225, 10);
    expect(firstTouch(0, 0.5, 0, 0, 1)).toBe(0);
    expect(firstTouch(10, 0, 1, 0, 1)).toBe(Infinity);
    expect(firstTouch(-3, 1, 6, 0, 1)).toBeCloseTo(0.5);
    expect(firstTouch(-3, 2, 6, 0, 1)).toBe(Infinity);
    expect(segmentBox(0, 0, 0, 10, 0, 5, 2, 1)).toBe(0.4);
    expect(segmentBox(0, 0, 10, 0, 5, 3, 2, 1)).toBe(Infinity);
    expect(panelCovers(0, 0, 1)).toBe(true);
    expect(panelCovers(0, 0, -1)).toBe(false);
  });
  it('rechecks availability and uses the same rectangles for presentation and movement', () => {
    const w = new BattleSimulation(createMission('district'), false);
    const g = w.mission!.current.groups[0],
      b = w.terrain.blocks[0];
    expect(w.terrain.blocks.length).toBe(24);
    const hit = w.terrain.resolveObstacles(b.x + 14, b.z, 1, b.z, b.x + 16.1);
    expect(blockAt(w.terrain.blocks, hit.x, hit.z, 1)).toBeUndefined();
    expect(w.terrain.barrierTime(b.x - 20, b.z, b.x + 20, b.z)).toBeCloseTo(0.125);
    expect(w.terrain.barrierTime(-180, 0, 180, 0)).toBe(Infinity);
    g.intent = 'rotate';
    g.contact = { group: 12, tick: 5, x: 0, z: 0, seen: true, signal: true };
    g.crews[0].ready = 20;
    expect(canPlay(g, 0, 5, 0, 6)).toBe(true);
    expect(canPlay(g, 0, 5, 0, 20)).toBe(false);
    expect(canPlay(g, 0, 0, 0, 6)).toBe(false);
    expect(canPlay(g, 0, 2, 0.5, 6)).toBe(false);
    g.crews[0].active = 1;
    expect(canPlay(g, 0, 5, 0, 6)).toBe(false);
  });
});

it('preserves both messages in transit, uses only received observations and rotates sources', () => {
  const w = new BattleSimulation(createMission('court'));
  advance(w, 480);
  const a = w.mission!.current;
  const pending = structuredClone(a.pendingReports);
  expect(pending.every((p) => p?.received === 500)).toBe(true);
  expect(a.activated).toEqual([0, 0]);
  const snap = w.captureSnapshot();
  advance(w, 499);
  expect(a.activated).toEqual([0, 0]);
  advance(w, 500);
  expect(a.activated).toEqual([1, 1]);
  for (const f of w.formations) {
    const g = a.groups[f.index];
    if (!g.release) continue;
    const p = pending[f.armyId]!;
    expect(p.tick).toBeLessThanOrEqual(480);
    expect(g.release).toEqual({
      tick: 500,
      cause: 'report',
      source: p.source,
      observed: p.tick,
      received: 500,
    });
    expect(w.formations[p.source].armyId).toBe(f.armyId);
    expect(
      a.entries.some(
        (e) => e.kind === 'reserve' && e.group === f.index && e.text.includes(w.formations[p.source].name),
      ),
    ).toBe(true);
  }
  advance(w, 540);
  expect(a.messages.every((n) => n >= 2)).toBe(true);
  expect(a.reports[0]?.source).not.toBe(pending[0]?.source);
  const hash = w.getStateDigest();
  w.resumeMission(snap);
  expect(w.mission!.current.pendingReports).toEqual(pending);
  advance(w, 540);
  expect(w.getStateDigest()).toBe(hash);
});

it('can release by schedule behind a sealed wall without inventing a source', () => {
  const s = createMission('court');
  s.mission!.opening = 'sealed';
  const w = new BattleSimulation(s, false);
  advance(w, 680);
  const a = w.mission!.current;
  expect(a.activated).toEqual([1, 1]);
  expect(a.messages).toEqual([0, 0]);
  for (const g of a.groups)
    if (g.release)
      expect(g.release).toMatchObject({ source: -1, observed: -1, received: -1, cause: 'scheduled' });
});
