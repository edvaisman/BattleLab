import { describe, expect, it } from 'vitest';
import { Recorder } from '@battlelab/analytics';
import {
  createMission,
  parseScenarioJson,
  serializeScenario,
  validateScenario,
  type Mission,
} from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  controlPoints,
  controlWindow,
  newScore,
  scoreTick,
  zoneQuorum,
  type Pair,
} from '@battlelab/simulation-core';
import { boards, catalog, loadGame, newGame, sideCount } from '../apps/web/src/battleSetup.js';
import { missionLink, pairedLink, presetLink, readLaunch } from '../apps/web/src/missionLinks.js';
import { checkpoint, validCheckpoint } from '../apps/web/src/recovery.js';
import { drain, request, review, schedule } from '../packages/simulation-core/src/v3/schedule.js';
import { fairGeneralView } from '../packages/simulation-core/src/v3/generalView.js';
import { contestPlans } from '../packages/simulation-core/src/v3/contestPlans.js';

const base = 'https://example.test/BattleLab/';
const market = () => loadGame('v3_district')!;
function contest(kind: 'plazas' | 'control', target: number, seconds = 150) {
  const m: Mission = { ...market().mission!, kind, seconds, sustain: target };
  const s = newScore(m);
  s.present = [100, 100];
  let tick = 0;
  const advance = (ticks: number, ...zones: Pair[]) => {
    expect(zones.length).toBe(s.zones.length);
    s.zones.forEach((z, i) => (z.inside = zones[i]));
    s.inside = [zones.reduce((n, z) => n + z[0], 0), zones.reduce((n, z) => n + z[1], 0)];
    for (let i = 0; i < ticks; i++) scoreTick(s, m, [100, 100], ++tick);
  };
  return { s, m, advance, points: () => controlPoints(s.controlTicks!) };
}

describe('Cumulative objective scoring', () => {
  it('keeps partial seconds through a tie, an empty interval and a change of control', () => {
    const { s, advance, points } = contest('control', 2);
    advance(10, [30, 0]);
    advance(20, [22, 20]);
    advance(20, [0, 0]);
    advance(20, [0, 20]);
    advance(10, [21, 0]);
    expect(points()).toEqual([1, 1]);
    expect(s.held).toBe(10);
    advance(19, [20, 0]);
    expect(s.winner).toBe(-1);
    advance(1, [20, 0]);
    expect([s.winner, s.reason, points()]).toEqual([0, 'control-target', [2, 1]]);
    advance(10, [0, 40]);
    expect(points()).toEqual([2, 1]);
  });
  it('scores each established square independently for both sides, including a 2–2 split', () => {
    const { s, advance, points } = contest('plazas', 480);
    expect(zoneQuorum(s)).toBe(5);
    advance(20, [60, 0], [4, 0], [0, 6], [0, 6]);
    expect(points()).toEqual([1, 2]);
    advance(20, [60, 0], [5, 0], [0, 6], [0, 6]);
    expect(points()).toEqual([3, 4]);
    expect(s.leader).toBe(-1);
    advance(20, [22, 20], [0, 0], [6, 0], [5, 4]);
    expect(points()).toEqual([5, 4]);
    expect(s.claims).toEqual([2, 0]);
    expect(s.leader).toBe(0);
    s.present = [40, 40];
    expect(zoneQuorum(s)).toBe(2);
  });
  it('cannot award the default target for a 56-second or a 119-second sweep, on either side', () => {
    for (const side of [0, 1] as const) {
      const { s, advance, points } = contest('plazas', 480);
      const z: Pair = side ? [0, 20] : [20, 0];
      advance(56 * 20, z, z, z, z);
      expect(s.winner).toBe(-1);
      advance((120 - 56) * 20 - 1, z, z, z, z);
      expect(s.winner).toBe(-1);
      expect(points()[side]).toBe(479);
      advance(1, z, z, z, z);
      expect([s.winner, s.reason]).toEqual([side, 'control-target']);
    }
  });
  it('awards both sides on the last tick, compares displayed points and has no hidden tiebreak', () => {
    const same = contest('plazas', 4);
    same.advance(40, [30, 0], [30, 0], [0, 20], [0, 20]);
    expect([same.points(), same.s.winner, same.s.reason]).toEqual([[4, 4], 2, 'level-time']);
    const deadline = contest('control', 10, 10);
    deadline.advance(40, [20, 0]);
    deadline.advance(121, [0, 0]);
    deadline.advance(39, [0, 20]);
    expect([deadline.points(), deadline.s.winner, deadline.s.reason]).toEqual([[2, 1], 0, 'control-time']);
    const tied = contest('control', 10, 10);
    tied.advance(39, [20, 0]);
    tied.advance(141, [0, 0]);
    tied.advance(20, [0, 20]);
    expect([tied.points(), tied.s.winner, tied.s.reason]).toEqual([[1, 1], 2, 'level-time']);
    const empty = contest('control', 10, 10);
    empty.advance(200, [0, 0]);
    expect([empty.s.winner, empty.s.reason]).toEqual([2, 'empty']);
  });
  it('can end a genuinely unopposed match without an artificial minimum duration', () => {
    const { s, advance } = contest('plazas', 480);
    s.present = [0, 20];
    advance(5, [0, 0], [0, 0], [0, 0], [0, 0]);
    expect(s.winner).toBe(-1);
    advance(1, [0, 0], [0, 4], [0, 0], [0, 0]);
    expect([s.winner, s.reason]).toEqual([1, 'alone']);
  });
  it('counts a live rally but stops waiting for a permanently withdrawn team to walk off the map', () => {
    const game = loadGame('neon_salt_plain_standard')!;
    const world = new BattleSimulation(game, false);
    const { score, groups } = world.mission!.current;
    let observedRally = false;
    while (world.winnerArmyId < 0 && world.tick < game.mission!.seconds * 20) {
      world.step();
      const remaining: Pair = [0, 0];
      for (const f of world.formations) {
        const rally = groups[f.index].rally!;
        if (rally.phase === 'withdrawn') continue;
        if (rally.phase !== 'none' && f.aliveCount) observedRally = true;
        remaining[f.armyId] += f.aliveCount;
      }
      if (score.present[0] !== remaining[0] || score.present[1] !== remaining[1])
        expect(score.present, 'tick ' + world.tick).toEqual(remaining);
    }
    expect(observedRally).toBe(true);
    expect(score.reason).toBe('alone');
    expect(world.formations.some((f) => f.armyId !== score.winner && f.aliveCount > 0)).toBe(true);
    expect(score.claims[score.winner === 0 ? 0 : 1]).toBe(1);
  });
  it('uses the live rival scoring rate in the arrival estimate', () => {
    const { s, m, advance } = contest('plazas', 480, 420);
    advance(100, [0, 5], [0, 5], [0, 5], [0, 5]);
    expect(controlWindow(s, m, 0, 100)).toBe(115 * 20);
    advance(20, [6, 0], [6, 0], [0, 5], [0, 5]);
    expect(controlWindow(s, m, 0, 120)).toBe(229 * 20);
  });
});

describe('Contest setup, links and replay', () => {
  it('publishes a matched district while keeping the earlier 1,200 vs 800 setup and its 20-second clock loadable', async () => {
    const board = boards.find((b) => b.id === 'v3_district')!;
    const fresh = newGame(board, ['default', 'default'], 'authored');
    expect([sideCount(fresh, 0), sideCount(fresh, 1)]).toEqual([1000, 1000]);
    expect(fresh.formations.reduce((n, f) => n + (f.platforms ?? 0), 0)).toBe(60);
    expect(fresh.mission).toMatchObject({ kind: 'plazas', scoring: 'cumulative', sustain: 480 });
    const url = new URL(presetLink(base, fresh)!);
    expect(url.searchParams.get('contest')).toBe('points');
    const original = await readLaunch(new URL(base + '?mission=district&engine=command&generals=fair.fair'));
    expect([sideCount(original!, 0), sideCount(original!, 1)]).toEqual([1200, 800]);
    expect(original!.mission?.sustain).toBe(20);
    expect(original!.mission?.scoring).toBeUndefined();
    const legacy = newScore(original!.mission);
    expect(legacy.controlTicks).toBeUndefined();
    expect(newGame(board, ['default', 'default'], 'deathmatch').mission?.scoring).toBeUndefined();
    expect(newGame(board, ['default', 'default'], 'hold').mission).toMatchObject({ sustain: 20 });
    await expect(readLaunch(new URL(base + '?mission=district&contest=unknown'))).rejects.toThrow();
  });
  it('preserves original links and fixes the four documented peer rosters on fresh starts', async () => {
    for (const [id, n, lost] of [
      ['league_games', 192, 72],
      ['reed_crossing', 192, 72],
      ['valley_seals', 184, 72],
      ['lantern_relay', 120, 48],
    ] as const) {
      const fresh = loadGame('neon_' + id)!;
      const old = (await readLaunch(new URL(base + '?mission=' + fresh.id)))!;
      expect([sideCount(fresh, 0), sideCount(fresh, 1)]).toEqual([n, n]);
      expect([sideCount(old, 0), sideCount(old, 1)]).toEqual([n + lost, n - lost]);
      expect(old.mission?.scoring).toBeUndefined();
      expect(old.mission?.sustain).toBe(15);
      expect((await readLaunch(new URL(await missionLink(base, old))))!.formations).toEqual(old.formations);
      expect(fresh.formations.every((f) => f.armyId === Number(f.z < 0))).toBe(true);
    }
  });
  it('defaults only new symmetric goals to cumulative scoring, preserves manual targets, and validates custom links', async () => {
    for (const item of catalog) {
      const g = loadGame(item.id)!;
      const m = g.mission;
      if (!m) continue;
      if (m.kind === 'control' || m.kind === 'plazas') {
        expect(m.scoring, item.id).toBe('cumulative');
        if (item.id === 'v4_supply_lines') {
          expect(m).toMatchObject({ kind: 'control', supply: 'lines-v1', sustain: 460, seconds: 180 });
        } else {
          expect(m.supply, item.id).toBeUndefined();
          expect(m.sustain, item.id).toBe(m.kind === 'plazas' ? 480 : 120);
        }
      } else expect(m.scoring, item.id).toBeUndefined();
    }
    const supply = loadGame('v4_supply_lines')!;
    supply.mission!.sustain = 370;
    expect(presetLink(base, supply)).toBeNull();
    expect((await readLaunch(new URL(await missionLink(base, supply))))?.mission).toEqual(supply.mission);
    const g = loadGame('neon_four_bells_standard')!;
    const pair = pairedLink(base, g)!;
    expect((await readLaunch(new URL(pair.href)))!.mission?.scoring).toBe('cumulative');
    g.mission!.sustain = 37;
    expect(pairedLink(base, g)).toBeUndefined();
    const link = await missionLink(base, g);
    expect((await readLaunch(new URL(link)))!.mission!.sustain).toBe(37);
    const legacy = createMission('district');
    expect(parseScenarioJson(serializeScenario(legacy)).value?.mission?.scoring).toBeUndefined();
    for (const invalid of [
      { scoring: 'unknown' },
      { kind: 'hold' },
      { engine: undefined, generals: undefined },
      { sustain: 1681 },
      { kind: 'control', sustain: 421 },
    ]) {
      expect(validateScenario({ ...g, mission: { ...g.mission, ...invalid } }).ok).toBe(false);
    }
  });
  it('carries both clocks through a real Worker-style checkpoint and the movement recording', () => {
    const game = loadGame('neon_reed_crossing')!;
    const w = new BattleSimulation(game, false),
      recorder = new Recorder(w);
    while (w.tick < 1700 && w.winnerArmyId === -1) {
      w.step();
      recorder.capture(w);
    }
    const saved = checkpoint(w);
    expect(validCheckpoint(saved)).toBe(true);
    const tally = w.mission!.current.score.controlTicks!;
    expect(Math.max(...tally)).toBeGreaterThan(0);
    const view = fairGeneralView(w, 1);
    expect(view.contest?.own).toBe(tally[1]);
    expect(view.contest?.other).toBe(tally[0]);
    expect(view.other.inside).toBe(0);
    const restored = new BattleSimulation(saved.scenario, false);
    restored.resumeMission(saved.snapshot);
    while (w.winnerArmyId === -1 && w.tick < 3000) {
      restored.step();
      w.step();
      recorder.capture(w);
    }
    expect(w.tick).toBeGreaterThanOrEqual(2400);
    expect(w.getStateDigest()).toBe(restored.getStateDigest());
    expect(recorder.export(w).frames.at(-1)!.points).toEqual(controlPoints(tally));
  }, 30000);
});

describe('Orders for a points game', () => {
  function viewWithReserve() {
    const w = new BattleSimulation(market(), false);
    const state = w.mission!.current;
    const v = fairGeneralView(w, 0);
    const reserve = v.groups.find((g) => g.relation === 'own' && g.heldBack && g.post === 2);
    if (!reserve || reserve.relation !== 'own') throw Error('Expected a reserve at the third post');
    v.tick = 1000;
    v.groups = [reserve];
    reserve.energy = 1;
    reserve.x = v.zones[2].x;
    reserve.z = 70;
    for (const [i, z] of v.zones.entries()) {
      z.leader = i === 2 ? 'other' : 'own';
      z.own = i === 2 ? 0 : 100;
    }
    v.own.claims = 3;
    v.other.claims = 1;
    v.contest!.arrivalWindow = 1800;
    return { w, state, v, reserve, review: () => contestPlans(w, state, v).filter((p) => p.id !== 'keep') };
  }
  it('values a reachable fourth square and never assigns unlinked support to an independent team', () => {
    const { v, reserve, review } = viewWithReserve();
    expect(review()[0]?.assignments).toMatchObject([
      {
        groupId: reserve.id,
        task: 'secure',
        post: 2,
        releaseReserve: true,
        partner: -1,
      },
    ]);
    expect(v.zones[2].other).toBe(0);
    expect(reserve.heldBack).toBe(true);
    reserve.locked = true;
    expect(review()).toEqual([]);
    reserve.locked = false;
    v.contest!.arrivalWindow = 40;
    expect(review()).toEqual([]);
  });
  it('allows an existing relief order time to arrive, then reconsiders a stalled trip', () => {
    const { v, reserve, review } = viewWithReserve();
    const relief = {
      ...reserve,
      id: 'on-the-way',
      index: 2,
      heldBack: false,
      assignment: 'secure' as const,
      lastAssigned: v.tick - 100,
      z: 50,
      energy: 0.3,
    };
    v.groups.push(relief);
    expect(review()).toEqual([]);
    relief.stalled = true;
    expect(review()[0].assignments[0].groupId).toBe(reserve.id);
  });
  it('keeps a scoring post staffed and protects a manual order from reassignment', () => {
    const { v, reserve, review } = viewWithReserve();
    reserve.heldBack = false;
    reserve.assignment = 'secure';
    reserve.post = 3;
    reserve.inside = reserve.people;
    v.zones[3].own = reserve.people;
    expect(review()).toEqual([]);
    v.zones[3].own += v.contest!.minimum;
    expect(review()[0].assignments[0].post).toBe(2);
    reserve.locked = true;
    expect(review()).toEqual([]);
  });
});

describe('Shared scheduling', () => {
  it('gives mirrored approaches the same path, including half-cell ties, under both clocks', () => {
    const game = market();
    const earlier = new BattleSimulation(createMission('district'), false);
    expect(earlier.terrain.blocks.filter((b) => b.halfX === 22)).toHaveLength(2);
    for (const clock of ['cumulative', 'continuous'] as const) {
      game.mission!.scoring = clock;
      if (clock === 'continuous') game.mission!.sustain = 20;
      const w = new BattleSimulation(game, false);
      const t = w.terrain;
      expect(t.blocks).toHaveLength(24);
      const flip = (c: number) => (c % t.cols) + (t.rows - 1 - Math.floor(c / t.cols)) * t.cols;
      for (const f of w.deployment.formations.filter((g) => g.armyId === 0)) {
        const g = w.mission!.current.groups[w.formations.findIndex((a) => a.id === f.id)];
        const path = t.traceRoute(f.x, f.z, g.goalX, g.goalZ);
        expect(path.length).toBeGreaterThan(0);
        expect(t.traceRoute(f.x, -f.z, g.goalX, -g.goalZ)).toEqual(path.map(flip));
      }
      expect(w.mission!.current.score.controlTicks !== undefined).toBe(clock === 'cumulative');
    }
  });
  it('shares equal-age route slots, retains old work and lends unused capacity', () => {
    const roster = [0, 0, 0, 1, 1, 1].map((armyId) => ({ armyId: armyId as 0 | 1 }));
    const q = schedule(6),
      seen: number[] = [];
    for (const i of [0, 1, 2, 3, 4, 5]) request(q, i, i === 5 ? 2 : 1);
    drain(q, 2, (i) => seen.push(i), 2, roster);
    expect(seen).toEqual([0, 3]);
    drain(q, 3, (i) => seen.push(i), 3, roster);
    expect(seen).toEqual([0, 3, 4, 1, 2]);
    expect(q.jobs).toEqual([5]);
    drain(q, 4, (i) => seen.push(i), 2, roster);
    expect(q.jobs).toEqual([]);
    const times: number[] = [];
    for (let tick = 1; tick <= 10; tick++) review(q, tick, (id) => (times[id] = tick), 8, roster);
    expect(times).toEqual([1, 2, 3, 1, 2, 3]);
  });
  it('keeps the same spawn data and first route grants when a file lists the other side first', () => {
    const g = market(),
      left = new BattleSimulation(g, false);
    g.formations.sort((a, b) => b.armyId - a.armyId);
    const right = new BattleSimulation(g, false);
    for (let i = 0; i < 35; i++) {
      left.step();
      right.step();
    }
    for (const a of left.formations) {
      const b = right.formations.find((f) => f.id === a.id)!;
      expect(a.movement.traceTick, a.id).toBe(b.movement.traceTick);
      expect(left.hp.slice(a.startAgentIdx, a.startAgentIdx + a.initialCount)).toEqual(
        right.hp.slice(b.startAgentIdx, b.startAgentIdx + b.initialCount),
      );
      expect(left.kinematicsA.slice(4 * a.startAgentIdx, 4 * (a.startAgentIdx + a.initialCount))).toEqual(
        right.kinematicsA.slice(4 * b.startAgentIdx, 4 * (b.startAgentIdx + b.initialCount)),
      );
    }
  }, 20000);
});
