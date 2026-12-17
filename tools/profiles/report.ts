/** Package actual reviews for offline inspection. The browser never runs a
 * second simulation to guess what a commander ordered. All game links and
 * portable replays must reconstruct the precise recorded start. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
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

const games = [];
for (const game of [...schedule(phase), ...schedule('transfer')]) games.push(await unpack(game));
const aggregate = result(phase);
assert.equal(aggregate.count + 6, games.length);
const data = {
  field,
  phase,
  games,
  aggregate,
  site,
  control: read('control/summary'),
  contrasts: phase === 'league' ? result('styles') : null,
};
const dir = 'tools/profiles/';
const page = readFileSync(dir + 'review.html', 'utf8')
  .replace('<!-- DATA -->', () => JSON.stringify(data).replaceAll('<', '\\u003c'))
  .replace('<!-- SCRIPT -->', () => readFileSync(dir + 'review.mjs', 'utf8'));
writeFileSync(target, page);
console.log('Verified', games.length, 'launch links and portable setups.', Buffer.byteLength(page), 'bytes.');
