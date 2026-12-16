import { describe, it, expect } from 'vitest';
import {
  createMission,
  validateScenario,
  serializeScenario,
  parseScenarioJson,
  townSizes,
} from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  newScore,
  scoreTick,
  inZone,
  townPresence,
  establishWard,
  WARD_ENTRY_TICKS,
  townQuorum,
} from '@battlelab/simulation-core';
import { readLaunch, missionLink } from '../apps/web/src/missionLinks.js';

const mission = createMission('bellstone').mission!;
const score = () => {
  const s = newScore(mission);
  s.present = [1000, 40];
  s.eligibleGroups = [10, 4];
  return s;
};
type Board = ReturnType<typeof score>;
const update = (s: Board, tick: number) => scoreTick(s, mission, [1000, 40], tick);
function occupy(s: Board, visitors: number[], defenders: number[] = []) {
  for (const [i, z] of s.zones.entries())
    z.ward!.groups = [visitors.includes(i) ? 1 : 0, defenders.includes(i) ? 1 : 0];
}
describe('town occupation', () => {
  it('makes the fixed four squads and all three rider counts playable on short, reproducible links', async () => {
    for (const n of townSizes) {
      const s = createMission('bellstone', { townRiders: n });
      expect(s.formations.slice(0, 4)).toEqual(createMission('bellstone').formations.slice(0, 4));
      expect(s.formations.filter((f) => f.armyId === 0).reduce((a, f) => a + f.count, 0)).toBe(n);
      expect(parseScenarioJson(serializeScenario(s)).value).toEqual(s);
      const url = new URL(await missionLink('https://example.test/v3/', s));
      expect(url.searchParams.get('mission')).toBe('bellstone');
      expect(url.hash).toBe('');
      expect(await readLaunch(url)).toEqual(s);
    }
    expect(await readLaunch(new URL('https://example.test/?mission=bellstone'))).toEqual(
      createMission('bellstone'),
    );
    await expect(readLaunch(new URL('https://example.test/?mission=bellstone&size=8000'))).rejects.toThrow();
    const custom = createMission('bellstone');
    custom.formations[4].count--;
    const shared = new URL(await missionLink('https://example.test/v3/', custom));
    expect(shared.hash).toMatch(/^#battle=/);
    expect(await readLaunch(shared)).toEqual(custom);
  });
  it('rejects invalid town boards and impossible rosters before play', () => {
    const s = createMission('bellstone');
    for (const patch of [{ district: false }, { x: 8 }, { z: 2 }, { radius: 12 }, { engine: undefined }]) {
      expect(validateScenario({ ...s, mission: { ...s.mission, ...patch } }).ok).toBe(false);
    }
    expect(validateScenario({ ...s, formations: s.formations.slice(0, 6) }).ok).toBe(false);
    expect(
      validateScenario({ ...s, formations: s.formations.map((f) => (f.armyId ? { ...f, count: 2 } : f)) }).ok,
    ).toBe(false);
  });
  it('uses rectangular streets with single ownership of intersections and no votes outside town', () => {
    const zones = score().zones;
    for (const point of [
      [0, 0],
      [0, 40],
      [-40, 0],
      [-119, -119],
      [120, 120],
      [-120, 120],
    ]) {
      expect(zones.filter((z) => inZone(z, point[0], point[1]))).toHaveLength(1);
    }
    expect(zones.some((z) => inZone(z, -1, -120.1))).toBe(false);
    expect(townPresence([3, 1, 1, 0], 10)).toBe(-1);
    expect(townPresence([4, 0, 4, 0], 10)).toBe(-1);
    expect(townPresence([4, 0, 3, 0], 10)).toBe(0);
    expect(townPresence([39, 0, 0, 0], 100)).toBe(-1);
    expect(townQuorum(4)).toBe(3);
  });
  it('requires a continuous physical presence before a group counts, even on re-entry', () => {
    const g = {};
    expect(establishWard(g, 0, 0)).toBe(false);
    expect(establishWard(g, 0, WARD_ENTRY_TICKS - 1)).toBe(false);
    expect(establishWard(g, 1, WARD_ENTRY_TICKS)).toBe(false);
    expect(establishWard(g, 1, WARD_ENTRY_TICKS * 2)).toBe(true);
    expect(establishWard(g, -1, WARD_ENTRY_TICKS * 2 + 1)).toBe(false);
    expect(establishWard(g, 1, WARD_ENTRY_TICKS * 2 + 2)).toBe(false);
  });
  it('a single squad interrupts an outnumbering force and an unrelated fourth ward cannot inherit its time', () => {
    const s = score();
    occupy(s, [0, 1, 2], [3]);
    for (let t = 1; t <= 1199; t++) update(s, t);
    expect(s.held).toBe(1199);
    occupy(s, [0, 1, 2, 3], [2]);
    s.zones[2].ward!.groups[0] = 7;
    s.zones[2].inside = [700, 4];
    update(s, 1200);
    expect(s.zones[2].leader).toBe(-1);
    expect(s.held).toBe(1);
    expect(s.claims).toEqual([3, 0]);
    expect(s.winner).toBe(-1);
    for (let t = 1201; t <= 2399; t++) update(s, t);
    expect([s.winner, s.reason]).toEqual([0, 'occupation']);
  });
  it('gives priority to the completion tick and requires real presence to settle a deadline', () => {
    const s = score();
    occupy(s, [0, 1, 2], [3]);
    for (let t = 6001; t <= 7200; t++) update(s, t);
    expect(s.reason).toBe('occupation');
    const home = score();
    occupy(home, [0, 1, 2], [1]);
    update(home, 7200);
    expect([home.winner, home.reason]).toEqual([1, 'denied']);
    const empty = score();
    update(empty, 7200);
    expect([empty.winner, empty.reason]).toEqual([2, 'empty']);
    const away = score();
    away.eligibleGroups = [6, 0];
    occupy(away, [0, 1]);
    update(away, 4800);
    expect(away.winner).toBe(-1);
    occupy(away, [0, 1, 2]);
    update(away, 4801);
    expect([away.winner, away.reason]).toEqual([0, 'unopposed']);
    const guarded = score();
    guarded.eligibleGroups = [2, 1];
    occupy(guarded, [1, 2], [1]);
    update(guarded, 360);
    expect([guarded.winner, guarded.reason]).toEqual([1, 'protected']);
  });
  it('respects a manual ward assignment across a review, snapshot, rewind and release', () => {
    const w = new BattleSimulation(createMission('bellstone', { townRiders: 100 }));
    const m = w.mission!;
    expect(m.queue(w, 7, 'plaza-a')).toBe(true);
    for (let i = 0; i < 400; i++) w.step();
    expect(m.current.groups[7]).toMatchObject({
      post: 0,
      goalX: -60,
      goalZ: -60,
      lock: 'join',
      released: true,
    });
    expect(m.current.groups[7].field!.order.task).toBe('secure');
    const digest = w.getStateDigest(),
      past = m.snapshot();
    w.seek(71);
    w.seek(400);
    expect(w.getStateDigest()).toEqual(digest);
    expect(m.current).toEqual(past);
    expect(m.queue(w, 7, 'release')).toBe(true);
    w.step();
    expect(m.current.groups[7].lock).toBeNull();
  });
  it('moves all four squads to their own streets, sends reserves to a contested town and stays in play past the old ending', () => {
    const w = new BattleSimulation(createMission('bellstone'), false);
    const state = w.mission!.current;
    const seen = new Set<number>(),
      disputed = new Set<number>(),
      visitors = new Set<number>();
    let contested = 0;
    while (w.tick < 1900 && w.winnerArmyId === -1) {
      w.step();
      for (const [i, g] of state.groups.entries()) {
        if (g.presence?.ward !== g.post || w.tick - g.presence.since < WARD_ENTRY_TICKS) continue;
        if (g.field!.inside < townQuorum(w.formations[i].initialCount)) continue;
        if (i < 4) seen.add(g.post);
        else visitors.add(i);
      }
      for (const [i, z] of state.score.zones.entries()) if (z.ward!.groups.every(Boolean)) disputed.add(i);
      if (state.score.zones.some((z) => z.ward!.groups.every(Boolean))) contested++;
    }
    expect(w.winnerArmyId).toBe(-1);
    expect(seen.size).toBe(4);
    expect(disputed.size).toBeGreaterThanOrEqual(2);
    expect(visitors.size).toBeGreaterThan(2);
    expect(contested).toBeGreaterThan(500);
    expect(state.activated[0]).toBeGreaterThan(0);
    expect(state.messages.every((n) => n > 0)).toBe(true);
    expect(state.groups.slice(0, 2).every((g) => g.stats.spent > 0)).toBe(true);
    expect(state.groups.slice(4).some((g) => g.stats.spent + g.stats.close > 0)).toBe(true);
  }, 30000);
});
