/** Independent completion of Neon's Team 3 mixed-field study. */
import assert from 'node:assert/strict';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { FIELD_RULES, type ArmyId } from '@battlelab/scenario-schema';
import { loadGame } from '../../../apps/web/src/battleSetup.js';
import { policyFor } from '../../../packages/simulation-core/src/v3/chain/controller.js';
import { scripted, type Council } from '../../../packages/simulation-core/src/v3/chain/review.js';
import type {
  Board,
  CommandState,
  DirectivePlan,
} from '../../../packages/simulation-core/src/v3/chain/types.js';
import { TransferLedger } from '../../command-chain/transfer.js';
import { History, difference, official, rounded, census } from './history.js';

export interface Large {
  map: 'v3_contested_ridge' | 'v4_wooded_valley';
  seed: number;
  seat: ArmyId;
  rival: 'daring-v1' | 'balanced-v1';
}
const learned = policyFor('neural-v2');
assert.notEqual(learned, scripted);
const transfer = (plan: DirectivePlan) => plan.transfers.some((t) => t.from >= 0);
const length = (v: number[]) => rounded(Math.sqrt(v.reduce((q, x) => q + x * x, 0)));

export function firstChoice(args: Parameters<Council['pick']>, v: ReturnType<Council['pick']>) {
  const [b, slot, , , options, memory] = args;
  if (slot >= 0 || b.v.tick <= 20) return;
  const plans = options as DirectivePlan[];
  assert(plans.every((p) => 'transfers' in p));
  const indices = plans.map((_, i) => i).sort((i, j) => v.logits[j] - v.logits[i] || i - j);
  const moves = indices.filter((i) => transfer(plans[i]));
  const normalIndex = v.index,
    transferIndex = moves[0],
    noTransferIndex = indices.find((i) => !transfer(plans[i]));
  if (transferIndex === undefined || noTransferIndex === undefined) return;
  assert([noTransferIndex, transferIndex].includes(normalIndex));
  const natural = plans[normalIndex],
    alternate = plans[transferIndex],
    other = plans[noTransferIndex];
  const prior = memory ?? [];
  const tick = b.v.tick;
  return {
    tick,
    inputDigest: digestState({
      side: b.v.side,
      tick,
      options: plans.map((p) => p.id + ':' + p.focus + ':' + p.transfers.length),
      memory: memory ?? null,
    }),
    normalIndex,
    normalIsTransfer: transfer(natural),
    normalDirective: natural.id,
    normalFocus: natural.focus,
    normalScore: rounded(v.logits[normalIndex]),
    transferIndex,
    transferDirective: alternate.id,
    transferFocus: alternate.focus,
    transferScore: rounded(v.logits[transferIndex]),
    transferMoves: alternate.transfers.map(({ unit, from, to }) => ({ unit, from, to })),
    noTransferIndex,
    noTransferDirective: other.id,
    noTransferFocus: other.focus,
    noTransferScore: rounded(v.logits[noTransferIndex]),
    menuSize: plans.length,
    menuTransferCount: moves.length,
    sight: b.contact ?? null,
    memorySummary: {
      hasPriorMemory: prior.length > 0,
      priorLen: prior.length,
      priorNorm: length(prior),
      priorMean: prior.length ? rounded(prior.reduce((s, x) => s + x, 0) / prior.length) : 0,
      nextNorm: length(v.memory ?? []),
    },
    ownAlive: b.units.reduce((n, u) => n + u.people, 0),
    ownInitial: b.units.reduce((n, u) => n + u.initial, 0),
    remainingTicks: b.v.remaining,
    heldTicks: b.v.heldTicks,
    requiredTicks: b.v.requiredTicks,
    leader: b.v.leader,
  };
}

type Choice = NonNullable<ReturnType<typeof firstChoice>>;
export type Consult = (board: Board, previous: CommandState | undefined) => void;
export type Redirect = (args: Parameters<Council['pick']>, vote: ReturnType<Council['pick']>) => number;
export function play(
  job: Large,
  branch: 'transfer' | 'no-transfer' | 'stock',
  audit?: Consult,
  redirect?: Redirect,
  observe?: (args: Parameters<Council['pick']>) => void,
) {
  const { map, seat, seed, rival } = job;
  const setup = loadGame(map);
  assert(setup?.mission && FIELD_RULES === 'profiles-v8');
  const own = branch === 'stock' ? 'neural-v2' : 'balanced-v1';
  setup.mission.generals = seat ? [rival, own] : [own, rival];
  setup.mission.commandRules = FIELD_RULES;
  setup.seed = seed;
  const history = new History();
  const ledger = new TransferLedger(seat);
  const at: { choice?: Choice; input?: string; before?: ReturnType<History['sign']> } = {};
  const wrapper: Council = {
    fingerprint: 'offline-t3-counterfactual',
    pick(...args) {
      const [b] = args;
      assert(b.v.vision === 'fair-reports' && b.fieldRevision === FIELD_RULES);
      // Diagnostic history stays detached from the game.
      if (observe && b.v.side === seat) observe(structuredClone(args));
      if (at.choice && b.v.tick > at.choice.tick) {
        audit?.(b, w.mission!.current.generalDecision!.sides[b.v.side].chain);
        if (redirect) {
          assert.equal(b.profile, b.v.side === seat ? 'balanced-v1' : rival);
          const vote = (b.v.side === seat ? learned : scripted).pick(...args);
          const index = redirect(args, vote);
          assert(Number.isInteger(index) && args[4][index]);
          return { ...vote, index };
        }
      }
      if (b.v.side !== seat) {
        assert.equal(b.profile, rival);
        return scripted.pick(...args);
      }
      assert.equal(b.profile, 'balanced-v1');
      const normal = learned.pick(...args);
      if (at.choice) return normal;
      const choice = firstChoice(args, normal);
      if (!choice) return normal;
      at.choice = choice;
      at.input = digestState([args, normal]);
      at.before = history.sign();
      return { ...normal, index: branch === 'transfer' ? choice.transferIndex : choice.noTransferIndex };
    },
  };
  const w = new BattleSimulation(
    setup,
    false,
    undefined,
    undefined,
    branch === 'stock' ? undefined : wrapper,
  );
  const s = w.mission!.current;
  let laterAcceptedOrders = 0,
    laterTransfers = 0,
    laterReviews = 0,
    shifts = 0;
  const limit = setup.mission.seconds * 20;
  while (w.winnerArmyId < 0 && w.tick < limit) {
    w.step();
    history.observe(w);
    ledger.watch(w);
    if (w.tick % 100 === 20) {
      const own = s.generalDecision!.sides[seat];
      const n = own.chain!.transfers.filter((t) => t.from >= 0).length;
      shifts += n;
      if (at.choice && w.tick > at.choice.tick) {
        laterReviews++;
        laterAcceptedOrders += own.recipients.filter((r) => r.accepted).length;
        laterTransfers += n;
      }
    }
  }
  const out = official(w, seat);
  const ending = {
    ...out,
    branch: at.choice ? branch : 'normal',
    laterAcceptedOrders,
    laterTransfers,
    laterReviews,
    seatControlTicks: out.controlTicks[seat],
    oppControlTicks: out.controlTicks[1 - seat],
  };
  const receipt = history.sign();
  const transfers = ledger.summary(shifts).moves;
  return { history, ending, at, receipt, transfers, census: census(w, seat) };
}

export function large(job: Large) {
  const yes = play(job, 'transfer');
  const choice = yes.at.choice;
  const no = choice ? play(job, 'no-transfer') : yes;
  assert.deepEqual(no.at, yes.at);
  const original = !choice || choice.normalIsTransfer ? yes : no;
  const stock = play(job, 'stock');
  assert.deepEqual(original.receipt, stock.receipt);
  assert.deepEqual(original.transfers, stock.transfers);
  for (const key of ['winner', 'reason', 'endTick', 'seatAlive', 'oppAlive', 'controlTicks'] as const)
    assert.deepEqual(original.ending[key], stock.ending[key]);
  const plain = {
    ...job,
    field: FIELD_RULES,
    eligible: !!choice,
    choice: choice ?? null,
    transfer: choice ? yes.ending : null,
    noTransfer: no.ending,
  };
  const shared = { stock: { digest: stock.ending.finalDigest, ...stock.receipt }, no: no.receipt };
  if (!choice)
    return {
      submitted: {
        ...plain,
        deltaSeatWon: 0,
        deltaControlMargin: 0,
        deltaSeatCasualties: 0,
        deltaOppCasualties: 0,
        winnerReversal: false,
        reversalDirection: 'none',
      },
      ...shared,
    };
  const a = yes.ending,
    b = no.ending,
    deltaSeatWon = a.seatWon - b.seatWon;
  const winnerReversal = a.winner !== b.winner;
  const submitted = {
    ...plain,
    normalChoseTransfer: choice.normalIsTransfer,
    deltaSeatWon,
    deltaControlMargin: a.seatControlTicks - a.oppControlTicks - (b.seatControlTicks - b.oppControlTicks),
    deltaSeatCasualties: a.seatCasualties - b.seatCasualties,
    deltaOppCasualties: a.oppCasualties - b.oppCasualties,
    winnerReversal,
    reversalDirection: !winnerReversal
      ? 'none'
      : deltaSeatWon > 0
        ? 'transfer_helps'
        : deltaSeatWon < 0
          ? 'transfer_hurts'
          : 'neutral',
  };
  const diff = difference(yes.history, no.history, job.seat);
  const tick = choice.tick;
  const arrivals = yes.transfers.filter((t) => t.tick === tick);
  assert.equal(arrivals.length, choice.transferMoves.filter((t) => t.from >= 0).length);
  assert(diff.own === tick && (!diff.reply || diff.reply > tick) && (!diff.move || diff.move > tick));
  return {
    submitted,
    ...shared,
    yes: yes.receipt,
    first: diff,
    arrivals,
    input: yes.at.input,
    before: yes.at.before,
    transferWork: yes.history.review(tick),
    otherWork: no.history.review(tick),
  };
}
