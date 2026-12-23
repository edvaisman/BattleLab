import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

type Authority = {
  job: { mode: string; board: string; seed: number; neuralSide: number };
  legacy: {
    stockCalls: number;
    winnerArmyId: number;
    ticks: number;
    digest: string;
    ordersAcceptedN: number;
  };
  physical: string;
  orders: string;
  reason: string;
  census: Record<'own' | 'other', { present: number; casualties: number; withdrawn: number }>;
  candidate: {
    inferred: number;
    proposed: number;
    switched: number;
    stayed: number;
    rejected: number;
    course: number;
    station: number;
  };
  recovery: { completed: number; starts: number; unavailable: number; abandoned: number; censored: number };
};
const data: { games: Record<'blind' | 'clean' | 'courseOnly' | 'stationOnly' | 'partial', Authority>[] } =
  JSON.parse(readFileSync('benchmarks/v3/titan-trial/cooperation/anchors.json', 'utf8'));
it.each([0, 1])('keeps the proposed support position outside the real battle in case %i', (index) => {
  const { blind, clean, partial, courseOnly, stationOnly } = data.games[index];
  expect(blind.legacy.stockCalls).toBe(0);
  expect(clean.legacy.stockCalls).toBeGreaterThan(0);
  expect(clean.candidate.inferred).toEqual(blind.candidate.inferred);
  expect(clean.candidate.station).toBeGreaterThan(0);
  expect(clean.candidate.course).toBeGreaterThan(0);
  expect(clean.orders).toBe(blind.orders);
  expect(clean.physical).toBe(blind.physical);
  expect(clean.census).toEqual(blind.census);
  expect(clean.recovery).toEqual(blind.recovery);
  expect(clean.legacy.digest).toBe(blind.legacy.digest);
  expect(clean.legacy.digest).not.toBe(partial.legacy.digest);
  expect(clean.legacy.winnerArmyId).toBe(0);
  expect(partial.legacy.winnerArmyId).toBe(index === 0 ? 1 : 2);
  expect(partial.physical).not.toBe(blind.physical);
  for (const run of [partial, courseOnly, stationOnly]) {
    expect({ ...run.job, mode: 'clean' }).toEqual(clean.job);
    expect(run.legacy.stockCalls).toBeGreaterThan(0);
  }
});
it('distinguishes adoption from execution, and casualty from withdrawal in all ten controls', () => {
  for (const c of data.games)
    for (const row of Object.values(c)) {
      const r = row.recovery,
        a = row.candidate;
      expect(a.proposed).toBe(a.switched + a.stayed + a.rejected);
      expect(a.stayed + a.switched).toBe(row.legacy.ordersAcceptedN);
      expect(r.starts).toBe(r.completed + r.unavailable + r.abandoned + r.censored);
      expect(r.completed).toBeLessThan(a.stayed + a.switched);
      for (const people of Object.values(row.census))
        expect(people.present + people.withdrawn + people.casualties).toBe(1500);
    }
});
it('exposes the single cache that flips the Open Steppe control', () => {
  const { blind, courseOnly, stationOnly } = data.games[0];
  expect(courseOnly.legacy.digest).not.toBe(blind.legacy.digest);
  expect(courseOnly.physical).toBe(blind.physical);
  expect(stationOnly.physical).not.toBe(blind.physical);
  expect(stationOnly.legacy.winnerArmyId).toBe(1);
});
