import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  enableEmptyQuiverClear,
  firstEntryStudy,
  emptyQuiverClearZ,
} from '../packages/simulation-core/src/v3/emptyQuiverClear.js';
import { planTactic } from '../packages/simulation-core/src/v3/tactics.js';
import { mockObservation } from './profile-observation.js';
import { FIELD_RULES, PROFILE_MODES } from '@battlelab/scenario-schema';
import { countLeader, maps, schedule, startConfig } from '../tools/profiles/archer-battles.js';
import { selections } from '../tools/profiles/archer-subsets.js';
import { controls } from '../tools/profiles/archer-replication.js';
import { variantIndices } from '../tools/profiles/archer-variants.js';
import { requiredInside } from '../tools/profiles/archer-entry.js';

describe('paired archer comparisons', () => {
  it('crosses all ten profile pairings in both directions on each map and seed', () => {
    const starts = schedule();
    const keys = starts.map((s) => [s.map, s.seed, ...s.generals].join('/'));
    expect(starts).toHaveLength(320);
    expect(new Set(keys).size).toBe(starts.length);
    for (const [m, map] of maps.entries())
      for (let i = 0; i < 4; i++) {
        const seed = 18100000 + 10000 * m + i;
        const rows = starts.filter((s) => s.map === map && s.seed === seed);
        expect(rows).toHaveLength(20);
        for (const [a, b] of rows.map((row) => row.generals)) {
          expect(a).not.toBe(b);
          expect(PROFILE_MODES).toContain(a);
          expect(keys).toContain([map, seed, b, a].join('/'));
        }
        const cfg = startConfig(rows[0]);
        expect(cfg.mission!.commandRules).toBe(FIELD_RULES);
        expect(cfg.mission!.generals).toEqual(rows[0].generals);
        expect(cfg.terrain.seed).toBe(startConfig(rows[1]).terrain.seed);
      }
  });
  it('separates examples from the repeat seed for four-rule trials', () => {
    const trials = variantIndices();
    expect(trials).toHaveLength(160);
    expect(new Set(trials).size).toBe(160);
    const all = schedule();
    for (const i of trials.slice(0, 80)) {
      const j = i + 240;
      expect(trials).toContain(j);
      expect(all[j]).toEqual({ ...all[i], seed: all[i].seed + 3 });
    }
  });
  it('checks both seat assignments on independent outside seeds', () => {
    const extra = controls();
    const original = new Set(schedule().map((g) => g.seed));
    expect(extra).toHaveLength(16);
    for (const [i, map] of maps.entries()) {
      for (const offset of [0, 7]) {
        const seed = 18200000 + 10000 * i + offset;
        const games = extra.filter((g) => g.map === map && g.seed === seed);
        expect(original.has(seed)).toBe(false);
        expect(games).toHaveLength(2);
        expect(games[0].generals).toEqual([...games[1].generals].reverse());
      }
    }
  });
  it('includes a matched start for every combination of the four bow formations', () => {
    const ids = ['side0_4', 'side0_5', 'side1_4', 'side1_5'];
    const arms = selections(ids);
    expect(new Set(arms.map((row) => row.mask)).size).toBe(16);
    expect(new Set(arms.map((row) => row.enabled.join('/'))).size).toBe(16);
    for (const id of ids) expect(arms.filter((row) => row.enabled.includes(id))).toHaveLength(8);
    expect(arms.find((row) => row.mask === 14)!.enabled).toEqual(ids.slice(1));
  });
  it('preserves quorum and the strict ten-percent lead at the first scoring difference', () => {
    expect(countLeader(110, 100, 50)).toBe(-1);
    expect(countLeader(111, 100, 112)).toBe(-1);
    expect(countLeader(111, 100, 111)).toBe(0);
    expect(countLeader(100, 111, 111)).toBe(1);
    expect(countLeader(794, 721, 176)).toBe(0);
    expect(countLeader(791, 753, 177)).toBe(-1);
  });
  it('fixes the entry threshold at the original active strength, before any losses', () => {
    expect(requiredInside(0)).toBe(1);
    expect(requiredInside(50)).toBe(31);
    expect(requiredInside(113)).toBe(71);
  });
});

describe('accepted orders under the offline alternatives', () => {
  it('remembers fulfilled orders only for that formation, order and continuous study', () => {
    const cfg = startConfig(schedule()[14]);
    const w = new BattleSimulation(cfg, false),
      log = firstEntryStudy(w);
    for (let step = 0; step < 22; step++) log.step();
    const f = w.formations.find((f) => f.id === 'side0_4')!,
      g = w.mission!.current.groups[f.index],
      v = g.field!;
    g.tokens = 0;
    v.order = {
      ...v.order,
      tick: w.tick,
      method: 'push',
      task: 'secure',
      issuer: { slot: 0, duty: 'press', tactic: 'drive' },
    };
    const order = v.order;
    const point = (formation: string, tick: number) =>
      emptyQuiverClearZ(w, 'bow', 60, -16, 1, 64, {
        formation,
        zoneZ: 0,
        contributing: false,
        order: { ...order, tick },
      });
    expect(point(f.id, order.tick)).toBe(-4);
    // Include the whole test group for one ordinary occupancy calculation.
    const zone = w.mission!.current.score.zones[0];
    zone.radius = 2000;
    log.step();
    expect(v.inside).toBeGreaterThanOrEqual(requiredInside(g.active));
    expect(log.reached(f.id)).toBe(order.tick);
    expect(point(f.id, order.tick)).toBe(60);
    expect(point('side0_5', order.tick)).toBe(-4);
    expect(point(f.id, order.tick + 100)).toBe(-4);
    w.step();
    expect(() => log.step()).toThrow(/continuously/);
  }, 30000);
  it('uses a push only until the local planner considers this group in position', () => {
    const cfg = startConfig(schedule()[14]);
    const plan = (mode: 'ordinary' | 'hold' | 'press-entry' | 'outside') => {
      const w = new BattleSimulation(structuredClone(cfg), false);
      if (mode !== 'ordinary') enableEmptyQuiverClear(w, { mode });
      for (let j = 0; j < 40; j++) w.step();
      const f = w.formations.find((f) => f.id === 'side0_4')!;
      const s = w.mission!.current,
        g = s.groups[f.index],
        v = g.field!;
      expect(v.gear.volley).toBe('bow');
      expect(g.active).toBeGreaterThan(0);
      g.tokens = 0;
      f.centroidZ = 60;
      v.order = {
        x: -29,
        z: -16,
        partner: -1,
        tick: w.tick,
        task: 'secure',
        method: 'push',
        issuer: { slot: 0, duty: 'press', tactic: 'drive' },
        reason: 'Example advance',
      };
      v.front = { x: f.centroidX, z: 32, distance: 28, span: 8, count: 30, firing: false };
      const before = structuredClone(v.order);
      const reach = requiredInside(g.active);
      const choose = (inside: number) => {
        v.inside = inside;
        const t = planTactic(w, s, w.mission!.spec, f, mockObservation(w, f.index, { gap: 28 }));
        expect(t.reason).toContain('clear space');
        expect(t.leg?.x).toBe(-29);
        expect(v.order).toEqual(before);
        return t.leg?.z;
      };
      return [choose(reach - 1), choose(reach)];
    };
    expect(plan('ordinary')).toEqual([-4, -4]);
    expect(plan('hold')).toEqual([60, 60]);
    expect(plan('outside')).toEqual([72, 72]);
    expect(plan('press-entry')).toEqual([-4, 60]);
  }, 30000);
});
