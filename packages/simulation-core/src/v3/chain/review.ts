import type { ArmyId } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../../BattleSimulation.js';
import type { CandidatePlan, GeneralRecipientRecord, SideGeneralMemory } from '../armyGeneral.js';
import type { GeneralView } from '../generalView.js';
import type { MissionState } from '../state.js';
import { belongs, chainBoard, free, label, mirroredSlotOrder, postFor } from './board.js';
import { confirmRequests, requestsAt, respond, type FieldReceipt } from './requests.js';
import { tacticsFor } from './commander.js';
import { directivesFor } from './general.js';
import type {
  Board,
  CommandState,
  Directive,
  DirectivePlan,
  Formation,
  Review,
  TacticPlan,
} from './types.js';

export type Proposal = DirectivePlan | TacticPlan;
export interface Council {
  fingerprint: string;
  pick: (
    b: Board,
    slot: number,
    duty: Directive,
    units: Formation[],
    options: Proposal[],
    previous: number[] | undefined,
  ) => { index: number; logits: number[]; memory?: number[] };
}
export const scripted: Council = {
  fingerprint: 'command-rules-1',
  pick(_b, _slot, _duty, _units, options) {
    const logits = options.map((o) => o.score);
    return { index: logits.indexOf(Math.max(...logits)), logits };
  },
};

function select<T extends Proposal>(
  c: Council,
  b: Board,
  slot: number,
  duty: Directive,
  units: Formation[],
  options: T[],
  prior?: number[],
  direct?: (normal: number) => number,
) {
  if (!options.length) throw Error('Missing command alternative');
  const p =
    options.length === 1
      ? { index: 0, logits: [0], memory: prior }
      : c.pick(b, slot, duty, units, options, prior);
  if (!options[p.index] || p.logits.length !== options.length || !p.logits.every(Number.isFinite))
    throw Error('Invalid command decision');
  const picked = direct ? direct(p.index) : p.index;
  const next =
    options
      .map((_, i) => i)
      .filter((i) => i !== picked)
      .sort((a, c) => p.logits[c] - p.logits[a])[0] ?? picked;
  return {
    choice: options[picked],
    alternative: options[next].goal,
    choices: options.length,
    score: p.logits[picked],
    runnerUp: p.logits[next],
    ...(p.memory && { memory: p.memory }),
  };
}

export function planCommand(
  b: Board,
  previous: CommandState | undefined,
  policy: Council,
  calls?: FieldReceipt[],
) {
  const plans = directivesFor(b);
  const { choice: d, ...ranking } = select(policy, b, -1, 'continue', b.units, plans, previous?.memory);
  const changes = new Map(d.transfers.map((t) => [t.unit, t.to]));
  const incoming = new Set(changes.keys());
  const commanders: Review[] = [];
  const orders: CandidatePlan['assignments'] = [];
  const assigned = new Set<number>();
  let reformed = 0;
  for (const slot of mirroredSlotOrder(b)) {
    const last = previous?.commanders[slot];
    const members = b.units.filter((u) => belongs(u, slot, changes));
    const ids = members.map((u) => u.index);
    const reform =
      !!last && (last.members.length !== ids.length || last.members.some((id, k) => id !== ids[k]));
    if (reform) reformed++;
    const duty = d.focus === slot || d.focus === -1 ? d.id : 'continue';
    const options = tacticsFor(b, slot, duty, members, incoming);
    const { choice, ...local } = select(
      policy,
      b,
      slot,
      duty,
      members,
      options,
      last?.memory,
      calls?.length ? (normal) => respond(calls, slot, members, options, normal) : undefined,
    );
    for (const a of choice.orders) {
      const unit = members.find((u) => u.index === a.groupIndex);
      if (
        !unit ||
        !free(unit) ||
        assigned.has(unit.index) ||
        unit.id !== a.groupId ||
        a.releaseReserve !== unit.heldBack ||
        a.post !== postFor(b, slot) ||
        !Number.isFinite(a.x) ||
        !Number.isFinite(a.z) ||
        (a.partner !== -1 && (!ids.includes(a.partner) || a.partner === a.groupIndex))
      )
        throw Error('Invalid order from ' + label(b, slot));
      assigned.add(unit.index);
      orders.push({ ...a, issuer: { slot, duty, tactic: choice.id }, handoff: incoming.has(unit.index) });
    }
    commanders[slot] = {
      slot,
      post: postFor(b, slot),
      members: ids,
      duty,
      tactic: choice.id,
      goal: choice.goal,
      accepted: 0,
      updates: (last?.updates ?? 0) + Number(options.length > 1),
      ...local,
    };
  }
  if (incoming.size !== d.transfers.length || d.transfers.some((t) => !assigned.has(t.unit)))
    throw Error('A transfer must have exactly one commander order');
  const reserves = b.units
    .filter((u) => u.available && u.heldBack && !incoming.has(u.index))
    .map((u) => u.index);
  const unavailable = b.units.filter((u) => !u.available).map((u) => u.index);
  const chain: CommandState = {
    version: 1,
    fingerprint: policy.fingerprint,
    directive: d.id,
    focus: d.focus,
    goal: d.goal,
    ...ranking,
    updates: (previous?.updates ?? 0) + Number(plans.length > 1),
    commanders,
    reserves,
    unavailable,
    changes: previous?.changes ?? 0,
    reformed: (previous?.reformed ?? 0) + reformed,
    transfers: d.transfers,
    ...(d.report && { report: { ...d.report } }),
    lastOrders: previous?.lastOrders.slice() ?? [],
  };
  const plan: CandidatePlan = {
    id: 'command',
    goal: d.goal,
    score: ranking.score,
    expectedClaims: b.v.own.claims,
    assignments: orders,
    workUnits: plans.length + commanders.reduce((n, c) => n + c.choices, 0),
  };
  return { chain, plan };
}

export function prepare(
  w: BattleSimulation,
  s: MissionState,
  v: GeneralView,
  mem: SideGeneralMemory,
  policy: Council,
) {
  const board = chainBoard(w, s, v, mem.chain);
  const calls = requestsAt(w, s, board, mem.chain);
  return { ...planCommand(board, mem.chain, policy, calls), calls };
}

export function complete(
  s: MissionState,
  mem: SideGeneralMemory,
  side: ArmyId,
  tick: number,
  result: ReturnType<typeof prepare>,
  recipients: GeneralRecipientRecord[],
  enabled: boolean,
) {
  const { chain, plan } = result;
  const accepted = recipients.filter((r) => r.accepted);
  if (enabled && accepted.length !== plan.assignments.length)
    throw Error('Command validation and dispatch disagree');
  if (!enabled) {
    // A no-dispatch counterfactual cannot transfer ownership or consume a report.
    mem.reviewCount++;
    mem.stayedCount++;
    mem.lastReviewTick = tick;
    mem.recipients = recipients;
    mem.reason = 'Dispatch disabled for comparison';
    mem.changedSummary = 'No orders changed';
    return;
  }
  confirmRequests(s, result.calls);
  for (const r of accepted) {
    const c = chain.commanders.find((c) => c.members.includes(r.groupIndex))!;
    c.accepted++;
    chain.lastOrders.push({ ...r, slot: c.slot, tick });
  }
  // Cap the review trail independently of battle duration and army size.
  chain.lastOrders = chain.lastOrders.slice(-12);
  chain.changes += accepted.length;
  if (chain.report) s.command!.latest[side] = chain.report;
  mem.chain = chain;
  mem.planId = chain.directive;
  mem.goal = chain.goal;
  mem.lastWorkUnits = plan.workUnits;
  mem.lastReviewTick = tick;
  mem.reviewCount++;
  mem.expectedClaims = plan.expectedClaims;
  mem.runnerUp = chain.alternative;
  mem.runnerUpScore = chain.runnerUp;
  mem.chosenScore = chain.score;
  mem.recipients = recipients;
  if (accepted.length) {
    mem.lastChangeTick = tick;
    mem.replanCount++;
  } else mem.stayedCount++;
  mem.reason = chain.report
    ? 'Report · ' + chain.report.cause + ' at tick ' + chain.report.observed
    : chain.goal;
  mem.changedSummary = accepted.length
    ? accepted.length + ' orders · ' + chain.transfers.length + ' transfers'
    : 'Kept current unit orders';
}
