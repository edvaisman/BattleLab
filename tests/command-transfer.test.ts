import { it, expect } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { TransferLedger, movement } from '../tools/command-chain/transfer.js';
import { fieldSetup } from '../tools/command-chain/field.js';
import { duel } from '../tools/command-chain/duel.js';
import { summarize } from '../tools/command-chain/results.js';

it('counts changes of commander once, excluding reserve arrivals and local revisions', () => {
  const game = fieldSetup('peer', 17450000, 'command-rules');
  const w = new BattleSimulation(game, false);
  const ledgers = [new TransferLedger(0), new TransferLedger(1)];
  const observed = [0, 0];
  while (w.winnerArmyId < 0 && w.tick < game.mission!.seconds * 20) {
    w.step();
    for (const i of [0, 1] as const) {
      const r = w.mission!.current.generalDecision?.sides[i];
      if (r?.chain && r.lastReviewTick === w.tick)
        observed[i] += r.chain.transfers.filter((t) => t.from >= 0).length;
      ledgers[i].watch(w);
    }
  }
  expect(w.getStateDigest()).toBe('cd71487f9ce4a05c');
  const records = ledgers.flatMap((x, i) => x.summary(observed[i]).moves).sort((a, b) => a.tick - b.tick);
  expect(records).toHaveLength(3);
  expect(records[0]).toMatchObject({ tick: 1120, from: 1, to: 0, cause: 'losses' });
  expect(records.map((t) => t.startInside)).toEqual([0, 7, 8]);
  expect(records.every((t) => !!t.moved)).toBe(true);
  expect(records.every((t) => !t.leading)).toBe(true);
  expect(movement(records)).toMatchObject({
    shifts: 3,
    alreadyInside: 2,
    advancedTen: 2,
    arrived: 2,
    arrivedFromOutside: 0,
    arrivedBeforeRevision: 2,
    onReport: 3,
  });
  expect(records[0].stop).toBe('unavailable');
  expect(records[0].arrived).toBeUndefined();
  expect(records[1].arrived! - records[1].tick).toBe(20);
  expect(() => ledgers[1].summary(observed[1] + 1)).toThrow(/Missing a transfer/);
});
it('preserves measured shifts in paired games and refuses discrepancies', () => {
  const result = duel({
    id: 'peer',
    seed: 17450000,
    candidate: 'command-rules',
    opponent: 'fair',
    opening: 'free',
  });
  const row = {
    ...result,
    version: 1 as const,
    v1: '52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90',
    weights: null,
  };
  const r = summarize([row]);
  expect(r.membership?.shifts).toEqual(r.candidateTotals.transfers);
  expect(Object.values(r.membership!.sizes).reduce((a, b) => a + b, 0)).toBe(r.candidateTotals.reviews * 2);
  row.games[0].candidate.transfers++;
  expect(() => summarize([row])).toThrow();
});
