/** Local command exercise. This adapter owns a separate simulation. The
 * ordinary player, replay controller, game saves and command budgets are
 * untouched. No command outside the selected hierarchy is accepted. */
import { FIELD_RULES, isNeonTeam } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { policyFor } from '../../../../packages/simulation-core/src/v3/chain/controller.js';
import type { Council } from '../../../../packages/simulation-core/src/v3/chain/review.js';
import type { Board } from '../../../../packages/simulation-core/src/v3/chain/types.js';
import { loadGame } from '../battleSetup.js';
import { check, valid, learned, type Duration, type Setup } from './rules.js';
import { draft, recommendation, type Picks } from './plans.js';
import { accepted, finish, follow, picture, review, type Debrief, type Ending } from './report.js';

import { RecordGame, compare, type Comparison, type Replay, type Complete } from './comparison.js';
import {
  confirm,
  investigate,
  selected,
  memoryOrders,
  memoryTrial,
  type MemoryOrder,
  type Trial,
  type Selection,
  type Moment,
} from './reconsider.js';

import { DecisionLog } from './memory.js';
import { ActivityLog, type Matched } from './activity.js';
import { ReceivingVote, type ReceivingMenu } from './receiver.js';
import { Watch, inspectStanding, type Instruction, type Standing } from './standing.js';
type Snapshot = ReturnType<BattleSimulation['captureSnapshot']>;
type Stop = {
  before: Snapshot;
  board: Board;
  choices: Picks;
  previous?: Debrief;
  attempt?: ReturnType<RecordGame['close']>;
};
type Playback = {
  movie: Replay;
  comparison?: Comparison;
  moments?: Moment[];
  recollections?: MemoryOrder[];
  trial?: Trial;
  standing?: Standing;
  receiver?: ReceivingMenu;
  activity?: Matched[];
};
type Run = { watch: Watch; activity: ActivityLog; done: Complete; ending: string };
type Fork = { from: Stop; test?: Trial; watch?: Watch; activity?: ActivityLog; receiver?: ReceivingVote };
type Progress = (tick: number, from: number, target: number, battle?: 1 | 2) => void;
const isReview = (tick: number) => tick % 100 === 20;

export function field(s: Setup) {
  valid(s);
  const game = loadGame(s.field);
  check(game?.mission?.engine === 'command-v1' && game.mission.scoring === 'cumulative');
  check(
    game.formations.length === 20 &&
      game.armies.length === 2 &&
      [0, 1].every(
        (side) => game.formations.reduce((n, f) => n + (f.armyId === side ? f.count : 0), 0) === 1500,
      ),
  );
  game.seed = s.seed;
  game.mission.commandRules = FIELD_RULES;
  const team = s.team ?? 'neural-v2';
  game.mission.generals = s.side ? [s.rival, team] : [team, s.rival];
  return game;
}
export class Exercise {
  readonly setup: Setup;
  private readonly w: BattleSimulation;
  private readonly names: string[];
  private readonly types: string[];
  private record?: RecordGame;
  private readonly decisions = new DecisionLog();
  private completed?: Playback;
  // Complete histories and pre-review inputs stay here. The main thread
  // only sees evidence for completed attempts, never a reusable board.
  private sources?: { now: Complete; then?: Complete };
  private replaying?: Playback;
  private delivery?: { original: Playback; conditional: Run; probe: ReceivingVote };
  private changed = 0;
  private stop?: Stop;
  private prior: Stop[] = [];
  private last?: Debrief;
  private active?: Picks;
  private capture = false;
  private request?: Board;
  private pendingOrder?: ReturnType<Exercise['preview']>;
  private version = 0;
  private readonly limit: number;
  constructor(
    s: Setup,
    private readonly progress?: Progress,
    private readonly fork?: Fork,
  ) {
    this.setup = valid(s);
    const game = field(this.setup);
    this.limit = game.mission!.seconds * 20;
    this.types = game.formations.map((f) => f.rider ?? f.unitType);
    this.names = game.formations.map((f) => f.name.replace(/^(Vermilion|Indigo) /, ''));
    const team = this.setup.team ?? 'neural-v2';
    const enemy = policyFor(this.setup.rival);
    const auto: Picks = new Map();
    const policy: Council = {
      fingerprint:
        isNeonTeam(team) || isNeonTeam(this.setup.rival)
          ? 'command-desk-v2/' + team + '/' + this.setup.rival
          : 'command-desk-v1',
      pick: (...args) => {
        const [b, slot] = args;
        check(b.v.vision === 'fair-reports' && b.fieldRevision === FIELD_RULES);
        this.record?.consult(b, this.w.mission!.current.generalDecision!.sides[b.v.side].chain);
        const ours = b.v.side === this.setup.side;
        if (ours && this.capture) this.request ??= b;
        const mode = ours ? team : this.setup.rival;
        let vote = ours ? recommendation(args, this.active ?? auto, team).pick : enemy.pick(...args);
        if (!this.fork && learned(mode)) this.decisions.add(args, vote, mode);
        const standing = this.fork?.watch;
        if (standing && ours) {
          vote = standing.decide(b, slot, args[4], vote);
          const receiving = this.fork?.receiver;
          if (receiving) vote = receiving.decide(args, vote, standing);
          if (slot === -1 && standing.receipt.order?.tick === b.v.tick) {
            const board = structuredClone(b);
            const prior = structuredClone(this.w.mission!.current.generalDecision!.sides[b.v.side].chain);
            const choices = new Map([[-1, vote.index]]);
            receiving?.plan(choices, standing);
            this.pendingOrder = {
              view: picture(board, this.names),
              plan: draft(board, prior, choices, team),
            };
          }
        }
        const trial = this.fork?.test;
        if (
          !trial ||
          b.v.tick !== trial.moment.tick ||
          b.v.side !== trial.moment.side ||
          slot !== trial.alternative.slot
        )
          return vote;
        const { original, proposed, index } = trial.alternative;
        const matches = (n: number, option: typeof original) => {
          const actual = args[4][n];
          return (
            actual && actual.id === option.id && ('focus' in actual ? actual.focus : -1) === option.focus
          );
        };
        check(
          !this.changed && matches(vote.index, original) && matches(index, proposed) && vote.index !== index,
          'This decision is no longer available.',
        );
        this.changed++;
        return { ...vote, index };
      },
    };
    this.w = new BattleSimulation(game, false, undefined, undefined, policy);
    if (fork) {
      this.stop = fork.from;
      this.w.restoreSnapshot(structuredClone(fork.from.before));
    } else this.seek(this.setup.start);
  }

  private preview() {
    check(this.stop);
    const chain = this.w.mission!.current.generalDecision?.sides[this.setup.side].chain;
    const b = this.stop.board;
    check(b.v.tick === this.w.tick + 1);
    return { view: picture(b, this.names), plan: draft(b, chain, this.stop.choices, this.setup.team) };
  }

  state() {
    const w = this.w;
    const showing = this.replaying ?? this.completed;
    const end: Ending | undefined =
      showing?.movie.result ?? (w.winnerArmyId >= 0 ? finish(w, this.setup.side) : undefined);
    return {
      version: this.version,
      setup: { ...this.setup },
      remainingUndo: this.replaying ? 0 : this.prior.length,
      last: this.replaying?.movie.report ?? this.last,
      retry: !!this.stop?.attempt,
      ...(end && showing ? showing : {}),
      end,
      live: !end ? this.preview() : undefined,
    };
  }

  choose(version: number, slot: number, index: number) {
    check(
      version === this.version &&
        !this.replaying &&
        this.stop &&
        Number.isInteger(slot) &&
        slot >= -1 &&
        slot < 3,
    );
    const plan = this.preview().plan;
    const current = slot < 0 ? plan.army : plan.commanders[slot];
    check(Number.isInteger(index) && index >= 0 && index < current.options.length);
    if (index === current.index) return this.state();
    const copy = slot === -1 ? new Map<number, number>() : new Map(this.stop.choices);
    if (index === current.normal) copy.delete(slot);
    else copy.set(slot, index);
    this.stop.choices = copy;
    this.version++;
    return this.state();
  }

  reset(version: number) {
    check(version === this.version && !this.replaying && this.stop);
    this.stop.choices = new Map();
    this.version++;
    return this.state();
  }

  undo(version: number) {
    check(version === this.version && !this.replaying && this.prior.length);
    const saved = this.prior.pop()!;
    this.w.restoreSnapshot(saved.before);
    this.decisions.rewind(saved.board.v.tick);
    this.stop = saved;
    this.last = saved.previous;
    this.completed = undefined;
    this.sources = undefined;
    this.version++;
    return this.state();
  }

  private counts(): [number, number] {
    const a = this.setup.side;
    const pts = this.w.mission!.current.score.controlTicks!;
    return [pts[a], pts[1 - a]];
  }

  private sample(last: Debrief) {
    const w = this.w;
    this.record?.observe(w);
    const watch = this.fork?.watch;
    this.fork?.activity?.record(w, this.setup.side, watch?.receipt.order?.tick);
    if (watch?.receipt.order) {
      if (watch.receipt.order.tick === w.tick) {
        check(this.pendingOrder);
        const { view, plan } = this.pendingOrder;
        watch.execution = accepted(w, view, plan, review(w, this.setup.side));
        this.fork?.receiver?.confirm(
          w.mission!.current.generalDecision!.sides[this.setup.side].chain!,
          watch,
        );
        this.pendingOrder = undefined;
      }
      follow(w, watch.execution);
    }
    follow(w, last.moves);
    last.end = w.tick;
    last.after = this.counts();
    // A short trail of actual friendly centroids. No hidden contacts.
    if (w.tick % 20 === 0 && w.tick <= last.tick + 600)
      last.paths.push(
        w.formations
          .filter((f) => f.armyId === this.setup.side && f.aliveCount > 0)
          .map((f) => ({ unit: f.index, x: f.centroidX, z: f.centroidZ, at: w.tick })),
      );
  }

  private seek(target: number) {
    const w = this.w;
    this.stop = undefined;
    const from = w.tick;
    while (w.winnerArmyId < 0) {
      check(w.tick < this.limit, 'The battle clock ended without an official result.');
      const next = w.tick + 1;
      if (next >= target && isReview(next)) {
        // Get the detached observation at the exact decision boundary.
        // Reports due on this tick have arrived. Neither army has issued
        // its orders yet. No prediction or result of this step is shown.
        const before = w.captureSnapshot();
        this.request = undefined;
        this.capture = true;
        try {
          w.step();
        } finally {
          this.capture = false;
        }
        const board: Board | undefined = this.request;
        if (board) {
          w.restoreSnapshot(before);
          this.decisions.rewind(next);
          this.stop = { board, before, choices: new Map(), previous: this.last };
          return;
        }
        // No votes at either echelon. Keep this ordinary forced review.
      } else w.step();
      if (this.last) {
        if (isReview(w.tick)) this.last.reviews.push(review(w, this.setup.side));
        this.sample(this.last);
      }
      if (w.tick % 100 === 0) this.progress?.(w.tick, from, Math.min(this.limit, target));
    }
  }

  issue(version: number, advance: Duration) {
    check(
      version === this.version && !this.replaying && this.stop && [100, 300, 600, 'end'].includes(advance),
    );
    const w = this.w;
    const { view, plan } = this.preview();
    const a = plan.army.options[plan.army.index];
    const before = this.counts(),
      from = this.stop;
    this.record = new RecordGame(view.tick, this.setup.side, from.choices, !this.fork);
    this.active = from.choices;
    try {
      w.step();
    } finally {
      this.active = undefined;
    }
    const proof = review(w, this.setup.side);
    const moves = accepted(w, view, plan, proof);
    this.prior.push(from);
    if (this.prior.length > 4) this.prior.shift();
    this.last = {
      tick: view.tick,
      end: view.tick,
      choice: a.id,
      focus: a.focus,
      area: view.zone,
      target: view.target,
      goal: a.goal,
      commanderChanges: plan.commanders.filter((c) => c.normal !== c.index).length,
      automatic: !from.choices.size,
      before,
      after: this.counts(),
      moves,
      reviews: [proof],
      paths: [],
    };
    this.sample(this.last);
    this.version++;
    this.seek(advance === 'end' ? Infinity : view.tick + advance);
    if (w.winnerArmyId >= 0) {
      const complete = this.record.close(w, this.names, this.types, plan, this.last);
      if (!this.fork) complete.history = this.decisions.snapshot();
      this.sources = { now: complete, then: from.attempt };
      this.completed = { movie: complete.movie };
      if (!this.fork) this.completed.recollections = memoryOrders(complete, this.setup);
      if (from.attempt) {
        const comparison = compare(complete, from.attempt, this.setup.side);
        this.completed.comparison = comparison;
        this.completed.moments = investigate(complete, from.attempt, comparison, this.setup);
      }
      from.attempt = complete;
    }
    this.record = undefined;
    return this.state();
  }

  // Reuse the exact pre-player review in a separate world. The player's
  // decision is repeated, then just one later vote may change.
  testReply(version: number, pick: Selection | { recollection: number }) {
    check(version === this.version && !this.replaying && this.completed && this.sources && this.prior.length);
    const trial =
      'recollection' in pick
        ? memoryTrial(this.sources.now, this.completed.recollections, this.setup.side, pick.recollection)
        : selected(this.completed.moments, pick);
    const source = trial.moment.previous ? this.sources.then : this.sources.now;
    const point = this.prior.at(-1)!;
    check(
      source && source.movie.report.tick === point.board.v.tick && point.board.v.tick < trial.moment.tick,
    );
    const fork = new Exercise(this.setup, this.progress, {
      from: { before: point.before, board: point.board, choices: new Map(source.choices) },
      test: trial,
    });
    fork.issue(0, 'end');
    check(fork.changed === 1 && fork.sources);
    const now = fork.sources.now,
      comparison = compare(now, source, this.setup.side);
    confirm(trial, now, source, comparison, this.setup.side);
    // A test of the rival often makes our first change also the first
    // change after their reply. Show the same review only once.
    if (comparison.counter?.tick === comparison.own?.tick) delete comparison.counter;
    this.replaying = { movie: now.movie, comparison, trial };
    this.version++;
    return this.state();
  }

  // Play both arms in their own simulation. No rehearsal results or
  // hidden information enter the policy, the untouched stop or a later turn.
  private playOrder(point: Stop, rule: Instruction, apply: boolean, receiver?: ReceivingVote) {
    const watch = new Watch(rule, point.board.v.tick, this.setup.side, apply);
    const activity = new ActivityLog();
    const branch = new Exercise(
      this.setup,
      (tick, from, target) =>
        this.progress?.(tick, from, target, receiver?.trial ? undefined : apply ? 2 : 1),
      {
        from: { before: point.before, board: structuredClone(point.board), choices: new Map(point.choices) },
        watch,
        activity,
        receiver,
      },
    );
    branch.issue(0, 'end');
    check(branch.sources);
    return { watch, activity, done: branch.sources.now, ending: branch.w.getStateDigest() };
  }

  private matched(standard: Run, conditional: Run, probe: ReceivingVote): Playback {
    const receiving = !!probe.trial;
    const comparison = compare(conditional.done, standard.done, this.setup.side);
    const standing = inspectStanding(
      standard.watch,
      conditional.watch,
      conditional.done,
      standard.done,
      comparison,
      receiving,
    );
    if (!receiving && !standing.order?.changed) check(standard.ending === conditional.ending);
    if (comparison.counter?.tick === comparison.own?.tick) delete comparison.counter;
    const activity = conditional.activity.compare(standard.activity, standing, receiving);
    const receiver = probe.validate(standing);
    return {
      movie: conditional.done.movie,
      comparison,
      standing,
      activity,
      ...(receiver ? { receiver } : {}),
    };
  }

  standing(version: number, rule: Instruction) {
    check(version === this.version && !this.fork && !this.replaying && this.stop);
    const point = this.stop,
      probe = new ReceivingVote();
    const standard = this.playOrder(point, rule, false),
      conditional = this.playOrder(point, rule, true, probe);
    const original = this.matched(standard, conditional, probe);
    this.delivery = original.receiver ? { original, conditional, probe } : undefined;
    this.replaying = original;
    this.version++;
    return this.state();
  }
  // The original player turn is never stepped. Keep the exact first comparison
  // in the Worker so testing a tactic needs only one additional full ending.
  tryTactic(version: number, index: number) {
    const stored = this.delivery;
    check(
      version === this.version && this.stop && !this.fork && stored && this.replaying === stored.original,
    );
    const vote = new ReceivingVote({ source: stored.probe, index });
    const changed = this.playOrder(this.stop, stored.conditional.watch.receipt.rule, true, vote);
    this.replaying = this.matched(stored.conditional, changed, vote);
    this.version++;
    return this.state();
  }
  restorePair(version: number) {
    check(version === this.version && this.delivery && this.replaying?.receiver?.selected !== undefined);
    this.replaying = this.delivery.original;
    this.version++;
    return this.state();
  }

  original(version: number) {
    check(version === this.version && this.replaying);
    this.replaying = undefined;
    this.delivery = undefined;
    this.version++;
    return this.state();
  }
}

export type State = ReturnType<Exercise['state']>;
export type Command =
  | { type: 'start'; setup: Setup }
  | { type: 'plan'; version: number; slot: number; index: number }
  | { type: 'undo' | 'reset' | 'baseline' | 'return'; version: number }
  | { type: 'tactic'; version: number; index: number }
  | { type: 'pair'; version: number }
  | { type: 'standing'; version: number; rule: Instruction }
  | { type: 'test'; version: number; pick: Selection | { recollection: number } }
  | { type: 'issue'; version: number; advance: Duration };
export type Result =
  | { type: 'state'; state: State }
  | { type: 'loading'; tick: number; from: number; target: number; battle?: 1 | 2 }
  | { type: 'failed' | 'test-failed'; message: string };
