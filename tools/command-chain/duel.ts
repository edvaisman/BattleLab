import assert from 'node:assert/strict';
import type { ArmyId, GeneralMode } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints, digestState, zoneQuorum } from '@battlelab/simulation-core';
import { TransferLedger } from './transfer.js';
import { fieldSetup } from './field.js';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { chainMode } from '../../packages/simulation-core/src/v3/chain/types.js';

export const players = [
  'fair',
  'neural-v1',
  'neural-v2',
  'command-rules',
  'both',
  'general',
  'commanders',
  'memoryless',
  'skip-spread',
] as const;
export type Player = (typeof players)[number];
export interface Contest {
  id: string;
  seed: number;
  candidate: Player;
  opponent: Player;
  opening: 'free' | 'release';
}

const offline = (p: Player) =>
  p === 'both' || p === 'general' || p === 'commanders' || p === 'memoryless' || p === 'skip-spread';
const mode = (p: Player): GeneralMode => (offline(p) ? 'command-rules' : (p as GeneralMode));
function control(seats: Player[], learned?: Council): Council | undefined {
  if (seats.includes('neural-v2')) {
    assert(!seats.some(offline) && !learned, 'Deployed v2 must run without controller injection');
    return;
  }
  if (!seats.some(offline)) return;
  assert(learned, 'Supply frozen command weights for offline actors');
  return {
    fingerprint: 'offline-' + learned.fingerprint,
    pick(b, slot, duty, units, options, previous) {
      const p = seats[b.v.side];
      if (p === 'command-rules' || (p === 'general' && slot >= 0) || (p === 'commanders' && slot < 0))
        return scripted.pick(b, slot, duty, units, options, previous);
      assert(offline(p));
      const best = learned.pick(b, slot, duty, units, options, p === 'memoryless' ? undefined : previous);
      // Development-only counterfactual. Preserve the complete input, scores
      // and recurrent transition. Change only a discretionary wide approach.
      if (p === 'skip-spread' && slot >= 0 && options[best.index].id === 'spread') {
        const scores = best.logits.map((x, i) => (i === best.index ? -Infinity : x));
        const index = scores.indexOf(Math.max(...scores));
        assert(index !== best.index);
        return { ...best, index };
      }
      return best;
    },
  };
}

const counts = () => ({
  reviews: 0,
  generalChoices: 0,
  commanderChoices: 0,
  orders: 0,
  releases: 0,
  transfers: 0,
  reforms: 0,
  routes: 0,
  arrived: 0,
  scoring: 0,
});
type Pending = { tick: number; post: number; present: number; leading: number; arrived: boolean };
const sides = [0, 1] as const;

/** Keep all orders and physical state exactly as both deployed v1 actors left them.
 * Only change the future controller. A v1 continuation keeps its own memory. */
export function handoff(w: BattleSimulation, seats: Player[], reserves: number[]) {
  const { current: s, spec } = w.mission!,
    records = s.generalDecision!.sides;
  assert(w.tick === 20 && reserves.length > 0);
  const received: number[] = [];
  for (const r of records) {
    assert(
      r.mode === 'neural-v1' && r.planId === 'reinforce' && r.lastReviewTick === 20 && !r.neuralFallback,
    );
    for (const job of r.recipients) {
      const g = s.groups[job.groupIndex];
      assert(job.accepted && g.released && !g.lock && g.assignedAt === 20);
      received.push(job.groupIndex);
    }
  }
  assert.deepEqual(
    received.sort((a, b) => a - b),
    reserves,
  );
  const digest = w.getStateDigest();
  for (const i of sides) {
    const m = mode(seats[i]);
    if (m === 'neural-v1') continue;
    const r = records[i];
    spec.generals![i] = m;
    r.mode = m;
    delete r.neuralProposal;
    delete r.neuralMemory;
    delete r.neuralFingerprint;
    delete r.neuralFallback;
  }
  return digest;
}

export function match(
  job: Contest,
  seat: ArmyId,
  weights?: Council,
  preReview?: (w: BattleSimulation) => void,
  afterStep?: (w: BattleSimulation) => void,
) {
  const game = ['mixed', 'challenge', 'peer'].includes(job.id)
    ? fieldSetup(job.id, job.seed, 'command-rules')
    : loadGame(job.id);
  assert(game?.mission?.engine === 'command-v1' && Number.isSafeInteger(job.seed));
  const seats = seat === 0 ? [job.candidate, job.opponent] : [job.opponent, job.candidate];
  const matched = job.opening === 'release';
  game.mission.generals = matched ? ['neural-v1', 'neural-v1'] : [mode(seats[0]), mode(seats[1])];
  game.seed = job.seed;
  const w = new BattleSimulation(game, false, undefined, undefined, control(seats, weights));
  const s = w.mission!.current,
    score = s.score;
  const reserves = w.formations.filter((f) => !s.groups[f.index].released).map((f) => f.index);
  const reserveSet = new Set(reserves);
  const history: unknown[][] = [[], []],
    opening = ['', ''];
  const stats = [counts(), counts()];
  const ledger = new TransferLedger(seat);
  const pending = new Map<number, Pending>();
  const assignments: Record<string, number> = {},
    directives: Record<string, number> = {},
    tactics: Record<string, number> = {};
  function add(hist: Record<string, number>, k: string) {
    hist[k] = (hist[k] ?? 0) + 1;
  }
  const limit = game.mission.seconds * 20;
  let common: string | undefined;
  while (w.tick < limit && w.winnerArmyId < 0) {
    if (preReview && w.tick % 100 === 19) preReview(w);
    w.step();
    afterStep?.(w);
    if (matched && w.tick === 20) {
      common = handoff(w, seats, reserves);
      continue;
    }
    if (w.tick % 100 === 20) {
      for (const i of sides) {
        const r = s.generalDecision!.sides[i],
          c = r.chain,
          metrics = stats[i];
        assert(
          r.lastReviewTick === w.tick &&
            r.mode === mode(seats[i]) &&
            r.vision === 'fair-reports' &&
            !r.neuralFallback,
        );
        assert.equal(!!c, chainMode(r.mode));
        if (!metrics.reviews) opening[i] = r.planId;
        metrics.reviews++;
        if (c) {
          metrics.generalChoices += Number(c.choices > 1);
          metrics.commanderChoices += c.commanders.filter((k) => k.choices > 1).length;
          metrics.reforms = c.reformed;
          metrics.transfers += c.transfers.filter((t) => t.from >= 0).length;
          if (i === seat) {
            if (c.choices > 1) add(directives, c.directive);
            for (const k of c.commanders) if (k.choices > 1) add(tactics, k.tactic);
          }
        } else if (r.neuralProposal) metrics.generalChoices++;
        for (const a of r.recipients) {
          if (!a.accepted) continue;
          const j = a.groupIndex,
            g = s.groups[j],
            order = g.field!.order;
          assert(w.formations[j].armyId === i && !g.lock && g.assignedAt === w.tick);
          metrics.orders++;
          if (reserveSet.delete(j) && g.released && !matched) metrics.releases++;
          if (c) {
            assert(order.issuer && c.commanders[order.issuer.slot].members.includes(j));
            if (i === seat) add(assignments, g.profile.role + '/' + (order.method ?? a.task));
          }
          history[i].push([w.tick, j, a.task, a.post, g.goalX, g.goalZ, order.partner, order.method ?? '']);
          pending.delete(j);
          if (!score.controlTicks || (a.task !== 'secure' && a.task !== 'relieve') || g.field!.inside)
            continue;
          metrics.routes++;
          pending.set(j, { tick: w.tick, post: a.post, present: 0, leading: 0, arrived: false });
        }
      }
    }
    ledger.watch(w);
    // Same one-second residence and leading criteria as the v1 evaluation.
    for (const [j, p] of pending) {
      const f = w.formations[j],
        g = s.groups[j];
      if (
        f.isRouting ||
        !f.aliveCount ||
        g.post !== p.post ||
        g.assignedAt !== p.tick ||
        g.lock ||
        (g.rally && g.rally.phase !== 'none')
      ) {
        pending.delete(j);
        continue;
      }
      if (p.tick === w.tick) continue;
      const here = g.field!.inside >= Math.min(zoneQuorum(score), Math.ceil(f.initialCount / 5));
      p.present = here ? p.present + 1 : 0;
      p.leading = here && score.zones[p.post].leader === f.armyId ? p.leading + 1 : 0;
      if (p.present >= 20 && !p.arrived) {
        stats[f.armyId].arrived++;
        p.arrived = true;
      }
      if (p.leading >= 20) {
        stats[f.armyId].scoring++;
        pending.delete(j);
      }
    }
  }
  assert(w.winnerArmyId >= 0 && score.reason && stats.every((c) => c.reviews > 0), 'No official finish');
  if (matched) assert(common && opening.every(Boolean));
  const points = score.controlTicks ? controlPoints(score.controlTicks) : null;
  const opp = 1 - seat;
  return {
    seat,
    tick: w.tick,
    winner: w.winnerArmyId,
    reason: score.reason,
    ...(common && { common }),
    first: opening[seat],
    opposingFirst: opening[opp],
    points,
    margin: points ? points[seat] - points[opp] : null,
    remaining: [score.present[seat], score.present[opp]],
    orders: digestState(history[seat]),
    opponentOrders: digestState(history[opp]),
    digest: w.getStateDigest(),
    candidate: stats[seat],
    membership: ledger.summary(stats[seat].transfers),
    opponent: stats[opp],
    assignments,
    directives,
    tactics,
  };
}

export function duel(job: Contest, weights?: Council) {
  const games = sides.map((side) => match(job, side, weights));
  if (job.opening === 'release') assert.equal(games[0].common, games[1].common, 'Different opening by seat');
  return { ...job, games };
}
export type Pair = ReturnType<typeof duel>;
export type Game = Pair['games'][number];
export const value = (g: Game) => (g.winner === 2 ? 0.5 : Number(g.winner === g.seat));
export const result = (p: Pair) => (value(p.games[0]) + value(p.games[1])) / 2;
