import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { council, parseBundle } from '../../packages/simulation-core/src/v3/chain/network.js';
import { team, type Name } from './neon-timing.js';
import { inspect } from './timing-follow.js';
import type { Fixture } from './field-menu.js';
import type { Edge } from './arrival-edge.js';

const root = 'benchmarks/v3/chain/field-credit/timing/';
function model(key: string) {
  const path = root + key + '-40.json.gz';
  const raw = gunzipSync(readFileSync(path));
  const pin = JSON.parse(readFileSync(root + 'step40/' + key + '.json', 'utf8')).weights;
  assert.equal(createHash('sha256').update(raw).digest('hex'), pin);
  return council(parseBundle(JSON.parse(raw.toString('utf8'))));
}
const players = {
  released: team('released'),
  legacy: team('legacy'),
  corrected: team('corrected'),
  terminal: team('terminal'),
};
const old = model('interval'),
  fresh = model('decision');
const variants = {
  interval: [old, old, 'none'],
  decision: [fresh, fresh, 'none'],
  switchGeneral: [fresh, old, 'none'],
  switchCommander: [old, fresh, 'none'],
  once: [fresh, fresh, 'once'],
  repeat: [fresh, fresh, 'repeat'],
} as const;
for await (const line of createInterface({ input: process.stdin })) {
  const job = JSON.parse(line);
  const { label, index, ...fixture } = job;
  const events: Edge[] = [];
  let result;
  if (Object.hasOwn(players, label)) {
    result = players[label as Name](fixture, events);
  } else {
    assert(Object.hasOwn(variants, label));
    const [a, b, mode] = variants[label as keyof typeof variants];
    result = inspect(fixture as Fixture, a, b, mode, undefined, events);
  }
  console.log(JSON.stringify({ label, index, events, result }));
}
