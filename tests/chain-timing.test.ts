import { expect, it } from 'vitest';
import { reference, type Fixture } from '../tools/command-chain/field-menu.js';
import { teamFor, timingMatch } from '../tools/command-chain/timing-match.js';
import { scripted, type Council } from '../packages/simulation-core/src/v3/chain/review.js';

it.each([0, 1] as const)('routes both levels without changing a mirror battle, side %i', (seat) => {
  const job: Fixture = { id: 'neon_salt_plain_standard', seed: 19984001, seat, rival: 'neural-v2' };
  expect(timingMatch(job, teamFor(job, reference, reference))).toEqual(timingMatch(job));
});
it('routes each level by seat, never both sides of the match', () => {
  const job: Fixture = {
    id: 'neon_north_market_peer_40v40',
    seed: 19984002,
    seat: 1,
    rival: 'command-rules',
  };
  const calls = [0, 0];
  const role = (i: 0 | 1, policy: Council): Council => ({
    fingerprint: policy.fingerprint,
    pick(...a) {
      expect(a[0].v.side).toBe(job.seat);
      expect(a[1] < 0).toBe(i === 0);
      calls[i]++;
      return policy.pick(...a);
    },
  });
  const { base, orders } = timingMatch(job, teamFor(job, role(0, reference), role(1, scripted)));
  expect(Math.min(...calls)).toBeGreaterThan(0);
  expect(base.reason).toBeTruthy();
  expect(orders).toHaveLength(16);
});

it('observes accepted work without changing the orders or ending', async () => {
  const { inspect } = await import('../tools/command-chain/timing-follow.js');
  const job: Fixture = { id: 'neon_four_bells_standard', seed: 19984003, seat: 0, rival: 'command-rules' };
  const check = inspect(job, reference, reference, 'none');
  expect(check.match).toEqual(timingMatch(job, teamFor(job, reference, reference)));
  expect(check.tally.startedOutside + check.tally.reachedAtIssue).toEqual(check.match.accepted);
  expect(check.tally.blocked + check.tally.unitsKeepable).toBe(check.trace.length);
  expect(check.tally.changed).toBe(0);
}, 60000);
