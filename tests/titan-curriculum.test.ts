import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { episode, type Job } from '../tools/titan-trial/curriculum.js';
import { source } from '../tools/titan-trial/model.js';

it('reproduces both sides of the submitted curriculum mirror and separates reserve calls from active transfers', () => {
  const job: Job = {
    board: 'neon_north_market_peer_40v40',
    seed: 19350000,
    seat0: 'titan',
    seat1: 'titan',
    rewardSeat: 0,
    candidate: 'clean05',
  };
  const expected = JSON.parse(readFileSync(source + 'curriculum-reported.json', 'utf8'))[0];
  const row = episode(job);
  expect(row.telemetry).toEqual(expected.telemetry);
  expect([row.ticks, row.winner, row.casualties]).toEqual([
    expected.ticks,
    expected.winner,
    expected.casualties,
  ]);
  expect(row.moves[0].reserve).toEqual({ offered: 2, chosen: 1, units: 1 });
  for (const m of row.moves) {
    expect(m.active).toEqual({ offered: 0, chosen: 0, units: 0 });
    expect(m.return.chosen + m.same.chosen).toBe(0);
  }
  const duplicate = episode(job, { general: (_, vote) => vote.index, step: () => {} });
  expect(duplicate).toEqual(row);
}, 60000);
