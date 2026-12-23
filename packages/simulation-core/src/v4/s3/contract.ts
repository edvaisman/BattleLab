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
  | 'QUEUE_REJECTED_BY_ENGINE';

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
   * already holds the identical lock (or is already under policy for `release`).
   */
  skipIfNoOp?: boolean;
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

  constructor(sim: BattleSimulation) {
    this.sim = sim;
    this.syncedDeliveredCount = sim.mission?.current.delivered ?? 0;
    this.snapshotAuthorities();
    this.syncConvoySignals();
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
    const inputId = opts.inputId ?? `in-${this.nextInputSeq++}`;
    const issuedAtTick = sim.tick;
    const scheduledDeliveryTick = issuedAtTick + 1;
    const kind: V4S3InputKind = order === 'release' ? 'HANDBACK' : 'DIRECTIVE';

    const idx = sim.formations.findIndex((f) => f.id === formationId);
    const armyId: ArmyId = idx >= 0 ? sim.formations[idx].armyId : 0;
    const beforeAuth =
      idx >= 0 ? (formationAuthorityOwner(sim, idx)?.owner ?? 'none') : 'none';

    const envelope: V4S3InputEnvelope = {
      inputId,
      contractVersion: V4_S3_CONTRACT_VERSION,
      kind,
      issuedAtTick,
      scheduledDeliveryTick,
      formationId,
      armyId,
      order,
      ...(opts.note ? { note: opts.note } : {}),
    };
    this.inputs.push(envelope);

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
      this.pushEvent({
        tick: issuedAtTick,
        kind: 'ORDER_REJECTED',
        formationId,
        order,
        message: receipt.message,
      });
      return receipt;
    }

    if (opts.skipIfNoOp && sim.mission) {
      const g = sim.mission.current.groups[idx];
      if (order === 'release' && g.lock === null) {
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
      if (order !== 'release' && g.lock === order) {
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
        for (let i = this.syncedDeliveredCount; i < delivered && i < orders.length; i++) {
          const item = orders[i];
          const idx = sim.formations.findIndex((f) => f.id === item.group);
          const armyId: ArmyId = idx >= 0 ? sim.formations[idx].armyId : 0;
          const afterAuth =
            idx >= 0 ? (formationAuthorityOwner(sim, idx)?.owner ?? 'none') : 'none';

          // Update matching pending receipt (FIFO for same tick/group/order)
          const pending = this.receipts.find(
            (r) =>
              r.status === 'QUEUED' &&
              r.formationId === item.group &&
              r.order === item.order &&
              r.effectiveTick === item.tick,
          );
          if (pending) {
            pending.status = 'DELIVERED';
            pending.deliveredTick = item.tick;
            pending.authorityAfter = afterAuth;
            pending.reasonCode = 'DELIVERED_BY_ENGINE';
            pending.message = `Delivered ${item.order} to ${item.group} at tick ${item.tick}.`;
          }

          this.pushEvent({
            tick: item.tick,
            kind: 'ORDER_DELIVERED',
            formationId: item.group,
            armyId,
            order: item.order,
            message: `Order delivered: ${item.group} -> ${item.order}`,
          });
        }
        this.syncedDeliveredCount = delivered;
      }

      // Track authority transitions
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

  audit(): V4S3AuthorityAudit {
    return auditSingleAuthority(this.sim);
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
   */
  static forkFromSnapshot(
    scenario: ScenarioV1,
    snapshot: SimSnapshot,
    label = 'branch',
  ): { sim: BattleSimulation; adapter: V4S3SessionAdapter } {
    const parsed = parseScenarioJson(serializeScenario(scenario));
    if (!parsed.ok || !parsed.value) {
      throw new Error(`Invalid portable scenario JSON: ${parsed.errors?.join('; ')}`);
    }
    const sim = new BattleSimulation(parsed.value, false);
    sim.resumeMission(structuredClone(snapshot));
    const adapter = new V4S3SessionAdapter(sim);
    adapter.pushEvent({
      tick: sim.tick,
      kind: 'REPLAY_BRANCHED',
      message: `Branched '${label}' from snapshot digest ${digestState(snapshot)} at tick ${sim.tick}.`,
    });
    return { sim, adapter };
  }

  /** Parse a portable bundle from JSON and verify contract version. */
  static parsePortableBundle(json: string): V4S3PortableBundle {
    const parsed = JSON.parse(json) as V4S3PortableBundle;
    if (parsed.contractVersion !== V4_S3_CONTRACT_VERSION) {
      throw new Error(
        `Unsupported contract version: ${String(parsed.contractVersion)}`,
      );
    }
    return parsed;
  }
}

export function createV4S3Adapter(sim: BattleSimulation): V4S3SessionAdapter {
  return new V4S3SessionAdapter(sim);
}
