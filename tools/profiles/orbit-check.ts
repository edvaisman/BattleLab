/** Is one requested reversal a real reversal? Use the first large circle turn
 * per formation and the first subsequent one at or below 25% stamina.
 * Only an offline fork changes the tangent. The engine itself is untouched. */
import assert from 'node:assert/strict';
import { FIELD_RULES, profileGame, type ScenarioV1 } from '@battlelab/scenario-schema';
import { BattleSimulation, type SimSnapshot } from '@battlelab/simulation-core';

const degrees = (r: number) => (Math.abs(Math.atan2(Math.sin(r), Math.cos(r))) * 180) / Math.PI;
const rounded = (v: number) => Number(v.toFixed(3));
const horizon = 58;
type Case = {
  i: number;
  tick: number;
  window: 'first' | 'tired';
  stamina: number;
  first: string;
  end?: string;
};
const fresh = (cfg: ScenarioV1) => new BattleSimulation(structuredClone(cfg), false);
const company = (w: BattleSimulation, i: number) => w.mission!.current.groups[i];

function select(cfg: ScenarioV1) {
  const w = fresh(cfg);
  const ids = w.formations.map((f) => f.index).filter((i) => company(w, i).profile.role === 'outrider');
  const cases: Case[] = [];
  const first = new Set(ids);
  const tired = new Set(ids);
  let until = 0;
  // Exclude player intervention and any change of the commander's assignment.
  while ((tired.size || w.tick < until) && w.winnerArmyId < 0 && w.tick < cfg.mission!.seconds * 20) {
    const before = [...tired].map((i) => {
      const g = company(w, i);
      return {
        i,
        stamina: w.formations[i].avgStamina,
        leg: g.field!.leg,
        turn: g.turn,
        order: g.field!.order.tick,
        stock: g.tokens,
      };
    });
    w.step();
    for (const c of cases) if (c.tick + horizon - 1 === w.tick) c.end = w.getStateDigest();
    for (const { i, leg, turn, order, stock, stamina } of before) {
      if (!first.has(i) && stamina > 0.25) continue;
      const g = company(w, i);
      const now = g.field!.leg;
      if (
        !g.riding ||
        g.lock ||
        !stock ||
        g.field!.order.tick !== order ||
        leg?.intent !== 'circle' ||
        now?.intent !== 'circle' ||
        g.turn !== turn + 1 ||
        degrees(now.facing - leg.facing) < 120
      )
        continue;
      const window = first.delete(i) ? 'first' : 'tired';
      cases.push({ i, tick: w.tick, window, stamina, first: w.getStateDigest() });
      until = w.tick + horizon - 1;
      if (window === 'tired') tired.delete(i);
    }
  }
  assert.equal(first.size, 0);
  return { cases, missing: [...tired].map((i) => w.formations[i].id), through: w.tick };
}

function readGroup(w: BattleSimulation, i: number) {
  const f = w.formations[i];
  const g = company(w, i);
  const v = g.field!;
  return {
    alive: f.aliveCount,
    shots: g.stats.spent,
    movingShots: v.stats.harrying,
    damage: v.stats.damage,
    taken: v.stats.taken,
    order: structuredClone(v.order),
    leg: structuredClone(v.leg),
    front: structuredClone(v.front),
    turn: g.turn,
  };
}

function trial(cfg: ScenarioV1, cp: SimSnapshot, i: number, offset: 0 | 1 | 2) {
  const w = fresh(cfg);
  w.resumeMission(structuredClone(cp));
  const start = w.getStateDigest();
  const old = readGroup(w, i);
  assert(old.leg?.intent === 'circle' && old.turn > 0);
  let firingTicks = 0;
  // A temporary +1 requests the other tangent using the planner's normal
  // observations, radial correction and terrain checks. +2 selects the same
  // tangent. Restore the counter immediately after this one review in both.
  company(w, i).turn += offset;
  w.step();
  company(w, i).turn -= offset;
  const picked = readGroup(w, i);
  assert(picked.leg?.intent === 'circle' && picked.turn === old.turn + 1);
  assert.deepEqual(picked.order, old.order);
  let longestLeg = 0;
  const first = w.getStateDigest();
  const orders = w.mission!.current.groups.map((g, j) => [g.field?.order, i === j ? null : g.field?.leg]);
  const decisions = {
    orders: structuredClone(orders),
    front: picked.front,
    turn: picked.turn,
    general: structuredClone(w.mission!.current.generalDecision),
  };
  for (let t = 1; t <= horizon; t++) {
    if (t > 1) w.step();
    const v = company(w, i).field!;
    if (v.shotsAt === w.tick) firingTicks++;
    if (longestLeg === t - 1 && v.leg?.intent === 'circle' && v.leg.expires === picked.leg.expires)
      longestLeg++;
  }
  const end = readGroup(w, i);
  const summary = {
    requestedDegrees: rounded(degrees(picked.leg.facing - old.leg.facing)),
    legTicks: longestLeg,
    shots: end.shots - old.shots,
    firingTicks,
    movingShots: end.movingShots - old.movingShots,
    damage: rounded(end.damage - old.damage),
    taken: rounded(end.taken - old.taken),
    lost: old.alive - end.alive,
  };
  return { start, first, decisions, summary, end: w.getStateDigest(), w };
}

// Follow identical people alive at both endpoints. A casualty changing the
// center cannot produce a turn, displacement or stamina difference here.
function motion(cp: SimSnapshot, prior: Float32Array, people: number[], w: BattleSimulation) {
  let u = 0,
    v = 0,
    x = 0,
    z = 0,
    stamina = 0;
  for (const j of people) {
    const k = j * 4;
    u += cp.kinematicsA[k] - prior[k];
    v += cp.kinematicsA[k + 1] - prior[k + 1];
    x += w.kinematicsA[k] - cp.kinematicsA[k];
    z += w.kinematicsA[k + 1] - cp.kinematicsA[k + 1];
    stamina += w.stamina[j] - cp.stamina[j];
  }
  const n = people.length;
  const metres = Math.hypot(x, z) / n;
  const previousMetres = Math.hypot(u, v) / n;
  const angle =
    previousMetres < 0.1 || metres < 0.1 ? null : rounded(degrees(Math.atan2(z, x) - Math.atan2(v, u)));
  return {
    actualDegrees: angle,
    metres: rounded(metres),
    previousMetres: rounded(previousMetres),
    stamina: rounded(stamina / n),
  };
}
function measure(cfg: ScenarioV1) {
  assert.equal(cfg.mission!.commandRules, FIELD_RULES);
  const { cases, missing, through } = select(cfg);
  const live = fresh(cfg);
  const results = [];
  const history = new Map<number, Float32Array>();
  for (const { i, tick, window, stamina, first, end } of cases) {
    while (live.tick < tick - 1) {
      live.step();
      history.set(live.tick, live.kinematicsA.slice());
      history.delete(live.tick - 21);
    }
    assert.equal(live.tick, tick - 1);
    const previous = history.get(live.tick - 20)!;
    const cp = live.captureSnapshot();
    const common = live.getStateDigest();
    const reference = trial(cfg, cp, i, 0);
    const same = trial(cfg, cp, i, 2);
    const opposite = trial(cfg, cp, i, 1);
    for (const arm of [reference, same, opposite]) assert.equal(arm.start, common);
    assert.equal(reference.first, first);
    assert.equal(reference.end, end);
    assert.equal(reference.first, same.first);
    assert.equal(reference.end, same.end);
    assert.deepEqual(reference.decisions, opposite.decisions);
    const f = live.formations[i],
      people: number[] = [];
    for (let j = f.startAgentIdx; j < f.startAgentIdx + f.initialCount; j++)
      if (cp.hp[j] > 0 && reference.w.hp[j] > 0 && opposite.w.hp[j] > 0) people.push(j);
    assert(people.length > 0);
    const report = (arm: typeof reference) => ({ ...arm.summary, ...motion(cp, previous, people, arm.w) });
    results.push({
      unit: f.id,
      tick,
      window,
      startStamina: rounded(stamina),
      people: people.length,
      start: common,
      nullEnd: same.end,
      referenceEnd: reference.end,
      uninterruptedEnd: end,
      changed: reference.first !== opposite.first,
      normal: report(reference),
      opposite: report(opposite),
    });
  }
  return { map: cfg.id, seed: cfg.seed, generals: cfg.mission!.generals, through, missing, results };
}
const ids = ['v4_wooded_valley', 'v4_open_steppe'];
console.log(
  JSON.stringify(
    { field: FIELD_RULES, ticks: horizon, boards: ids.map((id) => measure(profileGame(id)!)) },
    null,
    2,
  ),
);
