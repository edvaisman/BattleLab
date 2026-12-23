import {
  acceptsFieldRequests,
  fieldRequest,
  isFieldRequest,
  requestReview,
  type FieldRequest,
  type Mission,
} from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../../BattleSimulation.js';
import { record, type MissionState } from '../state.js';
import {
  tactics,
  type Board,
  type CommandState,
  type Formation,
  type Tactic,
  type TacticPlan,
} from './types.js';

const responses = {
  accepted: 'Accepted for this review',
  manual: 'Direct orders have priority',
  unavailable: 'Formation unavailable',
  changed: 'Formation changed command',
  superseded: 'Replaced by a later request',
  refused: 'Tactic unavailable this review',
} as const;

export interface FieldReceipt {
  source: number;
  tick: number;
  unit: number;
  slot: number;
  request: FieldRequest;
  status: keyof typeof responses;
  normal?: Tactic;
}
export function fieldMessage(r: FieldReceipt) {
  return responses[r.status] + ' · ' + fieldRequest[r.request].label;
}

/** Only the caller's own formations can carry a request. A review consumes
 * exactly the delivered interval. An instruction follows neither a reassigned
 * unit nor a subsequently released player lock into another review. */
export function requestsAt(w: BattleSimulation, s: MissionState, b: Board, before?: CommandState) {
  const m = w.mission!.spec,
    { tick, side } = b.v;
  if (!s.delivered || !acceptsFieldRequests(m, side)) return [];
  const calls: FieldReceipt[] = [];
  for (let i = s.delivered - 1; i >= 0; --i) {
    const o = m.orders[i];
    if (o.tick <= tick - 100) break;
    if (!isFieldRequest(o.order) || o.tick > tick || requestReview(o.tick) !== tick) continue;
    const unit = w.formations.find((f) => f.armyId === side && f.id === o.group)?.index;
    if (unit === undefined) continue;
    const slot = before?.commanders.find((c) => c.members.includes(unit))?.slot ?? -1;
    const manual =
      s.groups[unit].lock ||
      m.orders
        .slice(i + 1, s.delivered)
        .some((next) => next.tick <= tick && next.group === o.group && !isFieldRequest(next.order));
    const status =
      slot < 0
        ? 'unavailable'
        : calls.some((r) => r.slot === slot)
          ? 'superseded'
          : manual
            ? 'manual'
            : !b.units.find((u) => u.index === unit)?.available
              ? 'unavailable'
              : 'refused';
    calls.push({ source: i, tick, unit, slot, request: o.order, status });
  }
  return calls.reverse();
}

/** Consult the ordinary policy first. Override the legal index for this
 * review only. Model state, other officers and the menu remain unchanged. */
export function respond(
  calls: FieldReceipt[],
  slot: number,
  members: Formation[],
  menu: TacticPlan[],
  normal: number,
) {
  const r = calls.find((q) => q.slot === slot && q.status === 'refused');
  if (!r) return normal;
  if (!members.some((m) => m.index === r.unit)) {
    r.status = 'changed';
    return normal;
  }
  r.normal = menu[normal].id;
  const choice = menu.findIndex((p) => p.id === fieldRequest[r.request].tactic);
  if (choice < 0) return normal;
  r.status = 'accepted';
  return choice;
}

const limit = 64;
export function confirmRequests(s: MissionState, calls: FieldReceipt[]) {
  for (const r of calls) {
    const latest = (s.fieldOrders ??= []);
    latest.push(r);
    latest.sort((a, b) => a.source - b.source);
    if (latest.length > limit) latest.shift();
    record(s, r.tick, r.unit, r.status === 'accepted' ? 'order' : 'reject', fieldMessage(r));
  }
}

export function compatibleRequests(
  m: Mission,
  s: MissionState,
  tick: number,
  units: readonly { id: string; armyId: 0 | 1 }[],
) {
  const receipts = s.fieldOrders;
  const relevant = m.orders.some((o) => isFieldRequest(o.order));
  if (!relevant) return receipts === undefined;
  if (s.delivered !== m.orders.filter((o) => o.tick <= tick).length) return false;
  const due = m.orders
    .map((o, i) => ({ o, i }))
    .filter(({ o }) => isFieldRequest(o.order) && requestReview(o.tick) <= tick);
  if (!due.length) return receipts === undefined;
  if (!Array.isArray(receipts) || receipts.length !== Math.min(due.length, limit)) return false;
  const first = due.length - receipts.length;
  for (const [index, r] of receipts.entries()) {
    if (
      !r ||
      !Number.isSafeInteger(r.source) ||
      r.source !== due[first + index].i ||
      !Number.isSafeInteger(r.unit) ||
      !Number.isSafeInteger(r.slot) ||
      r.slot < -1 ||
      typeof r.status !== 'string' ||
      !Object.hasOwn(responses, r.status)
    )
      return false;
    const o = m.orders[r.source],
      unit = units[r.unit];
    if (
      !o ||
      !isFieldRequest(o.order) ||
      r.request !== o.order ||
      unit?.id !== o.group ||
      r.tick !== requestReview(o.tick) ||
      r.tick > tick ||
      !acceptsFieldRequests(m, unit.armyId) ||
      (r.normal !== undefined && !tactics.includes(r.normal))
    )
      return false;
    const mem = s.generalDecision?.sides[unit.armyId];
    const team = mem?.chain?.commanders;
    if (!team || r.slot >= team.length || (r.slot < 0 && r.status !== 'unavailable')) return false;
    if (
      r.status === 'accepted' &&
      (r.normal === undefined ||
        (mem?.lastReviewTick === r.tick &&
          (team[r.slot]?.tactic !== fieldRequest[r.request].tactic ||
            !team[r.slot]?.members.includes(r.unit))))
    )
      return false;
    if (r.status !== 'accepted' && r.status !== 'refused' && r.normal !== undefined) return false;
  }
  return true;
}
