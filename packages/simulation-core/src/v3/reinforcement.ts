/** A player may set a single contingency on any friendly formation. Neither
 * the General nor its field commander is replaced while the player waits.
 * The condition reads only fields also available in fairGeneralView. */
import {
  REINFORCE_ORDERS,
  SUPPLY_ORDERS,
  SUPPLY_POSTS,
  isReinforcement,
  supportsReinforcement,
  type Directive,
  type Mission,
  type RecordedDirective,
} from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../BattleSimulation.js';
import {
  LifecycleState,
  unpackLifecycle,
  type SimSnapshot,
  type FormationRuntimeState as Formation,
} from '../types.js';
import { inZone } from './objective.js';
import type { MissionState } from './state.js';
import { isRecoveringOrReforming } from './rally.js';

type Subject = Pick<Formation, 'id' | 'index' | 'armyId' | 'initialCount'>;
type Position = Pick<Formation, 'aliveCount' | 'isRouting'>;
type Signal = { tick: number; unit: number; left: number; inside: number };
export interface Reinforcement {
  /** Index in the delivered prefix of the player tape. Never read its future. */
  source: number;
  unit: number;
  post: number;
  status:
    | 'waiting'
    | 'called'
    | 'sent'
    | 'arrived'
    | 'covered'
    | 'cancelled'
    | 'interrupted'
    | 'refused'
    | 'expired';
  at: number;
  signal?: Signal;
  /** How many people were alive when the player order actually took effect. */
  sent?: number;
  inside?: number;
}
const pending = (r: Reinforcement) => r.status === 'waiting' || r.status === 'called';

export function reinforcementBlock(
  m: Mission,
  s: MissionState,
  f: Pick<Formation, 'id' | 'index'>,
  tick: number,
  order: Directive,
  orders: readonly RecordedDirective[],
) {
  if (!isReinforcement(order)) return null;
  if (!supportsReinforcement(m)) return 'Only available on the current Supply Lines field';
  if (tick + 1 >= m.seconds * 20) return 'No time to answer a call';
  if (s.groups[f.index].lock) return 'Hand back command before setting a plan';
  if (orders.some((o) => o.tick === tick + 1 && o.group === f.id)) return 'Another order is due first';
  if (
    s.reinforcements?.some(
      (r) => r.unit === f.index && pending(r) && r.post === REINFORCE_ORDERS.indexOf(order),
    )
  )
    return 'This plan is already active';
  return null;
}

function close(r: Reinforcement, status: Reinforcement['status'], tick: number) {
  r.status = status;
  r.at = tick;
}

function available(f: Position, s: MissionState, unit: number) {
  const g = s.groups[unit];
  return !!g && f.aliveCount > 0 && !f.isRouting && !isRecoveringOrReforming(g) && g.intent !== 'leave';
}

/** Immediate orders always have priority, including at the activation tick.
 * Cancelling an untriggered plan leaves the commander's assignment alone. */
export function handleReinforcement(
  w: BattleSimulation,
  s: MissionState,
  unit: number,
  order: Directive,
  source: number,
) {
  let cancelled = false;
  if (s.reinforcements) {
    for (const r of s.reinforcements) {
      if (r.unit !== unit) continue;
      if (pending(r)) {
        close(r, 'cancelled', w.tick);
        cancelled = true;
      } else if (r.status === 'sent') close(r, 'interrupted', w.tick);
    }
  }
  const g = s.groups[unit];
  if (!isReinforcement(order)) return cancelled && order === 'release' && !g.lock;
  const ok = available(w.formations[unit], s, unit) && !g.lock;
  (s.reinforcements ??= []).push({
    source,
    unit,
    post: REINFORCE_ORDERS.indexOf(order),
    status: ok ? 'waiting' : 'refused',
    at: w.tick,
  });
  return true;
}

/** At least half of the defender's surviving group must actually be at its
 * assigned post. Exclude the responder, inactive groups and every opponent.
 * Tie-break using severity then stable id, independent of array order. */
function signalAt(
  s: MissionState,
  units: readonly Subject[],
  positions: readonly Position[],
  r: Reinforcement,
  tick: number,
) {
  let best: Signal | undefined;
  const side = units[r.unit].armyId;
  for (const u of units) {
    const i = u.index;
    if (i === r.unit || side !== u.armyId) continue;
    const g = s.groups[i],
      p = positions[i];
    if (!g?.released || g.post !== r.post || !p || !available(p, s, i)) continue;
    const left = p.aliveCount,
      inside = g.field?.inside ?? 0;
    if (left * 5 > u.initialCount * 4 || inside * 2 < left) continue;
    const diff = best ? left * units[best.unit].initialCount - best.left * u.initialCount : 0;
    if (!best || diff < 0 || (!diff && u.id < units[best.unit].id)) best = { tick, unit: i, left, inside };
  }
  return best;
}

/** End of a completed tick, after the engine counted the people in each post.
 * Keep the required arrival strength fixed, even if people die on the way. */
export function observeReinforcements(w: BattleSimulation, s: MissionState) {
  for (const r of s.reinforcements!) {
    if (r.status === 'sent') {
      const f = w.formations[r.unit],
        g = s.groups[r.unit];
      if (!available(f, s, r.unit) || g.lock !== 'join' || g.post !== r.post) close(r, 'interrupted', w.tick);
      else if (2 * (g.field?.inside ?? 0) >= r.sent!) {
        close(r, 'arrived', w.tick);
        r.inside = g.field!.inside;
      } else if (s.score.reason) close(r, 'expired', w.tick);
    } else if (r.status === 'waiting') {
      if (s.score.reason) {
        close(r, 'expired', w.tick);
        continue;
      }
      const signal = signalAt(s, w.formations, w.formations, r, w.tick);
      if (signal) {
        r.signal = signal;
        close(r, 'called', w.tick);
      }
    }
  }
}

/** Route exactly once through the same player dispatch as a direct post order.
 * A later instruction delivered this tick has already cancelled the call. */
export function respondToCalls(
  w: BattleSimulation,
  s: MissionState,
  send: (unit: number, order: Directive) => void,
) {
  for (const r of s.reinforcements!) {
    if (r.status !== 'called' || r.at + 1 !== w.tick) continue;
    const i = r.unit,
      g = s.groups[i],
      f = w.formations[i];
    if (!available(f, s, i) || g.lock) {
      close(r, 'refused', w.tick);
      continue;
    }
    if (g.released && g.post === r.post && 2 * (g.field?.inside ?? 0) >= f.aliveCount) {
      close(r, 'covered', w.tick);
      continue;
    }
    send(i, SUPPLY_ORDERS[r.post]);
    if (g.lock === 'join' && g.post === r.post && g.since === w.tick) {
      close(r, 'sent', w.tick);
      r.sent = f.aliveCount;
    } else close(r, 'refused', w.tick);
  }
}

/** Cross-check the summary that can trigger an immediate player dispatch
 * against the people in a restored snapshot. With no active call there is
 * no authority to dispatch next tick and no physical history to consult. */
function witnessPresent(
  s: MissionState,
  unit: Formation,
  signal: Signal,
  post: number,
  snapshot: SimSnapshot,
) {
  const crew = s.groups[signal.unit]?.crews;
  if (!Array.isArray(crew) || !snapshot.identityPacked || !snapshot.kinematicsA) return false;
  const riding = new Set(crew.map((c) => c?.passenger));
  let left = 0,
    inside = 0;
  for (let i = unit.startAgentIdx; i < unit.startAgentIdx + unit.initialCount; i++) {
    const life = unpackLifecycle(snapshot.identityPacked[i]);
    if (life > LifecycleState.ROUTING) continue;
    left++;
    if (
      life === LifecycleState.ALIVE &&
      !riding.has(i) &&
      inZone(SUPPLY_POSTS[post], snapshot.kinematicsA[4 * i], snapshot.kinematicsA[4 * i + 1])
    )
      inside++;
  }
  return left === signal.left && inside === signal.inside;
}

/** Reject forged calls that could issue a new order on the next tick. Match
 * each receipt to the delivered tape, including cancellations. Past positions
 * are unavailable here. Only a full replay can authenticate earlier events. */
export function compatibleReinforcements(
  m: Mission,
  s: MissionState,
  tick: number,
  units: readonly Formation[],
  snapshot: SimSnapshot,
) {
  const positions = snapshot.formations;
  if (s.groups.some((g) => isReinforcement(g?.lock))) return false;
  if (!m.orders.some((o) => isReinforcement(o.order))) return s.reinforcements === undefined;
  if (!supportsReinforcement(m) || s.delivered !== m.orders.filter((o) => o.tick <= tick).length)
    return false;
  const history = m.orders.slice(0, s.delivered);
  const planned = history.flatMap((o, source) => (isReinforcement(o.order) ? [source] : []));
  const rows = s.reinforcements;
  if (!planned.length) return rows === undefined;
  if (!Array.isArray(rows) || rows.length !== planned.length) return false;
  for (const [j, source] of planned.entries()) {
    const r = rows[j],
      o = history[source];
    if (
      !r ||
      r.source !== source ||
      !Number.isInteger(r.unit) ||
      units[r.unit]?.id !== o.group ||
      !isReinforcement(o.order) ||
      REINFORCE_ORDERS.indexOf(o.order) !== r.post ||
      !Number.isInteger(r.at) ||
      r.at < o.tick ||
      r.at > tick
    )
      return false;
    const f = units[r.unit],
      g = s.groups[r.unit],
      p = positions[r.unit];
    if (!p || !g) return false;
    const signal = r.signal,
      next = history.slice(source + 1).find((x) => x.group === o.group);
    if (signal !== undefined) {
      if (
        !signal ||
        !Number.isInteger(signal.unit) ||
        !Number.isInteger(signal.tick) ||
        signal.tick < o.tick ||
        signal.tick > r.at ||
        r.unit === signal.unit
      )
        return false;
      const witness = units[signal.unit];
      if (
        !witness ||
        witness.armyId !== f.armyId ||
        !Number.isInteger(signal.left) ||
        signal.left < 1 ||
        signal.left * 5 > witness.initialCount * 4 ||
        !Number.isInteger(signal.inside) ||
        signal.inside * 2 < signal.left ||
        signal.inside > signal.left
      )
        return false;
    }
    if (r.inside !== undefined && r.status !== 'arrived') return false;
    if (r.sent !== undefined) {
      if (
        !signal ||
        !Number.isInteger(r.sent) ||
        r.sent < 1 ||
        r.sent > f.initialCount ||
        r.at <= signal.tick ||
        (next && next.tick <= signal.tick + 1)
      )
        return false;
    }
    if (pending(r)) {
      if (g.lock || next || r.sent !== undefined || r.at !== (signal?.tick ?? o.tick)) return false;
      const now = signalAt(s, units, positions, r, tick);
      if (r.status === 'waiting') {
        if (signal || now) return false;
      } else if (
        !signal ||
        !now ||
        signal.tick !== tick ||
        now.unit !== signal.unit ||
        now.left !== signal.left ||
        now.inside !== signal.inside ||
        !witnessPresent(s, units[signal.unit], signal, r.post, snapshot)
      )
        return false;
    } else if (r.status === 'cancelled') {
      if (!next || r.at !== next.tick || r.sent !== undefined || (signal && r.at !== signal.tick + 1))
        return false;
    } else if (r.status === 'refused' || r.status === 'covered') {
      if (
        r.sent !== undefined ||
        (r.status === 'covered' && !signal) ||
        r.at !== (signal ? signal.tick + 1 : o.tick) ||
        (signal && next && next.tick <= r.at)
      )
        return false;
    } else if (r.status === 'sent') {
      if (
        !signal ||
        !r.sent ||
        next ||
        r.at !== signal.tick + 1 ||
        g.lock !== 'join' ||
        g.since !== r.at ||
        g.post !== r.post ||
        !available(p, s, r.unit) ||
        2 * (g.field?.inside ?? 0) >= r.sent
      )
        return false;
    } else if (r.status === 'arrived') {
      if (
        !r.sent ||
        !r.inside ||
        !Number.isInteger(r.inside) ||
        2 * r.inside < r.sent ||
        r.inside > r.sent ||
        (next && next.tick <= r.at)
      )
        return false;
    } else if (r.status === 'interrupted') {
      if (!r.sent || (next && next.tick < r.at)) return false;
    } else return false; // Terminal expirations cannot occur in a live checkpoint.
  }
  return true;
}
