/** Offline. A pair means two independent plays from the same authored start.
 * The study never feeds spectator counts back to either command hierarchy. */
import assert from 'node:assert/strict';
import { FIELD_RULES, PROFILE_MODES, profileGame, type ProfileMode } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints, lead, zoneQuorum, type Pair } from '@battlelab/simulation-core';
import { enableEmptyQuiverClear } from '../../packages/simulation-core/src/v3/emptyQuiverClear.js';

export const maps = [
  'v3_contested_ridge',
  'v3_mixed_crossing',
  'v4_wooded_valley',
  'v4_open_steppe',
] as const;
export type Start = { map: (typeof maps)[number]; seed: number; generals: [ProfileMode, ProfileMode] };

export function schedule(): Start[] {
  const starts: Start[] = [];
  for (const offset of [0, 1, 2, 3]) {
    const pairs = PROFILE_MODES.flatMap((a, i) => PROFILE_MODES.slice(i + 1).map((b) => [a, b] as const));
    for (const [j, [a, b]] of pairs.entries()) {
      for (const swap of [false, true])
        for (let k = 0; k < maps.length; k++) {
          // Rotate map order to balance fixed worker slices without shuffling the seed.
          const i = (k + j + Number(swap)) % maps.length;
          starts.push({
            map: maps[i],
            seed: 18100000 + i * 10000 + offset,
            generals: swap ? [b, a] : [a, b],
          });
        }
    }
  }
  return starts;
}

export function startConfig(start: Start) {
  const cfg = profileGame(start.map, start.seed)!;
  // The historic Ridge and Crossing setup still defaults to profiles-v4.
  cfg.mission!.commandRules = FIELD_RULES;
  cfg.mission!.generals = [...start.generals];
  assert.equal(cfg.seed, start.seed);
  assert.equal(cfg.mission!.scoring, 'cumulative');
  assert.equal(
    cfg.formations.reduce((n, f) => n + f.count, 0),
    3000,
  );
  return cfg;
}
const zero = (): Pair => [0, 0];
export function counters(w: BattleSimulation) {
  const state = w.mission!.current;
  const bows = w.formations.filter((f) => state.groups[f.index].field!.gear.volley === 'bow');
  assert.equal(bows.length, 4);
  assert.equal(state.score.zones.length, 1);
  return {
    w,
    bows,
    control: zero(),
    without: zero(),
    emptyPresence: zero(),
    insideTicks: zero(),
    outsideTicks: zero(),
    emptyLoss: zero(),
    previous: bows.map((f) => f.aliveCount),
    wasEmpty: bows.map(() => false),
  };
}
export type Field = ReturnType<typeof counters>;

// Hold the world, quorum and clock fixed. Removing spent bows from the local
// tally only attributes headcount. It cannot forecast a match under new rules.
export function countLeader(a: number, b: number, minimum: number) {
  return Math.max(a, b) < minimum ? -1 : lead(a, b);
}
export function observe(r: Field) {
  const { w, bows } = r,
    s = w.mission!.current,
    score = s.score,
    z = score.zones[0];
  const min = zoneQuorum(score),
    [a, b] = z.inside;
  const tally = zero(),
    empty = zero();
  for (const f of w.formations) tally[f.armyId] += s.groups[f.index].field!.inside;
  if (tally[0] !== a || tally[1] !== b) throw Error('Formation headcounts disagree with the objective');
  for (const [k, f] of bows.entries()) {
    const g = s.groups[f.index],
      v = g.field!,
      side = f.armyId;
    if (r.wasEmpty[k]) r.emptyLoss[side] += r.previous[k] - f.aliveCount;
    r.previous[k] = f.aliveCount;
    r.wasEmpty[k] = g.tokens === 0;
    if (g.tokens || !f.aliveCount) continue;
    empty[side] += v.inside;
    // Count formation-ticks, not orders. Only include active clear-space legs.
    if (
      g.reason === 'Stock exhausted · clear space for the active group' &&
      g.intent === 'join' &&
      v.leg?.intent === 'join' &&
      v.leg.expires > w.tick &&
      !g.lock
    ) {
      if (v.inside) r.insideTicks[side]++;
      else r.outsideTicks[side]++;
    }
  }
  const actual = countLeader(a, b, min),
    alt = countLeader(a - empty[0], b - empty[1], min);
  assert.equal(actual, z.leader);
  if (actual !== -1) r.control[actual]++;
  if (alt !== -1) r.without[alt]++;
  for (const side of [0, 1] as const) {
    assert.equal(r.control[side], score.controlTicks![side]);
    r.emptyPresence[side] += empty[side];
  }
  return actual;
}
export function counts(r: Field) {
  const alive = zero(),
    archers = zero();
  for (const f of r.w.formations) alive[f.armyId] += f.aliveCount;
  for (const f of r.bows) archers[f.armyId] += f.aliveCount;
  return {
    alive,
    archers,
    control: [...r.control],
    without: [...r.without],
    emptyPresence: [...r.emptyPresence],
    emptyLoss: [...r.emptyLoss],
    insideTicks: [...r.insideTicks],
    outsideTicks: [...r.outsideTicks],
  };
}

export function finish(r: Field) {
  const { w } = r;
  while (w.winnerArmyId < 0 && w.tick < w.scenario.mission!.seconds * 20) {
    w.step();
    observe(r);
  }
  const score = w.mission!.current.score;
  assert(w.winnerArmyId >= 0 && w.winnerArmyId === score.winner && score.reason);
  const [a, b] = controlPoints(r.control);
  if (score.reason === 'control-time' || score.reason === 'control-target' || score.reason === 'level-time')
    assert.equal(w.winnerArmyId, a === b ? 2 : a > b ? 0 : 1);
  return {
    tick: w.tick,
    winner: w.winnerArmyId,
    reason: score.reason,
    digest: w.getStateDigest(),
    ...counts(r),
  };
}
function changed(base: Field, trial: Field) {
  const one = base.w.mission!.current,
    two = trial.w.mission!.current;
  for (const f of base.bows) {
    const g = one.groups[f.index],
      h = two.groups[f.index],
      v = g.field!,
      a = v.leg,
      b = h.field!.leg;
    if (a?.z === b?.z) continue;
    assert(a && b);
    assert.deepEqual(one.generalDecision, two.generalDecision);
    for (const [i, unit] of one.groups.entries())
      assert.deepEqual(unit.field!.order, two.groups[i].field!.order);
    assert.equal(a.intent, 'join');
    assert.equal(b.intent, a.intent);
    assert.equal(a.x, b.x);
    assert.equal(g.tokens, 0);
    assert.equal(h.tokens, 0);
    assert(!g.lock && !h.lock && !v.urgent);
    const zone = one.score.zones[0];
    const home = Math.sign(g.homeZ - zone.z) || (f.armyId === 0 ? 1 : -1);
    assert(home * (b.z - a.z) > 0);
    return {
      tick: base.w.tick,
      unit: f.id,
      side: f.armyId,
      task: v.order.task,
      issued: v.order.tick,
      alive: f.aliveCount,
      inside: v.inside,
      advance: Math.abs(b.z - a.z),
    };
  }
  return null;
}
export function compare(start: Start) {
  const config = startConfig(start);
  const base = counters(new BattleSimulation(structuredClone(config), false));
  const trial = counters(new BattleSimulation(structuredClone(config), false));
  enableEmptyQuiverClear(trial.w);
  assert.equal(base.w.getStateDigest(), trial.w.getStateDigest());
  let first: ReturnType<typeof changed> = null;
  let firstClaim: number | null = null;
  while (base.w.winnerArmyId < 0 && trial.w.winnerArmyId < 0 && base.w.tick < config.mission!.seconds * 20) {
    base.w.step();
    trial.w.step();
    const x = observe(base),
      y = observe(trial);
    first ??= changed(base, trial);
    if (x !== y) firstClaim ??= base.w.tick;
  }
  const common = { tick: base.w.tick, base: counts(base), trial: counts(trial) };
  const ordinary = finish(base),
    revised = finish(trial);
  assert.equal(common.tick, Math.min(ordinary.tick, revised.tick));
  if (!first) assert.deepEqual(ordinary, revised);
  if (firstClaim !== null) assert(first && firstClaim >= first.tick);
  return { ...start, first, firstClaim, common, ordinary, revised };
}

if (process.argv[1]?.endsWith('/profiles/archer-battles.ts')) {
  const starts = schedule();
  const [start = 0, stride = 1, end = starts.length] = process.argv.slice(2).map(Number);
  assert(
    [start, stride, end].every(Number.isInteger) &&
      start >= 0 &&
      stride > 0 &&
      end <= starts.length &&
      start < end,
  );
  for (let i = start; i < end; i += stride) console.log(JSON.stringify({ i, ...compare(starts[i]) }));
}
