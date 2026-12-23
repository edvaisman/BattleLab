import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { council, parseBundle } from '../../../packages/simulation-core/src/v3/chain/network.js';
import { inspect } from '../timing-follow.js';
import { timingMatch, teamFor } from '../timing-match.js';
import type { Fixture } from '../field-menu.js';
import { reports, liveRule } from './rule.js';

const raw = readFileSync(process.argv[2]);
const weights = createHash('sha256').update(raw).digest('hex');
const player = council(parseBundle(JSON.parse(raw.toString('utf8'))));
const stage = process.argv[3];
assert(stage === 'primary' || stage === 'transfer');

function history(job: Fixture, repeat: boolean) {
  let mail: ReturnType<typeof reports> | undefined;
  const { match, first, tally } = inspect(job, player, player, repeat ? 'repeat' : 'none', (...args) => {
    assert(!mail);
    mail = reports(args);
  });
  return { match, first, mail, eligible: tally.eligible, kept: tally.changed };
}
for await (const line of createInterface({ input: process.stdin })) {
  const job: Fixture = JSON.parse(line);
  const original =
    stage === 'primary' ? history(job, false) : { match: timingMatch(job, teamFor(job, player, player)) };
  const extra =
    stage === 'primary'
      ? {
          history: history(job, true),
          losses: liveRule(job, player, 'losses'),
          any: liveRule(job, player, 'any'),
        }
      : {};
  console.log(
    JSON.stringify({ ...job, weights, original, pressure: liveRule(job, player, 'pressure'), ...extra }),
  );
}
