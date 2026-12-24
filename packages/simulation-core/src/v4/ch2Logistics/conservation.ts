/**
 * Exact integer conservation invariant checks and lossless save/load for Ch2 Logistics.
 */

import type {
  Ch2ConservationReport,
  Ch2LedgerTotals,
  Ch2LogisticsState,
  Ch2Sinks,
} from './types.js';

export function createEmptySinks(): Ch2Sinks {
  return {
    spentAmmo: 0,
    abandonedAmmo: 0,
    destroyedAmmo: 0,
    lostMounts: 0,
    abandonedMounts: 0,
    consumedStock: 0,
    abandonedStock: 0,
    destroyedStock: 0,
    evacuatedEffectives: 0,
    evacuatedEngineers: 0,
    evacuatedWounded: 0,
    sinkCasualties: 0,
  };
}

function validateNonNegInt(value: number, label: string, errors: string[]): void {
  if (typeof value !== 'number' || !Number.isFinite(value) || Number.isNaN(value)) {
    errors.push(`Non-finite/NaN value at ${label}: ${String(value)}`);
    return;
  }
  if (!Number.isInteger(value)) {
    errors.push(`Non-integer value at ${label}: ${value}`);
    return;
  }
  if (value < 0) {
    errors.push(`Negative value at ${label}: ${value}`);
  }
}

export function computeCurrentTotals(state: Ch2LogisticsState): Ch2LedgerTotals {
  let people = 0;
  let ammunition = 0;
  let mounts = 0;
  let stock = 0;

  for (const f of state.formations) {
    people +=
      f.personnel.effectives +
      f.personnel.engineers +
      f.personnel.wounded +
      f.personnel.casualties;
    ammunition += f.resources.ammunition;
    mounts += f.resources.mounts;
    stock += f.resources.stock;
  }

  for (const d of state.depots) {
    people += d.engineersAssigned + d.woundedHeld;
    ammunition += d.resources.ammunition;
    mounts += d.resources.mounts;
    stock += d.resources.stock;
  }

  for (const c of state.convoys) {
    people +=
      c.personnel.effectives +
      c.personnel.engineers +
      c.personnel.wounded +
      c.personnel.casualties;
    ammunition += c.resources.ammunition;
    mounts += c.resources.mounts;
    stock += c.resources.stock;
  }

  const s = state.sinks;
  people +=
    s.evacuatedEffectives +
    s.evacuatedEngineers +
    s.evacuatedWounded +
    s.sinkCasualties;
  ammunition += s.spentAmmo + s.abandonedAmmo + s.destroyedAmmo;
  mounts += s.lostMounts + s.abandonedMounts;
  stock += s.consumedStock + s.abandonedStock + s.destroyedStock;

  return { people, ammunition, mounts, stock };
}

export function checkConservationInvariant(state: Ch2LogisticsState): Ch2ConservationReport {
  const errors: string[] = [];

  for (const f of state.formations) {
    validateNonNegInt(f.personnel.effectives, `formation.${f.id}.effectives`, errors);
    validateNonNegInt(f.personnel.engineers, `formation.${f.id}.engineers`, errors);
    validateNonNegInt(f.personnel.wounded, `formation.${f.id}.wounded`, errors);
    validateNonNegInt(f.personnel.casualties, `formation.${f.id}.casualties`, errors);
    validateNonNegInt(f.personnel.rescueCapacity, `formation.${f.id}.rescueCapacity`, errors);
    validateNonNegInt(f.resources.ammunition, `formation.${f.id}.ammunition`, errors);
    validateNonNegInt(f.resources.mounts, `formation.${f.id}.mounts`, errors);
    validateNonNegInt(f.resources.stock, `formation.${f.id}.stock`, errors);
    validateNonNegInt(f.exhaustion, `formation.${f.id}.exhaustion`, errors);
    if (Number.isInteger(f.exhaustion) && f.exhaustion > 1000) {
      errors.push(`Exhaustion out of bounds [0,1000] at formation.${f.id}: ${f.exhaustion}`);
    }
    if (f.recoveryJob) {
      validateNonNegInt(f.recoveryJob.woundedCount, `formation.${f.id}.recovery.woundedCount`, errors);
      validateNonNegInt(f.recoveryJob.remainingTicks, `formation.${f.id}.recovery.remainingTicks`, errors);
    }
  }

  for (const d of state.depots) {
    validateNonNegInt(d.integrity, `depot.${d.id}.integrity`, errors);
    if (Number.isInteger(d.integrity) && d.integrity > 1000) {
      errors.push(`Integrity out of bounds [0,1000] at depot.${d.id}: ${d.integrity}`);
    }
    validateNonNegInt(d.engineersAssigned, `depot.${d.id}.engineersAssigned`, errors);
    validateNonNegInt(d.woundedHeld, `depot.${d.id}.woundedHeld`, errors);
    validateNonNegInt(d.rescueCapacity, `depot.${d.id}.rescueCapacity`, errors);
    validateNonNegInt(d.resources.ammunition, `depot.${d.id}.ammunition`, errors);
    validateNonNegInt(d.resources.mounts, `depot.${d.id}.mounts`, errors);
    validateNonNegInt(d.resources.stock, `depot.${d.id}.stock`, errors);
    if (d.repairJob) {
      validateNonNegInt(d.repairJob.remainingTicks, `depot.${d.id}.repair.remainingTicks`, errors);
      validateNonNegInt(d.repairJob.targetIntegrity, `depot.${d.id}.repair.targetIntegrity`, errors);
    }
  }

  for (const c of state.convoys) {
    validateNonNegInt(c.personnel.effectives, `convoy.${c.id}.effectives`, errors);
    validateNonNegInt(c.personnel.engineers, `convoy.${c.id}.engineers`, errors);
    validateNonNegInt(c.personnel.wounded, `convoy.${c.id}.wounded`, errors);
    validateNonNegInt(c.personnel.casualties, `convoy.${c.id}.casualties`, errors);
    validateNonNegInt(c.personnel.rescueCapacity, `convoy.${c.id}.rescueCapacity`, errors);
    validateNonNegInt(c.resources.ammunition, `convoy.${c.id}.ammunition`, errors);
    validateNonNegInt(c.resources.mounts, `convoy.${c.id}.mounts`, errors);
    validateNonNegInt(c.resources.stock, `convoy.${c.id}.stock`, errors);
  }

  for (const [k, v] of Object.entries(state.sinks)) {
    validateNonNegInt(v, `sinks.${k}`, errors);
  }

  const currentTotals = computeCurrentTotals(state);
  const baselineTotals = state.baselineTotals;
  const deltas: Ch2LedgerTotals = {
    people: currentTotals.people - baselineTotals.people,
    ammunition: currentTotals.ammunition - baselineTotals.ammunition,
    mounts: currentTotals.mounts - baselineTotals.mounts,
    stock: currentTotals.stock - baselineTotals.stock,
  };

  if (deltas.people !== 0) {
    errors.push(`People conservation violated: delta=${deltas.people} (baseline=${baselineTotals.people}, current=${currentTotals.people})`);
  }
  if (deltas.ammunition !== 0) {
    errors.push(`Ammunition conservation violated: delta=${deltas.ammunition} (baseline=${baselineTotals.ammunition}, current=${currentTotals.ammunition})`);
  }
  if (deltas.mounts !== 0) {
    errors.push(`Mounts conservation violated: delta=${deltas.mounts} (baseline=${baselineTotals.mounts}, current=${currentTotals.mounts})`);
  }
  if (deltas.stock !== 0) {
    errors.push(`Stock conservation violated: delta=${deltas.stock} (baseline=${baselineTotals.stock}, current=${currentTotals.stock})`);
  }

  return {
    ok: errors.length === 0,
    errors,
    baselineTotals: { ...baselineTotals },
    currentTotals,
    deltas,
  };
}

export function assertConservationInvariant(state: Ch2LogisticsState): Ch2ConservationReport {
  const report = checkConservationInvariant(state);
  if (!report.ok) {
    throw new Error(`Ch2 conservation invariant failed: ${report.errors.join('; ')}`);
  }
  return report;
}

/** Lossless JSON serialization for save/load. */
export function serializeCh2State(state: Ch2LogisticsState): string {
  assertConservationInvariant(state);
  return JSON.stringify(state);
}

/** Deserializes and verifies conservation invariant on load. */
export function deserializeCh2State(json: string): Ch2LogisticsState {
  const parsed = JSON.parse(json) as Ch2LogisticsState;
  if (parsed.version !== 'neon-d50-ch2-logistics-v1') {
    throw new Error(`Unsupported Ch2 logistics state version: ${String(parsed.version)}`);
  }
  assertConservationInvariant(parsed);
  return parsed;
}
