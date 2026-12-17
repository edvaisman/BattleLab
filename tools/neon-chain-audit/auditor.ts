/**
 * Independent trace auditor for #119's two-level command-rules hierarchy.
 *
 * Reconstructs eligibility, commander partition/uniqueness, source/destination
 * transfers, accepted order issuer authority, and player-lock immunity from
 * raw captured tick frames without relying on production chain validators.
 */

export type Side = 0 | 1;

export interface RawUnitFrame {
  index: number;
  id: string;
  side: Side;
  aliveCount: number;
  initialCount: number;
  locked: boolean;
  lockDirective: string | null;
  released: boolean;
  routing: boolean;
  rallyPhase: string | null;
  x: number;
  z: number;
  issuerSlot: number | null;
  orderTask: string;
  assignedAt: number;
}

export interface CommanderFrame {
  slot: number;
  duty: string;
  tactic: string;
  members: number[];
}

export interface TransferFrame {
  unit: number;
  from: number; // -1 for reserve
  to: number;
}

export interface AcceptedOrderFrame {
  groupIndex: number;
  groupId: string;
  task: string;
  post: number;
  issuerSlot: number | null;
}

export interface ChainAuditFrame {
  tick: number;
  seat: Side;
  isReviewTick: boolean;
  /** Actual unreleased groups from the tick immediately before this review. */
  heldBefore?: { unit: number; since: number }[];
  directive: string;
  reportJson: string | null;
  commanders: CommanderFrame[];
  transfers: TransferFrame[];
  reserves: number[];
  unavailable: number[];
  acceptedOrders: AcceptedOrderFrame[];
  units: RawUnitFrame[];
}

export type AuditDiscrepancyCode =
  | 'DUPLICATE_UNIT_ASSIGNMENT'
  | 'PARTITION_COVERAGE_MISMATCH'
  | 'CROSS_SIDE_UNIT_IN_CHAIN'
  | 'INELIGIBLE_UNIT_IN_COMMANDER'
  | 'ELIGIBLE_UNIT_MARKED_UNAVAILABLE'
  | 'RESERVE_CLASSIFICATION_MISMATCH'
  | 'TRANSFER_SOURCE_MISMATCH'
  | 'TRANSFER_DESTINATION_MISMATCH'
  | 'TRANSFER_OF_INELIGIBLE_UNIT'
  | 'STALE_ISSUER_OVERRIDES_LOCK'
  | 'ACCEPTED_ORDER_ISSUER_MISMATCH'
  | 'LOCKED_UNIT_NOT_REMOVED_AT_NEXT_REVIEW';

export interface AuditDiscrepancy {
  code: AuditDiscrepancyCode;
  tick: number;
  seat: Side;
  unitIndex?: number;
  unitId?: string;
  detail: string;
}

export interface AuditResult {
  ok: boolean;
  framesChecked: number;
  reviewFramesChecked: number;
  discrepancies: AuditDiscrepancy[];
}

const INELIGIBLE_RALLY_PHASES = new Set(['retreating', 'recovering', 'reforming', 'withdrawn']);

export type IndependentEligibility = 'eligible' | 'reserve' | 'unavailable';

/**
 * Pure independent eligibility classifier from raw simulation unit fields.
 */
export function reconstructEligibility(u: RawUnitFrame): IndependentEligibility {
  if (
    u.aliveCount <= 0 ||
    u.routing ||
    (u.rallyPhase !== null && INELIGIBLE_RALLY_PHASES.has(u.rallyPhase)) ||
    u.locked
  ) {
    return 'unavailable';
  }
  if (!u.released) return 'reserve';
  return 'eligible';
}

export function auditChainTrace(frames: readonly ChainAuditFrame[]): AuditResult {
  const discrepancies: AuditDiscrepancy[] = [];
  let reviewFramesChecked = 0;

  let prevReviewOwner: Map<number, number> | null = null; // unitIndex -> slot (-1 for reserve, -2 for unavailable)
  let prevReviewTick = -1;

  for (const frame of frames) {
    const ownUnits = new Map<number, RawUnitFrame>();
    for (const u of frame.units) {
      if (u.side === frame.seat) ownUnits.set(u.index, u);
    }

    // 1. Every-tick lock immunity check: no accepted order may target a locked unit.
    for (const ord of frame.acceptedOrders) {
      const u = ownUnits.get(ord.groupIndex);
      if (u && u.locked) {
        discrepancies.push({
          code: 'STALE_ISSUER_OVERRIDES_LOCK',
          tick: frame.tick,
          seat: frame.seat,
          unitIndex: u.index,
          unitId: u.id,
          detail: `Locked unit ${u.id} (lock=${u.lockDirective}) received accepted order task=${ord.task} from issuerSlot=${ord.issuerSlot}`,
        });
      }
    }

    if (!frame.isReviewTick) continue;
    reviewFramesChecked++;

    // 2. Partition, uniqueness, cross-side, and independent eligibility reconstruction.
    const ownerAtReview = new Map<number, number>(); // unitIndex -> slot (>=0), -1 reserve, -2 unavailable
    const seenAny = new Map<number, string>();

    const registerBucket = (unitIdx: number, bucketLabel: string, codeVal: number) => {
      const u = ownUnits.get(unitIdx);
      if (!u) {
        discrepancies.push({
          code: 'CROSS_SIDE_UNIT_IN_CHAIN',
          tick: frame.tick,
          seat: frame.seat,
          unitIndex: unitIdx,
          detail: `Unit index ${unitIdx} in ${bucketLabel} does not belong to seat ${frame.seat}`,
        });
        return;
      }
      if (seenAny.has(unitIdx)) {
        discrepancies.push({
          code: 'DUPLICATE_UNIT_ASSIGNMENT',
          tick: frame.tick,
          seat: frame.seat,
          unitIndex: unitIdx,
          unitId: u.id,
          detail: `Unit ${u.id} appears in both ${seenAny.get(unitIdx)} and ${bucketLabel}`,
        });
      } else {
        seenAny.set(unitIdx, bucketLabel);
        ownerAtReview.set(unitIdx, codeVal);
      }
    };

    for (const cmd of frame.commanders) {
      for (const unitIdx of cmd.members) {
        registerBucket(unitIdx, `commander:${cmd.slot}`, cmd.slot);
        const u = ownUnits.get(unitIdx);
        if (u) {
          const expected = reconstructEligibility(u);
          if (expected !== 'eligible') {
            discrepancies.push({
              code: u.locked ? 'LOCKED_UNIT_NOT_REMOVED_AT_NEXT_REVIEW' : 'INELIGIBLE_UNIT_IN_COMMANDER',
              tick: frame.tick,
              seat: frame.seat,
              unitIndex: u.index,
              unitId: u.id,
              detail: `Unit ${u.id} in commander:${cmd.slot} has independent eligibility=${expected} (locked=${u.locked}, released=${u.released}, routing=${u.routing}, rally=${u.rallyPhase}, alive=${u.aliveCount})`,
            });
          }
        }
      }
    }

    for (const unitIdx of frame.reserves) {
      registerBucket(unitIdx, 'reserves', -1);
      const u = ownUnits.get(unitIdx);
      if (u && reconstructEligibility(u) !== 'reserve') {
        discrepancies.push({
          code: 'RESERVE_CLASSIFICATION_MISMATCH',
          tick: frame.tick,
          seat: frame.seat,
          unitIndex: u.index,
          unitId: u.id,
          detail: `Unit ${u.id} in reserves has independent eligibility=${reconstructEligibility(u)}`,
        });
      }
    }

    for (const unitIdx of frame.unavailable) {
      registerBucket(unitIdx, 'unavailable', -2);
      const u = ownUnits.get(unitIdx);
      if (u && reconstructEligibility(u) === 'eligible') {
        discrepancies.push({
          code: 'ELIGIBLE_UNIT_MARKED_UNAVAILABLE',
          tick: frame.tick,
          seat: frame.seat,
          unitIndex: u.index,
          unitId: u.id,
          detail: `Eligible unit ${u.id} is marked unavailable in chain state`,
        });
      }
    }

    // Coverage check: every own formation must be accounted for in exactly one bucket.
    for (const [unitIdx, u] of ownUnits) {
      if (!seenAny.has(unitIdx)) {
        discrepancies.push({
          code: 'PARTITION_COVERAGE_MISMATCH',
          tick: frame.tick,
          seat: frame.seat,
          unitIndex: unitIdx,
          unitId: u.id,
          detail: `Own unit ${u.id} (eligibility=${reconstructEligibility(u)}) missing from commanders/reserves/unavailable`,
        });
      }
    }

    // 3. Transfer source & destination verification.
    for (const tr of frame.transfers) {
      const u = ownUnits.get(tr.unit);
      if (!u) {
        discrepancies.push({
          code: 'CROSS_SIDE_UNIT_IN_CHAIN',
          tick: frame.tick,
          seat: frame.seat,
          unitIndex: tr.unit,
          detail: `Transfer references non-owned unit ${tr.unit}`,
        });
        continue;
      }
      if (reconstructEligibility(u) !== 'eligible') {
        discrepancies.push({
          code: 'TRANSFER_OF_INELIGIBLE_UNIT',
          tick: frame.tick,
          seat: frame.seat,
          unitIndex: u.index,
          unitId: u.id,
          detail: `Transfer moved unit ${u.id} (${tr.from} -> ${tr.to}) whose eligibility is ${reconstructEligibility(u)}`,
        });
      }
      const curOwner = ownerAtReview.get(tr.unit);
      if (curOwner !== tr.to) {
        discrepancies.push({
          code: 'TRANSFER_DESTINATION_MISMATCH',
          tick: frame.tick,
          seat: frame.seat,
          unitIndex: u.index,
          unitId: u.id,
          detail: `Transfer claimed unit ${u.id} moved to slot ${tr.to}, but current owner is ${curOwner}`,
        });
      }
      if (prevReviewOwner !== null && prevReviewTick >= 0) {
        // An automatic relief can complete between consecutive reviews.
        // An alleged reserve must be independently observed, even if its
        // former owner is unchanged in the two surrounding reviews.
        const before = prevReviewOwner.get(tr.unit);
        const prevOwner = frame.heldBefore?.some((r) => r.unit === tr.unit) ? -1 : before;
        if (prevOwner !== undefined && prevOwner !== tr.from) {
          discrepancies.push({
            code: 'TRANSFER_SOURCE_MISMATCH',
            tick: frame.tick,
            seat: frame.seat,
            unitIndex: u.index,
            unitId: u.id,
            detail: `Transfer claimed unit ${u.id} came from slot ${tr.from}, but tracking the previous review (tick ${prevReviewTick}) and last pre-review reserves gives ${prevOwner}`,
          });
        }
      }
    }

    // 4. Accepted order issuer authority: issuer slot must match current owning commander slot.
    for (const ord of frame.acceptedOrders) {
      const curOwner = ownerAtReview.get(ord.groupIndex);
      if (ord.issuerSlot === null || curOwner === undefined || curOwner < 0 || ord.issuerSlot !== curOwner) {
        discrepancies.push({
          code: 'ACCEPTED_ORDER_ISSUER_MISMATCH',
          tick: frame.tick,
          seat: frame.seat,
          unitIndex: ord.groupIndex,
          unitId: ord.groupId,
          detail: `Accepted order for ${ord.groupId} has issuerSlot=${ord.issuerSlot}, but owning commander slot is ${curOwner}`,
        });
      }
    }

    prevReviewOwner = ownerAtReview;
    prevReviewTick = frame.tick;
  }

  return {
    ok: discrepancies.length === 0,
    framesChecked: frames.length,
    reviewFramesChecked,
    discrepancies,
  };
}
