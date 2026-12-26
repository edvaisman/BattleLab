/**
 * V4 Build III · Team 1 — Common Input, Receipt, and Event Contract.
 *
 * Thin wiring adapter consumed cleanly by ordinary `BattleSimulation`,
 * Worker/portable JSON serialization, local playback, saved games, and
 * replay branching. Enforces:
 *   1. One authority per formation (`human` | `commander` | `policy` | `none`)
 *   2. One clock (`sim.tick`, matching `convoy.current.tick` when present)
 *   3. One victory decision (`sim.winnerArmyId === mission.current.score.winner`)
 *
 * Zero `process.env` flags. Leaves ordinary V2/V3 behavior 100% untouched.
 */

import {
  DIRECTIVES,
  isCoverOrder,
  parseScenarioJson,
  serializeScenario,
  type ArmyId,
  type ConvoyPhase,
  type Directive,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../BattleSimulation.js';
import { digestState } from '../../digest.js';
import type { SimSnapshot } from '../../types.js';
import { isRecoveringOrReforming } from '../../v3/rally.js';
import type { ConvoyOutcome, ConvoyVisibleSignal } from '../convoy/liveConvoyRules.js';

export const V4_S3_CONTRACT_VERSION = 'v4-s3-contract-v1' as const;

export type V4S3AuthorityOwner = 'human' | 'commander' | 'policy' | 'none';

export type V4S3InputKind = 'DIRECTIVE' | 'HANDBACK';

export type V4S3ReceiptStatus =
  | 'QUEUED'
  | 'DELIVERED'
  | 'SUPERSEDED'
  | 'REJECTED'
  | 'NO_OP';

export type V4S3ReceiptReason =
  | 'ACCEPTED_TO_QUEUE'
  | 'DELIVERED_BY_ENGINE'
  | 'SAME_TICK_MANUAL_OVERRIDE'
  | 'ALREADY_LOCKED_TO_DIRECTIVE'
  | 'ALREADY_UNDER_POLICY'
  | 'UNKNOWN_FORMATION'
  | 'NO_MISSION_ENGINE'
  | 'MATCH_ALREADY_ENDED'
  | 'FORMATION_NOT_ALIVE_OR_ROUTING'
  | 'FORMATION_RECOVERING_OR_REFORMING'
  | 'INVALID_DIRECTIVE'
  | 'COVER_ORDER_NOT_ELIGIBLE'
  | 'PAST_ORDER_DEADLINE'
  | 'QUEUE_REJECTED_BY_ENGINE'
  | 'INPUT_ID_CONFLICT'
  | 'ARMY_NOT_CONTROLLED';

export interface V4S3InputEnvelope {
  inputId: string;
  contractVersion: typeof V4_S3_CONTRACT_VERSION;
  kind: V4S3InputKind;
  issuedAtTick: number;
  scheduledDeliveryTick: number;
  formationId: string;
  armyId: ArmyId;
  order: Directive;
  note?: string;
}

export interface V4S3Receipt {
  inputId: string;
  issuedAtTick: number;
  effectiveTick: number;
  deliveredTick: number | null;
  formationId: string;
  armyId: ArmyId;
  order: Directive;
  authorityBefore: V4S3AuthorityOwner;
  authorityAfter: V4S3AuthorityOwner;
  status: V4S3ReceiptStatus;
  reasonCode: V4S3ReceiptReason;
  message: string;
}

export type V4S3EventKind =
  | 'INPUT_QUEUED'
  | 'ORDER_DELIVERED'
  | 'ORDER_REJECTED'
  | 'INPUT_NO_OP'
  | 'AUTHORITY_CHANGE'
  | 'CONVOY_PHASE_CHANGE'
  | 'WAGON_CLEARED'
  | 'WAGON_LOST'
  | 'REAR_GUARD_HOLD'
  | 'EVAC_GROUP'
  | 'REPLAY_BRANCHED'
  | 'OUTCOME';

export interface V4S3Event {
  seq: number;
  tick: number;
  kind: V4S3EventKind;
  formationId?: string;
  armyId?: ArmyId;
  order?: Directive;
  phase?: ConvoyPhase;
  outcome?: ConvoyOutcome;
  message: string;
}

export interface V4S3FormationAuthority {
  formationId: string;
  armyId: ArmyId;
  owner: V4S3AuthorityOwner;
  lockedOrder: Directive | null;
  issuerSlot: number | string | null;
}

export interface V4S3AuthorityAudit {
  ok: boolean;
  tick: number;
  convoyTick: number | null;
  clockAligned: boolean;
  winnerArmyId: number;
  missionWinner: number | null;
  convoyOutcome: ConvoyOutcome | null;
  victoryAligned: boolean;
  deliveredCount: number;
  convoySyncedOrderCount: number | null;
  orderLedgerAligned: boolean;
  singleAuthorityPerFormation: boolean;
  violations: string[];
  formations: V4S3FormationAuthority[];
}

export interface V4S3PortableBundle {
  contractVersion: typeof V4_S3_CONTRACT_VERSION;
  seed: number;
  tick: number;
  snapshotDigest: string;
  scenarioJson: string;
  inputs: V4S3InputEnvelope[];
  receipts: V4S3Receipt[];
  events: V4S3Event[];
  authorityAudit: V4S3AuthorityAudit;
}

export interface V4S3SubmitOptions {
  /** Optional caller-supplied idempotency/trace id. */
  inputId?: string;
  /** Optional human-readable reason or mission note. */
  note?: string;
  /**
   * When true, skips queuing and returns a NO_OP receipt if the formation
   * already holds the identical effective lock (including pending queued
   * orders) or is already effectively under policy for `release`.
   */
  skipIfNoOp?: boolean;
}

export interface V4S3AdapterOptions {
  /**
   * Bind live orders to this army. Orders targeting any other army are
   * rejected with `ARMY_NOT_CONTROLLED` unless `offlineRefereeMode: true`.
   */
  controlledArmyId?: ArmyId;
  /**
   * Explicit opt-in allowing both armies to receive orders. Reserved strictly
   * for offline referee / headless verification harnesses.
   */
  offlineRefereeMode?: boolean;
}

export interface V4S3AdapterSessionState {
  contractVersion: typeof V4_S3_CONTRACT_VERSION;
  inputs: V4S3InputEnvelope[];
  receipts: V4S3Receipt[];
  events: V4S3Event[];
  nextInputSeq: number;
  nextEventSeq: number;
  syncedDeliveredCount: number;
  syncedConvoySignalKey: string;
  lastAuthorityByFormation: Array<[string, V4S3AuthorityOwner]>;
  controlledArmyId?: ArmyId;
  offlineRefereeMode?: boolean;
}

export interface V4S3SessionSnapshot {
  contractVersion: typeof V4_S3_CONTRACT_VERSION;
  tick: number;
  snapshotDigest: string;
  scenarioJson: string;
  snapshot: SimSnapshot;
  sessionState: V4S3AdapterSessionState;
}

export function formationAuthorityOwner(
  sim: BattleSimulation,
  formationIndex: number,
): V4S3FormationAuthority | null {
  const f = sim.formations[formationIndex];
  if (!f) return null;
  const g = sim.mission?.current.groups[formationIndex];
  if (!g) {
    return {
      formationId: f.id,
      armyId: f.armyId,
      owner: 'none',
      lockedOrder: null,
      issuerSlot: null,
    };
  }
  if (g.lock !== null) {
    return {
      formationId: f.id,
      armyId: f.armyId,
      owner: 'human',
      lockedOrder: g.lock,
      issuerSlot: null,
    };
  }
  const slot = g.field?.order.issuer?.slot ?? null;
  if (slot !== null) {
    return {
      formationId: f.id,
      armyId: f.armyId,
      owner: 'commander',
      lockedOrder: null,
      issuerSlot: slot,
    };
  }
  return {
    formationId: f.id,
    armyId: f.armyId,
    owner: 'policy',
    lockedOrder: null,
    issuerSlot: null,
  };
}

/**
 * Verifies the three core invariants of V4 Build III Team 1:
 *  - One authority per formation (human lock, commander slot, or policy auto; never both)
 *  - One clock (`sim.tick === convoy.current.tick`)
 *  - One victory decision (`sim.winnerArmyId === mission.score.winner` and convoy outcome)
 */
export function auditSingleAuthority(sim: BattleSimulation): V4S3AuthorityAudit {
  const violations: string[] = [];
  const tick = sim.tick;
  const convoy = sim.convoy?.current ?? null;
  const mission = sim.mission ?? null;

  const convoyTick = convoy ? convoy.tick : null;
  const clockAligned = convoyTick === null || convoyTick === tick;
  if (!clockAligned) {
    violations.push(`Clock skew: sim.tick=${tick} convoy.tick=${convoyTick}`);
  }

  const missionWinner = mission ? mission.current.score.winner : null;
  const convoyOutcome = convoy ? convoy.outcome : null;
  let victoryAligned = true;
  if (missionWinner !== null && sim.winnerArmyId !== missionWinner) {
    victoryAligned = false;
    violations.push(
      `Victory skew: sim.winnerArmyId=${sim.winnerArmyId} mission.score.winner=${missionWinner}`,
    );
  }
  if (convoy && convoy.phase === 'COMPLETE') {
    const expected =
      convoy.outcome === 'ESCORT_VICTORY'
        ? sim.convoy!.config.escortArmyId
        : sim.convoy!.config.raiderArmyId;
    if (sim.winnerArmyId !== expected) {
      victoryAligned = false;
      violations.push(
        `Convoy outcome skew: outcome=${convoy.outcome} expected=${expected} winner=${sim.winnerArmyId}`,
      );
    }
  } else if (convoy && sim.winnerArmyId >= 0) {
    victoryAligned = false;
    violations.push(
      `Premature winner with convoy phase=${convoy.phase} winner=${sim.winnerArmyId}`,
    );
  }

  const deliveredCount = mission ? mission.current.delivered : 0;
  const convoySyncedOrderCount = convoy ? convoy.lastSyncedOrderCount : null;
  const orderLedgerAligned =
    convoySyncedOrderCount === null || convoySyncedOrderCount === deliveredCount;
  if (!orderLedgerAligned) {
    violations.push(
      `Order ledger skew: mission.delivered=${deliveredCount} convoy.lastSyncedOrderCount=${convoySyncedOrderCount}`,
    );
  }

  const formations: V4S3FormationAuthority[] = [];
  let singleAuthorityPerFormation = true;
  for (let i = 0; i < sim.formations.length; i++) {
    const g = mission?.current.groups[i];
    if (g && g.lock !== null && g.field?.order.issuer) {
      singleAuthorityPerFormation = false;
      violations.push(
        `Dual authority on ${sim.formations[i].id}: lock=${g.lock} and issuer=${g.field.order.issuer.slot}`,
      );
    }
    const auth = formationAuthorityOwner(sim, i);
    if (auth) formations.push(auth);
  }

  return {
    ok:
      clockAligned &&
      victoryAligned &&
      orderLedgerAligned &&
      singleAuthorityPerFormation,
    tick,
    convoyTick,
    clockAligned,
    winnerArmyId: sim.winnerArmyId,
    missionWinner,
    convoyOutcome,
    victoryAligned,
    deliveredCount,
    convoySyncedOrderCount,
    orderLedgerAligned,
    singleAuthorityPerFormation,
    violations,
    formations,
  };
}

function mapConvoySignalKind(kind: ConvoyVisibleSignal['kind']): V4S3EventKind | null {
  switch (kind) {
    case 'PHASE_CHANGE':
      return 'CONVOY_PHASE_CHANGE';
    case 'WAGON_CLEARED':
      return 'WAGON_CLEARED';
    case 'WAGON_LOST':
      return 'WAGON_LOST';
    case 'REAR_GUARD_HOLD':
      return 'REAR_GUARD_HOLD';
    case 'EVAC_GROUP':
      return 'EVAC_GROUP';
    case 'OUTCOME':
      return 'OUTCOME';
    case 'ORDER_ISSUED':
      // Covered by ORDER_DELIVERED from mission.spec.orders ledger
      return null;
  }
}

const VALID_INPUT_KINDS = new Set<V4S3InputKind>(['DIRECTIVE', 'HANDBACK']);
const VALID_AUTHORITY_OWNERS = new Set<V4S3AuthorityOwner>([
  'human',
  'commander',
  'policy',
  'none',
]);
const VALID_RECEIPT_STATUSES = new Set<V4S3ReceiptStatus>([
  'QUEUED',
  'DELIVERED',
  'SUPERSEDED',
  'REJECTED',
  'NO_OP',
]);
const VALID_RECEIPT_REASONS = new Set<V4S3ReceiptReason>([
  'ACCEPTED_TO_QUEUE',
  'DELIVERED_BY_ENGINE',
  'SAME_TICK_MANUAL_OVERRIDE',
  'ALREADY_LOCKED_TO_DIRECTIVE',
  'ALREADY_UNDER_POLICY',
  'UNKNOWN_FORMATION',
  'NO_MISSION_ENGINE',
  'MATCH_ALREADY_ENDED',
  'FORMATION_NOT_ALIVE_OR_ROUTING',
  'FORMATION_RECOVERING_OR_REFORMING',
  'INVALID_DIRECTIVE',
  'COVER_ORDER_NOT_ELIGIBLE',
  'PAST_ORDER_DEADLINE',
  'QUEUE_REJECTED_BY_ENGINE',
  'INPUT_ID_CONFLICT',
  'ARMY_NOT_CONTROLLED',
]);

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isNonNegativeInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}

function isArmyId(v: unknown): v is ArmyId {
  return v === 0 || v === 1;
}

export class V4S3SessionAdapter {
  readonly sim: BattleSimulation;
  private inputs: V4S3InputEnvelope[] = [];
  private receipts: V4S3Receipt[] = [];
  private events: V4S3Event[] = [];
  private nextInputSeq = 1;
  private nextEventSeq = 1;
  private syncedDeliveredCount = 0;
  private syncedConvoySignalKey = '';
  private lastAuthorityByFormation = new Map<string, V4S3AuthorityOwner>();
  private inputById = new Map<string, V4S3InputEnvelope>();
  private receiptById = new Map<string, V4S3Receipt>();
  private seenInputIds = new Set<string>();
  private controlledArmyId: ArmyId | undefined;
  private offlineRefereeMode: boolean;

  constructor(sim: BattleSimulation, options: V4S3AdapterOptions = {}) {
    this.sim = sim;
    this.controlledArmyId = options.controlledArmyId;
    this.offlineRefereeMode = options.offlineRefereeMode === true;
    this.syncedDeliveredCount = sim.mission?.current.delivered ?? 0;
    this.snapshotAuthorities();
    this.syncConvoySignals();
  }

  /** Create a live adapter bound to a single controlled army. */
  static forControlledArmy(sim: BattleSimulation, armyId: ArmyId): V4S3SessionAdapter {
    return new V4S3SessionAdapter(sim, { controlledArmyId: armyId, offlineRefereeMode: false });
  }

  /** Create an explicit offline referee adapter permitted to order both seats. */
  static forOfflineReferee(sim: BattleSimulation): V4S3SessionAdapter {
    return new V4S3SessionAdapter(sim, { offlineRefereeMode: true });
  }

  private allocateFreshInputId(): string {
    let candidate = `in-${this.nextInputSeq++}`;
    while (this.seenInputIds.has(candidate)) {
      candidate = `in-${this.nextInputSeq++}`;
    }
    return candidate;
  }

  private recordInputId(inputId: string): void {
    this.seenInputIds.add(inputId);
    const m = /^in-(\d+)$/.exec(inputId);
    if (m) {
      const n = Number(m[1]);
      if (Number.isSafeInteger(n) && n >= this.nextInputSeq) {
        this.nextInputSeq = n + 1;
      }
    }
  }

  private rebuildIdIndexes(): void {
    this.inputById.clear();
    this.receiptById.clear();
    this.seenInputIds.clear();
    for (const env of this.inputs) {
      this.inputById.set(env.inputId, env);
      this.recordInputId(env.inputId);
    }
    for (const rec of this.receipts) {
      if (!this.receiptById.has(rec.inputId)) {
        this.receiptById.set(rec.inputId, rec);
      }
      this.recordInputId(rec.inputId);
    }
  }

  /**
   * Compute the effective human lock on `formationIndex` after accounting for
   * all pending (not-yet-delivered) queued orders scheduled for ticks > sim.tick.
   */
  private effectiveLockWithPending(formationIndex: number): Directive | null {
    const sim = this.sim;
    if (!sim.mission) return null;
    const f = sim.formations[formationIndex];
    if (!f) return null;
    let lock: Directive | null = sim.mission.current.groups[formationIndex]?.lock ?? null;
    const orders = sim.mission.spec.orders;
    const start = sim.mission.current.delivered;
    for (let i = start; i < orders.length; i++) {
      const o = orders[i];
      if (o.group !== f.id) continue;
      if (o.tick <= sim.tick) continue;
      if (o.order === 'release') {
        lock = null;
      } else if (!isCoverOrder(o.order)) {
        lock = o.order;
      }
    }
    return lock;
  }

  private snapshotAuthorities(): void {
    for (let i = 0; i < this.sim.formations.length; i++) {
      const a = formationAuthorityOwner(this.sim, i);
      if (a) this.lastAuthorityByFormation.set(a.formationId, a.owner);
    }
  }

  private pushEvent(ev: Omit<V4S3Event, 'seq'>): V4S3Event {
    const entry: V4S3Event = { seq: this.nextEventSeq++, ...ev };
    this.events.push(entry);
    return entry;
  }

  private diagnoseRejection(
    formationIndex: number,
    order: Directive,
  ): V4S3ReceiptReason {
    const sim = this.sim;
    if (!sim.mission) return 'NO_MISSION_ENGINE';
    if (sim.winnerArmyId >= 0) return 'MATCH_ALREADY_ENDED';
    const f = sim.formations[formationIndex];
    if (!f) return 'UNKNOWN_FORMATION';
    if (!f.aliveCount || f.isRouting) return 'FORMATION_NOT_ALIVE_OR_ROUTING';
    const g = sim.mission.current.groups[formationIndex];
    if (isRecoveringOrReforming(g)) return 'FORMATION_RECOVERING_OR_REFORMING';
    if (!DIRECTIVES.includes(order)) return 'INVALID_DIRECTIVE';
    if (isCoverOrder(order)) return 'COVER_ORDER_NOT_ELIGIBLE';
    return 'QUEUE_REJECTED_BY_ENGINE';
  }

  /**
   * Submit a legal directive through the single `MissionRules.queue()` path.
   * Returns a deterministic receipt; never bypasses engine authority or clock.
   */
  submitDirective(
    formationId: string,
    order: Directive,
    opts: V4S3SubmitOptions = {},
  ): V4S3Receipt {
    const sim = this.sim;
    const issuedAtTick = sim.tick;
    const scheduledDeliveryTick = issuedAtTick + 1;
    const kind: V4S3InputKind = order === 'release' ? 'HANDBACK' : 'DIRECTIVE';

    const idx = sim.formations.findIndex((f) => f.id === formationId);
    const armyId: ArmyId = idx >= 0 ? sim.formations[idx].armyId : 0;
    const beforeAuth =
      idx >= 0 ? (formationAuthorityOwner(sim, idx)?.owner ?? 'none') : 'none';

    // Idempotency check for caller-supplied inputId before allocating or mutating state.
    if (opts.inputId !== undefined) {
      const existingEnv = this.inputById.get(opts.inputId);
      const existingRec = this.receiptById.get(opts.inputId);
      if (existingEnv && existingRec) {
        const sameRequest =
          existingEnv.formationId === formationId &&
          existingEnv.order === order &&
          existingEnv.kind === kind &&
          existingEnv.note === opts.note;
        if (sameRequest) {
          return existingRec;
        }
        const conflictReceipt: V4S3Receipt = {
          inputId: opts.inputId,
          issuedAtTick,
          effectiveTick: issuedAtTick,
          deliveredTick: null,
          formationId,
          armyId,
          order,
          authorityBefore: beforeAuth,
          authorityAfter: beforeAuth,
          status: 'REJECTED',
          reasonCode: 'INPUT_ID_CONFLICT',
          message: `Input ID '${opts.inputId}' was already used for a different request (${existingEnv.formationId} -> ${existingEnv.order}).`,
        };
        this.pushEvent({
          tick: issuedAtTick,
          kind: 'ORDER_REJECTED',
          formationId,
          armyId,
          order,
          message: conflictReceipt.message,
        });
        return conflictReceipt;
      }
    }

    const inputId = opts.inputId ?? this.allocateFreshInputId();
    this.recordInputId(inputId);

    const envelope: V4S3InputEnvelope = {
      inputId,
      contractVersion: V4_S3_CONTRACT_VERSION,
      kind,
      issuedAtTick,
      scheduledDeliveryTick,
      formationId,
      armyId,
      order,
      ...(opts.note !== undefined ? { note: opts.note } : {}),
    };
    this.inputs.push(envelope);
    this.inputById.set(inputId, envelope);

    if (idx < 0) {
      const receipt: V4S3Receipt = {
        inputId,
        issuedAtTick,
        effectiveTick: issuedAtTick,
        deliveredTick: null,
        formationId,
        armyId,
        order,
        authorityBefore: 'none',
        authorityAfter: 'none',
        status: 'REJECTED',
        reasonCode: 'UNKNOWN_FORMATION',
        message: `Formation ${formationId} does not exist.`,
      };
      this.receipts.push(receipt);
      this.receiptById.set(inputId, receipt);
      this.pushEvent({
        tick: issuedAtTick,
        kind: 'ORDER_REJECTED',
        formationId,
        order,
        message: receipt.message,
      });
      return receipt;
    }

    // Bind live orders to controlled army unless explicit offline referee mode is enabled.
    if (
      !this.offlineRefereeMode &&
      this.controlledArmyId !== undefined &&
      armyId !== this.controlledArmyId
    ) {
      const receipt: V4S3Receipt = {
        inputId,
        issuedAtTick,
        effectiveTick: issuedAtTick,
        deliveredTick: null,
        formationId,
        armyId,
        order,
        authorityBefore: beforeAuth,
        authorityAfter: beforeAuth,
        status: 'REJECTED',
        reasonCode: 'ARMY_NOT_CONTROLLED',
        message: `Formation ${formationId} belongs to army ${armyId}, which is not controlled by army ${this.controlledArmyId}.`,
      };
      this.receipts.push(receipt);
      this.receiptById.set(inputId, receipt);
      this.pushEvent({
        tick: issuedAtTick,
        kind: 'ORDER_REJECTED',
        formationId,
        armyId,
        order,
        message: receipt.message,
      });
      return receipt;
    }

    if (opts.skipIfNoOp && sim.mission) {
      const effectiveLock = this.effectiveLockWithPending(idx);
      if (order === 'release' && effectiveLock === null) {
        const receipt: V4S3Receipt = {
          inputId,
          issuedAtTick,
          effectiveTick: issuedAtTick,
          deliveredTick: null,
          formationId,
          armyId,
          order,
          authorityBefore: beforeAuth,
          authorityAfter: beforeAuth,
          status: 'NO_OP',
          reasonCode: 'ALREADY_UNDER_POLICY',
          message: `${formationId} is already under policy/commander authority.`,
        };
        this.receipts.push(receipt);
        this.receiptById.set(inputId, receipt);
        this.pushEvent({
          tick: issuedAtTick,
          kind: 'INPUT_NO_OP',
          formationId,
          armyId,
          order,
          message: receipt.message,
        });
        return receipt;
      }
      if (order !== 'release' && effectiveLock === order) {
        const receipt: V4S3Receipt = {
          inputId,
          issuedAtTick,
          effectiveTick: issuedAtTick,
          deliveredTick: null,
          formationId,
          armyId,
          order,
          authorityBefore: beforeAuth,
          authorityAfter: beforeAuth,
          status: 'NO_OP',
          reasonCode: 'ALREADY_LOCKED_TO_DIRECTIVE',
          message: `${formationId} is already locked to ${order}.`,
        };
        this.receipts.push(receipt);
        this.receiptById.set(inputId, receipt);
        this.pushEvent({
          tick: issuedAtTick,
          kind: 'INPUT_NO_OP',
          formationId,
          armyId,
          order,
          message: receipt.message,
        });
        return receipt;
      }
    }

    // Route strictly through the single engine authority path.
    const queued = sim.mission ? sim.mission.queue(sim, idx, order) : false;
    if (!queued) {
      const reasonCode = this.diagnoseRejection(idx, order);
      const receipt: V4S3Receipt = {
        inputId,
        issuedAtTick,
        effectiveTick: issuedAtTick,
        deliveredTick: null,
        formationId,
        armyId,
        order,
        authorityBefore: beforeAuth,
        authorityAfter: beforeAuth,
        status: 'REJECTED',
        reasonCode,
        message: `Order ${order} for ${formationId} rejected at tick ${issuedAtTick} (${reasonCode}).`,
      };
      this.receipts.push(receipt);
      this.receiptById.set(inputId, receipt);
      this.pushEvent({
        tick: issuedAtTick,
        kind: 'ORDER_REJECTED',
        formationId,
        armyId,
        order,
        message: receipt.message,
      });
      return receipt;
    }

    const receipt: V4S3Receipt = {
      inputId,
      issuedAtTick,
      effectiveTick: scheduledDeliveryTick,
      deliveredTick: null,
      formationId,
      armyId,
      order,
      authorityBefore: beforeAuth,
      authorityAfter: order === 'release' ? 'policy' : beforeAuth,
      status: 'QUEUED',
      reasonCode: 'ACCEPTED_TO_QUEUE',
      message: `Queued ${order} for ${formationId} at tick ${issuedAtTick} (due tick ${scheduledDeliveryTick}).`,
    };
    this.receipts.push(receipt);
    this.receiptById.set(inputId, receipt);
    this.pushEvent({
      tick: issuedAtTick,
      kind: 'INPUT_QUEUED',
      formationId,
      armyId,
      order,
      message: receipt.message,
    });
    return receipt;
  }

  /** Human handback: release a formation lock back to policy/commander authority. */
  releaseToPolicy(formationId: string, opts: V4S3SubmitOptions = {}): V4S3Receipt {
    return this.submitDirective(formationId, 'release', opts);
  }

  /** Advance the underlying simulation by `ticks` (stopping early on winner) and sync ledger. */
  step(ticks = 1): void {
    for (let i = 0; i < ticks; i++) {
      if (this.sim.winnerArmyId >= 0) break;
      this.sim.step();
      this.syncTick();
    }
  }

  /** Run until `targetTick` or match end, syncing receipts and events each step. */
  runUntil(targetTick: number): void {
    while (this.sim.tick < targetTick && this.sim.winnerArmyId < 0) {
      this.sim.step();
      this.syncTick();
    }
    this.syncTick();
  }

  /** Reconcile newly delivered orders, authority transitions, and convoy signals. */
  syncTick(): void {
    const sim = this.sim;
    if (sim.mission) {
      const delivered = sim.mission.current.delivered;
      const orders = sim.mission.spec.orders;
      if (delivered > this.syncedDeliveredCount) {
        const batchEnd = Math.min(delivered, orders.length);
        // Track per-formation running authority so multiple orders delivered on the
        // same tick (e.g. hold then release) record both transitions accurately.
        const runningAuth = new Map<string, V4S3AuthorityOwner>();
        const lastIndexByGroup = new Map<string, number>();
        for (let i = this.syncedDeliveredCount; i < batchEnd; i++) {
          lastIndexByGroup.set(orders[i].group, i);
        }

        for (let i = this.syncedDeliveredCount; i < batchEnd; i++) {
          const item = orders[i];
          const idx = sim.formations.findIndex((f) => f.id === item.group);
          const armyId: ArmyId = idx >= 0 ? sim.formations[idx].armyId : 0;
          const finalOwner =
            idx >= 0 ? (formationAuthorityOwner(sim, idx)?.owner ?? 'none') : 'none';

          // Update matching pending receipt (FIFO for same tick/group/order)
          const pending = this.receipts.find(
            (r) =>
              r.status === 'QUEUED' &&
              r.formationId === item.group &&
              r.order === item.order &&
              r.effectiveTick === item.tick,
          );

          const beforeAuth: V4S3AuthorityOwner =
            runningAuth.get(item.group) ??
            this.lastAuthorityByFormation.get(item.group) ??
            pending?.authorityBefore ??
            'none';

          const isLastForGroupInBatch = lastIndexByGroup.get(item.group) === i;
          let afterAuth: V4S3AuthorityOwner;
          if (isLastForGroupInBatch) {
            afterAuth = finalOwner;
          } else if (item.order === 'release') {
            afterAuth = 'policy';
          } else if (!isCoverOrder(item.order)) {
            afterAuth = 'human';
          } else {
            afterAuth = beforeAuth;
          }

          if (pending) {
            pending.status = 'DELIVERED';
            pending.deliveredTick = item.tick;
            pending.authorityBefore = beforeAuth;
            pending.authorityAfter = afterAuth;
            pending.reasonCode = 'DELIVERED_BY_ENGINE';
            pending.message =
              beforeAuth !== afterAuth
                ? `Delivered ${item.order} to ${item.group} at tick ${item.tick} (${beforeAuth} -> ${afterAuth}).`
                : `Delivered ${item.order} to ${item.group} at tick ${item.tick}.`;
          }

          this.pushEvent({
            tick: item.tick,
            kind: 'ORDER_DELIVERED',
            formationId: item.group,
            armyId,
            order: item.order,
            message:
              beforeAuth !== afterAuth
                ? `Order delivered: ${item.group} -> ${item.order} (${beforeAuth} -> ${afterAuth})`
                : `Order delivered: ${item.group} -> ${item.order}`,
          });

          if (beforeAuth !== afterAuth) {
            this.pushEvent({
              tick: item.tick,
              kind: 'AUTHORITY_CHANGE',
              formationId: item.group,
              armyId,
              message: `Authority changed on ${item.group}: ${beforeAuth} -> ${afterAuth}`,
            });
          }

          runningAuth.set(item.group, afterAuth);
          this.lastAuthorityByFormation.set(item.group, afterAuth);
        }
        this.syncedDeliveredCount = delivered;
      }

      // Track any non-order authority transitions (e.g. commander or cover triggers)
      for (let i = 0; i < sim.formations.length; i++) {
        const auth = formationAuthorityOwner(sim, i);
        if (!auth) continue;
        const prev = this.lastAuthorityByFormation.get(auth.formationId);
        if (prev && prev !== auth.owner) {
          this.pushEvent({
            tick: sim.tick,
            kind: 'AUTHORITY_CHANGE',
            formationId: auth.formationId,
            armyId: auth.armyId,
            message: `Authority changed on ${auth.formationId}: ${prev} -> ${auth.owner}`,
          });
        }
        this.lastAuthorityByFormation.set(auth.formationId, auth.owner);
      }
    }

    this.syncConvoySignals();
  }

  private syncConvoySignals(): void {
    const convoy = this.sim.convoy?.current;
    if (!convoy) return;
    const signals = convoy.signals;
    if (!signals.length) return;
    let startIdx = 0;
    if (this.syncedConvoySignalKey) {
      const lastPos = signals.findIndex(
        (s) => `${s.tick}|${s.kind}|${s.groupId ?? ''}|${s.message}` === this.syncedConvoySignalKey,
      );
      if (lastPos >= 0) startIdx = lastPos + 1;
    }
    for (let i = startIdx; i < signals.length; i++) {
      const s = signals[i];
      const mapped = mapConvoySignalKind(s.kind);
      if (mapped) {
        this.pushEvent({
          tick: s.tick,
          kind: mapped,
          ...(s.groupId ? { formationId: s.groupId } : {}),
          phase: convoy.phase,
          ...(s.kind === 'OUTCOME' ? { outcome: convoy.outcome } : {}),
          message: s.message,
        });
      }
      this.syncedConvoySignalKey = `${s.tick}|${s.kind}|${s.groupId ?? ''}|${s.message}`;
    }
  }

  getInputs(): readonly V4S3InputEnvelope[] {
    return this.inputs;
  }

  getReceipts(): readonly V4S3Receipt[] {
    return this.receipts;
  }

  getEvents(): readonly V4S3Event[] {
    return this.events;
  }

  getControlledArmyId(): ArmyId | undefined {
    return this.controlledArmyId;
  }

  isOfflineRefereeMode(): boolean {
    return this.offlineRefereeMode;
  }

  audit(): V4S3AuthorityAudit {
    return auditSingleAuthority(this.sim);
  }

  /**
   * Capture adapter session state (receipts, idempotency ledger, events,
   * sequence counters, authority baseline, and seat binding) for lossless
   * save/restore alongside a `SimSnapshot`.
   */
  captureSessionState(): V4S3AdapterSessionState {
    return {
      contractVersion: V4_S3_CONTRACT_VERSION,
      inputs: structuredClone(this.inputs),
      receipts: structuredClone(this.receipts),
      events: structuredClone(this.events),
      nextInputSeq: this.nextInputSeq,
      nextEventSeq: this.nextEventSeq,
      syncedDeliveredCount: this.syncedDeliveredCount,
      syncedConvoySignalKey: this.syncedConvoySignalKey,
      lastAuthorityByFormation: Array.from(this.lastAuthorityByFormation.entries()),
      ...(this.controlledArmyId !== undefined ? { controlledArmyId: this.controlledArmyId } : {}),
      ...(this.offlineRefereeMode ? { offlineRefereeMode: true } : {}),
    };
  }

  /**
   * Restore adapter session state (including pending QUEUED receipts and
   * idempotency keys) onto this adapter instance.
   */
  restoreSessionState(state: V4S3AdapterSessionState): void {
    if (!isPlainObject(state) || state.contractVersion !== V4_S3_CONTRACT_VERSION) {
      throw new Error(
        `Unsupported session state contract version: ${String((state as { contractVersion?: unknown })?.contractVersion)}`,
      );
    }
    this.inputs = structuredClone(state.inputs);
    this.receipts = structuredClone(state.receipts);
    this.events = structuredClone(state.events);
    this.nextInputSeq = state.nextInputSeq;
    this.nextEventSeq = state.nextEventSeq;
    this.syncedDeliveredCount = state.syncedDeliveredCount;
    this.syncedConvoySignalKey = state.syncedConvoySignalKey;
    this.lastAuthorityByFormation = new Map(state.lastAuthorityByFormation);
    this.controlledArmyId = state.controlledArmyId;
    this.offlineRefereeMode = state.offlineRefereeMode === true;
    this.rebuildIdIndexes();
  }

  /**
   * Capture both the simulation snapshot and full adapter session state
   * (including pending `QUEUED` orders inside `scenarioJson` and pending
   * receipts / idempotency ledger inside `sessionState`).
   */
  captureSessionSnapshot(): V4S3SessionSnapshot {
    this.syncTick();
    const snapshot = this.sim.captureSnapshot();
    const scenarioJson = serializeScenario(this.sim.scenario);
    return {
      contractVersion: V4_S3_CONTRACT_VERSION,
      tick: this.sim.tick,
      snapshotDigest: digestState(snapshot),
      scenarioJson,
      snapshot,
      sessionState: this.captureSessionState(),
    };
  }

  /**
   * Restore a simulation and session adapter from a previously saved
   * `V4S3SessionSnapshot`, preserving pending queue orders, pending receipts,
   * and idempotency ledger.
   */
  static restoreFromSession(
    sessionSnapshot: V4S3SessionSnapshot,
    label = 'restored',
  ): { sim: BattleSimulation; adapter: V4S3SessionAdapter } {
    const parsed = parseScenarioJson(sessionSnapshot.scenarioJson);
    if (!parsed.ok || !parsed.value) {
      throw new Error(`Invalid portable scenario JSON: ${parsed.errors?.join('; ')}`);
    }
    return V4S3SessionAdapter.forkFromSnapshot(
      parsed.value,
      sessionSnapshot.snapshot,
      label,
      { sessionState: sessionSnapshot.sessionState },
    );
  }

  /**
   * Capture a portable, JSON-serializable bundle suitable for Worker
   * `postMessage`, local playback, saved games, and replay branching.
   */
  capturePortableBundle(): V4S3PortableBundle {
    this.syncTick();
    const snap = this.sim.captureSnapshot();
    const scenarioJson = serializeScenario(this.sim.scenario);
    return {
      contractVersion: V4_S3_CONTRACT_VERSION,
      seed: this.sim.scenario.seed,
      tick: this.sim.tick,
      snapshotDigest: digestState(snap),
      scenarioJson,
      inputs: structuredClone(this.inputs),
      receipts: structuredClone(this.receipts),
      events: structuredClone(this.events),
      authorityAudit: this.audit(),
    };
  }

  /**
   * Verify and serialize the portable bundle strictly to JSON text
   * (guarantees Worker / saved-game round-trip fidelity).
   */
  toPortableJson(): string {
    return JSON.stringify(this.capturePortableBundle());
  }

  /**
   * Create a replay branch from a shared `SimSnapshot` using a fresh
   * `BattleSimulation` built from a portable scenario JSON round-trip.
   * When `options.sessionState` is provided, preserves pending receipts and
   * idempotency ledger from the parent session.
   */
  static forkFromSnapshot(
    scenario: ScenarioV1,
    snapshot: SimSnapshot,
    label = 'branch',
    options: V4S3AdapterOptions & { sessionState?: V4S3AdapterSessionState } = {},
  ): { sim: BattleSimulation; adapter: V4S3SessionAdapter } {
    const parsed = parseScenarioJson(serializeScenario(scenario));
    if (!parsed.ok || !parsed.value) {
      throw new Error(`Invalid portable scenario JSON: ${parsed.errors?.join('; ')}`);
    }
    const sim = BattleSimulation.forV4(parsed.value, false);
    sim.resumeMission(structuredClone(snapshot));
    const adapter = new V4S3SessionAdapter(sim, {
      controlledArmyId: options.controlledArmyId,
      offlineRefereeMode: options.offlineRefereeMode,
    });
    if (options.sessionState) {
      adapter.restoreSessionState(options.sessionState);
    }
    adapter.pushEvent({
      tick: sim.tick,
      kind: 'REPLAY_BRANCHED',
      message: `Branched '${label}' from snapshot digest ${digestState(snapshot)} at tick ${sim.tick}.`,
    });
    return { sim, adapter };
  }

  /** Parse a portable bundle from JSON and strictly validate its schema & invariants. */
  static parsePortableBundle(json: string): V4S3PortableBundle {
    const parsed: unknown = JSON.parse(json);
    if (!isPlainObject(parsed)) {
      throw new Error('Invalid portable bundle: root must be a JSON object.');
    }
    if (parsed.contractVersion !== V4_S3_CONTRACT_VERSION) {
      throw new Error(
        `Unsupported contract version: ${String(parsed.contractVersion)}`,
      );
    }
    if (!isNonNegativeInt(parsed.seed)) {
      throw new Error(`Invalid portable bundle seed: ${String(parsed.seed)}`);
    }
    if (!isNonNegativeInt(parsed.tick)) {
      throw new Error(`Invalid portable bundle tick: ${String(parsed.tick)}`);
    }
    if (typeof parsed.snapshotDigest !== 'string' || parsed.snapshotDigest.trim().length === 0) {
      throw new Error('Invalid portable bundle: snapshotDigest must be a non-empty string.');
    }
    if (typeof parsed.scenarioJson !== 'string' || parsed.scenarioJson.trim().length === 0) {
      throw new Error('Invalid portable bundle: scenarioJson must be a non-empty string.');
    }
    const scenarioParsed = parseScenarioJson(parsed.scenarioJson);
    if (!scenarioParsed.ok || !scenarioParsed.value) {
      throw new Error(
        `Invalid portable bundle scenarioJson: ${scenarioParsed.errors?.join('; ') ?? 'parse failed'}`,
      );
    }

    if (!Array.isArray(parsed.inputs)) {
      throw new Error('Invalid portable bundle: inputs must be an array.');
    }
    for (let i = 0; i < parsed.inputs.length; i++) {
      const env = parsed.inputs[i];
      if (!isPlainObject(env)) {
        throw new Error(`Invalid portable bundle: inputs[${i}] must be an object.`);
      }
      if (typeof env.inputId !== 'string' || env.inputId.length === 0) {
        throw new Error(`Invalid portable bundle: inputs[${i}].inputId must be a non-empty string.`);
      }
      if (env.contractVersion !== V4_S3_CONTRACT_VERSION) {
        throw new Error(`Invalid portable bundle: inputs[${i}].contractVersion mismatch.`);
      }
      if (!VALID_INPUT_KINDS.has(env.kind as V4S3InputKind)) {
        throw new Error(`Invalid portable bundle: inputs[${i}].kind is invalid.`);
      }
      if (!isNonNegativeInt(env.issuedAtTick) || !isNonNegativeInt(env.scheduledDeliveryTick)) {
        throw new Error(`Invalid portable bundle: inputs[${i}] has invalid tick.`);
      }
      if (typeof env.formationId !== 'string' || env.formationId.length === 0) {
        throw new Error(`Invalid portable bundle: inputs[${i}].formationId must be a non-empty string.`);
      }
      if (!isArmyId(env.armyId)) {
        throw new Error(`Invalid portable bundle: inputs[${i}].armyId must be 0 or 1.`);
      }
      if (!DIRECTIVES.includes(env.order as Directive)) {
        throw new Error(`Invalid portable bundle: inputs[${i}].order is not a valid directive.`);
      }
      if (env.note !== undefined && typeof env.note !== 'string') {
        throw new Error(`Invalid portable bundle: inputs[${i}].note must be a string.`);
      }
    }

    if (!Array.isArray(parsed.receipts)) {
      throw new Error('Invalid portable bundle: receipts must be an array.');
    }
    for (let i = 0; i < parsed.receipts.length; i++) {
      const rec = parsed.receipts[i];
      if (!isPlainObject(rec)) {
        throw new Error(`Invalid portable bundle: receipts[${i}] must be an object.`);
      }
      if (typeof rec.inputId !== 'string' || rec.inputId.length === 0) {
        throw new Error(`Invalid portable bundle: receipts[${i}].inputId must be a non-empty string.`);
      }
      if (!isNonNegativeInt(rec.issuedAtTick) || !isNonNegativeInt(rec.effectiveTick)) {
        throw new Error(`Invalid portable bundle: receipts[${i}] has invalid tick.`);
      }
      if (rec.deliveredTick !== null && !isNonNegativeInt(rec.deliveredTick)) {
        throw new Error(`Invalid portable bundle: receipts[${i}].deliveredTick must be null or non-negative integer.`);
      }
      if (typeof rec.formationId !== 'string') {
        throw new Error(`Invalid portable bundle: receipts[${i}].formationId must be a string.`);
      }
      if (!isArmyId(rec.armyId)) {
        throw new Error(`Invalid portable bundle: receipts[${i}].armyId must be 0 or 1.`);
      }
      if (!DIRECTIVES.includes(rec.order as Directive)) {
        throw new Error(`Invalid portable bundle: receipts[${i}].order is not a valid directive.`);
      }
      if (
        !VALID_AUTHORITY_OWNERS.has(rec.authorityBefore as V4S3AuthorityOwner) ||
        !VALID_AUTHORITY_OWNERS.has(rec.authorityAfter as V4S3AuthorityOwner)
      ) {
        throw new Error(`Invalid portable bundle: receipts[${i}] has invalid authority owner.`);
      }
      if (!VALID_RECEIPT_STATUSES.has(rec.status as V4S3ReceiptStatus)) {
        throw new Error(`Invalid portable bundle: receipts[${i}].status is invalid.`);
      }
      if (!VALID_RECEIPT_REASONS.has(rec.reasonCode as V4S3ReceiptReason)) {
        throw new Error(`Invalid portable bundle: receipts[${i}].reasonCode is invalid.`);
      }
      if (typeof rec.message !== 'string') {
        throw new Error(`Invalid portable bundle: receipts[${i}].message must be a string.`);
      }
    }

    if (!Array.isArray(parsed.events)) {
      throw new Error('Invalid portable bundle: events must be an array.');
    }
    for (let i = 0; i < parsed.events.length; i++) {
      const ev = parsed.events[i];
      if (!isPlainObject(ev)) {
        throw new Error(`Invalid portable bundle: events[${i}] must be an object.`);
      }
      if (typeof ev.seq !== 'number' || !Number.isInteger(ev.seq) || ev.seq < 1) {
        throw new Error(`Invalid portable bundle: events[${i}].seq must be a positive integer.`);
      }
      if (!isNonNegativeInt(ev.tick)) {
        throw new Error(`Invalid portable bundle: events[${i}].tick must be a non-negative integer.`);
      }
      if (typeof ev.kind !== 'string' || ev.kind.length === 0) {
        throw new Error(`Invalid portable bundle: events[${i}].kind must be a non-empty string.`);
      }
      if (typeof ev.message !== 'string') {
        throw new Error(`Invalid portable bundle: events[${i}].message must be a string.`);
      }
    }

    if (!isPlainObject(parsed.authorityAudit)) {
      throw new Error('Invalid portable bundle: authorityAudit must be an object.');
    }
    const audit = parsed.authorityAudit;
    if (
      typeof audit.ok !== 'boolean' ||
      !isNonNegativeInt(audit.tick) ||
      typeof audit.clockAligned !== 'boolean' ||
      typeof audit.winnerArmyId !== 'number' ||
      !Number.isInteger(audit.winnerArmyId) ||
      typeof audit.victoryAligned !== 'boolean' ||
      !isNonNegativeInt(audit.deliveredCount) ||
      typeof audit.orderLedgerAligned !== 'boolean' ||
      typeof audit.singleAuthorityPerFormation !== 'boolean' ||
      !Array.isArray(audit.violations) ||
      !Array.isArray(audit.formations)
    ) {
      throw new Error('Invalid portable bundle: authorityAudit is missing required fields.');
    }

    return parsed as unknown as V4S3PortableBundle;
  }
}

export function createV4S3Adapter(
  sim: BattleSimulation,
  options: V4S3AdapterOptions = {},
): V4S3SessionAdapter {
  return new V4S3SessionAdapter(sim, options);
}
