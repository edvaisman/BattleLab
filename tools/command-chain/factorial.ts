/** All computations on whole seed pairs. The commander's incremental
 * contribution may depend on which General gives it orders. */
import assert from 'node:assert/strict';
import { interval95 } from '../neural/summary.js';
import type { Row } from './bench.js';
import { result, value } from './duel.js';
import { checkPairs, difference } from './results.js';

type Cells = { rules: number; general: number; commanders: number; both: number };
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
export function estimate(pairs: number[]) {
  assert(pairs.length && pairs.every(Number.isFinite));
  return { effect: mean(pairs), interval95: interval95(pairs) };
}

export function effects(pairs: Cells[]) {
  return {
    general: estimate(pairs.map((c) => (c.general - c.rules + c.both - c.commanders) / 2)),
    commander: estimate(pairs.map((c) => (c.commanders - c.rules + c.both - c.general) / 2)),
    interaction: estimate(pairs.map((c) => c.both - c.commanders - c.general + c.rules)),
  };
}
export function verifySymmetry(rows: Row[]) {
  checkPairs(rows);
  for (const r of rows) {
    assert(r.candidate === 'fair' && r.opponent === 'fair' && r.weights === null);
    const [a, b] = r.games;
    assert.equal(a.digest, b.digest, 'Fair self-match world changed');
    assert.equal(a.winner, b.winner);
    assert.equal(a.orders, b.opponentOrders);
    assert.equal(a.opponentOrders, b.orders);
    assert.equal(result(r), 0.5);
  }
}
export function contrasts(rules: Row[], general: Row[], commanders: Row[], both: Row[]) {
  const weights = both[0].weights;
  assert(weights && general[0].weights === weights && commanders[0].weights === weights && !rules[0].weights);
  assert(
    rules[0].candidate === 'command-rules' &&
      general[0].candidate === 'general' &&
      commanders[0].candidate === 'commanders' &&
      ['neural-v2', 'both'].includes(both[0].candidate),
  );
  const conditional = {
    armyWithScriptedCommanders: difference(general, rules),
    armyWithLearnedCommanders: difference(both, commanders),
    commandersWithScriptedArmy: difference(commanders, rules),
    commandersWithLearnedArmy: difference(both, general),
    combined: difference(both, rules),
  };
  const cells = rules.map((r, i) => ({
    rules: result(r),
    general: result(general[i]),
    commanders: result(commanders[i]),
    both: result(both[i]),
  }));
  const winners = rules.flatMap((r, i) =>
    r.games.map((g, j) => ({
      seed: r.seed,
      seat: g.seat,
      score: [r, general[i], commanders[i], both[i]].map((row) => value(row.games[j])),
    })),
  );
  const changed = winners.filter((w) => w.score.some((x) => x !== w.score[0]));
  return { ...effects(cells), conditional, changed };
}
