import { describe, it, expect } from 'vitest';
import {
  BattleSimulation,
  controlPoints,
  inZone,
  newScore,
  scoreTick,
  zoneQuorum,
} from '@battlelab/simulation-core';
import {
  profileGame,
  SUPPLY_ORDERS,
  SUPPLY_POSTS,
  validateScenario,
  parseScenarioJson,
  serializeScenario,
} from '@battlelab/scenario-schema';
import { supplyPost } from '../packages/simulation-core/src/v3/supply.js';
import { directivesFor } from '../packages/simulation-core/src/v3/chain/general.js';
import { chainBoard } from '../packages/simulation-core/src/v3/chain/board.js';
import { fairGeneralView } from '../packages/simulation-core/src/v3/generalView.js';
import { boards, newGame, modeOptions } from '../apps/web/src/battleSetup.js';
import { presetLink, readLaunch } from '../apps/web/src/missionLinks.js';
import { MissionMap } from '../apps/web/src/missionMap.js';
import { planSummary } from '../apps/web/src/command/commandTree.js';
import { LiveMapController } from '../apps/web/src/livemap/LiveMapController.js';
import { MatchContinuityAdapter } from '../apps/web/src/continuity/MatchContinuityAdapter.js';

const source = () => profileGame('v4_supply_lines')!;
function setup() {
  const m = source().mission!;
  const score = newScore(m);
  score.present = [1500, 1500];
  return { score, m };
}
describe('Supply Lines', () => {
  it('keeps opposing plans and destinations out of both player views', () => {
    const w = new BattleSimulation(source(), false);
    for (let i = 0; i < 20; i++) w.step();
    const s = w.mission!.current.generalDecision!.sides;
    const live = new LiveMapController();
    for (const i of [0, 1] as const) s[i].goal = 'private-' + i;
    expect(planSummary(w, null, String)).toMatch(/private-0[\s\S]+private-1/);
    for (const side of [0, 1] as const) {
      const summary = planSummary(w, side, String);
      expect(summary).toContain('private-' + side);
      expect(summary).not.toContain('private-' + (1 - side));
      const { groups } = live.buildSnapshot(w, 'all', side);
      expect(groups).toHaveLength(20);
      for (const g of groups) expect(g.goalX !== undefined).toBe(g.armyId === side);
      expect(live.buildSnapshot(w, side, side).groups).toHaveLength(10);
    }
    expect(live.buildSnapshot(w, 'all').groups.every((g) => g.goalX !== undefined)).toBe(true);
  });
  it('keeps the five prices legible on the command map and an opponent route hidden', () => {
    const w = new BattleSimulation(source(), false);
    for (const [width, height] of [
      [640, 292],
      [720, 360],
    ]) {
      const labels: Array<[string, number, number]> = [],
        marks: Array<[number, number, number]> = [];
      let routes = 0;
      const context = new Proxy(
        {
          measureText: (text: string) => ({ width: text.length * 10 }),
          fillText: (text: string, x: number, y: number) => labels.push([text, x, y]),
          arc: (x: number, y: number, r: number) => marks.push([x, y, r]),
          setLineDash: (line: number[]) => {
            if (line.length) routes++;
          },
        },
        { get: (target, prop) => Reflect.get(target, prop) ?? (() => {}) },
      );
      const map = new MissionMap(
        { width, height, getContext: () => context } as unknown as HTMLCanvasElement,
        () => {},
      );
      map.paint(w, 10, 0);
      expect(routes).toBe(0);
      expect(labels.map((t) => t[0])).toEqual([
        'West 0.8',
        'Center 1.2',
        'East 0.8',
        'South 0.8',
        'North 0.8',
      ]);
      for (const [text, x, y] of labels) {
        const half = text.length * 5 + 6;
        expect(x).toBeGreaterThanOrEqual(half);
        expect(x).toBeLessThanOrEqual(width - half);
        expect(y).toBeGreaterThanOrEqual(12);
        expect(y).toBeLessThanOrEqual(height - 12);
        expect(
          marks.filter(
            ([a, b, r]) =>
              Math.hypot(Math.max(0, Math.abs(x - a) - half), Math.max(0, Math.abs(y - b) - 12)) <= r,
          ),
        ).toEqual([]);
      }
      map.paint(w, 10, 1);
      expect(routes).toBe(1);
    }
  });
  it('round-trips as a named setup and drops the network on a change of objective', async () => {
    const g = source(),
      b = boards.find((b) => b.id === g.id)!;
    expect(g.formations.reduce((n, f) => n + f.count, 0)).toEqual(3000);
    expect(g.mission).toMatchObject({
      seconds: 180,
      sustain: 460,
      supply: 'lines-v1',
      kind: 'control',
      scoring: 'cumulative',
    });
    expect(await readLaunch(new URL(presetLink('https://example.test/', g)!))).toEqual(g);
    expect(newGame(b, ['default', 'default'], 'authored').mission).toEqual(g.mission);
    for (const mode of modeOptions(b, g).keys())
      if (mode !== 'authored')
        expect(newGame(b, ['default', 'default'], mode).mission?.supply).toBeUndefined();
    for (const edit of [
      { radius: 41 },
      { supply: 'version2' },
      { kind: 'hold' },
      { scoring: 'continuous' },
      { district: true },
      { sustain: 901 },
    ])
      expect(validateScenario({ ...g, mission: { ...g.mission, ...edit } }).ok).toBe(false);
    const old = profileGame('v3_contested_ridge')!;
    old.mission!.orders = [{ tick: 1, group: 'side0_1', order: 'supply-west' }];
    expect(validateScenario(old).ok).toBe(false);
    expect(newScore(old.mission).supply).toBeUndefined();
  });
  it('credits the physical circle only, at most once per member', () => {
    const { score } = setup();
    expect(score.zones).toHaveLength(5);
    for (const [i, p] of SUPPLY_POSTS.entries()) {
      const zone = score.zones[i];
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const x = p.x + dx * p.radius,
          z = p.z + dz * p.radius;
        expect(supplyPost(x, z)).toBe(i);
        expect(score.zones.filter((other) => inZone(other, x, z))).toEqual([zone]);
        expect(inZone(zone, x + dx * 0.01, z + dz * 0.01)).toBe(false);
      }
    }
  });
  it('checks quorum, the strict lead, both clocks and the home depot on every tick', () => {
    const { score: s, m } = setup();
    expect(zoneQuorum(s)).toBe(60);
    s.zones[0].inside = [59, 0];
    s.zones[2].inside = [0, 60];
    s.zones[1].inside = [110, 100];
    s.zones[3].inside = [0, 100];
    s.zones[4].inside = [90, 0];
    scoreTick(s, m, [1500, 1500], 1);
    expect(s.zones.map((z) => z.leader)).toEqual([-1, -1, 1, 1, 0]);
    expect(s.supply).toMatchObject({ rate: [16, 32], connectedTicks: [0, 0], remainder: [16, 12] });
    s.zones[1].inside = [111, 100];
    s.zones[3].inside = [60, 0];
    s.zones[4].inside = [0, 60];
    scoreTick(s, m, [1500, 1500], 2);
    expect(s.supply).toMatchObject({ rate: [60, 48], connectedTicks: [1, 1], remainder: [16, 0] });
    expect(s.controlTicks).toEqual([3, 4]);
    s.zones[3].inside = [60, 60];
    scoreTick(s, m, [1500, 1500], 3);
    expect(s.supply).toMatchObject({ rate: [24, 48], connectedTicks: [1, 2] });
    expect(s.leader).toBe(1);
  });
  it('accounts for fractional income through 1199/1200 and 2399/2400 and settles visible points', () => {
    const { score: s, m } = setup();
    m.sustain = 720;
    s.zones[1].inside = [75, 0];
    s.zones[2].inside = [0, 75];
    s.zones[3].inside = [75, 0];
    s.zones[4].inside = [0, 75];
    const ledger = [0, 0];
    for (let tick = 1; tick <= 3600; tick++) {
      const pay = tick < 1200 ? [60, 48] : tick < 2400 ? [45, 66] : [66, 51];
      scoreTick(s, m, [1500, 1500], tick);
      for (let i = 0; i < 2; i++) ledger[i] += pay[i];
      if ([1199, 1200, 2399, 2400, 3600].includes(tick)) {
        expect(s.supply?.rate).toEqual(pay);
        expect(s.controlTicks).toEqual(ledger.map((n) => Math.floor(n / 20)));
        expect(s.supply?.remainder).toEqual(ledger.map((n) => n % 20));
      }
    }
    expect(controlPoints(s.controlTicks!)).toEqual([513, 495]);
    expect(s.winner).toEqual(0);
    const t = setup().score;
    t.peak = [75, 75];
    t.controlTicks = [9199, 9199];
    t.zones[1].inside = [75, 0];
    t.zones[2].inside = [0, 75];
    t.supply!.remainder = [0, 18];
    scoreTick(t, m, [1500, 1500], 3600);
    expect(t.winner).toBe(2);
    expect(t.reason).toBe('level-time');
  });
  it('uses the same legal choices under a hidden enemy change and different phase priorities', () => {
    const w = new BattleSimulation(source(), false),
      s = w.mission!.current;
    while (w.tick < 19) w.step();
    function plans(at: number) {
      const b = chainBoard(w, s, fairGeneralView(w, 0));
      b.v.tick = at;
      return directivesFor(b);
    }
    const expected = plans(1220);
    for (const f of w.formations.filter((f) => f.armyId === 1)) {
      f.centroidX += 100;
      f.aliveCount = 3;
    }
    expect(plans(1220)).toEqual(expected);
    const late = plans(2420);
    expect(late.map((o) => [o.id, o.focus, o.transfers])).toEqual(
      expected.map((o) => [o.id, o.focus, o.transfers]),
    );
    const push = (rows: typeof late, i: number) => rows.find((o) => o.id === 'press' && o.focus === i)!.score;
    expect(push(expected, 0)).toBeGreaterThan(push(late, 0));
    expect(push(late, 1)).toBeGreaterThan(push(expected, 1));
  });
  it('supports five simultaneous player destinations, trained actors, recovery and portable replay', () => {
    const game = source();
    game.mission!.generals = ['neon-45-v1', 'neon-113-v2'];
    const w = new BattleSimulation(game, false);
    const adapter = new MatchContinuityAdapter();
    expect(adapter.describeCapabilities(w).legalDirectives).toEqual(
      expect.arrayContaining([...SUPPLY_ORDERS]),
    );
    expect(w.mission!.queue(w, 0, 'plaza-d')).toBe(false);
    SUPPLY_ORDERS.forEach((o, i) => expect(w.mission!.queue(w, i, o)).toBe(true));
    while (w.tick < 21) w.step();
    const s = w.mission!.current;
    for (const [i, p] of SUPPLY_POSTS.entries())
      expect(s.groups[i]).toMatchObject({ lock: 'join', post: i, goalX: p.x, goalZ: p.z });
    for (const h of s.generalDecision!.sides) {
      expect(h.chain?.commanders).toHaveLength(5);
      expect(h.neuralFallback).toBe(false);
    }
    const replay = parseScenarioJson(serializeScenario(w.scenario)).value!;
    const a = new BattleSimulation(replay, false),
      b = new BattleSimulation(replay, false);
    const saved = structuredClone(w.captureSnapshot());
    b.resumeMission(structuredClone(saved));
    for (const change of [
      { phase: 1 },
      { rate: [999, 0] },
      { remainder: [1, 20] },
      { connectedTicks: [99, 0] },
    ]) {
      const corrupt = structuredClone(saved);
      Object.assign(corrupt.mission!.score.supply!, change);
      expect(() => b.resumeMission(corrupt)).toThrow(/checkpoint/);
    }
    for (const sim of [a, b, w]) while (sim.tick < 131) sim.step();
    expect(a.getStateDigest()).toBe(w.getStateDigest());
    expect(b.getStateDigest()).toBe(w.getStateDigest());
    expect(w.formations[4].centroidZ).toBeLessThan(154);
    expect(
      new BattleSimulation(profileGame('v3_contested_ridge')!, false).mission!.current.score.zones,
    ).toHaveLength(1);
  }, 90000);
});
