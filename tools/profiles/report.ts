/** Package actual reviews for offline inspection. The browser never runs a
 * second simulation to guess what a commander ordered. All game links and
 * portable replays must reconstruct the precise recorded start. */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  serializeScenario,
  parseScenarioJson,
  type ScenarioV1,
  PROFILE_RULES,
} from '@battlelab/scenario-schema';
import { digestState } from '@battlelab/simulation-core';
import { presetLink, readLaunch } from '../../apps/web/src/missionLinks.js';
import { schedule, name, readTrace, rulesKey } from './league.js';

const [out, target, phase = 'league'] = process.argv.slice(2);
assert(out && target && (phase === 'initial' || phase === 'league'));
const site = 'https://battlelab-v3-playtest.edvaisman.chatgpt.site/';
const read = (name: string) => JSON.parse(readFileSync(join(out, name + '.json'), 'utf8'));
const result = (k: string) => read('results/' + k);
const field = read('field');
assert.equal(field.field, PROFILE_RULES);
assert.equal(field.sha256, rulesKey());

async function unpack(game: ScenarioV1) {
  const t = readTrace(out, game),
    { summary: s } = t;
  const key = name(game);
  const link = presetLink(site, game);
  assert(link, key + ' has no canonical launch URL');
  const start = await readLaunch(new URL(link));
  assert.deepEqual(start, game);
  assert.equal(digestState(start), s.setup);
  const setup = serializeScenario(game);
  assert.deepEqual(parseScenarioJson(setup).value, game);
  const rows = t.reviews;
  assert(rows.length > 0 && rows.length % 2 === 0);
  const idx = new Map(t.effects.map((e) => [e.tick + '/' + e.i, e]));
  const reviews = [];
  for (let j = 0; j < rows.length; j += 2) {
    const a = rows[j],
      b = rows[j + 1];
    assert(a.tick === b.tick && a.side === 0 && b.side === 1);
    const sides = [a, b].map((r) => {
      const contact = r.input?.contact;
      const alerts = r.input?.messages.map((m) => [m.source, m.cause, m.observed, m.arrives]) ?? [];
      const orders = r.orders.map((o) => {
        const e = idx.get(r.tick + '/' + o.i)!;
        assert(e && r.commanders[o.slot].members.includes(o.i));
        return {
          i: o.i,
          slot: o.slot,
          action: o.reason.split(' · ').slice(1).join(' · ') || o.reason,
          method: o.method ?? o.task,
          mate: o.mate,
          inside: e.inside,
          moved: e.moved,
          entry: e.entry,
          arrived: e.arrived,
          engaged: e.engaged,
          delta: Math.round(e.delta * 10) / 10,
          spent: e.fired,
          kills: e.gains,
          target: o.target.map((n) => +n.toFixed(1)),
          stop: e.stop,
          end: e.end,
        };
      });
      return {
        goal: r.goal,
        plan: r.plan,
        transfers: r.transfers.map((z) => [z.unit, z.from, z.to]),
        contact: contact && [contact.source, contact.observed, contact.received, contact.x, contact.z],
        alerts,
        orders,
      };
    });
    const units = [...a.units, ...b.units].sort((x, y) => x.i - y.i);
    assert.equal(units.length, game.formations.length);
    assert(units.every((u, k) => u.i === k));
    const seen = a.input?.public;
    const contest = seen?.contest;
    reviews.push({
      tick: a.tick,
      control: contest ? [contest.own, contest.other] : undefined,
      held: seen && !contest ? seen.held : undefined,
      sides,
      positions: units.map((u) => [u.x, u.z, u.people, u.held ? 1 : u.routing ? 2 : 0, u.inside]),
    });
  }
  const end = t.formations.map((f) => [f.last.x, f.last.z, f.last.people, 0, f.last.inside]);
  return {
    key,
    link,
    setup,
    seed: s.seed,
    board: game.id,
    digest: s.digest,
    modes: s.modes!.map((m) => m.split('-')[0]),
    victor: s.winner,
    outcome: s.reason,
    points: s.points,
    tick: s.tick,
    teams: s.teams.map((t) => [t.initial, t.casualties]),
    reviews,
    end,
  };
}

const games: Awaited<ReturnType<typeof unpack>>[] = [];
for (const game of [...schedule(phase), ...schedule('transfer')]) games.push(await unpack(game));
const aggregate = result(phase);
const verified = result('recovery');
assert.equal(verified.source.sha256, field.sha256);
assert.equal(verified.replays, games.length);
const probes = schedule('listing')
  .filter(
    (g) => g.id === 'v3_mixed_crossing' || (g.seed === 18100000 && g.mission!.generals![0] === 'daring-v1'),
  )
  .map((g) => {
    const key = name(g);
    const checked = read(key + '.pressure');
    assert.equal(checked.digest, games.find((g) => g.key === key)!.digest);
    return { game: key, waits: checked.waits, spans: checked.spans };
  });
const relief = result('handover');
for (const g of games) {
  const board = JSON.parse(g.setup);
  if (
    g.board !== 'v3_contested_ridge' ||
    g.modes.join() !== 'disciplined,daring' ||
    ![18100000, 18100002].includes(g.seed)
  )
    continue;
  const ex = read('exchange-' + g.seed);
  assert.equal(ex.ordinary, g.digest);
  // Pin only the facts used in the two guided narratives. All other
  // coordinates, forms of execution and timings come directly from the ledger.
  const start = g.reviews.find((r) => r.tick === 20)!.sides[1],
    answer = g.reviews.find((r) => r.tick === 720)!.sides[0],
    counter = g.reviews.find((r) => r.tick === 820)!.sides[1];
  assert.deepEqual(answer.contact!.slice(0, 3), [5, 676, 700]);
  assert.deepEqual(counter.contact!.slice(0, 3), [15, 796, 820]);
  assert.equal(board.formations[19].duty, 'reserve');
  assert(start.transfers.some(([i]) => i === 19));
  for (const [index, method] of [
    [0, 'brace'],
    [3, 'cover'],
    [5, 'screen'],
    [7, 'anchor'],
  ] as const)
    assert.equal(answer.orders.find((o) => o.i === index)?.method, method);
  assert.equal(start.orders.find((o) => o.i === 17)?.method, 'sweep');
  assert.equal(counter.orders.find((o) => o.i === 17)?.method, 'anchor');
  assert.equal(counter.orders.find((o) => o.i === 13)?.method, 'cover');
  assert.equal(ex.records[0].nextReview.plan, 'protect');
  assert.equal(ex.records[0].ifOmitted.plan, 'reinforce');
  assert.equal(ex.records[1].ifOmitted.plan, 'protect');
}
assert.equal(aggregate.count + 6, games.length);
const withdrawal = ['withdrawals', 'withdrawals-single']
  .filter((k) => existsSync(join(out, 'results', k + '.json')))
  .map(result);
for (const [n, comparison] of withdrawal.entries()) {
  assert.equal(comparison.scope, n ? 'single' : 'both');
  assert.equal(comparison.field.sha256, field.sha256);
  assert.equal(comparison.controls.length, 8);
  assert.equal(comparison.cases.length, 4);
  for (const t of [240, 480]) {
    const row = comparison.at[t];
    assert(row.matched > 0 && row.attempts === row.matched + row.shortened);
    assert.equal(
      row.attempts,
      comparison.controls.reduce((count: number, g: { starts: number }) => count + g.starts, 0),
    );
    if (n) assert.equal(row.also_active, 0);
  }
}
// Publish the comparison only when all three orders match the ordinary game.
// The displayed scenario is always the live arm. The alternative is offline.
const reaction = existsSync(join(out, 'results/reaction.json')) ? result('reaction') : [];
for (const trial of reaction) {
  const g = games.find((g) => g.digest === trial.ordinary);
  assert(g && g.seed === trial.seed && trial.rules === field.field);
  assert.equal(digestState(JSON.parse(g.setup)), trial.setup);
  const d = trial.downstream;
  if (!d) continue;
  const order = g.reviews
    .find((r) => r.tick === d.missing.tick)!
    .sides[1].orders.find((o) => o.i === d.missing.i);
  assert(order && order.method === d.order.method && d.missing.side === 1);
  assert.equal(trial.source.missing.tick, 720);
  assert.equal(trial.source.missing.i, 5);
  assert(d.stop <= order.end && d.last.tick === d.stop - 1 && d.firstMotion >= d.missing.tick);
  assert.deepEqual(d.start.delivered, d.start.heldBack);
  if (trial.seed === 18100002 && trial.rules === 'profiles-v4') {
    const signals = trial.publicInputs;
    assert.deepEqual(signals.delivered.possession, signals.heldBack.original);
    assert.deepEqual(signals.heldBack.possession, signals.delivered.original);
    assert.deepEqual(signals.delivered.points, signals.delivered.original);
    assert.deepEqual(signals.heldBack.points, signals.heldBack.original);
    assert.deepEqual(
      [trial.firstPlan.delivered.tick, trial.firstPlan.delivered.plan, trial.firstPlan.heldBack.plan],
      [1520, 'press', 'continue'],
    );
    assert.deepEqual([d.missing.tick, d.missing.i, order.method, d.order.slot], [1520, 14, 'cover', 1]);
    assert.deepEqual(
      [trial.firstPlan.delivered.observed.public.leader, trial.firstPlan.heldBack.observed.public.leader],
      ['neither', 'own'],
    );
  }
}
const contrasts = phase === 'league' ? result('styles') : null;
if (contrasts) {
  assert.deepEqual(Object.keys(contrasts).sort(), [
    'cautious',
    'daring',
    'disciplined',
    'economical',
    'maneuvering',
  ]);
  for (const c of Object.values(contrasts) as {
    seed: number;
    seat: 0 | 1;
    unit: number;
    tick: number;
    at: number;
    metres: number;
    enemy: string;
    common: string;
    branches: {
      setup: string;
      mode: string;
      actual: { i: number; x: number; z: number };
      available: { input: string };
    }[];
  }[]) {
    assert.equal(c.branches.length, 2);
    const [a, b] = c.branches.map((arm) => {
      const matches = games.filter(
        (g) => g.seed === c.seed && g.modes[c.seat] === arm.mode && g.modes[1 - c.seat] === c.enemy,
      );
      assert.equal(matches.length, 1);
      const g = matches[0];
      const start: ScenarioV1 = JSON.parse(g.setup);
      assert.equal(digestState(start), arm.setup);
      assert.equal(arm.available.input, c.common);
      assert.equal(arm.actual.i, c.unit);
      assert.equal(start.formations[c.unit].armyId, c.seat);
      const at = (tick: number) => g.reviews.find((r) => r.tick === tick)!;
      assert.deepEqual(at(c.at).positions[c.unit].slice(0, 2), [arm.actual.x, arm.actual.z]);
      // Compare every setup field after aligning only the selected General.
      start.mission!.generals![c.seat] = 'balanced-v1';
      const before = at(c.tick);
      // Arrival, combat, and the time of the next order are later outcomes.
      // Reserve status can change immediately when the order is accepted.
      const issued = (side: number) =>
        before.sides[side].orders.map(({ i, slot, method, action, mate, target }) => ({
          i,
          slot,
          method,
          action,
          mate,
          target,
        }));
      const receipt = issued(c.seat).find((v) => v.i === c.unit);
      const positions = before.positions.map(([x, z, n, , inside]) => [x, z, n, inside]);
      return { start, receipt, positions, opponent: issued(1 - c.seat) };
    });
    assert.deepEqual(a.start, b.start);
    assert.deepEqual(a.positions, b.positions);
    assert.deepEqual(a.opponent, b.opponent);
    assert.notDeepEqual(a.receipt, b.receipt);
    const [p, q] = c.branches.map((arm) => arm.actual);
    assert(Math.abs(Math.hypot(p.x - q.x, p.z - q.z) - c.metres) < 0.00501);
  }
}
const checks =
  phase === 'league' && existsSync(join(out, 'results/followthrough.json')) ? result('followthrough') : null;
if (checks) {
  const q = checks.league;
  assert.equal(q.field, field.field);
  assert.equal(q.membership.reassigned, aggregate.authority.transferred);
  assert.equal(q.membership.reassigned, q.membership.active + q.viaReserve.length);
  for (const [profile, stats] of Object.entries(aggregate.styles) as [
    string,
    { n: number; peak_withdrawal: number; peak_idle: number },
  ][]) {
    assert.equal(q.groups[profile].formations, stats.n * 10);
    assert.equal(q.longest[profile].ticks, stats.peak_withdrawal);
    assert.equal(q.groups[profile].idlePeak, stats.peak_idle);
  }
  for (const example of q.belowOneMetre) {
    const g = games.find((x) => x.key === example.game)!;
    const s: ScenarioV1 = JSON.parse(g.setup);
    const i = s.formations.findIndex((z) => z.id === example.unit);
    const rec = g.reviews.find((r) => r.tick === example.tick)!.sides[s.formations[i].armyId];
    const order = rec.orders.find((o) => o.i === i)!;
    assert(order.delta < 1 && !order.engaged && !order.inside);
    assert.equal(order.end, example.end);
    assert.equal(order.stop, example.stop);
  }
}
const data = {
  checks,
  reaction,
  withdrawal,
  field,
  phase,
  games,
  verified,
  relief,
  probes,
  aggregate,
  site,
  control: read('control/summary'),
  contrasts,
};
const dir = 'tools/profiles/';
const page = readFileSync(dir + 'review.html', 'utf8')
  .replace('<!-- DATA -->', () => JSON.stringify(data).replaceAll('<', '\\u003c'))
  .replace('<!-- SCRIPT -->', () => readFileSync(dir + 'review.mjs', 'utf8'));
writeFileSync(target, page);
console.log('Verified', games.length, 'launch links and portable setups.', Buffer.byteLength(page), 'bytes.');
