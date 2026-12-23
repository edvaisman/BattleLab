import { expect, it } from 'vitest';
import type { DirectivePlan } from '../packages/simulation-core/src/v3/chain/types.js';
import { duty, option } from '../tools/command-chain/field-duty.js';
import { reference, type Fixture } from '../tools/command-chain/field-menu.js';
import { matchField } from '../tools/command-chain/field-race.js';

it('compares only legal plans for the same commander with the same units', () => {
  const plans: DirectivePlan[] = [
    { id: 'protect', focus: 0, goal: '', score: 1, transfers: [] },
    { id: 'press', focus: 1, goal: '', score: 2, transfers: [] },
    { id: 'press', focus: 0, goal: '', score: 2, transfers: [{ unit: 2, from: 1, to: 0 }] },
    { id: 'press', focus: 0, goal: '', score: 2, transfers: [] },
    { id: 'continue', focus: -1, goal: '', score: 0, transfers: [] },
  ];
  expect(plans.map((_, i) => option(plans, i))).toEqual([3, -1, -1, 0, -1]);
});
const salt: Fixture = { id: 'neon_salt_plain_standard', seed: 19991011, seat: 0, rival: 'command-rules' };
const north: Fixture = { id: 'neon_north_market_peer_40v40', seed: 19990113, seat: 1, rival: 'neural-v2' };
it.each([salt, north])(
  'checks an ordinary finish, unchanged prefix and the actual effect on $id',
  (job) => {
    const row = duty(job);
    expect(row.base).toEqual(matchField(job, reference, 'released').base);
    if (!row.event) throw Error('Expected a comparable duty for this fixture');
    expect(row.event.tick).toEqual(420);
    expect(row.event?.chosen).toEqual('protect');
    expect(row.protect?.other).toBe(row.press?.other);
    expect(row.protect?.units).toEqual(row.press?.units);
    expect(row.changed).toBe(job === north);
    expect(row.response?.firstMove).toBe(job === north ? 5 : -1);
  },
  30000,
);
