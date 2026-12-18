/** Isolate the value of the General's direct-transfer proposals.
 * All three arms use an identical offline adapter and normal unit physics. */
import assert from 'node:assert/strict';
import { type BattleSimulation, digestState } from '@battlelab/simulation-core';
import type { ArmyId } from '@battlelab/scenario-schema';
import type { Council, Proposal } from '../../packages/simulation-core/src/v3/chain/review.js';
import { scripted } from '../../packages/simulation-core/src/v3/chain/review.js';
import type { Row } from './bench.js';
import { match, type Game, type Contest } from './duel.js';
import { difference, summarize, checkPairs } from './results.js';

export type Condition = 'normal' | 'first' | 'all';
function direct(option: Proposal) {
  return 'transfers' in option ? option.transfers.filter((t) => t.from >= 0) : [];
}
type Attempt = {
  tick: number;
  chosen: string;
  alternative: string;
  count: number;
  before: string;
  input: string;
  transition: string;
  rank: number;
};
const title = (p: Proposal) => ('transfers' in p ? p.id + '/' + p.focus : p.id);

/** One independent intervention per world, including each reversed listing. */
export function transferGate(seat: ArmyId, policy: Council, condition: Condition) {
  let before = '',
    suppressed = 0,
    issued = 0;
  const attempts: Attempt[] = [];
  const actor: Council = {
    fingerprint: policy.fingerprint,
    pick(b, slot, duty, units, options, previous) {
      assert.equal(b.v.side, seat);
      const result = policy.pick(b, slot, duty, units, options, previous);
      const chosen = options[result.index];
      const n = direct(chosen).length;
      if (!n) return result;
      assert(slot === -1 && before);
      const ids = options.map((_, i) => i).sort((a, b) => result.logits[b] - result.logits[a] || a - b);
      const other = ids.find((i) => !direct(options[i]).length);
      assert(ids[0] === result.index && other !== undefined && other !== result.index);
      const first = !attempts.length;
      attempts.push({
        tick: b.v.tick,
        chosen: title(chosen),
        alternative: title(options[other]),
        count: n,
        before: first ? before : '',
        input: digestState([b, duty, units, options, previous ?? null]),
        transition: digestState([result.logits, result.index, result.memory ?? null]),
        rank: ids.indexOf(other) + 1,
      });
      if (condition === 'normal' || (condition === 'first' && !first)) {
        issued += n;
        return result;
      }
      suppressed++;
      // Do not rescore or alter the memory computation. Only change which
      // directive the local commanders receive on this review.
      return { ...result, index: other };
    },
  };
  function preReview(w: BattleSimulation) {
    if (!attempts.length) before = w.getStateDigest();
  }
  function complete(count: number) {
    assert.equal(issued, count);
    assert.equal(
      suppressed,
      condition === 'normal' ? 0 : condition === 'first' ? Number(!!attempts.length) : attempts.length,
    );
    return { attempts, suppressed };
  }
  return { actor, preReview, complete };
}

function run(job: Contest, seat: ArmyId, policy: Council, condition: Condition) {
  const gate = transferGate(seat, policy, condition);
  const game = match({ ...job, candidate: 'both' }, seat, gate.actor, gate.preReview);
  return { game, ...gate.complete(game.candidate.transfers) };
}

type Path = ReturnType<typeof run>;
export type Shift = Row & {
  conditions: { normal: Attempt[]; first: Path; all: Path }[];
};
function verify(g: Game, normal: Attempt[], first: Path, all: Path) {
  for (const x of [first, all]) {
    assert.equal(g.seat, x.game.seat);
    assert.equal(g.common, x.game.common);
    assert.deepEqual(x.attempts[0], normal[0], 'Intervention started from a different world or actor state');
    if (!normal.length) assert.deepEqual(g, x.game, 'An inactive intervention changed play');
  }
  assert.equal(
    normal.reduce((n, t) => n + t.count, 0),
    g.candidate.transfers,
  );
  assert.equal(all.suppressed, all.attempts.length);
  assert.equal(all.game.candidate.transfers, 0);
  assert.equal(first.suppressed, Number(!!normal.length));
  assert.equal(
    first.attempts.slice(1).reduce((n, t) => n + t.count, 0),
    first.game.candidate.transfers,
  );
  for (const attempts of [normal, first.attempts, all.attempts]) {
    for (const [i, t] of attempts.entries()) {
      assert(t.tick % 100 === 20 && t.tick > (attempts[i - 1]?.tick ?? 0));
      assert(t.count >= 1 && t.rank > 1 && t.input && t.transition && (i || t.before));
    }
  }
  if (normal.length) {
    const tick = normal[0].tick;
    assert.equal(g.membership.moves[0]?.tick, tick);
    assert(first.game.membership.moves.every((t) => t.tick > tick));
    assert(all.game.membership.moves.length === 0);
  }
}

export function changeCommand(job: Contest, actor?: Council) {
  assert(job.opponent === 'fair');
  assert(job.candidate === (actor ? 'both' : 'command-rules'));
  const control = actor ?? scripted;
  const games: Game[] = [];
  const conditions: Shift['conditions'] = [];
  for (const seat of [0, 1] as const) {
    const { game, attempts } = run(job, seat, control, 'normal');
    const first = run(job, seat, control, 'first');
    const all = run(job, seat, control, 'all');
    verify(game, attempts, first, all);
    games.push(game);
    conditions.push({ normal: attempts, first, all });
  }
  assert.equal(games[0].common, games[1].common);
  return { ...job, games, conditions };
}

export function commandEffect(rows: Shift[]) {
  checkPairs(rows);
  const base: Row[] = rows.map(({ conditions, ...pair }) => {
    assert(conditions.length === 2);
    assert.equal(pair.candidate, pair.weights ? 'both' : 'command-rules');
    for (const [i, c] of conditions.entries()) verify(pair.games[i], c.normal, c.first, c.all);
    return pair;
  });
  const all = rows.flatMap((r) => r.conditions);
  const compare = (variant: 'first' | 'all') => {
    const alt = rows.map((r, i) => ({ ...base[i], games: r.conditions.map((c) => c[variant].game) }));
    const effect = difference(base, alt);
    const flips = base.flatMap((p, i) =>
      p.games.flatMap((g, j) => {
        const other = alt[i].games[j];
        if (other.winner === g.winner) return [];
        return [
          {
            seed: p.seed,
            seat: g.seat,
            original: g.winner,
            substitute: other.winner,
            at: rows[i].conditions[j].normal[0].tick,
            delta: g.margin === null ? null : g.margin - other.margin!,
          },
        ];
      }),
    );
    assert.equal(flips.length, effect.winnerChanged);
    return { result: summarize(alt), effect, flips };
  };
  return {
    normal: summarize(base),
    gamesWithoutAttempt: all.filter((c) => !c.normal.length).length,
    laterTransferAfterDelay: all.filter((c) => !!c.first.game.candidate.transfers).length,
    proposalsSuppressed: all.reduce((n, c) => n + c.all.suppressed, 0),
    first: compare('first'),
    all: compare('all'),
  };
}
