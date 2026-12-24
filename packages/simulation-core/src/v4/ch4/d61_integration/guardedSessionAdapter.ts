/**
 * Neon #164 Delivery 61 — Guarded V4S3SessionAdapter.
 *
 * Wraps `V4S3SessionAdapter` (D44a) with D60's `sanitizeAndValidateOrder()` so
 * invalid orders (`NaN`, `Infinity`, out-of-bounds coordinates, bad stance, or
 * unknown formation IDs) are deterministically rejected without mutating
 * simulation state.
 */
import type { Directive } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../../../BattleSimulation.js';
import {
  V4S3SessionAdapter,
  type V4S3AdapterOptions,
  type V4S3Receipt,
  type V4S3SubmitOptions,
} from '../../s3/contract.js';
import {
  sanitizeAndValidateOrder,
  type IncomingOrder,
  type OrderValidationResult,
} from '../d60_break_repair/repairs.js';

export interface GuardedOrderSubmission {
  accepted: boolean;
  validation: OrderValidationResult;
  receipt: V4S3Receipt;
}

export class GuardedV4S3SessionAdapter extends V4S3SessionAdapter {
  private readonly validationRejections: Array<{
    tick: number;
    order: IncomingOrder;
    directive: Directive;
    validation: OrderValidationResult;
  }> = [];

  constructor(sim: BattleSimulation, options: V4S3AdapterOptions = {}) {
    super(sim, options);
  }

  /**
   * Validate an incoming order with D60 `sanitizeAndValidateOrder()` before
   * delegating to `V4S3SessionAdapter.submitDirective()`. Rejected orders
   * never mutate simulation state.
   */
  submitValidatedOrder(
    order: IncomingOrder,
    directive: Directive,
    opts: V4S3SubmitOptions = {},
  ): GuardedOrderSubmission {
    const validation = sanitizeAndValidateOrder(this.sim, order);
    if (!validation.valid) {
      this.validationRejections.push({
        tick: this.sim.tick,
        order: { ...order },
        directive,
        validation,
      });
      const reasonCode =
        validation.code === 'UNKNOWN_FORMATION' ? 'UNKNOWN_FORMATION' : 'INVALID_DIRECTIVE';
      const formation = this.sim.formations.find((f) => f.id === order.formationId);
      const syntheticReceipt: V4S3Receipt = {
        inputId: opts.inputId ?? `d61-rejected-${this.sim.tick}-${this.validationRejections.length}`,
        issuedAtTick: this.sim.tick,
        effectiveTick: this.sim.tick,
        deliveredTick: null,
        formationId: order.formationId,
        armyId: formation ? formation.armyId : 0,
        order: directive,
        authorityBefore: 'none',
        authorityAfter: 'none',
        status: 'REJECTED',
        reasonCode,
        message: `[D61:${validation.code}] ${validation.reason}`,
      };
      return {
        accepted: false,
        validation,
        receipt: syntheticReceipt,
      };
    }

    const receipt = this.submitDirective(order.formationId, directive, opts);
    return {
      accepted: receipt.status === 'QUEUED' || receipt.status === 'NO_OP',
      validation,
      receipt,
    };
  }

  getValidationRejections() {
    return [...this.validationRejections];
  }
}
