import { describe, it, expect } from 'vitest';
import { design, key, prepare, runRelease, seedSet } from '../tools/behavior/release';
import { advantage, exactSign, median, paired, tally, wilson } from '../tools/behavior/statistics';
import { arena, readRecipe, recipe } from '../tools/behavior/arena';
import { courtDesign, describe as id } from '../tools/behavior/court-design';
import { auditNative, browserMatch, measure } from '../tools/behavior/trace';
import { start, clear, crossing, observeFrame } from '../tools/behavior/policy';
import { BrowserArena } from '../tools/behavior/browser';

describe('frozen release design', () => {
  it('pairs all front and commander conditions without treating reproductions as independent draws', () => {
    const seeds = seedSet(),
      jobs = design();
    expect(new Set(seeds).size).toBe(64);
    expect(seeds.slice(0, 3)).toEqual([887082524, 1874704796, 1140138740]);
    expect(seeds).not.toContain(118707);
    expect(seeds).not.toContain(1000001);
    expect(new Set(jobs.map(key)).size).toBe(975);
    expect(jobs.filter((x) => seeds.includes(x.seed))).toHaveLength(960);
    expect(() => seedSet(1.2)).toThrow();
  });
  it('keeps the initial terrain, placements and RNG state when pre-opening the barrier', () => {
    const jobs = design();
    const [a, b, c] = jobs.slice(0, 3).map(prepare);
    for (const alt of [b, c]) {
      expect(alt.rng.getState()).toBe(a.rng.getState());
      expect(alt.deployment).toEqual(a.deployment);
      expect(Buffer.from(alt.terrain.heights.buffer).equals(Buffer.from(a.terrain.heights.buffer))).toBe(
        true,
      );
      expect(Buffer.from(alt.kinematicsA.buffer).equals(Buffer.from(a.kinematicsA.buffer))).toBe(true);
    }
    expect([a, b, c].map((s) => s.terrain.getIntactFortifications().length)).toEqual([30, 28, 21]);
    expect(b.terrain.fortifications.filter((w) => w.breached).map((w) => w.id)).toEqual([4, 5]);
    expect(a.scenario.commanders).toBeUndefined();
    expect(prepare(jobs[3]).scenario.commanders!.sides.map((t) => t?.aggression)).toEqual([100, 45]);
    expect(prepare(jobs[6]).scenario.commanders!.sides[1]).toBeNull();
    expect(prepare(jobs[9]).scenario.commanders!.sides[0]).toBeNull();
  });
  it('records timeouts with their real state, replays and preserves counts', () => {
    const jobs = design().slice(12, 15);
    const a = runRelease(jobs[0], 40);
    expect(a.winner).toBe(-1);
    expect(a.breach).toBeNull();
    expect(a.digest).toBe(runRelease(jobs[0], 40).digest);
    expect(a.sides).toEqual([
      [1130, 0, 0, 0],
      [900, 0, 0, 0],
    ]);
    const b = runRelease(jobs[1], 40);
    expect(b.input).toBe(a.input);
    expect(b.digest).not.toBe(a.digest);
    expect(b.breach).toBe(0);
  });
});

describe('paired inference', () => {
  const results = (w: number[]) => w.map((winner, seed) => ({ winner, seed }));
  it('uses exact discordant pairs, including the zero-discordance case', () => {
    expect(exactSign(0, 0)).toBe(1);
    expect(exactSign(5, 1)).toBeCloseTo(14 / 64, 12);
    expect(exactSign(32, 0)).toBeCloseTo(2 ** -31, 14);
    expect(exactSign(13, 13)).toBeCloseTo(1, 12);
    expect(() => exactSign(1, -1)).toThrow();
    const a = results([1, 0, 1, 2, -1, 1]),
      b = results([1, 0, 0, 0, 1, 2]);
    expect(paired(a, b.reverse())).toMatchObject({ both: 1, neither: 2, gains: 2, losses: 1, delta: 1 / 6 });
    expect(tally(a)).toMatchObject({ rate: 0.5, draws: 1, timeouts: 1 });
    expect(() => paired(a, b.slice(1))).toThrow();
    expect(() => paired(a, [...b.slice(1), { winner: 0, seed: 75 }])).toThrow();
    expect(() => tally([...a, a[0]])).toThrow();
  });
  it('requires an absolute advantage and an increase over the open control', () => {
    const perfect = results(Array(64).fill(1)),
      none = results(Array(64).fill(0));
    expect(advantage(perfect, none).decision).toBe('supported');
    expect(advantage(perfect, perfect).decision).toBe('not demonstrated');
    expect(advantage(perfect, results(Array(64).fill(2))).decision).toBe('inconclusive');
    expect(wilson(0, 10)[1]).toBeCloseTo(0.277533, 5);
    expect(wilson(1, 1)[1]).toBe(1);
    expect(() => wilson(10, 0)).toThrow();
    expect(median([3, 1, 8, 6])).toBe(4.5);
    expect(median([])).toBeNull();
  });
});

describe('portable native fixture', () => {
  it('rejects malformed, extended or executable inputs and round trips a recipe', () => {
    const a = recipe(99, 'gate');
    expect(arena(readRecipe(JSON.parse(JSON.stringify(a))))).toEqual(arena(a));
    for (const bad of [
      null,
      { ...a, mode: 'script' },
      { ...a, seed: 0 },
      { ...a, seed: 2 ** 31 },
      { ...a, interrupt: 2 },
      { ...a, extra: 'code' },
    ])
      expect(() => readRecipe(bad)).toThrow();
    const jobs = courtDesign(32);
    expect(new Set(jobs.map(id)).size).toBe(520);
    expect(jobs.filter((j) => j.repeat === 1)).toHaveLength(8);
    expect(jobs.filter((j) => j.engine === 'recoil')).toHaveLength(292);
  });
  it('mirrors every slot while retaining lateral jitter and group identity', () => {
    const a = arena(recipe()),
      b = arena(recipe(207, 'intact', { mirror: true }));
    for (const [i, actor] of a.actors.entries()) {
      expect(b.actors[i]).toEqual({
        ...actor,
        x: -actor.x,
        dx: actor.dx === 0 ? expect.any(Number) : -actor.dx,
      });
    }
    const actual = new BrowserArena(a).sample();
    expect(actual.map((p) => [p.x, p.z])).toEqual(a.actors.map((p) => [p.x, p.z]));
  });
  it('rejects missing native telemetry before scoring it as a draw', () => {
    expect(() => auditNative(recipe(), [])).toThrow(/fixture/);
    expect(() => auditNative(recipe(), ['START 48 30 207 intact'])).toThrow(/Missing position/);
    expect(() => auditNative(recipe(), ['START 48 30 207 intact', 'P 0 0 0,0,0,10,1,-1,0,0,0'])).toThrow(
      /missing script/,
    );
  });
  it('masks the closed gate and tests both faces of an oblique aperture', () => {
    const g = arena(recipe());
    expect(clear(g, 59, 0, -100, 0, -250)).toBe(false);
    expect(clear(g, 60, 0, -100, 0, -250)).toBe(true);
    expect(clear(g, 60, 180, -150, 0, -210)).toBe(false);
    expect(clear(g, 60, 0, -210, 180, -150)).toBe(false);
    expect(clear(g, 60, 0, -110, 90, -110)).toBe(true);
  });
  it('counts an intermediate color-disc crossing, tangency and relative motion', () => {
    expect(crossing(-60, 0, 120, 0, 10)).toBeCloseTo(5 / 12);
    expect(crossing(-60, 10, 120, 0, 10)).toBe(0.5);
    expect(crossing(-60, 11, 120, 0, 10)).toBe(2);
    expect(crossing(-60, 0, 20, 0, 10)).toBe(2);
    expect(crossing(2, 3, 0, 0, 8)).toBe(0);
    expect(crossing(-100, 0, 60 - -60, 0, 10)).toBe(0.75);
  });
  it('resolves the first piece crossed regardless of array order, direction or map origin', () => {
    for (const [ox, oz, direction] of [
      [0, 0, 1],
      [-480, -700, 1],
      [300, -250, -1],
    ]) {
      const g = arena(recipe(207, 'open', { protection: false })),
        s = start(g);
      s.previous[24] = { x: ox, z: oz + 140 * direction, fx: 0, fz: 100, seen: true };
      s.previous[25] = { x: ox - 50, z: oz + 80 * direction, fx: 0, fz: 100, seen: true };
      s.lights = [{ source: 12, x: ox, z: oz, toX: ox, toZ: oz + 160 * direction }];
      const next = s.previous.map((p) => ({ ...p }));
      next[25].x += 100;
      observeFrame(g, s, next);
      const tags = s.events.filter((e) => e.kind === 'dim' && e.who === 12);
      expect(tags.map((e) => e.other)).toEqual([25]);
    }
  });
  it('forgets a lost contact without updating its position while it is hidden', () => {
    const g = arena(recipe(207, 'open')),
      s = start(g),
      poses = s.previous.map((p) => ({ ...p }));
    poses[36] = { x: 0, z: -120, fx: 0, fz: 100, seen: true };
    observeFrame(g, s, poses);
    expect(s.players[36].known).toBe(true);
    for (let tick = 1; tick <= 15; tick++) {
      const next = poses.map((p) => ({ ...p }));
      next[36].seen = false;
      next[36].x = tick * 21;
      observeFrame(g, s, next);
      if (tick === 1) expect(s.events.some((e) => e.kind === 'lost')).toBe(true);
      if (tick < 15) expect(s.intents[3]).toMatchObject({ kind: 'remember', x: 0, z: -120 });
    }
    expect(s.events.some((e) => e.kind === 'expire')).toBe(true);
    expect(s.intents[3].kind).not.toBe('remember');
    expect(s.players[36].lastZ).toBe(0);
  });
  it('does not refill early, and restarts the two-second clock if the group leaves', () => {
    const g = arena(recipe(207, 'open')),
      s = start(g),
      poses = s.previous.map((p) => ({ ...p }));
    for (const p of s.players.slice(12, 18)) p.charges = 0;
    for (let tick = 0; tick <= 16; tick++) {
      const next = poses.map((p) => ({ ...p }));
      if (tick === 5) for (const p of next.slice(12, 18)) p.z -= 300;
      observeFrame(g, s, next);
      expect(s.players[12].charges).toBe(tick < 16 ? 0 : 2);
    }
    expect(s.events.some((e) => e.kind === 'restored')).toBe(true);
  });
  it('makes protection depend on the prior ward pose and the incoming color', () => {
    function block(facing: number, protection: boolean) {
      const g = arena(recipe(207, 'open', { protection })),
        s = start(g);
      const poses = s.previous.map((p) => ({ ...p }));
      poses[12] = { x: 0, z: -200, fx: 0, fz: -100, seen: true };
      poses[24] = { x: 0, z: -400, fx: 0, fz: facing, seen: true };
      observeFrame(g, s, poses);
      expect(s.players[12].charges).toBe(1);
      observeFrame(g, s, poses);
      expect(s.players[12].charges).toBe(1);
      return s.events.some((e) => e.kind === 'block' && e.who === 24);
    }
    expect(block(100, true)).toBe(true);
    expect(block(-100, true)).toBe(false);
    expect(block(100, false)).toBe(false);
  });
  it('repeats a full contest including recall, recovery, depleted stocks and a decision', () => {
    const r = recipe(),
      a = measure(r, browserMatch(r)),
      b = measure(r, browserMatch(r));
    expect(a).toEqual(b);
    expect(a).toMatchObject({ early: 0, wall: 0, entered: 24, counts: { end: 1, recall: 2, unlocked: 1 } });
    expect(a.recovered).toBeGreaterThan(0);
    for (const event of ['return', 'refill', 'empty', 'restored', 'ward', 'expire', 'regain'])
      expect(a.counts[event]).toBeGreaterThan(0);
  });
  it('a fully sealed direct order cannot enter, sense inside or score for visitors', () => {
    const r = recipe(207, 'sealed'),
      v = measure(r, browserMatch(r));
    expect(v).toMatchObject({ early: 0, wall: 0, firstSeen: -1, entered: 0, score: [0, 60], winner: 1 });
    expect(v.counts.light).toBeUndefined();
  });
});
