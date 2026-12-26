import type {
  D112BridgeStatus,
  D112FriendlyOpsMode,
  D112OpponentMode,
  D112ResourceKind,
} from '../d112_stochastic_division_stress/types.js';
import type { D84Action, D84Sector } from '../d113_attention_memory_v3/types.js';
import {
  D120_ASTRA_FORBIDDEN_MAX,
  D120_ASTRA_FORBIDDEN_MIN,
  D120_CHECKPOINT_SCHEMA_VERSION,
  D120_DELIVERY_ID,
  D120_EXPECTED_ATTENTION_V3_DIGEST,
  D120_MAX_CHECKPOINT_BYTES,
  D120_SEED_MAX,
  D120_SEED_MIN,
  type D120CampaignCheckpoint,
  type D120CampaignCheckpointPayload,
  type D120CheckpointErrorCode,
  type D120CheckpointValidationFailure,
  type D120CheckpointValidationResult,
} from './types.js';

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const VALID_OPPONENT_MODES = new Set<D112OpponentMode>(['rules_baseline', 'neural_nemesis']);
const VALID_FRIENDLY_MODES = new Set<D112FriendlyOpsMode>([
  'rules_gate_no_rescue',
  'mlp_v4_plus_rescue_logistics',
]);
const VALID_BRIDGE_STATUS = new Set<D112BridgeStatus>([
  'intact',
  'demolished',
  'repairing',
  'repaired',
]);
const VALID_BRIDGE_DIRS = new Set(['eastbound', 'westbound']);
const VALID_RESOURCES: readonly D112ResourceKind[] = ['ammo', 'rations', 'fuel', 'medkits'];
const VALID_SECTORS: readonly D84Sector[] = ['left', 'center', 'right'];
const VALID_ACTIONS = new Set<D84Action>([
  'hold_center',
  'push_center',
  'flank_left',
  'flank_right',
  'feint_and_probe',
  'interdict_supply',
  'screen_and_reserve',
  'coordinated_push',
]);

function fail(
  code: D120CheckpointErrorCode,
  message: string,
  path?: string,
): D120CheckpointValidationFailure {
  return path ? { ok: false, code, message, path } : { ok: false, code, message };
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

/**
 * Recursively detects prototype-pollution keys, circular references, and non-finite numbers anywhere in the payload.
 */
function scanUnsafeGraph(
  value: unknown,
  path: string,
  seen: WeakSet<object>,
): D120CheckpointValidationFailure | null {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      return fail('NON_FINITE_NUMBER', `Non-finite number (${String(value)}) at ${path}`, path);
    }
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  if (seen.has(value)) {
    return fail('INVALID_TYPE', `Circular reference detected at ${path}`, path);
  }
  seen.add(value);

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const err = scanUnsafeGraph(value[i], `${path}[${i}]`, seen);
      if (err) return err;
    }
    return null;
  }

  if (!isPlainObject(value)) {
    return fail('INVALID_TYPE', `Expected plain object at ${path}`, path);
  }

  const keys = Object.getOwnPropertyNames(value);
  for (const k of keys) {
    if (FORBIDDEN_KEYS.has(k)) {
      return fail('PROTO_POLLUTION', `Forbidden key "${k}" detected at ${path}`, `${path}.${k}`);
    }
    const err = scanUnsafeGraph(value[k], `${path}.${k}`, seen);
    if (err) return err;
  }
  return null;
}

export function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return '[' + value.map((v) => canonicalStringify(v)).join(',') + ']';
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.getOwnPropertyNames(obj).sort();
  return (
    '{' +
    keys
      .map((k) => `${JSON.stringify(k)}:${canonicalStringify(obj[k])}`)
      .join(',') +
    '}'
  );
}

/**
 * Deterministic 64-bit hex digest (pure JS, safe in Node and Web Workers).
 */
export function fnv1a64Hex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x84222325;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

export function computeCheckpointChecksum(payload: D120CampaignCheckpointPayload): string {
  return fnv1a64Hex(canonicalStringify(payload));
}

export function createSignedCheckpoint(
  payload: D120CampaignCheckpointPayload,
): D120CampaignCheckpoint {
  const cloned = structuredClone(payload);
  const checksum = computeCheckpointChecksum(cloned);
  return { ...cloned, checksum };
}

export function serializeCheckpoint(checkpoint: D120CampaignCheckpoint): string {
  return canonicalStringify(checkpoint);
}

function constantTimeEquals(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function checkNonNegInt(
  obj: Record<string, unknown>,
  key: string,
  path: string,
): D120CheckpointValidationFailure | null {
  if (!hasOwn(obj, key)) {
    return fail('MISSING_FIELD', `Missing required field ${path}.${key}`, `${path}.${key}`);
  }
  const v = obj[key];
  if (typeof v !== 'number') {
    return fail('INVALID_TYPE', `Expected number at ${path}.${key}`, `${path}.${key}`);
  }
  if (!Number.isFinite(v)) {
    return fail('NON_FINITE_NUMBER', `Non-finite number at ${path}.${key}`, `${path}.${key}`);
  }
  if (v < 0) {
    return fail('NEGATIVE_COUNT', `Negative count (${v}) at ${path}.${key}`, `${path}.${key}`);
  }
  if (!Number.isInteger(v)) {
    return fail('INVALID_RANGE', `Expected integer at ${path}.${key}, got ${v}`, `${path}.${key}`);
  }
  return null;
}

function checkNonNegFinite(
  obj: Record<string, unknown>,
  key: string,
  path: string,
): D120CheckpointValidationFailure | null {
  if (!hasOwn(obj, key)) {
    return fail('MISSING_FIELD', `Missing required field ${path}.${key}`, `${path}.${key}`);
  }
  const v = obj[key];
  if (typeof v !== 'number') {
    return fail('INVALID_TYPE', `Expected number at ${path}.${key}`, `${path}.${key}`);
  }
  if (!Number.isFinite(v)) {
    return fail('NON_FINITE_NUMBER', `Non-finite number at ${path}.${key}`, `${path}.${key}`);
  }
  if (v < 0) {
    return fail('NEGATIVE_COUNT', `Negative value (${v}) at ${path}.${key}`, `${path}.${key}`);
  }
  return null;
}

function checkNonEmptyString(
  obj: Record<string, unknown>,
  key: string,
  path: string,
): D120CheckpointValidationFailure | null {
  if (!hasOwn(obj, key)) {
    return fail('MISSING_FIELD', `Missing required field ${path}.${key}`, `${path}.${key}`);
  }
  const v = obj[key];
  if (typeof v !== 'string' || v.trim().length === 0) {
    return fail('INVALID_STRING', `Expected non-empty string at ${path}.${key}`, `${path}.${key}`);
  }
  return null;
}

function validateMemoryObject(
  raw: unknown,
  path: string,
): D120CheckpointValidationFailure | null {
  if (!isPlainObject(raw)) {
    return fail('INVALID_TYPE', `Expected memory object at ${path}`, path);
  }
  if (!hasOwn(raw, 'lastAction')) {
    return fail('MISSING_FIELD', `Missing ${path}.lastAction`, `${path}.lastAction`);
  }
  if (raw.lastAction !== null && (typeof raw.lastAction !== 'string' || !VALID_ACTIONS.has(raw.lastAction as D84Action))) {
    return fail('INVALID_ENUM', `Invalid lastAction at ${path}.lastAction`, `${path}.lastAction`);
  }
  if (!hasOwn(raw, 'recentThreatBySector') || !isPlainObject(raw.recentThreatBySector)) {
    return fail('MISSING_FIELD', `Invalid ${path}.recentThreatBySector`, `${path}.recentThreatBySector`);
  }
  for (const s of VALID_SECTORS) {
    const err = checkNonNegFinite(raw.recentThreatBySector, s, `${path}.recentThreatBySector`);
    if (err) return err;
  }
  if (!hasOwn(raw, 'gruHidden') || !Array.isArray(raw.gruHidden) || raw.gruHidden.length !== 6) {
    return fail('INVALID_ARRAY_LENGTH', `Expected gruHidden length 6 at ${path}.gruHidden`, `${path}.gruHidden`);
  }
  for (let i = 0; i < raw.gruHidden.length; i++) {
    const hv = raw.gruHidden[i];
    if (typeof hv !== 'number' || !Number.isFinite(hv)) {
      return fail('NON_FINITE_NUMBER', `Invalid gruHidden[${i}] at ${path}`, `${path}.gruHidden[${i}]`);
    }
  }
  if (!hasOwn(raw, 'reportHistory') || !Array.isArray(raw.reportHistory)) {
    return fail('INVALID_TYPE', `Expected reportHistory array at ${path}`, `${path}.reportHistory`);
  }
  for (let i = 0; i < raw.reportHistory.length; i++) {
    const rh = raw.reportHistory[i];
    if (!isPlainObject(rh)) {
      return fail('INVALID_TYPE', `Expected object at ${path}.reportHistory[${i}]`, `${path}.reportHistory[${i}]`);
    }
    const tickErr = checkNonNegInt(rh, 'tick', `${path}.reportHistory[${i}]`);
    if (tickErr) return tickErr;
    for (const s of VALID_SECTORS) {
      const se = checkNonNegFinite(rh, s, `${path}.reportHistory[${i}]`);
      if (se) return se;
    }
    if (!hasOwn(rh, 'objectiveDelta') || typeof rh.objectiveDelta !== 'number' || !Number.isFinite(rh.objectiveDelta)) {
      return fail('NON_FINITE_NUMBER', `Invalid objectiveDelta at ${path}.reportHistory[${i}]`, `${path}.reportHistory[${i}].objectiveDelta`);
    }
  }
  const fErr = checkNonNegInt(raw, 'feintStreak', path);
  if (fErr) return fErr;
  const tErr = checkNonNegInt(raw, 'turnsSeen', path);
  if (tErr) return tErr;
  return null;
}

/**
 * Strictly validates an untrusted division-scale checkpoint object (fail-closed, zero throws).
 */
export function validateCheckpointObject(raw: unknown): D120CheckpointValidationResult {
  try {
    if (!isPlainObject(raw)) {
      return fail('INVALID_TYPE', 'Checkpoint root must be a plain object');
    }

    const unsafeErr = scanUnsafeGraph(raw, '$', new WeakSet<object>());
    if (unsafeErr) return unsafeErr;

    if (!hasOwn(raw, 'schemaVersion') || raw.schemaVersion !== D120_CHECKPOINT_SCHEMA_VERSION) {
      return fail(
        'WRONG_SCHEMA_VERSION',
        `Unsupported schemaVersion: ${String(raw.schemaVersion)} (expected ${D120_CHECKPOINT_SCHEMA_VERSION})`,
        '$.schemaVersion',
      );
    }

    if (!hasOwn(raw, 'delivery') || raw.delivery !== D120_DELIVERY_ID) {
      return fail(
        'WRONG_DELIVERY',
        `Invalid delivery tag: ${String(raw.delivery)} (expected ${D120_DELIVERY_ID})`,
        '$.delivery',
      );
    }

    if (!hasOwn(raw, 'seed') || typeof raw.seed !== 'number' || !Number.isInteger(raw.seed)) {
      return fail('INVALID_SEED', `Invalid seed type/value: ${String(raw.seed)}`, '$.seed');
    }
    if (raw.seed >= D120_ASTRA_FORBIDDEN_MIN && raw.seed <= D120_ASTRA_FORBIDDEN_MAX) {
      return fail('INVALID_SEED', `Forbidden Astra seed range: ${raw.seed}`, '$.seed');
    }
    if (raw.seed < D120_SEED_MIN || raw.seed > D120_SEED_MAX) {
      return fail(
        'INVALID_SEED',
        `Seed ${raw.seed} outside [${D120_SEED_MIN}, ${D120_SEED_MAX}]`,
        '$.seed',
      );
    }

    if (raw.completedDay !== 1 && raw.completedDay !== 2 && raw.completedDay !== 3) {
      return fail(
        'INVALID_COMPLETED_DAY',
        `completedDay must be 1, 2, or 3 (got ${String(raw.completedDay)})`,
        '$.completedDay',
      );
    }

    if (typeof raw.opponentMode !== 'string' || !VALID_OPPONENT_MODES.has(raw.opponentMode as D112OpponentMode)) {
      return fail('INVALID_MODE', `Invalid opponentMode: ${String(raw.opponentMode)}`, '$.opponentMode');
    }

    if (typeof raw.friendlyOpsMode !== 'string' || !VALID_FRIENDLY_MODES.has(raw.friendlyOpsMode as D112FriendlyOpsMode)) {
      return fail('INVALID_MODE', `Invalid friendlyOpsMode: ${String(raw.friendlyOpsMode)}`, '$.friendlyOpsMode');
    }

    for (const key of ['initialBlueRoster', 'enemyPerDay'] as const) {
      const e = checkNonNegInt(raw, key, '$');
      if (e) return e;
      if ((raw[key] as number) < 18) {
        return fail('INVALID_RANGE', `${key} must be >= 18 (got ${String(raw[key])})`, `$.${key}`);
      }
    }

    for (const key of ['scheduleDigest', 'commanderWeightDigest', 'refusalGateCheckpointSha256', 'checksum'] as const) {
      const e = checkNonEmptyString(raw, key, '$');
      if (e) return e;
    }

    if (raw.commanderWeightDigest !== D120_EXPECTED_ATTENTION_V3_DIGEST) {
      return fail(
        'WEIGHT_DIGEST_MISMATCH',
        `Unexpected commanderWeightDigest ${String(raw.commanderWeightDigest)} (expected ${D120_EXPECTED_ATTENTION_V3_DIGEST})`,
        '$.commanderWeightDigest',
      );
    }

    // Roster validation + conservation check
    if (!hasOwn(raw, 'roster') || !isPlainObject(raw.roster)) {
      return fail('MISSING_FIELD', 'Missing or invalid $.roster', '$.roster');
    }
    const r = raw.roster;
    for (const rk of [
      'initialRoster',
      'alive',
      'killed',
      'wounded',
      'evacuated',
      'rescuedCumulative',
      'downsCumulative',
      'bleedoutKiaCumulative',
      'conservationDrift',
    ] as const) {
      const e = checkNonNegInt(r, rk, '$.roster');
      if (e) return e;
    }
    if ((r.initialRoster as number) !== (raw.initialBlueRoster as number)) {
      return fail('OUT_OF_SYNC_LEDGER', 'roster.initialRoster != initialBlueRoster', '$.roster.initialRoster');
    }
    const rosterSum =
      (r.alive as number) + (r.killed as number) + (r.wounded as number) + (r.evacuated as number);
    if (rosterSum !== (r.initialRoster as number) || (r.conservationDrift as number) !== 0) {
      return fail(
        'CONSERVATION_VIOLATION',
        `Roster conservation violated: sum=${rosterSum} vs initial=${String(r.initialRoster)}, drift=${String(r.conservationDrift)}`,
        '$.roster',
      );
    }

    // Bridge validation
    if (!hasOwn(raw, 'bridge') || !isPlainObject(raw.bridge)) {
      return fail('MISSING_FIELD', 'Missing or invalid $.bridge', '$.bridge');
    }
    const b = raw.bridge;
    const bIdErr = checkNonEmptyString(b, 'bridgeId', '$.bridge');
    if (bIdErr) return bIdErr;
    if (typeof b.status !== 'string' || !VALID_BRIDGE_STATUS.has(b.status as D112BridgeStatus)) {
      return fail('INVALID_ENUM', `Invalid bridge.status: ${String(b.status)}`, '$.bridge.status');
    }
    if (typeof b.activeDirection !== 'string' || !VALID_BRIDGE_DIRS.has(b.activeDirection)) {
      return fail('INVALID_ENUM', `Invalid bridge.activeDirection: ${String(b.activeDirection)}`, '$.bridge.activeDirection');
    }
    if (typeof b.permanentlyCleared !== 'boolean') {
      return fail('INVALID_TYPE', 'bridge.permanentlyCleared must be boolean', '$.bridge.permanentlyCleared');
    }
    for (const bk of [
      'repairProgress',
      'repairTarget',
      'deadlockTicks',
      'waveSwitches',
      'engineerWorkTicks',
      'engineerInterrupts',
      'convoysCrossed',
      'convoysRerouted',
      'waveTicksInDirection',
    ] as const) {
      const e = checkNonNegInt(b, bk, '$.bridge');
      if (e) return e;
    }
    if ((b.repairTarget as number) < 1) {
      return fail('INVALID_RANGE', 'bridge.repairTarget must be >= 1', '$.bridge.repairTarget');
    }
    if ((b.repairProgress as number) > (b.repairTarget as number)) {
      return fail('INVALID_RANGE', 'bridge.repairProgress exceeds repairTarget', '$.bridge.repairProgress');
    }
    for (const bk of ['demolitionTick', 'repairedTick'] as const) {
      if (!hasOwn(b, bk)) return fail('MISSING_FIELD', `Missing $.bridge.${bk}`, `$.bridge.${bk}`);
      if (b[bk] !== null) {
        const e = checkNonNegInt(b, bk, '$.bridge');
        if (e) return e;
      }
    }

    // Supply validation + conservation check
    if (!hasOwn(raw, 'supply') || !isPlainObject(raw.supply)) {
      return fail('MISSING_FIELD', 'Missing or invalid $.supply', '$.supply');
    }
    for (const kind of VALID_RESOURCES) {
      if (!hasOwn(raw.supply, kind) || !isPlainObject(raw.supply[kind])) {
        return fail('MISSING_FIELD', `Missing $.supply.${kind}`, `$.supply.${kind}`);
      }
      const bucket = raw.supply[kind] as Record<string, unknown>;
      for (const sk of ['spawned', 'inDepot', 'inTransit', 'delivered', 'consumed', 'lost'] as const) {
        const e = checkNonNegInt(bucket, sk, `$.supply.${kind}`);
        if (e) return e;
      }
      const sum =
        (bucket.inDepot as number) +
        (bucket.inTransit as number) +
        (bucket.delivered as number) +
        (bucket.consumed as number) +
        (bucket.lost as number);
      if (sum !== (bucket.spawned as number)) {
        return fail(
          'CONSERVATION_VIOLATION',
          `Supply conservation violated for ${kind}: sum=${sum} vs spawned=${String(bucket.spawned)}`,
          `$.supply.${kind}`,
        );
      }
    }

    // Controller state validation
    if (!hasOwn(raw, 'controllerState') || !isPlainObject(raw.controllerState)) {
      return fail('MISSING_FIELD', 'Missing or invalid $.controllerState', '$.controllerState');
    }
    const cs = raw.controllerState;
    const rngErr = checkNonNegInt(cs, 'rngState', '$.controllerState');
    if (rngErr) return rngErr;
    if ((cs.rngState as number) > 0xffffffff) {
      return fail('INVALID_RANGE', 'controllerState.rngState exceeds uint32', '$.controllerState.rngState');
    }
    if (!hasOwn(cs, 'memories') || !Array.isArray(cs.memories) || cs.memories.length !== 2) {
      return fail('INVALID_ARRAY_LENGTH', 'controllerState.memories must have length 2', '$.controllerState.memories');
    }
    const m0Err = validateMemoryObject(cs.memories[0], '$.controllerState.memories[0]');
    if (m0Err) return m0Err;
    const m1Err = validateMemoryObject(cs.memories[1], '$.controllerState.memories[1]');
    if (m1Err) return m1Err;

    if (!hasOwn(cs, 'lastReportTick') || !Array.isArray(cs.lastReportTick) || cs.lastReportTick.length !== 2) {
      return fail('INVALID_ARRAY_LENGTH', 'controllerState.lastReportTick must have length 2', '$.controllerState.lastReportTick');
    }
    for (let i = 0; i < 2; i++) {
      const lrt = cs.lastReportTick[i];
      if (typeof lrt !== 'number' || !Number.isInteger(lrt) || lrt < 0) {
        return fail(
          typeof lrt === 'number' && !Number.isFinite(lrt)
            ? 'NON_FINITE_NUMBER'
            : typeof lrt === 'number' && lrt < 0
              ? 'NEGATIVE_COUNT'
              : 'INVALID_TYPE',
          `Invalid lastReportTick[${i}]`,
          `$.controllerState.lastReportTick[${i}]`,
        );
      }
    }

    if (
      !hasOwn(cs, 'lastReportedEnemySectorCounts') ||
      !Array.isArray(cs.lastReportedEnemySectorCounts) ||
      cs.lastReportedEnemySectorCounts.length !== 2
    ) {
      return fail(
        'INVALID_ARRAY_LENGTH',
        'controllerState.lastReportedEnemySectorCounts must have length 2',
        '$.controllerState.lastReportedEnemySectorCounts',
      );
    }
    for (let i = 0; i < 2; i++) {
      const rec = cs.lastReportedEnemySectorCounts[i];
      if (!isPlainObject(rec)) {
        return fail('INVALID_TYPE', `Invalid lastReportedEnemySectorCounts[${i}]`, `$.controllerState.lastReportedEnemySectorCounts[${i}]`);
      }
      for (const s of VALID_SECTORS) {
        const se = checkNonNegInt(rec, s, `$.controllerState.lastReportedEnemySectorCounts[${i}]`);
        if (se) return se;
      }
    }

    // dayResults length and ordering
    if (!hasOwn(raw, 'dayResults') || !Array.isArray(raw.dayResults) || raw.dayResults.length !== raw.completedDay) {
      return fail(
        'INVALID_ARRAY_LENGTH',
        `dayResults length (${Array.isArray(raw.dayResults) ? raw.dayResults.length : 'non-array'}) != completedDay (${String(raw.completedDay)})`,
        '$.dayResults',
      );
    }
    for (let i = 0; i < raw.dayResults.length; i++) {
      const dr = raw.dayResults[i];
      if (!isPlainObject(dr)) {
        return fail('INVALID_TYPE', `dayResults[${i}] must be an object`, `$.dayResults[${i}]`);
      }
      if (dr.dayNumber !== i + 1) {
        return fail('INVALID_RANGE', `dayResults[${i}].dayNumber expected ${i + 1}`, `$.dayResults[${i}].dayNumber`);
      }
    }

    if (!hasOwn(raw, 'refusalEventsSample') || !Array.isArray(raw.refusalEventsSample)) {
      return fail('INVALID_TYPE', 'refusalEventsSample must be an array', '$.refusalEventsSample');
    }
    if (raw.refusalEventsSample.length > 256) {
      return fail('INVALID_ARRAY_LENGTH', 'refusalEventsSample exceeds max bound 256', '$.refusalEventsSample');
    }
    if (!hasOwn(raw, 'rescueEventsSample') || !Array.isArray(raw.rescueEventsSample)) {
      return fail('INVALID_TYPE', 'rescueEventsSample must be an array', '$.rescueEventsSample');
    }
    if (raw.rescueEventsSample.length > 256) {
      return fail('INVALID_ARRAY_LENGTH', 'rescueEventsSample exceeds max bound 256', '$.rescueEventsSample');
    }

    // Accumulators validation
    if (!hasOwn(raw, 'accumulators') || !isPlainObject(raw.accumulators)) {
      return fail('MISSING_FIELD', 'Missing or invalid $.accumulators', '$.accumulators');
    }
    const acc = raw.accumulators;
    for (const ak of [
      'totalTicks',
      'totalDecisions',
      'totalRefusals',
      'totalDowns',
      'totalRescues',
      'totalEvacuations',
      'totalBleedoutKia',
      'maxRosterDrift',
      'maxSupplyDrift',
      'totalSimConservationViolations',
      'totalTrueDeadViolations',
      'totalNonFiniteViolations',
      'totalOutOfBoundsViolations',
      'totalFogLeakViolations',
      'totalBridgeDeadlockTicks',
      'peakTotalSoldiersOnField',
    ] as const) {
      const e = checkNonNegInt(acc, ak, '$.accumulators');
      if (e) return e;
    }

    // Verify canonical integrity checksum
    const { checksum, ...payload } = raw as unknown as D120CampaignCheckpoint;
    const expectedChecksum = computeCheckpointChecksum(payload);
    if (!constantTimeEquals(checksum, expectedChecksum)) {
      return fail(
        'CHECKSUM_MISMATCH',
        `Checkpoint checksum mismatch: got ${checksum}, expected ${expectedChecksum}`,
        '$.checksum',
      );
    }

    return { ok: true, checkpoint: structuredClone(raw as unknown as D120CampaignCheckpoint) };
  } catch (err) {
    return fail(
      'INVALID_TYPE',
      `Validation exception: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/**
 * Safely parses JSON text and strictly validates the resulting checkpoint (fail-closed, zero throws).
 */
export function parseAndValidateCheckpoint(json: string): D120CheckpointValidationResult {
  if (typeof json !== 'string') {
    return fail('INVALID_TYPE', 'Checkpoint payload must be a JSON string');
  }
  if (json.length === 0) {
    return fail('INVALID_JSON', 'Checkpoint JSON string is empty');
  }
  if (json.length > D120_MAX_CHECKPOINT_BYTES) {
    return fail(
      'PAYLOAD_TOO_LARGE',
      `Checkpoint payload size ${json.length} exceeds max ${D120_MAX_CHECKPOINT_BYTES} bytes`,
    );
  }
  if (/"__proto__"\s*:/.test(json) || /"constructor"\s*:/.test(json) || /"prototype"\s*:/.test(json)) {
    return fail('PROTO_POLLUTION', 'Forbidden prototype-pollution key found in raw JSON text');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (err) {
    return fail(
      'INVALID_JSON',
      `Malformed JSON checkpoint: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  return validateCheckpointObject(parsed);
}
