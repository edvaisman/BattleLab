/** Copy this folder into the later controller checkout specified in README.md.
 * Both training modes are imported from that checkout. The reconstruction
 * remains independent and observes only the recorded choices and scores. */
import assert from 'node:assert/strict';
import { TeamCredit } from '../command-chain/feedback.ts';
import { CREDIT_BOARDS, CREDIT_SEEDS, runLiveCreditAudit } from './study.ts';

function compare(board, seed, sameOpening) {
  const modes = ['interval', 'decision'].map((mode) => ({
    mode,
    streams: [0, 1].map((side) => new TeamCredit(side, mode)),
    ledger: new Map(),
    worstError: 0,
    checked: 0,
  }));
  const game = runLiveCreditAudit(board, seed, {
    sameOpening,
    onTick(row) {
      for (const config of modes) {
        for (const { side, slot, choice } of row.picks) {
          const key = side + '/' + slot,
            entry = { tick: row.tick, choice, reward: 0 };
          if (!config.ledger.has(key)) config.ledger.set(key, []);
          config.ledger.get(key).push(entry);
          config.streams[side].choose(slot, entry, row.prePotential);
        }
        if ((config.mode === 'interval' && row.tick % 20 === 0) || row.winner >= 0)
          for (const book of config.streams) book.score(row.tick, row.postPotential, row.winner);
      }
    },
    probe(side, slot, interval, decision) {
      for (const config of modes) {
        const recorded = config.ledger.get(side + '/' + slot);
        const expected = config.mode === 'interval' ? interval : decision;
        assert.equal(recorded.length, expected.length);
        for (const [i, r] of recorded.entries()) {
          const e = expected[i];
          assert.equal(e.tick, r.tick);
          assert.equal(e.choice, r.choice);
          const error = Math.abs(r.reward - e.reward);
          assert(error < 1e-10, 'Reward mismatch on ' + board + ' at tick ' + r.tick);
          config.worstError = Math.max(config.worstError, error);
          config.checked++;
        }
        config.ledger.delete(side + '/' + slot);
      }
    },
  });
  assert(game.completed);
  const { totals, boundaries, totalTicks, winner } = game.reconstruction;
  for (const { checked, ledger } of modes) {
    assert.equal(ledger.size, 0);
    assert.equal(checked, totals.totalTransitions);
    assert(checked > 0);
  }
  return {
    board,
    seed,
    sameOpening,
    totalTicks,
    winner,
    boundaries,
    nonzeroShifts: totals.nonzeroShifts,
    checks: modes.map(({ mode, checked, worstError }) => ({ mode, checked, worstError })),
  };
}
const games = CREDIT_BOARDS.flatMap((board) => [
  ...CREDIT_SEEDS.map((seed) => compare(board, seed, false)),
  compare(board, CREDIT_SEEDS[0], true),
]);
console.log(
  JSON.stringify(
    {
      method: 'Compare each TeamCredit mode on the same scripted choices with independent reward arithmetic',
      games,
    },
    null,
    2,
  ),
);
