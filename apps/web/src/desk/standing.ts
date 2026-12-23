/** A single future instruction. This module can only see the same saved
 * review as the General. The second run does not inspect the first one. */
import { MAX_DISPATCH_AGE } from '../../../../packages/simulation-core/src/v3/fieldState.js';
import type { Council } from '../../../../packages/simulation-core/src/v3/chain/review.js';
import type { Board, DirectivePlan } from '../../../../packages/simulation-core/src/v3/chain/types.js';
import type { Complete, Comparison, Work } from './comparison.js';
import type { Movement } from './report.js';
import { check, type Setup } from './rules.js';

export const triggers = ['pressure', 'losses', 'either', 'sighting'] as const;
export const replies = ['protect', 'reinforce', 'press'] as const;
export const sectors = [-1, 0, 1, 2] as const;
export const windows = [30, 60, 120] as const;
export type Instruction = {
  trigger: (typeof triggers)[number];
  sector: (typeof sectors)[number];
  reply: (typeof replies)[number];
  fallback?: 'local';
  seconds: (typeof windows)[number];
};
export function instruction(input: Instruction): Instruction {
  check(
    input &&
      triggers.includes(input.trigger) &&
      sectors.includes(input.sector) &&
      windows.includes(input.seconds) &&
      replies.includes(input.reply) &&
      (input.fallback === undefined || (input.fallback === 'local' && input.reply === 'reinforce')),
    'Choose a listed standing order.',
  );
  return {
    trigger: input.trigger,
    sector: input.sector,
    reply: input.reply,
    seconds: input.seconds,
    ...(input.fallback ? { fallback: input.fallback } : {}),
  };
}

export type Signal = {
  source: number;
  sector: number;
  observed: number;
  received: number;
  cause: 'pressure' | 'losses' | 'sighting';
};
export function reports(b: Board, start: number, rule: Instruction): Signal[] {
  const { v } = b;
  check(v.vision === 'fair-reports');
  const out: Signal[] = [];
  function add(source: number, observed: number, received: number, cause: Signal['cause']) {
    const u = b.units.find((x) => x.index === source);
    if (
      !u ||
      !u.available ||
      u.locked ||
      u.retreating ||
      u.heldBack ||
      !u.people ||
      u.lastAssigned > observed ||
      u.sector < 0 ||
      u.sector >= b.sectors ||
      (rule.sector !== -1 && u.sector !== rule.sector)
    )
      return;
    if (observed <= start || observed > received || received > v.tick || v.tick > start + rule.seconds * 20)
      return;
    if (cause === 'sighting' ? v.tick - observed >= 120 : v.tick - observed > MAX_DISPATCH_AGE) return;
    out.push({ source, sector: u.sector, observed, received, cause });
  }
  if (rule.trigger === 'sighting') {
    const s = b.contact;
    if (s && v.groups.some((g) => g.relation === 'other' && g.id === 'report-' + s.source + '-' + s.observed))
      add(s.source, s.observed, s.received, 'sighting');
  } else
    for (const d of v.dispatches) {
      if (
        (d.cause === 'pressure' || d.cause === 'losses') &&
        (rule.trigger === 'either' || rule.trigger === d.cause)
      )
        add(d.source, d.observed, d.arrives, d.cause);
    }
  // Consider the newest observation first, with a stable source tie-break.
  return out.sort(
    (a, b) =>
      b.observed - a.observed ||
      b.received - a.received ||
      a.source - b.source ||
      Number(a.cause === 'pressure') - Number(b.cause === 'pressure'),
  );
}

type Vote = ReturnType<Council['pick']>;
type Local = 'press' | 'protect';
function local(p: DirectivePlan): p is DirectivePlan & { id: Local } {
  return (p.id === 'press' || p.id === 'protect') && p.transfers.length === 0;
}

// Consider transfers for every matching report before falling back on any
// of them. A newer report must not steal help from an eligible command.
function response(plans: DirectivePlan[], signals: Signal[], rule: Instruction, vote: Vote) {
  const preferred = (options: number[]) =>
    options.includes(vote.index)
      ? vote.index
      : options.reduce((i, j) => (vote.logits[j] > vote.logits[i] ? j : i));
  function available(backup: boolean) {
    for (const signal of signals) {
      const indices = plans.flatMap((p, i) =>
        p.focus === signal.sector && (backup ? local(p) : p.id === rule.reply) ? [i] : [],
      );
      if (!indices.length) continue;
      // Restrict the existing learned ranking to legal answers to this report.
      const index = preferred(indices);
      const plan = plans[index];
      if (!backup) return { index, signal };
      check(local(plan));
      const options = indices
        .map((i) => plans[i])
        .filter(local)
        .map((p) => p.id);
      return { index, signal, local: { choice: plan.id, options } };
    }
  }
  return available(false) ?? (rule.fallback === 'local' ? available(true) : undefined);
}
export type Opportunity = {
  tick: number;
  signal: Signal;
  original: { id: string; focus: number };
  local?: { choice: Local; options: Local[] };
  changed: boolean;
  transfers: { unit: number; from: number; to: number }[];
};
export type Receipt = {
  rule: Instruction;
  start: number;
  expires: number;
  reviews: number;
  blocked: number;
  first?: { tick: number; signal: Signal };
  order?: Opportunity;
};
export type Standing = Receipt & {
  assigned: Work[];
  without: Work[];
  execution: Movement[];
  ordinary: Movement[];
};
export class Watch {
  readonly receipt: Receipt;
  // Save this only to check matched inputs inside the worker.
  evidence?: string;
  execution: Movement[] = [];
  constructor(
    rule: Instruction,
    start: number,
    readonly side: Setup['side'],
    private readonly apply: boolean,
  ) {
    const valid = instruction(rule);
    this.receipt = { rule: valid, start, expires: start + 20 * valid.seconds, reviews: 0, blocked: 0 };
  }
  decide(b: Board, slot: number, menu: Parameters<Council['pick']>[4], vote: Vote): Vote {
    const log = this.receipt,
      tick = b.v.tick;
    if (log.order || slot !== -1 || b.v.side !== this.side || tick <= log.start || tick > log.expires)
      return vote;
    check(
      tick % 100 === 20 &&
        menu.length > 1 &&
        menu.length === vote.logits.length &&
        menu.every((p) => 'focus' in p),
    );
    const plans = menu as DirectivePlan[];
    const normal = plans[vote.index];
    check(normal);
    log.reviews++;
    const offers = reports(b, log.start, log.rule);
    if (!offers.length) return vote;
    log.first ??= { tick, signal: offers[0] };
    const answer = response(plans, offers, log.rule, vote);
    if (answer) {
      const { index, signal } = answer;
      this.evidence = JSON.stringify([b, menu, vote]);
      log.order = {
        tick,
        signal,
        ...(answer.local ? { local: answer.local } : {}),
        original: { id: normal.id, focus: normal.focus },
        changed: index !== vote.index,
        transfers: plans[index].transfers.map(({ unit, from, to }) => ({ unit, from, to })),
      };
      return this.apply && index !== vote.index ? { ...vote, index } : vote;
    }
    log.blocked++;
    return vote;
  }
}
export function inspectStanding(
  off: Watch,
  on: Watch,
  a: Complete,
  b: Complete,
  diff: Comparison,
  receiving = false,
): Standing {
  const log = on.receipt,
    side = on.side;
  check(
    off.side === side && JSON.stringify(off.receipt) === JSON.stringify(log),
    'Different order histories',
  );
  const when = log.order?.tick;
  check(off.evidence === on.evidence && !!when === !!off.evidence);
  const first = a.movie.frames[0].tick;
  check(first === log.start && b.movie.frames[0].tick === first);
  const limit = when ?? diff.until;
  // Match all assignments before the decision and the rival's simultaneous work.
  for (const i of [0, 1] as const) {
    const same = (x: Complete) =>
      x.movie.orders[i].filter((t) => t.tick < limit || (t.tick === limit && i !== side));
    check(JSON.stringify(same(a)) === JSON.stringify(same(b)));
  }
  if (receiving) check(log.order?.transfers.length && log.rule.reply === 'reinforce');
  if (!receiving && !log.order?.changed) {
    check(
      !diff.own &&
        !diff.rival &&
        !diff.motion &&
        !diff.lives &&
        !diff.casualties &&
        !diff.points &&
        JSON.stringify(a.movie.result) === JSON.stringify(b.movie.result),
    );
  }
  let assigned: Work[] = [],
    without: Work[] = [];
  if (when) {
    check(when > first && when <= diff.until && when <= log.expires);
    for (const at of [diff.motion, diff.lives, diff.casualties, diff.points, diff.own?.tick])
      check(at === undefined || at >= when);
    check(!diff.rival || diff.rival.tick > when);
    const read = (x: Complete, watch: Watch) => {
      const council = x.movie.councils.find((t) => t.side === side && t.tick === when);
      const orders = x.movie.orders[side].find((t) => t.tick === when);
      const msg = log.order!.signal;
      const proof = x.movie.report.reviews.find((t) => t.tick === when);
      check(council && orders && proof);
      const option = log.order!;
      const override = receiving || watch === on;
      if (option.local)
        check(
          log.rule.fallback === 'local' &&
            log.rule.reply === 'reinforce' &&
            option.local.options.includes(option.local.choice) &&
            !option.transfers.length,
        );
      check(
        proof.id === (override ? (option.local?.choice ?? log.rule.reply) : option.original.id) &&
          proof.focus === (override ? option.signal.sector : option.original.focus),
      );
      check(
        orders.units.length === watch.execution.length &&
          orders.units.every((task) =>
            watch.execution.some((t) => t.unit === task.unit && t.slot === task.slot),
          ),
      );
      if (override)
        for (const move of option.transfers) {
          check(
            proof.teams[move.to].members.includes(move.unit) &&
              orders.units.some((t) => t.slot === move.to && t.unit === move.unit),
          );
        }
      const list =
        msg.cause === 'sighting'
          ? council.sight
            ? [{ ...council.sight, cause: 'sighting' }]
            : []
          : council.messages;
      check(
        list.some(
          (d) =>
            d.source === msg.source &&
            d.cause === msg.cause &&
            d.observed === msg.observed &&
            d.received === msg.received,
        ),
      );
      return orders.units;
    };
    assigned = read(a, on);
    without = read(b, off);
  }
  return { ...log, assigned, without, execution: on.execution, ordinary: off.execution };
}
