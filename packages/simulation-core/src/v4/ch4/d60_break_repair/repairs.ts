/**
 * Neon #164 Delivery 60 — Strictly additive guard & repair helpers.
 * No existing files or core modules are mutated.
 */
import type { BattleSimulation } from '../../../BattleSimulation.js';
import { digestState } from '../../../digest.js';
import { RELIABILITY_CHECKPOINT_VERSION } from '../../s3/reliability/crashRecovery.js';
import type { V4DeputiesState } from '../../s3/deputies/types.js';

export interface LegacyMigrationResult {
  ok: boolean;
  migratedJson?: string;
  migrationNotes: string[];
  error?: string;
}

const KNOWN_LEGACY_VERSIONS = new Set([
  'v3-ckpt-1',
  'v4-legacy',
  'v4-s2-ckpt-1',
  '1',
]);

/**
 * Repair #1 (Old-save compatibility):
 * Unmodified `deserializeCheckpoint()` strictly rejects any checkpoint envelope
 * whose `version` != `v4-s3-t12-ckpt-1` or that lacks optional v4 fields/envelope metadata.
 * This additive migrator normalizes legacy v3/v4-legacy envelopes (preserving all typed
 * arrays and deterministic state) and recomputes the checksum so core restore succeeds.
 */
export function migrateLegacyCheckpointEnvelope(raw: string): LegacyMigrationResult {
  if (typeof raw !== 'string' || raw.trim().length === 0) {
    return { ok: false, migrationNotes: [], error: 'Empty legacy checkpoint string' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return {
      ok: false,
      migrationNotes: [],
      error: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, migrationNotes: [], error: 'Legacy checkpoint must be a plain object' };
  }

  const obj = parsed as Record<string, unknown>;
  const notes: string[] = [];

  if (obj.version === RELIABILITY_CHECKPOINT_VERSION) {
    notes.push('Envelope already at current version; no migration needed.');
    return { ok: true, migratedJson: raw, migrationNotes: notes };
  }

  const ver = obj.version === undefined ? '<missing>' : String(obj.version);
  if (obj.version !== undefined && !KNOWN_LEGACY_VERSIONS.has(String(obj.version))) {
    return {
      ok: false,
      migrationNotes: notes,
      error: `Unsupported legacy version "${ver}"`,
    };
  }

  const payloadRaw =
    obj.payload && typeof obj.payload === 'object' && !Array.isArray(obj.payload)
      ? (obj.payload as Record<string, unknown>)
      : null;
  if (!payloadRaw) {
    return { ok: false, migrationNotes: notes, error: 'Legacy checkpoint missing payload object' };
  }

  if (
    typeof obj.scenarioId !== 'string' ||
    typeof obj.seed !== 'number' ||
    !Number.isFinite(obj.seed) ||
    typeof obj.agentCount !== 'number' ||
    !Number.isSafeInteger(obj.agentCount)
  ) {
    return {
      ok: false,
      migrationNotes: notes,
      error: 'Legacy checkpoint missing required scenarioId/seed/agentCount fields',
    };
  }

  const payload: Record<string, unknown> = { ...payloadRaw };
  if (typeof obj.tick !== 'number' && typeof payload.tick === 'number') {
    notes.push(`Backfilled top-level tick=${payload.tick} from payload.tick`);
  }
  const tick = typeof obj.tick === 'number' ? obj.tick : (payload.tick as number);
  if (typeof tick !== 'number' || !Number.isSafeInteger(tick) || tick < 0) {
    return { ok: false, migrationNotes: notes, error: 'Legacy checkpoint missing valid tick' };
  }
  payload.tick = tick;

  // Ensure optional v4 sections remain absent/clean rather than corrupt null placeholders
  for (const optKey of ['orders', 'mission', 'missionFlags', 'convoy', 'v4Movement']) {
    if (payload[optKey] === null) {
      delete payload[optKey];
      notes.push(`Stripped null legacy placeholder for optional field "${optKey}"`);
    }
  }

  const upgraded = {
    version: RELIABILITY_CHECKPOINT_VERSION,
    scenarioId: obj.scenarioId,
    seed: obj.seed,
    tick,
    agentCount: obj.agentCount,
    checksum: digestState({
      version: RELIABILITY_CHECKPOINT_VERSION,
      scenarioId: obj.scenarioId,
      seed: obj.seed,
      tick,
      agentCount: obj.agentCount,
      payload,
    }),
    payload,
  };
  notes.push(`Upgraded version "${ver}" -> "${RELIABILITY_CHECKPOINT_VERSION}" and recomputed checksum`);

  return {
    ok: true,
    migratedJson: JSON.stringify(upgraded),
    migrationNotes: notes,
  };
}

export interface IncomingOrder {
  formationId: string;
  targetX: number;
  targetZ: number;
  stance: string;
}

export interface OrderValidationResult {
  valid: boolean;
  code: 'OK' | 'UNKNOWN_FORMATION' | 'NON_FINITE_COORDS' | 'OUT_OF_BOUNDS' | 'INVALID_STANCE';
  reason: string;
  clampedTargetX?: number;
  clampedTargetZ?: number;
}

const VALID_STANCES = new Set([
  'hold',
  'advance',
  'charge',
  'skirmish',
  'flank_left',
  'flank_right',
  'retreat',
]);

/**
 * Repair #2 (Bad-order guard):
 * Validates player/AI orders before they can inject NaN/Infinity targets,
 * invalid stances, or unknown formation IDs into simulation state.
 */
export function sanitizeAndValidateOrder(
  sim: BattleSimulation,
  order: IncomingOrder,
): OrderValidationResult {
  const exists = sim.formations.some((f) => f.id === order.formationId);
  if (!exists) {
    return {
      valid: false,
      code: 'UNKNOWN_FORMATION',
      reason: `Formation "${order.formationId}" does not exist in scenario ${sim.scenario.id}`,
    };
  }
  if (!Number.isFinite(order.targetX) || !Number.isFinite(order.targetZ)) {
    return {
      valid: false,
      code: 'NON_FINITE_COORDS',
      reason: `Order target (${String(order.targetX)}, ${String(order.targetZ)}) is non-finite`,
    };
  }
  if (!VALID_STANCES.has(order.stance)) {
    return {
      valid: false,
      code: 'INVALID_STANCE',
      reason: `Unknown stance "${order.stance}"`,
    };
  }
  const bound = Math.max(sim.terrain.halfW, sim.terrain.halfD);
  if (Math.abs(order.targetX) > bound || Math.abs(order.targetZ) > bound) {
    return {
      valid: false,
      code: 'OUT_OF_BOUNDS',
      reason: `Order target (${order.targetX}, ${order.targetZ}) exceeds terrain bound ±${bound}m`,
      clampedTargetX: Math.max(-bound, Math.min(bound, order.targetX)),
      clampedTargetZ: Math.max(-bound, Math.min(bound, order.targetZ)),
    };
  }
  return {
    valid: true,
    code: 'OK',
    reason: 'Order passed validation',
    clampedTargetX: order.targetX,
    clampedTargetZ: order.targetZ,
  };
}

export interface PostAbandonmentGuardResult {
  wouldAbandonPost: boolean;
  allowed: boolean;
  activeFormationsBefore: number;
  remainingFormationsAfter: number;
  code: 'OK' | 'POST_ABANDONED_BLOCKED' | 'UNKNOWN_COMMANDER';
  reason: string;
}

/**
 * Repair #3 (Post-abandonment guard):
 * Prevents a relief loan from silently stripping a commander's sector down to
 * zero remaining active units without explicit garrison replacement.
 */
export function guardPostAbandonment(
  state: V4DeputiesState,
  fromCommanderId: string,
  subformationId: string,
): PostAbandonmentGuardResult {
  const cmdr = state.commanders[fromCommanderId];
  if (!cmdr) {
    return {
      wouldAbandonPost: false,
      allowed: false,
      activeFormationsBefore: 0,
      remainingFormationsAfter: 0,
      code: 'UNKNOWN_COMMANDER',
      reason: `Commander "${fromCommanderId}" not found`,
    };
  }

  const ownedActiveSubs = Object.values(state.subformations).filter(
    (s) => s.active && s.commanderId === fromCommanderId,
  );
  const activeBefore = ownedActiveSubs.length;
  const remainingAfter = ownedActiveSubs.filter((s) => s.id !== subformationId).length;
  const wouldAbandon = activeBefore > 0 && remainingAfter === 0;

  if (wouldAbandon) {
    return {
      wouldAbandonPost: true,
      allowed: false,
      activeFormationsBefore: activeBefore,
      remainingFormationsAfter: remainingAfter,
      code: 'POST_ABANDONED_BLOCKED',
      reason: `Loaning ${subformationId} would leave sector ${cmdr.sectorId} completely unguarded (0 active subformations remaining).`,
    };
  }

  return {
    wouldAbandonPost: false,
    allowed: true,
    activeFormationsBefore: activeBefore,
    remainingFormationsAfter: remainingAfter,
    code: 'OK',
    reason: `Sector ${cmdr.sectorId} retains ${remainingAfter} active subformation(s) after loan.`,
  };
}
