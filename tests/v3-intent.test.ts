import { describe, expect, it } from 'vitest';
import { createMission, type UnitTypeId } from '@battlelab/scenario-schema';
import { BattleSimulation, AnimClipId, LifecycleState, withLifecycle } from '@battlelab/simulation-core';
import { MarkerGame } from '../packages/simulation-core/src/v3/markers.js';
import {
  specialist,
  coverVacancy,
  seekSpace,
  reviewSpace,
} from '../packages/simulation-core/src/v3/roles.js';
import { historicalFootClip } from '../packages/renderer/src/Crowd.js';
import { DisplayMotion } from '../packages/renderer/src/DisplayMotion.js';

// Two pieces, no camera, generic positions and ordinary board rules. Control
// the heading, announcement, age and position independently.
function pair(unitType: UnitTypeId = 'archers') {
  const s = createMission('crossroads');
  const a = s.formations[0],
    b = s.formations.at(-1)!;
  Object.assign(a, {
    count: 1,
    unitType,
    x: 0,
    z: 20,
    shape: 'line',
    duty: 'line',
    drill: 'flexible',
    facing: Math.PI,
  });
  Object.assign(b, {
    count: 1,
    unitType: 'heavy_infantry',
    x: 0,
    z: -20,
    shape: 'line',
    duty: 'line',
    drill: 'flexible',
    facing: 0,
  });
  s.formations = [a, b];
  const w = new BattleSimulation(s, false),
    rules = w.mission!,
    g = rules.current.groups[0];
  w.tick = 4;
  g.intent = 'hold';
  g.lock = 'hold';
  rules.current.groups[1].intent = 'hold';
  rules.current.groups[1].lock = 'hold';
  g.contact = { group: 1, x: 0, z: 6, seen: true, tick: 4, signal: false };
  const game = new MarkerGame(w.agentCount);
  w.attackCooldown[0] = 0;
  w.attackCooldown[1] = 30;
  const place = (z: number) => {
    const f = w.formations[1];
    f.centroidZ = f.anchorZ = w.kinematicsA[5] = w.prevPose[5] = z;
    f.centroidX = f.anchorX = w.kinematicsA[4] = w.prevPose[4] = 0;
    w.grid.rebuild(w.kinematicsA, w.identityPacked, w.agentCount, rules.carried);
  };
  const attempt = (z: number) => {
    place(z);
    game.step(w, rules.current, rules.flags);
  };
  return { w, g, attempt, place, rules };
}

describe('event-backed actions', () => {
  it.each(['archers', 'siege_onager'] as const)(
    'keeps %s out of the generic close action even when empty',
    (type) => {
      const { w, g, attempt } = pair(type);
      expect(specialist(g.profile)).toBe(true);
      const hp = w.hp[1];
      g.contact = null;
      attempt(18.1);
      w.ammo[0] = g.tokens = 0;
      attempt(18.1);
      expect(g.stats).toMatchObject({ close: 0, spent: 0 });
      expect(w.hp[1]).toBe(hp);
      expect(w.targetId[0]).toBe(-1);
      expect(w.animLive[0]).toBe(AnimClipId.IDLE);
    },
  );
  it.each(['empty', 'expired', 'remembered', 'future', 'seated', 'gone', 'other flag'])(
    'does not spend a token for a %s signal',
    (why) => {
      const { w, g, attempt, rules } = pair();
      const hp = w.hp[1],
        stock = g.tokens;
      if (why === 'expired') w.tick = 20;
      if (why === 'remembered') g.contact!.seen = false;
      if (why === 'future') g.contact!.tick = 5;
      if (why === 'seated') rules.carried[1] = 1;
      if (why === 'gone') w.identityPacked[1] = withLifecycle(w.identityPacked[1], LifecycleState.ROUTING);
      if (why === 'other flag') g.contact!.group = 0;
      attempt(why === 'empty' ? -20 : 6);
      expect([w.hp[1], g.tokens, w.projCount, g.stats.spent, w.animLive[0]]).toEqual([
        hp,
        stock,
        0,
        0,
        AnimClipId.IDLE,
      ]);
    },
  );
  it('shows one gesture for one real marker, including after restoring in the middle of it', () => {
    const { w, g, attempt } = pair();
    attempt(6);
    expect(g.stats.spent).toBe(1);
    expect(w.animLive[0]).toBe(AnimClipId.SHOOT);
    expect(new DisplayMotion(w).gestureStart).toBeUndefined();
    const start = w.captureSnapshot();
    const run = () => {
      const phases = [];
      for (let i = 0; i < 24; i++) {
        w.step();
        if (w.animLive[0] === AnimClipId.SHOOT) phases.push(-w.animLive[3]);
      }
      return phases;
    };
    const phases = run();
    expect(phases).toHaveLength(19);
    expect(phases.every((p, i) => p > 0 && p < 1 && (!i || p > phases[i - 1]))).toBe(true);
    w.restoreSnapshot(start);
    expect(run()).toEqual(phases);
  });
  it('turns at the usual rate, then forgets an interrupted local interaction', () => {
    const { w, g, attempt, place } = pair('sword_cohort');
    w.kinematicsB[1] = 0;
    const hp = w.hp[1];
    attempt(18.2);
    expect(w.targetId[0]).toBe(1);
    expect(w.hp[1]).toBe(hp);
    let old = 0;
    while (w.tick < 32 && !g.stats.close) {
      w.step();
      const yaw = w.kinematicsB[1];
      expect(Math.abs(Math.atan2(Math.sin(yaw - old), Math.cos(yaw - old)))).toBeLessThan(0.16);
      old = yaw;
    }
    expect(g.stats.close).toBe(1);
    expect(w.animLive[0]).toBe(AnimClipId.ATTACK);
    expect(w.hp[1]).toBeLessThan(hp);
    place(-15);
    w.step();
    expect(w.targetId[0]).toBe(-1);
    expect(w.animLive[0]).not.toBe(AnimClipId.ATTACK);
    expect(g.stats.close).toBe(1);
  });
  it('does not display the historical action row for guarding or its outgoing blend', () => {
    expect(historicalFootClip(AnimClipId.BLOCK)).toBe(AnimClipId.IDLE);
    expect(historicalFootClip(AnimClipId.BLOCK + 0.25)).toBe(AnimClipId.IDLE + 0.25);
    for (const action of [AnimClipId.SHOOT, AnimClipId.ATTACK, AnimClipId.MARCH, AnimClipId.FALL])
      expect(historicalFootClip(action + 0.125)).toBe(action + 0.125);
  });
});
describe('shared responsibility for courtyard space', () => {
  it('keeps separate posts, maintains a clear travel order, and covers a vacancy only once', () => {
    const w = new BattleSimulation(createMission('grand'), false),
      s = w.mission!.current,
      g = s.groups;
    expect(g[0].goalZ).toBeGreaterThan(w.terrain.fortLineZ);
    // The arriving relays stop before the ordinary queue's final posts.
    for (const wing of [1, 6]) {
      expect(g[wing].goalZ).toBeLessThan(g[wing + 1].goalZ);
      expect(g[wing + 4].goalZ).toBeGreaterThan(g[wing + 3].goalZ);
    }
    // The two defending relays have an active group ahead of them.
    expect(g[15].goalZ).toBeLessThan(g[12].goalZ);
    expect(g[20].goalZ).toBeLessThan(g[17].goalZ);
    w.formations[11].isRouting = true;
    w.tick = 100;
    const before = g.map((p) => [p.goalX, p.goalZ]);
    coverVacancy(w, s, 1);
    const owner = g.findIndex((p) => p.covering === 11);
    expect(owner).toBe(12);
    expect(g[owner].goalZ).toBeGreaterThan(before[owner][1]);
    expect(g[owner].reassignments).toBe(1);
    coverVacancy(w, s, 1);
    expect(g.filter((p) => p.covering === 11)).toHaveLength(1);
    expect(g.slice(0, 11).map((p) => [p.goalX, p.goalZ])).toEqual(before.slice(0, 11));
    expect(g[15].covering).toBe(-1);
  });
  it('leaves player locks and the other team alone when an assignment disappears', () => {
    const w = new BattleSimulation(createMission('grand'), false),
      s = w.mission!.current;
    w.formations[11].aliveCount = 0;
    for (const g of s.groups) g.lock = 'hold';
    s.groups[11].lock = null;
    coverVacancy(w, s, 1);
    expect(s.groups.every((g) => g.covering === -1)).toBe(true);
  });
  it('tries a free waypoint once and waits for a change before repeating a failed regroup', () => {
    const w = new BattleSimulation(createMission('grand'), false),
      s = w.mission!.current;
    const f = w.formations[1],
      g = s.groups[1],
      zone = s.score.zones[g.post];
    f.centroidX = -22;
    f.centroidZ = -55;
    f.movement.mismatch = 7;
    const post = [g.goalX, g.goalZ];
    g.retry = seekSpace(w, s, f);
    const via = g.retry!.via!;
    expect(via).toBeTruthy();
    expect(Math.hypot(via.x - zone.x, via.z - zone.z)).toBeLessThan(zone.radius);
    expect(via.x).toBeLessThanOrEqual(zone.x);
    w.tick = 239;
    reviewSpace(w, f, g);
    expect(g.retry!.via).toEqual(via);
    w.tick++;
    reviewSpace(w, f, g);
    expect(g.retry!.via).toBeNull();
    f.centroidX += 7;
    reviewSpace(w, f, g);
    expect(g.retry).toBeNull();
    expect([g.goalX, g.goalZ]).toEqual(post);
    g.lock = 'hold';
    expect(seekSpace(w, s, f)).toBeNull();
  });
  it('interleaves adjacent files at a narrow entrance without changing ownership', () => {
    const w = new BattleSimulation(createMission('grand'), false),
      f = w.formations[1],
      old = w.slotIndex.slice();
    const m = f.movement;
    f.anchorX = -14;
    f.anchorZ = w.terrain.fortLineZ;
    Object.assign(m, {
      gateX: -14,
      gateZ: f.anchorZ,
      gateHalf: 13.75,
      gateDepth: 7,
      gateSide: 1,
      breadth: 0.5,
    });
    for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
      w.kinematicsA[4 * i] = -14;
      w.kinematicsA[4 * i + 1] = f.anchorZ + 1;
    }
    const points = w.inspectSlots(1);
    const a = points[18],
      b = points[19];
    expect(Math.abs(a.targetX - b.targetX)).toBeLessThan(1);
    expect(Math.hypot(a.targetX - b.targetX, a.targetZ - b.targetZ)).toBeGreaterThan(1.24);
    expect(w.slotIndex).toEqual(old);
  });
});
