/**
 * Neon #164 Delivery 60 — Local vs Worker-style determinism/digest parity,
 * campaign save round-trip, and old-save compatibility verification.
 */
import type { ScenarioV1 } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../../BattleSimulation.js';
import { FIXED_DT } from '../../../types.js';
import {
  createOperation,
  getArmyCarryoverSummary,
  loadOperationCheckpoint,
  runOperationStage,
  saveOperationCheckpoint,
} from '../../s3/operation/campaign.js';
import {
  deserializeCheckpoint,
  restoreFromCheckpoint,
  serializeCheckpoint,
} from '../../s3/reliability/crashRecovery.js';
import { migrateLegacyCheckpointEnvelope } from './repairs.js';
import { assertD60Seed } from './types.js';
import type {
  CampaignSaveResult,
  OldSaveCompatResult,
  WorkerParityResult,
} from './types.js';

export function verifyLocalVsWorkerParity(
  scenario: ScenarioV1,
  splitTick = 20,
  totalTicks = 40,
): WorkerParityResult {
  // Local continuous baseline
  const localSim = BattleSimulation.forV4(scenario);
  for (let t = 0; t < totalTicks; t++) {
    localSim.step(FIXED_DT, false);
  }
  const localDigest = localSim.getStateDigest();
  const localHash = localSim.getStateHash();

  // Worker-style run: step to splitTick, serialize checkpoint via JSON + structuredClone,
  // restore into a fresh simulation instance, and finish to totalTicks.
  const workerA = BattleSimulation.forV4(scenario);
  for (let t = 0; t < splitTick; t++) {
    workerA.step(FIXED_DT, false);
  }

  const t0 = performance.now();
  const serialized = serializeCheckpoint(workerA);
  const t1 = performance.now();
  const parsed = JSON.parse(serialized) as unknown;
  const t2 = performance.now();
  const cloned = structuredClone(parsed);
  const t3 = performance.now();
  const reserialized = JSON.stringify(cloned);

  const workerB = BattleSimulation.forV4(scenario);
  const restoreRes = restoreFromCheckpoint(workerB, reserialized);
  if (!restoreRes.ok) {
    throw new Error(`Worker-style restore failed: ${restoreRes.code}: ${restoreRes.reason}`);
  }
  for (let t = splitTick; t < totalTicks; t++) {
    workerB.step(FIXED_DT, false);
  }
  const workerDigest = workerB.getStateDigest();
  const workerHash = workerB.getStateHash();

  const jsonBytes = new TextEncoder().encode(serialized).byteLength;

  return {
    scenarioId: scenario.id,
    seed: scenario.seed,
    splitTick,
    totalTicks,
    localDigest,
    workerDigest,
    localHash,
    workerHash,
    digestMatch: localDigest === workerDigest,
    hashMatch: localHash === workerHash,
    jsonBytes,
    serializeMs: Number((t1 - t0).toFixed(3)),
    deserializeMs: Number((t2 - t1).toFixed(3)),
    structuredCloneMs: Number((t3 - t2).toFixed(3)),
  };
}

export function verifyCampaignSaveRoundTrip(seed: number): CampaignSaveResult {
  assertD60Seed(seed);
  let state = createOperation(seed);
  state = runOperationStage(state, 'scout-west-draw', { maxTicksPerStage: 120 });
  const ckpt = saveOperationCheckpoint(state);
  const raw = JSON.stringify(ckpt);
  const reloaded = loadOperationCheckpoint(JSON.parse(raw));
  const carryover = getArmyCarryoverSummary(reloaded);

  return {
    operationId: state.operationId,
    stagesExecuted: reloaded.history.length,
    checkpointBytes: new TextEncoder().encode(raw).byteLength,
    saveDigest: state.stateDigest,
    reloadedDigest: reloaded.stateDigest,
    roundTripMatch: state.stateDigest === reloaded.stateDigest,
    carryoverAliveRatio: Number(carryover.aliveRatio.toFixed(4)),
    carryoverAmmoRatio: Number(carryover.ammoRatio.toFixed(4)),
  };
}

export function verifyOldSaveCompatibility(
  scenario: ScenarioV1,
  splitTick = 15,
  totalTicks = 30,
): OldSaveCompatResult {
  // Run baseline continuously
  const baselineSim = BattleSimulation.forV4(scenario);
  for (let t = 0; t < totalTicks; t++) {
    baselineSim.step(FIXED_DT, false);
  }
  const baselineDigest = baselineSim.getStateDigest();

  // Create current valid checkpoint at splitTick and downgrade it into a legacy v3-style save
  const midSim = BattleSimulation.forV4(scenario);
  for (let t = 0; t < splitTick; t++) {
    midSim.step(FIXED_DT, false);
  }
  const currentRaw = serializeCheckpoint(midSim);
  const parsed = JSON.parse(currentRaw) as Record<string, unknown>;
  const legacyPayload = { ...(parsed.payload as Record<string, unknown>) };
  // Legacy saves have null placeholders for newer optional v4 fields and older version tag
  legacyPayload.orders = null;
  legacyPayload.v4Movement = null;

  const legacyObj = {
    version: 'v3-ckpt-1',
    scenarioId: parsed.scenarioId,
    seed: parsed.seed,
    agentCount: parsed.agentCount,
    // Deliberately omit top-level tick to simulate older envelope shape
    payload: legacyPayload,
  };
  const legacyRaw = JSON.stringify(legacyObj);

  // 1) Confirm unmodified core rejects legacy save
  const coreAttempt = deserializeCheckpoint(legacyRaw);
  const rawLegacyRejectedByCore = !coreAttempt.ok;
  const coreRejectionCode = coreAttempt.ok ? 'NONE' : coreAttempt.code;
  const coreRejectionReason = coreAttempt.ok ? '' : coreAttempt.reason;

  // 2) Run additive migration helper and restore
  const migrated = migrateLegacyCheckpointEnvelope(legacyRaw);
  if (!migrated.ok || !migrated.migratedJson) {
    return {
      rawLegacyRejectedByCore,
      coreRejectionCode,
      coreRejectionReason,
      repairedByMigration: false,
      migrationNotes: migrated.migrationNotes,
      restoredTick: -1,
      postRestoreDigestMatch: false,
      baselineDigest,
      repairedDigest: '',
    };
  }

  const repairedSim = BattleSimulation.forV4(scenario);
  const restoreRes = restoreFromCheckpoint(repairedSim, migrated.migratedJson);
  if (!restoreRes.ok) {
    return {
      rawLegacyRejectedByCore,
      coreRejectionCode,
      coreRejectionReason,
      repairedByMigration: false,
      migrationNotes: [
        ...migrated.migrationNotes,
        `Restore failed after migration: ${restoreRes.code}: ${restoreRes.reason}`,
      ],
      restoredTick: -1,
      postRestoreDigestMatch: false,
      baselineDigest,
      repairedDigest: '',
    };
  }

  for (let t = splitTick; t < totalTicks; t++) {
    repairedSim.step(FIXED_DT, false);
  }
  const repairedDigest = repairedSim.getStateDigest();

  return {
    rawLegacyRejectedByCore,
    coreRejectionCode,
    coreRejectionReason,
    repairedByMigration: true,
    migrationNotes: migrated.migrationNotes,
    restoredTick: restoreRes.tick,
    postRestoreDigestMatch: repairedDigest === baselineDigest,
    baselineDigest,
    repairedDigest,
  };
}
