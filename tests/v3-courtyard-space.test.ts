import { describe, expect, it, vi } from 'vitest';
import { getPresetById, missionVariant } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { FormationMovement } from '../packages/simulation-core/src/maneuver.js';
import { passageDistance } from '../packages/simulation-core/src/v3/numeric.js';
import { guide } from '../packages/simulation-core/src/v3/orders.js';
import { approachCost, needsRoom, stageEntrance } from '../packages/simulation-core/src/v3/courtyard.js';

function siege() {
  return new BattleSimulation(missionVariant(getPresetById('siege_10k')!), false);
}
describe('friendly courtyard traffic', () => {
  it('keeps a returning group on the recorded exit waypoint across math libraries', () => {
    const w = siege(),
      f = w.formations[1],
      m = f.movement;
    const move = new FormationMovement(w.deployment.formations, w.terrain, true);
    // Rule 9, group 1 at tick 3530. These inputs differ by one ulp
    // between the native two-argument norms in V8 and JavaScriptCore.
    expect(passageDistance(f.width, f.depth)).toBe(57.139281714624815);
    expect(passageDistance(-f.depth, f.width)).toBe(57.139281714624815);
    expect(passageDistance(0, -0)).toBe(0);
    m.scale = 0.9416909504841393;
    f.anchorX = -10.5;
    f.anchorZ = -62;
    f.isRouting = true;
    w.terrain.fortifications[4].breached = true;
    const spy = vi.spyOn(Math, 'hypot').mockImplementation(() => {
      throw new Error('Native hypot on the mission route');
    });
    try {
      move.route(f, -34, 367, w.formations);
    } finally {
      spy.mockRestore();
    }
    expect(m.gateSide).toBe(-1);
    expect(m.nextZ).toBe(19.90377225391302);
  });
  it('reserves opposite approaches with room for each current frontage and no premature crossing', () => {
    const w = siege(),
      t = w.terrain,
      gate = t.fortifications[4],
      s = w.mission!.current;
    const initial = w.slotIndex.slice();
    for (let j = 0; j < 15; j++) w.step();
    for (const i of [1, 6]) {
      const f = w.formations[i],
        g = s.groups[i],
        m = f.movement,
        side = Math.sign(g.homeX);
      expect(m.phase).toBe('gate');
      expect(m.desiredBreadth).toEqual(1);
      expect(m.gateSide).toBe(0);
      expect(m.gateX * side).toBeCloseTo((gate.length - 4) / 4, 6);
      expect(m.goalX * side - f.width * 0.5).toBeGreaterThan(0.7);
      expect(s.groups[i + 1].preceding).toBe(i);
      expect(w.formations[i + 1].movement.goalX * side).toBeGreaterThan(w.formations[i + 1].width * 0.5);
      f.anchorZ = t.fortLineZ + 45;
      for (const b of [1, 0.85, 0.65, 0.52]) {
        m.breadth = b;
        const point = stageEntrance(w, f, g, gate)!;
        expect(point.x * side - (f.width * b) / 2).toBeGreaterThan(0.7);
        expect(m.desiredBreadth).toBeCloseTo((2 * m.gateHalf) / f.width);
        expect(point.z).toBeGreaterThan(t.fortLineZ + f.depth);
        expect(m.gateSide).toBe(0);
      }
      g.lock = 'hold';
      expect(stageEntrance(w, f, g, gate)).toBeUndefined();
      g.lock = null;
      expect(stageEntrance(w, f, g, { length: 30, centerX: 0 })).toBeUndefined();
    }
    expect(gate.breached).toBe(false);
    expect(s.score.arrived[0]).toEqual(0);
    expect(w.slotIndex).toEqual(initial);
  });
  it('leaves more room for the interleaved rear and keeps player holds in charge', () => {
    const w = siege(),
      s = w.mission!.current,
      f = w.formations[2],
      front = w.formations[1],
      move = new FormationMovement(w.deployment.formations, w.terrain, true);
    s.groups[2].intent = 'join';
    front.centroidZ = 18;
    guide(w, s, move, f);
    const full = f.movement.goalZ;
    front.movement.breadth = 0.5;
    guide(w, s, move, f);
    expect(f.movement.goalZ - full).toBeCloseTo(front.depth * 0.5);
    const place = [f.anchorX, f.anchorZ];
    expect(w.mission!.queue(w, 2, 'hold')).toBe(true);
    w.step();
    expect(s.groups[2].preceding).toBe(-1);
    expect(s.groups[2].intent).toBe('hold');
    expect([f.anchorX, f.anchorZ]).toEqual(place);
  });
  it('credits relay reach on this approach without mixing in observations or reordering on motion', () => {
    const w = siege(),
      s = w.mission!.current;
    const rank = (i: number) => approachCost(s.groups[i], w.terrain.fortLineZ);
    const list = [1, 2, 3, 4, 5];
    const initial = list.map(rank);
    expect([...list].sort((a, b) => rank(a) - rank(b))).toEqual([1, 2, 3, 5, 4]);
    for (const f of w.formations) {
      f.centroidX = -f.centroidX;
      f.centroidZ = 0;
    }
    expect(list.map(rank)).toEqual(initial);
    const g = s.groups[5];
    g.courtyard = false;
    expect(rank(5) - initial[4]).toBeCloseTo(g.profile.reach);
  });
  it('uses only live friendly followers on this approach, stops near the post and respects overrides', () => {
    const w = siege(),
      s = w.mission!.current,
      zone = s.score.zones[0],
      f = w.formations[1],
      g = s.groups[1],
      follow = w.formations[2],
      h = s.groups[2];
    f.centroidX = -21;
    f.centroidZ = -47;
    const check = () => needsRoom(w, f, g, zone);
    expect(check()).toBe(false);
    const rival = w.formations[11];
    rival.centroidX = f.centroidX;
    rival.centroidZ = -35;
    expect(check()).toBe(false);
    h.intent = 'join';
    follow.centroidZ = -35;
    follow.centroidX = f.centroidX;
    expect(check()).toBe(true);
    h.intent = 'reform';
    expect(check()).toBe(true);
    // The extra rows need room lengthwise, while a group one lane over
    // can now pass alongside without requesting the same ground.
    follow.centroidZ = f.centroidZ + (f.depth + follow.depth) / 2 + 6;
    expect(check()).toBe(false);
    follow.movement.breadth = 0.5;
    expect(check()).toBe(true);
    follow.centroidZ = -35;
    follow.centroidX = f.centroidX + (f.width + follow.width * 0.75) / 2;
    expect(check()).toBe(false);
    follow.movement.breadth = 1;
    expect(check()).toBe(true);
    follow.centroidX = f.centroidX;
    for (const update of [
      { isRouting: true },
      { aliveCount: 0 },
      { centroidZ: -64 },
      { centroidX: 60 },
      { centroidZ: 42 },
    ]) {
      const old = { ...follow };
      Object.assign(follow, update);
      expect(check()).toBe(false);
      Object.assign(follow, old);
    }
    for (const update of [
      { lock: 'return' },
      { intent: 'hold' },
      { intent: 'wait' },
      { intent: 'return' },
      { released: false },
      { profile: s.groups[5].profile },
      { goalZ: 100 },
    ]) {
      const old = { ...h };
      Object.assign(h, update);
      expect(check()).toBe(false);
      Object.assign(h, old);
    }
    g.lock = 'hold';
    expect(check()).toBe(false);
    g.lock = null;
    g.goalZ = -48;
    expect(check()).toBe(false);
  });
});
