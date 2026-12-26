import type { ScenarioV1 } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../../BattleSimulation.js';
import { digestState } from '../../../digest.js';
import { FIXED_DT, type SimSnapshot } from '../../../types.js';
import type {
  CheckpointDeserializeResult,
  CrashRecoveryProbeReport,
  ReliabilityCheckpointEnvelope,
} from './types.js';

export const RELIABILITY_CHECKPOINT_VERSION = 'v4-s3-t12-ckpt-1';

function typedToArray(view: ArrayBufferView): { type: string; data: number[] } {
  if (view instanceof Float64Array) return { type: 'Float64Array', data: Array.from(view) };
  if (view instanceof Float32Array) return { type: 'Float32Array', data: Array.from(view) };
  if (view instanceof Uint32Array) return { type: 'Uint32Array', data: Array.from(view) };
  if (view instanceof Int32Array) return { type: 'Int32Array', data: Array.from(view) };
  if (view instanceof Uint16Array) return { type: 'Uint16Array', data: Array.from(view) };
  if (view instanceof Uint8Array) return { type: 'Uint8Array', data: Array.from(view) };
  throw new TypeError(`Unsupported typed array: ${view.constructor.name}`);
}

function arrayToTyped(raw: unknown, expectedType: string): ArrayBufferView | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as { type?: unknown; data?: unknown };
  if (obj.type !== expectedType || !Array.isArray(obj.data)) return null;
  for (let i = 0; i < obj.data.length; i++) {
    if (typeof obj.data[i] !== 'number' || !Number.isFinite(obj.data[i])) return null;
  }
  const arr = obj.data as number[];
  switch (expectedType) {
    case 'Float64Array':
      return new Float64Array(arr);
    case 'Float32Array':
      return new Float32Array(arr);
    case 'Uint32Array':
      return new Uint32Array(arr);
    case 'Int32Array':
      return new Int32Array(arr);
    case 'Uint16Array':
      return new Uint16Array(arr);
    case 'Uint8Array':
      return new Uint8Array(arr);
    default:
      return null;
  }
}

const TYPED_SNAPSHOT_FIELDS: Array<{ key: keyof SimSnapshot; type: string }> = [
  { key: 'kinematicsA', type: 'Float32Array' },
  { key: 'kinematicsB', type: 'Float32Array' },
  { key: 'prevPose', type: 'Float32Array' },
  { key: 'steeringMeta', type: 'Float32Array' },
  { key: 'identityPacked', type: 'Uint32Array' },
  { key: 'animLive', type: 'Float32Array' },
  { key: 'hp', type: 'Float32Array' },
  { key: 'stamina', type: 'Float32Array' },
  { key: 'attackCooldown', type: 'Float32Array' },
  { key: 'chargeTimer', type: 'Float32Array' },
  { key: 'deathTimer', type: 'Float32Array' },
  { key: 'targetId', type: 'Int32Array' },
  { key: 'slotIndex', type: 'Int32Array' },
  { key: 'ammo', type: 'Uint16Array' },
  { key: 'agentKills', type: 'Uint16Array' },
  { key: 'projPos', type: 'Float32Array' },
  { key: 'projPrev', type: 'Float32Array' },
  { key: 'projVel', type: 'Float32Array' },
  { key: 'projMeta', type: 'Float32Array' },
  { key: 'projFlags', type: 'Uint32Array' },
  { key: 'fortHp', type: 'Float64Array' },
];

export function serializeCheckpoint(sim: BattleSimulation): string {
  const snap = sim.captureSnapshot();
  const payload: Record<string, unknown> = {
    tick: snap.tick,
    time: snap.time,
    rngState: snap.rngState,
    winnerArmyId: snap.winnerArmyId,
    projCount: snap.projCount,
    assumptions: snap.assumptions,
    formations: snap.formations,
  };
  if (snap.orders) payload.orders = snap.orders;
  if (snap.mission) payload.mission = snap.mission;
  if (snap.missionFlags) payload.missionFlags = typedToArray(snap.missionFlags);
  if (snap.convoy) payload.convoy = snap.convoy;
  if (snap.v4Movement) payload.v4Movement = snap.v4Movement;

  for (const field of TYPED_SNAPSHOT_FIELDS) {
    payload[field.key] = typedToArray(snap[field.key] as ArrayBufferView);
  }

  const envelope: ReliabilityCheckpointEnvelope = {
    version: RELIABILITY_CHECKPOINT_VERSION,
    scenarioId: sim.scenario.id,
    seed: sim.scenario.seed,
    tick: snap.tick,
    agentCount: sim.agentCount,
    checksum: digestState({
      version: RELIABILITY_CHECKPOINT_VERSION,
      scenarioId: sim.scenario.id,
      seed: sim.scenario.seed,
      tick: snap.tick,
      agentCount: sim.agentCount,
      payload,
    }),
    payload,
  };
  return JSON.stringify(envelope);
}

export function deserializeCheckpoint(raw: string): CheckpointDeserializeResult {
  if (typeof raw !== 'string' || raw.length === 0) {
    return { ok: false, code: 'INVALID_JSON', reason: 'Empty checkpoint payload' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    return {
      ok: false,
      code: 'INVALID_JSON',
      reason: `JSON parse failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, code: 'BAD_SCHEMA', reason: 'Checkpoint root must be a plain object' };
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.version !== RELIABILITY_CHECKPOINT_VERSION) {
    return {
      ok: false,
      code: 'BAD_VERSION',
      reason: `Expected version ${RELIABILITY_CHECKPOINT_VERSION}, got ${String(obj.version)}`,
    };
  }
  if (
    typeof obj.scenarioId !== 'string' ||
    typeof obj.seed !== 'number' ||
    !Number.isFinite(obj.seed) ||
    typeof obj.agentCount !== 'number' ||
    !Number.isSafeInteger(obj.agentCount) ||
    typeof obj.checksum !== 'string' ||
    !obj.payload ||
    typeof obj.payload !== 'object' ||
    Array.isArray(obj.payload)
  ) {
    return { ok: false, code: 'BAD_SCHEMA', reason: 'Missing or invalid envelope fields' };
  }
  const payload = obj.payload as Record<string, unknown>;
  if (
    typeof obj.tick !== 'number' ||
    !Number.isSafeInteger(obj.tick) ||
    obj.tick < 0 ||
    typeof payload.tick !== 'number' ||
    payload.tick !== obj.tick
  ) {
    return { ok: false, code: 'MISSING_TICK', reason: 'Missing or mismatched tick state' };
  }

  const expectedChecksum = digestState({
    version: obj.version,
    scenarioId: obj.scenarioId,
    seed: obj.seed,
    tick: obj.tick,
    agentCount: obj.agentCount,
    payload,
  });
  if (obj.checksum !== expectedChecksum) {
    return {
      ok: false,
      code: 'CHECKSUM_MISMATCH',
      reason: `Checksum mismatch: expected ${expectedChecksum}, got ${obj.checksum}`,
    };
  }

  for (const field of TYPED_SNAPSHOT_FIELDS) {
    if (!arrayToTyped(payload[field.key], field.type)) {
      return {
        ok: false,
        code: 'BAD_TYPED_ARRAYS',
        reason: `Missing or invalid typed array field "${String(field.key)}"`,
      };
    }
  }

  return {
    ok: true,
    envelope: {
      version: obj.version as string,
      scenarioId: obj.scenarioId as string,
      seed: obj.seed as number,
      tick: obj.tick as number,
      agentCount: obj.agentCount as number,
      checksum: obj.checksum as string,
      payload,
    },
  };
}

export function restoreFromCheckpoint(
  sim: BattleSimulation,
  raw: string,
): { ok: true; tick: number } | { ok: false; code: string; reason: string } {
  const decoded = deserializeCheckpoint(raw);
  if (!decoded.ok) return decoded;
  const { envelope } = decoded;
  if (envelope.scenarioId !== sim.scenario.id || envelope.seed !== sim.scenario.seed) {
    return { ok: false, code: 'SCENARIO_MISMATCH', reason: 'Checkpoint scenario/seed mismatch' };
  }
  if (envelope.agentCount !== sim.agentCount) {
    return { ok: false, code: 'AGENT_COUNT_MISMATCH', reason: 'Checkpoint agentCount mismatch' };
  }

  const p = envelope.payload;
  const snapObj: Record<string, unknown> = {
    tick: p.tick,
    time: p.time,
    rngState: p.rngState,
    winnerArmyId: p.winnerArmyId,
    projCount: p.projCount,
    assumptions: p.assumptions,
    formations: p.formations,
  };
  if (p.orders !== undefined) snapObj.orders = p.orders;
  if (p.mission !== undefined) snapObj.mission = p.mission;
  if (p.missionFlags !== undefined) {
    const mf = arrayToTyped(p.missionFlags, 'Uint8Array');
    if (!mf) return { ok: false, code: 'BAD_TYPED_ARRAYS', reason: 'Invalid missionFlags' };
    snapObj.missionFlags = mf;
  }
  if (p.convoy !== undefined) snapObj.convoy = p.convoy;
  if (p.v4Movement !== undefined) snapObj.v4Movement = p.v4Movement;

  for (const field of TYPED_SNAPSHOT_FIELDS) {
    const typed = arrayToTyped(p[field.key], field.type);
    if (!typed) {
      return { ok: false, code: 'BAD_TYPED_ARRAYS', reason: `Invalid field ${String(field.key)}` };
    }
    snapObj[field.key] = typed;
  }

  sim.restoreSnapshot(snapObj as unknown as SimSnapshot);
  return { ok: true, tick: envelope.tick };
}

/**
 * Full crash-recovery probe:
 * 1) Runs baseline continuously from 0 -> totalTicks.
 * 2) Runs primary to crashTick, serializes checkpoint.
 * 3) Verifies 4 corruption modes are cleanly rejected without mutating the target sim.
 * 4) Restores a fresh sim from last valid checkpoint and runs crashTick -> totalTicks.
 * 5) Asserts bit-exact identical getStateDigest() and getStateHash().
 */
export function runCrashRecoveryProbe(
  scenario: ScenarioV1,
  crashTick = 40,
  totalTicks = 80,
): CrashRecoveryProbeReport {
  const baseline = BattleSimulation.forV4(scenario, false);
  for (let i = 0; i < totalTicks; i++) baseline.step(FIXED_DT, false);
  const baselineDigest = baseline.getStateDigest();
  const baselineHash = baseline.getStateHash();

  const primary = BattleSimulation.forV4(scenario, false);
  for (let i = 0; i < crashTick; i++) primary.step(FIXED_DT, false);
  const validRaw = serializeCheckpoint(primary);

  const parsedValid = JSON.parse(validRaw) as ReliabilityCheckpointEnvelope;

  const truncatedRaw = validRaw.slice(0, Math.floor(validRaw.length * 0.6));
  const staleChecksumRaw = JSON.stringify({
    ...parsedValid,
    checksum: '00000000deadbeef',
  });
  const badVersionRaw = JSON.stringify({
    ...parsedValid,
    version: 'v0-corrupted-tag',
  });
  const missingTickObj = structuredClone(parsedValid) as unknown as Record<string, unknown>;
  delete missingTickObj.tick;
  delete (missingTickObj.payload as Record<string, unknown>).tick;
  const missingTickRaw = JSON.stringify(missingTickObj);

  const target = BattleSimulation.forV4(scenario, false);
  const truncRes = restoreFromCheckpoint(target, truncatedRaw);
  const staleRes = restoreFromCheckpoint(target, staleChecksumRaw);
  const badVerRes = restoreFromCheckpoint(target, badVersionRaw);
  const missTickRes = restoreFromCheckpoint(target, missingTickRaw);

  const validRes = restoreFromCheckpoint(target, validRaw);
  if (!validRes.ok) {
    throw new Error(`Valid checkpoint failed to restore: ${validRes.code} - ${validRes.reason}`);
  }
  for (let i = crashTick; i < totalTicks; i++) target.step(FIXED_DT, false);
  const recoveredDigest = target.getStateDigest();
  const recoveredHash = target.getStateHash();

  return {
    seed: scenario.seed,
    crashTick,
    totalTicks,
    baselineDigest,
    baselineHash,
    recoveredDigest,
    recoveredHash,
    exactMatch: baselineDigest === recoveredDigest && baselineHash === recoveredHash,
    corruptionsRejected: {
      truncatedJson: { rejected: !truncRes.ok, code: truncRes.ok ? undefined : truncRes.code },
      staleChecksum: { rejected: !staleRes.ok, code: staleRes.ok ? undefined : staleRes.code },
      badVersionTag: { rejected: !badVerRes.ok, code: badVerRes.ok ? undefined : badVerRes.code },
      missingTickState: { rejected: !missTickRes.ok, code: missTickRes.ok ? undefined : missTickRes.code },
    },
    checkpointBytes: Buffer.byteLength(validRaw, 'utf8'),
  };
}
