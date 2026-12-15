import { it, expect, describe } from 'vitest';
import {
  createMission,
  validateScenario,
  parseScenarioJson,
  serializeScenario,
} from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  newScore,
  scoreTick,
  unpackLifecycle,
  LifecycleState,
  withdrawAt,
} from '@battlelab/simulation-core';
import { MissionView } from '../packages/renderer/src/MissionView.js';

describe('changing objectives', () => {
  it('ties reset the lead across four disjoint squares and bulk population cannot purchase a third', () => {
    const m = createMission('district').mission!,
      s = newScore(m);
    m.sustain = 1;
    s.present = [200, 80];
    s.zones.forEach((z, i) => (z.inside = i < 2 ? [80, 0] : [0, 1]));
    s.inside = [160, 2];
    scoreTick(s, m, [200, 80], 1);
    expect(s.claims).toEqual([2, 2]);
    expect(s.leader).toBe(-1);
    s.zones[2].inside = [12, 10];
    for (let t = 2; t <= 20; t++) scoreTick(s, m, [200, 80], t);
    expect(s.held).toBe(19);
    s.zones[2].inside = [11, 10];
    scoreTick(s, m, [200, 80], 21);
    expect(s.held).toBe(0);
    s.zones[2].inside = [12, 10];
    for (let t = 22; t <= 41; t++) scoreTick(s, m, [200, 80], t);
    expect([s.reason, s.winner]).toEqual(['plazas', 0]);
  });
  it('changes course in a real queue, presents all zones and can replay from JSON', () => {
    const s = createMission('district');
    const w = new BattleSimulation(s, false),
      r = w.mission!;
    const view = new MissionView(w);
    expect(view.flag.count).toBe(12);
    expect(view.circle.geometry.attributes.position.count).toBe(4 * 290);
    expect(w.terrain.blocks.filter((b) => b.halfX === 22)).toHaveLength(2);
    s.formations.forEach((_, i) => expect(r.queue(w, i, 'join')).toBe(true));
    w.step();
    const id = r.current.paths.jobs[10],
      g = r.current.groups[id];
    expect(r.queue(w, id, g.post === 0 ? 'plaza-d' : 'plaza-a')).toBe(true);
    const expected = g.post === 0 ? 3 : 0;
    while (w.tick < 26) w.step();
    expect(g.post).toBe(expected);
    expect(g.reassignments).toBe(1);
    expect(Math.abs(g.goalX - r.current.score.zones[g.post].x)).toBeLessThan(10);
    expect(w.formations[id].movement.traceX).toBe(g.goalX);
    const save = parseScenarioJson(serializeScenario(w.scenario));
    expect(save.ok).toBe(true);
    const replay = new BattleSimulation(save.value!, false);
    while (replay.tick < w.tick) replay.step();
    expect(replay.getStateDigest()).toBe(w.getStateDigest());
    view.dispose();
  }, 20000);
  it('rejects impossible assignments and an irreversible withdrawal cannot be overwritten', () => {
    const s = createMission('court');
    const w = new BattleSimulation(s);
    expect(w.mission!.queue(w, 0, 'plaza-a')).toBe(false);
    expect(w.mission!.queue(w, 0, 'leave')).toBe(true);
    expect(w.mission!.queue(w, 0, 'hold')).toBe(false);
    w.step();
    expect(w.mission!.queue(w, 0, 'release')).toBe(false);
    for (const kind of ['plazas', 'escort'] as const) {
      s.mission!.kind = kind;
      expect(validateScenario(s).ok).toBe(false);
    }
    const v = createMission('district');
    v.mission!.radius = 36;
    expect(validateScenario(v).ok).toBe(false);
    v.mission!.kind = 'reinforce';
    v.formations.forEach((f) => delete f.duty);
    expect(validateScenario(v).ok).toBe(false);
  });
  it('requires a staffed cart for the whole escort and an independent friendly presence for reinforcement', () => {
    const m = createMission('district').mission!,
      s = newScore(m);
    m.kind = 'escort';
    m.sustain = 1;
    s.inside = s.present = [5, 1];
    for (let i = 1; i <= 30; i++) scoreTick(s, m, [10, 10], i);
    expect(s.held).toBe(0);
    s.cartInside = true;
    for (let i = 31; i <= 49; i++) scoreTick(s, m, [10, 10], i);
    expect(s.held).toBe(19);
    s.inside = [4, 1];
    scoreTick(s, m, [10, 10], 50);
    expect(s.held).toBe(0);
    m.kind = 'reinforce';
    s.requiredCount = s.requiredInside = 4;
    for (let i = 51; i <= 80; i++) scoreTick(s, m, [10, 10], i);
    expect(s.held).toBe(0);
    s.inside = [5, 1];
    for (let i = 81; i <= 100; i++) scoreTick(s, m, [10, 10], i);
    expect(s.reason).toBe('reinforce');
  });
  it('counts visitors through the physical exit only, with a scheduled decision and no forced disappearance', () => {
    const s = createMission('district', { district: 'village' });
    const m = s.mission!;
    m.kind = 'withdraw';
    m.seconds = 210;
    const w = new BattleSimulation(s, false),
      r = w.mission!;
    for (const f of w.formations) if (f.armyId === 1) r.queue(w, f.index, 'hold');
    let first = -1;
    while (w.winnerArmyId === -1 && w.tick < 4200) {
      w.step();
      if (w.formations[0].isRouting && first === -1) first = w.tick;
      if (w.tick === withdrawAt(m) + 10) {
        expect(first).toBeGreaterThanOrEqual(withdrawAt(m));
        expect(r.current.score.withdrawn[0]).toBe(0);
      }
    }
    const left = Array.from(w.identityPacked.slice(0, 48)).filter(
      (id) => unpackLifecycle(id) === LifecycleState.WITHDRAWN,
    );
    expect(left.length).toBeGreaterThanOrEqual(29);
    expect(r.current.score.withdrawn[0]).toBe(left.length);
    expect(r.current.score.reason).toBe('withdraw');
  }, 30000);
  it('takes an unopposed 16-person column to its assigned slot with the original staffed cart', () => {
    const scene = createMission('district', { district: 'village' }),
      m = scene.mission!;
    Object.assign(m, { kind: 'escort', seconds: 120, sustain: 60 });
    m.orders = scene.formations.map((f, i) => ({ group: f.id, tick: 1, order: i === 0 ? 'join' : 'hold' }));
    const w = new BattleSimulation(scene, false),
      s = w.mission!.current,
      g = s.groups[0],
      f = w.formations[0];
    let max = 0,
      peak = 0;
    while (w.tick < 2400 && w.winnerArmyId < 0) {
      w.step();
      let inside = 0;
      for (let i = 0; i < 16; i++) {
        const j = i * 4,
          x = w.kinematicsA[j],
          z = w.kinematicsA[j + 1];
        if (Math.hypot(x - g.goalX, z - g.goalZ) <= 14) inside++;
        peak = Math.max(peak, Math.hypot(w.prevPose[j] - x, w.prevPose[j + 1] - z));
      }
      if (Math.hypot(f.centroidX - g.goalX, f.centroidZ - g.goalZ) <= 5) max = Math.max(inside, max);
    }
    expect(max).toBeGreaterThanOrEqual(12);
    expect(peak).toBeLessThanOrEqual(1);
    expect(s.paths.exhausted + s.paths.unreachable).toBe(0);
    expect(s.score.reason).toBe('escort');
    expect(g.stats.loaded).toBeGreaterThan(0);
    expect(g.stats.unloaded).toBe(g.stats.loaded);
  }, 30000);
});
