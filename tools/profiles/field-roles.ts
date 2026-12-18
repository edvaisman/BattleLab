/** Repeat the three failed hold controls with the exact same Balanced menu.
 * Only the two hybrid policies need a swap. Compare both complete army
 * listings at every tick and compare the dual actor to the player archive.
 * No choice or listing from the other world is visible to an actor. */
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { PROFILE_RULES, RALLY_FIELD, type ArmyId, type GeneralMode } from '@battlelab/scenario-schema';
import { digestState, type BattleSimulation } from '@battlelab/simulation-core';
import { policyFor } from '../../packages/simulation-core/src/v3/chain/controller.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { control } from '../command-chain/duel.js';
import { type Condition, transferGate } from '../command-chain/retask.js';
import { fieldSetup } from '../command-chain/field.js';
import { listing } from './listing.js';

const versions = new URL('../../benchmarks/v3/profiles/v4/trained/holds.json', import.meta.url);
const proof = readFileSync(versions);
const hash = (data: Buffer) => createHash('sha256').update(data).digest('hex');
export const archive = hash(proof);
assert.equal(archive, '94caaccf33d6f1fc2eef97e750137ab0601f56b46c5874ed9fd726fc5b5c2150');
const reference: (ReturnType<typeof listing> & {
  board: string;
  seat: ArmyId;
  orders: number[];
  weights: string;
  people: number[];
})[] = JSON.parse(proof.toString('utf8')).matches;
const weights = hash(
  readFileSync(new URL('../../packages/simulation-core/src/v3/chain/weights.json', import.meta.url)),
);
assert.equal(weights, '2c6ea1df59ce1f4fe5e8bdd0042277c5872f47d100d0181f336f881376d912fd');
assert.equal(PROFILE_RULES, 'profiles-v4');
const neural = policyFor('neural-v2');
assert(neural !== scripted && policyFor('balanced-v1') === scripted);
const sides = [0, 1] as const;
export type Configuration = 'pair' | 'general' | 'commanders' | 'rules';
const teams: Record<Configuration, readonly boolean[]> = {
  pair: [true, true],
  general: [true, false],
  commanders: [false, true],
  rules: [false, false],
};

type Field = typeof PROFILE_RULES | typeof RALLY_FIELD;

function observe(role: Configuration, seat: ArmyId, field: Field, condition?: Condition) {
  const base =
    role === 'pair'
      ? neural
      : role === 'rules'
        ? scripted
        : control(seat === 0 ? [role, 'fair'] : ['fair', role], neural)!;
  const paths: unknown[] = [];
  const decisions = [0, 0];
  const actor: Council = {
    fingerprint: base.fingerprint,
    pick(b, slot, duty, units, options, previous) {
      assert.equal(b.profile, 'balanced-v1');
      assert.equal(b.fieldRevision, field);
      assert.equal(b.v.side, seat);
      const k = Number(slot >= 0);
      const result = base.pick(b, slot, duty, units, options, previous);
      assert.equal(result.memory?.length ?? 0, teams[role][k] ? (k ? 24 : 40) : 0);
      if (!teams[role][k]) assert.equal(previous, undefined);
      assert.equal(options.length, result.logits.length);
      decisions[k]++;
      paths.push([
        b.v.tick,
        slot,
        duty,
        units.map((u) => u.id),
        options.map((o) => o.id),
        result.index,
        result.logits,
        result.memory ?? null,
      ]);
      return result;
    },
  };
  const change = condition ? transferGate(seat, actor, condition) : undefined;
  return {
    policy: change?.actor ?? actor,
    before: change?.preReview,
    summary: (count: number) => ({
      updates: decisions,
      choices: digestState(paths),
      ...change?.complete(count),
    }),
  };
}

/** A witnessed physical difference invalidates the old control. Keep the
 * failed row and both results, without reporting one as the outcome. */
export class ListingFailure extends Error {
  constructor(
    readonly evidence: {
      board: string;
      seat: ArmyId;
      seed: number;
      role: Configuration;
      field: Field;
      condition?: Condition;
      failed: ReturnType<typeof listing>;
    },
  ) {
    super('Legacy listing changed play');
  }
}

export function compareRoles(
  board: string,
  seed: number,
  seat: ArmyId,
  role: Configuration,
  condition?: Condition,
  field: Field = PROFILE_RULES,
) {
  assert(teams[role] && ['mixed', 'challenge', 'peer'].includes(board));
  assert(!condition || (board === 'peer' && (role === 'rules' || role === 'pair')));
  const game = fieldSetup(board, seed, 'command-rules');
  const m = game.mission!;
  assert(m.kind === 'hold' && !m.scoring);
  assert(field === PROFILE_RULES || field === RALLY_FIELD);
  m.commandRules = field;
  const mode: GeneralMode = role === 'pair' ? 'neural-v2' : 'balanced-v1';
  const modes: [GeneralMode, GeneralMode] = seat === 0 ? [mode, 'fair'] : ['fair', mode];
  m.generals = modes;
  const people = sides.map((i) =>
    game.formations.filter((f) => f.armyId === i).reduce((n, f) => n + f.count, 0),
  );
  assert.deepEqual(people, board === 'mixed' ? [3000, 2000] : [board === 'peer' ? 40 : 250, 40]);
  const observers = sides.map(() => observe(role, seat, field, condition));
  const history: unknown[][] = [[], []];
  const accepted = [0, 0];
  const reviews = [0, 0];
  let transfers = 0;
  const handoffs: number[] = [];
  function examine(w: BattleSimulation) {
    const state = w.mission!.current;
    return sides.map((i) => {
      const g = state.generalDecision!.sides[i];
      assert.equal(g.mode, modes[i]);
      assert(!g.neuralFallback && g.vision === 'fair-reports' && g.lastReviewTick === w.tick);
      const c = g.chain;
      assert.equal(!!c, i === seat);
      const id = (j: number) => w.formations[j]?.id ?? '';
      const orders = g.recipients
        .filter((a) => a.accepted)
        .map((a) => {
          const j = a.groupIndex,
            t = state.groups[j],
            order = t.field!.order;
          assert(w.formations[j].armyId === i && !t.lock && t.assignedAt === w.tick);
          assert(!c || (order.issuer && c.commanders[order.issuer.slot].members.includes(j)));
          return [id(j), a.task, a.post, order.method, order.x, order.z, id(order.partner), order.issuer];
        });
      const direct = c?.transfers.filter((t) => t.from >= 0) ?? [];
      for (const t of direct) assert(orders.some((o) => o[0] === id(t.unit)));
      return {
        plan: g.planId,
        focus: c?.focus,
        orders,
        transfers: direct.map((t) => [id(t.unit), t.from, t.to]),
        members: c?.commanders.map((k) => [k.slot, k.tactic, k.members.map(id)]),
      };
    });
  }
  let firstTeamChange = 0;
  const comparison = listing(
    game,
    undefined,
    (a, b) => {
      const l = examine(a),
        r = examine(b);
      if (!isDeepStrictEqual(l, r)) firstTeamChange ||= a.tick;
      for (const i of sides) {
        const n = l[i].orders.length;
        accepted[i] += n;
        if (n) {
          reviews[i]++;
          history[i].push([a.tick, l[i].orders]);
        }
      }
      const count = l[seat].transfers.length;
      if (count) {
        transfers += count;
        handoffs.push(a.tick);
      }
    },
    observers,
  );
  assert(comparison.result.every((x) => x.winner >= 0));
  if (firstTeamChange) comparison.first.team = { tick: firstTeamChange };
  if (field === PROFILE_RULES && Object.keys(comparison.first).length) {
    assert(comparison.first.motion, 'Unexpected failure without a movement change');
    assert(role !== 'pair' || condition, 'Published v4 control failed');
    throw new ListingFailure({ board, seat, seed, role, field, condition, failed: comparison });
  }
  assert.deepEqual(comparison.first, {}, 'Field or orders diverged when only the listing changed');
  const dual = observers.map((o) => o.summary(transfers));
  const [a, b] = dual;
  assert.equal(a.choices, b.choices, 'Decision scores or memory changed across listings');
  assert.deepEqual(a.updates, b.updates);
  assert.equal(a.suppressed, b.suppressed);
  if (a.attempts) {
    const normalized = (x: typeof a) => x.attempts?.map(({ input, before, ...p }) => p);
    assert.deepEqual(normalized(a), normalized(b));
  }
  const base = {
    board,
    seat,
    seed,
    role,
    mode,
    field,
    weights,
    people,
    accepted,
    reviews,
    history: history.map((h) => digestState(h)),
    transfers,
    handoffs,
    counts: comparison.reviews,
    result: comparison.result,
    updates: a.updates,
    choices: a.choices,
  };
  if (role === 'pair' && !condition && field === PROFILE_RULES) {
    const target = reference.find((x) => x.board === board && x.seat === seat && x.seed === seed);
    assert(target && target.weights === weights);
    assert.deepEqual(target.people, people);
    assert.deepEqual(target.orders, accepted);
    assert.equal(target.reviews, comparison.reviews);
    assert.deepEqual(
      target.result,
      JSON.parse(JSON.stringify(comparison.result)),
      'Different from both previously recorded full games',
    );
  }
  return {
    base,
    proof: condition
      ? dual.map(({ attempts, suppressed }) => ({ attempts: attempts!, suppressed: suppressed! }))
      : undefined,
  };
}

export function transferCases(
  seed: number,
  seat: ArmyId,
  role: 'pair' | 'rules',
  field: Field = PROFILE_RULES,
) {
  const run = (c: Condition) => compareRoles('peer', seed, seat, role, c, field);
  const normal = run('normal'),
    first = run('first'),
    all = run('all');
  for (const alt of [first, all]) {
    for (const i of sides) {
      assert.deepEqual(alt.proof![i].attempts[0], normal.proof![i].attempts[0]);
    }
    if (!normal.base.transfers) assert.deepEqual(normal, alt);
  }
  if (normal.base.transfers > 0) assert(first.base.handoffs.every((t) => t > normal.base.handoffs[0]));
  assert.equal(all.base.transfers, 0);
  return { normal, first, all };
}
