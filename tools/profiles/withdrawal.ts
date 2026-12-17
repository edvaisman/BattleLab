/** Pair exact states reached under v4. Enrol on facts available at that
 * instant, before seeing the next hit, order, maneuver or result. Read
 * casualties and outgoing damage on a common clock across all intents. */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BattleSimulation } from '@battlelab/simulation-core';
import { name, schedule, rulesKey } from './league.js';

const [root, worker = '0', workers = '1'] = process.argv.slice(2);
const old = 'profiles-v4';
// Pin the trial even when a new browser game takes the original path.
const alternative = 'profiles-v5';
const key = rulesKey();
const deadline = 480;
const review = 240;
const records = readFileSync('benchmarks/v3/profiles/v4/verified.csv', 'utf8').trim().split(/\r?\n/);
const stored = new Map(
  records
    .slice(1)
    .map((r) => r.split(','))
    .map((x) => [x[0], x[8]]),
);
assert(root);
mkdirSync(root, { recursive: true });
function read(w: BattleSimulation, i: number) {
  const f = w.formations[i],
    g = w.mission!.current.groups[i],
    v = g.field!;
  return {
    tick: w.tick,
    living: f.aliveCount,
    x: f.centroidX,
    z: f.centroidZ,
    energy: f.avgStamina,
    stress: v.stress,
    routed: f.isRouting,
    intent: g.intent,
    why: g.reason,
    lastImpact: v.lastImpact,
    close: g.stats.close,
    pressure: g.pressureUntil > w.tick,
    damage: v.stats.damage,
    taken: v.stats.taken,
    kills: f.kills,
    inside: v.inside,
    unit: f.id,
    side: f.armyId,
    task: v.order.task,
    posted: v.order.tick,
    since: g.since,
    range: v.front?.distance,
    standUntil: v.leg?.standUntil,
  };
}
type Start = ReturnType<typeof read>;
function track(i: number, source: Start) {
  const commands: { tick: number; intent: string; why: string }[] = [];
  let pressure = 0,
    recovery = 0,
    inside = 0,
    fights = 0,
    cover = 0,
    previous = source.intent,
    routed = false,
    other = false;
  const sample = (w: BattleSimulation) => {
    const r = read(w, i);
    return {
      ticks: w.tick - source.tick,
      losses: source.living - r.living,
      dealt: r.damage - source.damage,
      taken: r.taken - source.taken,
      kills: r.kills - source.kills,
      contacts: r.close - source.close,
      metres: Math.hypot(source.x - r.x, source.z - r.z),
      energy: r.energy,
      stress: r.stress,
      intent: r.intent,
      pressure,
      recovery,
      inside,
      fights,
      cover,
      routed,
      other,
    };
  };
  let half: ReturnType<typeof sample> | undefined;
  return {
    step(w: BattleSimulation) {
      const g = w.mission!.current.groups[i],
        v = g.field!;
      if (previous !== g.intent) {
        commands.push({ tick: w.tick, intent: g.intent, why: g.reason });
        previous = g.intent;
      }
      const f = w.formations[i];
      if (f.isRouting) routed = true;
      if (f.aliveCount && !f.isRouting) {
        if (g.pressureUntil > w.tick) pressure++;
        if (g.intent === 'recover') recovery++;
        if (v.inside) inside++;
        if (g.intent === 'contest') fights++;
        if (g.intent === 'guard') cover++;
      }
      if (!other)
        other = w.mission!.current.groups.some((q, j) => j !== i && q.field?.leg?.standUntil !== undefined);
      if (w.tick - source.tick === review) half = sample(w);
    },
    finish(w: BattleSimulation) {
      return { commands, half, end: sample(w) };
    },
  };
}
type Summary = ReturnType<ReturnType<typeof track>['finish']>;
for (const [n, game] of schedule('listing').slice(0, 8).entries()) {
  if (n % +workers !== +worker) continue;
  const id = name(game),
    path = join(root, id + '.json');
  game.mission!.commandRules = alternative;
  const orig = structuredClone(game);
  orig.mission!.commandRules = old;
  const w = new BattleSimulation(orig, false);
  const cases: { source: Start; before: Summary; after: Summary; changed: boolean }[] = [];
  const spans: { tracker: ReturnType<typeof track>; finish: number; done: (s: Summary) => void }[] = [];
  const nulls: { expected: string; tick: number }[] = [];
  let restarts = 0;
  const advance = (stop: boolean) => {
    for (let j = spans.length - 1; j >= 0; j--) {
      const p = spans[j];
      p.tracker.step(w);
      if (stop || w.tick === p.finish) {
        p.done(p.tracker.finish(w));
        spans.splice(j, 1);
      }
    }
    for (const x of nulls)
      if (x.tick === w.tick) assert.equal(w.getStateDigest(), x.expected, id + ' identical continuation');
  };
  while (w.winnerArmyId < 0 && w.tick < orig.mission!.seconds * 20) {
    w.step();
    const stop = w.winnerArmyId >= 0;
    advance(stop);
    if (stop) break;
    for (const f of w.formations) {
      const i = f.index,
        g = w.mission!.current.groups[i],
        v = g.field!;
      if (
        !v.gear.panel ||
        g.profile.rider ||
        g.profile.stock ||
        !g.released ||
        g.lock ||
        !f.aliveCount ||
        f.isRouting ||
        g.intent !== 'recover' ||
        w.tick - g.since !== 119 ||
        g.pressureUntil <= w.tick ||
        v.lastImpact < w.tick - 45
      )
        continue;
      const source = read(w, i),
        snap = structuredClone(w.captureSnapshot());
      const test = (alternate: boolean) => {
        let world = new BattleSimulation(structuredClone(alternate ? game : orig), false);
        world.resumeMission(structuredClone(snap));
        assert.deepEqual(read(world, i), source);
        if (!alternate) assert.equal(world.getStateDigest(), w.getStateDigest());
        const t = track(i, source);
        while (world.winnerArmyId < 0 && world.tick - source.tick < deadline) {
          world.step();
          t.step(world);
          if (
            alternate &&
            !restarts &&
            world.winnerArmyId < 0 &&
            world.mission!.current.groups[i].field?.leg?.standUntil
          ) {
            const current = read(world, i),
              digest = world.getStateDigest();
            const fresh = new BattleSimulation(structuredClone(game), false);
            fresh.resumeMission(structuredClone(world.captureSnapshot()));
            assert.deepEqual(read(fresh, i), current);
            assert.equal(fresh.getStateDigest(), digest);
            world = fresh;
            restarts++;
          }
        }
        return { summary: t.finish(world), digest: world.getStateDigest(), tick: world.tick };
      };
      if (!nulls.length) {
        const exact = test(false);
        nulls.push({ tick: exact.tick, expected: exact.digest });
      }
      const after = test(true).summary;
      spans.push({
        tracker: track(i, source),
        finish: w.tick + deadline,
        done(before) {
          cases.push({
            source,
            before,
            after,
            changed: after.commands.some((c) => c.why.startsWith('Withdrawal exposed')),
          });
        },
      });
    }
  }
  assert(!spans.length && nulls.every((x) => x.tick <= w.tick));
  assert.equal(w.getStateDigest(), stored.get(id), id + ' historical game');
  const result = {
    id,
    old,
    field: alternative,
    sha256: key,
    horizon: deadline,
    review,
    reference: w.getStateDigest(),
    nulls,
    restarts,
    cases,
  };
  writeFileSync(path, JSON.stringify(result) + '\n');
  console.log(id, cases.length, cases.filter((c) => c.changed).length, nulls.length, restarts);
}
