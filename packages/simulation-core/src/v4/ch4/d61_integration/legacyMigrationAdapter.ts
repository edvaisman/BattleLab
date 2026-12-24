/**
 * Neon #164 Delivery 61 — Legacy Checkpoint Migration Adapter.
 *
 * Wires D60's `migrateLegacyCheckpointEnvelope()` in front of core
 * `deserializeCheckpoint()` / `restoreFromCheckpoint()` so legacy `v3-ckpt-1`,
 * `v4-legacy`, `v4-s2-ckpt-1`, and `1` envelopes restore cleanly without
 * changing default V2/V3 behavior or accepting corrupt/unknown saves.
 */
import type { BattleSimulation } from '../../../BattleSimulation.js';
import {
  deserializeCheckpoint,
  restoreFromCheckpoint,
} from '../../s3/reliability/crashRecovery.js';
import { migrateLegacyCheckpointEnvelope } from '../d60_break_repair/repairs.js';

export type LegacyCheckpointDeserializeResult = ReturnType<typeof deserializeCheckpoint>;

export interface LegacyAwareDeserializeResult {
  result: LegacyCheckpointDeserializeResult;
  migrated: boolean;
  migrationNotes: string[];
}

export type LegacyAwareRestoreResult =
  | {
      ok: true;
      tick: number;
      migrated: boolean;
      migrationNotes: string[];
    }
  | {
      ok: false;
      code: string;
      reason: string;
      migrated: boolean;
      migrationNotes: string[];
    };

/**
 * Deserialize a checkpoint string, automatically migrating supported legacy
 * envelopes (`v3-ckpt-1`, `v4-legacy`, `v4-s2-ckpt-1`, `1`) via D60's
 * `migrateLegacyCheckpointEnvelope()` when core deserialization rejects them
 * strictly due to version/shape mismatch.
 */
export function deserializeWithLegacyMigration(raw: string): LegacyAwareDeserializeResult {
  const direct = deserializeCheckpoint(raw);
  if (direct.ok) {
    return {
      result: direct,
      migrated: false,
      migrationNotes: ['Envelope already compatible with core deserializer.'],
    };
  }

  const migrated = migrateLegacyCheckpointEnvelope(raw);
  if (!migrated.ok || !migrated.migratedJson) {
    return {
      result: direct,
      migrated: false,
      migrationNotes: migrated.migrationNotes,
    };
  }

  const retried = deserializeCheckpoint(migrated.migratedJson);
  return {
    result: retried,
    migrated: retried.ok,
    migrationNotes: migrated.migrationNotes,
  };
}

/**
 * Restore a `BattleSimulation` from either a current `v4-s3-t12-ckpt-1`
 * checkpoint or a supported legacy envelope (`v3-ckpt-1`, etc.).
 */
export function restoreWithLegacyMigration(
  sim: BattleSimulation,
  raw: string,
): LegacyAwareRestoreResult {
  const direct = restoreFromCheckpoint(sim, raw);
  if (direct.ok) {
    return {
      ok: true,
      tick: direct.tick,
      migrated: false,
      migrationNotes: ['Restored directly from current checkpoint format.'],
    };
  }

  // Only attempt legacy migration when the failure could be a legacy envelope format.
  if (
    direct.code === 'SCENARIO_MISMATCH' ||
    direct.code === 'AGENT_COUNT_MISMATCH' ||
    direct.code === 'BAD_TYPED_ARRAYS'
  ) {
    return {
      ok: false,
      code: direct.code,
      reason: direct.reason,
      migrated: false,
      migrationNotes: [],
    };
  }

  const migrated = migrateLegacyCheckpointEnvelope(raw);
  if (!migrated.ok || !migrated.migratedJson) {
    return {
      ok: false,
      code: direct.code,
      reason: migrated.error ?? direct.reason,
      migrated: false,
      migrationNotes: migrated.migrationNotes,
    };
  }

  const retried = restoreFromCheckpoint(sim, migrated.migratedJson);
  if (!retried.ok) {
    return {
      ok: false,
      code: retried.code,
      reason: retried.reason,
      migrated: false,
      migrationNotes: migrated.migrationNotes,
    };
  }

  return {
    ok: true,
    tick: retried.tick,
    migrated: true,
    migrationNotes: migrated.migrationNotes,
  };
}
