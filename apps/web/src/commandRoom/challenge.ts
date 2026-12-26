import {
  ASHFORD_ENGAGEMENT_IDS,
  COMMAND_ROOM_MODES,
  INTENT_PLANS,
  PLAYBACK_SPEEDS,
  SEED_D78_DEV_MAX,
  SEED_D78_MAX,
  SEED_D78_MIN,
  SEED_D78_SEALED_MIN,
  SEED_D85_DEV_MAX,
  SEED_D85_MAX,
  SEED_D85_MIN,
  SEED_D85_SEALED_MIN,
  SEED_D87_DEV_MAX,
  SEED_D87_MAX,
  SEED_D87_MIN,
  SEED_D87_SEALED_MIN,
  SEED_D91_DEV_MAX,
  SEED_D91_MAX,
  SEED_D91_MIN,
  SEED_D91_SEALED_MIN,
  SEED_D94_DEV_MAX,
  SEED_D94_MAX,
  SEED_D94_MIN,
  SEED_D94_SEALED_MIN,
  SEED_D98_DEV_MAX,
  SEED_D98_MAX,
  SEED_D98_MIN,
  SEED_D98_SEALED_MIN,
  SEED_D101_DEV_MAX,
  SEED_D101_MAX,
  SEED_D101_MIN,
  SEED_D101_SEALED_MIN,
  SEED_D104_DEV_MAX,
  SEED_D104_MAX,
  SEED_D104_MIN,
  SEED_D104_SEALED_MIN,
  SEED_D108_DEV_MAX,
  SEED_D108_MAX,
  SEED_D108_MIN,
  SEED_D108_SEALED_MIN,
  SEED_D115_DEV_MAX,
  SEED_D115_MAX,
  SEED_D115_MIN,
  SEED_D115_SEALED_MIN,
  SEED_D125_DEV_MAX,
  SEED_D125_MAX,
  SEED_D125_MIN,
  SEED_D125_SEALED_MIN,
  SEED_D129_DEV_MAX,
  SEED_D129_MAX,
  SEED_D129_MIN,
  SEED_D129_SEALED_MIN,
  SEED_D133_DEV_MAX,
  SEED_D133_MAX,
  SEED_D133_MIN,
  SEED_D133_SEALED_MIN,
  SEED_D148_DEV_MAX,
  SEED_D148_MAX,
  SEED_D148_MIN,
  SEED_D148_SEALED_MIN,
  SEED_D153_DEV_MAX,
  SEED_D153_MAX,
  SEED_D153_MIN,
  SEED_D153_SEALED_MIN,
  SEED_D160_DEV_MAX,
  SEED_D160_MAX,
  SEED_D160_MIN,
  SEED_D160_SEALED_MIN,
  SEED_D163_DEV_MAX,
  SEED_D163_MAX,
  SEED_D163_MIN,
  SEED_D163_SEALED_MIN,
  SEED_D166_DEV_MAX,
  SEED_D166_MAX,
  SEED_D166_MIN,
  SEED_D166_SEALED_MIN,
  SEED_D172_DEV_MAX,
  SEED_D172_MAX,
  SEED_D172_MIN,
  SEED_D172_SEALED_MIN,
  SEED_D178_DEV_MAX,
  SEED_D178_MAX,
  SEED_D178_MIN,
  SEED_D178_SEALED_MIN,
  SEED_D182_DEV_MAX,
  SEED_D182_MAX,
  SEED_D182_MIN,
  SEED_D182_SEALED_MIN,
  SEED_D186_DEV_MAX,
  SEED_D186_MAX,
  SEED_D186_MIN,
  SEED_D186_SEALED_MIN,
  SEED_D190_DEV_MAX,
  SEED_D190_MAX,
  SEED_D190_MIN,
  SEED_D190_SEALED_MIN,
  SEED_DEV_MAX,
  SEED_MAX,
  SEED_MIN,
  SEED_SEALED_MIN,
  type CampaignTokenPayload,
  type CommandRoomMode,
  type IntentPlanId,
  type PlaybackSpeed,
  type PuzzleId,
  type SectorControl,
  type SeedPartition,
  type ShareableChallengePayload,
  type ShareableModeContext,
  type Waypoint,
} from './types.js';

export const ALLOWED_MISSIONS = ['court', 'ridge', 'crossroads', 'junction', 'gate'] as const;
export type CommandRoomMissionId = (typeof ALLOWED_MISSIONS)[number];

const VALID_MODES = new Set<string>(COMMAND_ROOM_MODES.map((m) => m.id));
const VALID_PLANS = new Set<string>(INTENT_PLANS.map((p) => p.id));
const VALID_SPEEDS = new Set<number>(PLAYBACK_SPEEDS);
const VALID_MISSIONS = new Set<string>(ALLOWED_MISSIONS);
const VALID_PUZZLES = new Set<string>(['d70-v4-trimmed-depot-west', 'd70-v5-report-conditioned-flank']);
const VALID_SECTOR_CONTROLS = new Set<string>(['friendly', 'enemy', 'contested']);
const VALID_ASHFORD_ENGAGEMENT_IDS = new Set<string>(ASHFORD_ENGAGEMENT_IDS);
const FORBIDDEN_KEYS = new Set<string>(['__proto__', 'constructor', 'prototype']);
const MAX_WAYPOINTS = 12;
const MAX_COMPLETED_ENGAGEMENTS = 24;
const MAX_SECTOR_CONTROL_KEYS = 32;
const SAFE_KEY_RE = /^[a-zA-Z0-9_-]{1,48}$/;
// Forbids C0 controls (except tab/LF/CR where caller permits), DEL, and Unicode bidi override chars.
const FORBIDDEN_CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/;

export function hasForbiddenControlChars(value: string): boolean {
  return FORBIDDEN_CONTROL_RE.test(value);
}

export function isAllowedSeed(seed: number): boolean {
  if (!Number.isInteger(seed)) return false;
  return (
    (seed >= SEED_MIN && seed <= SEED_MAX) ||
    (seed >= SEED_D78_MIN && seed <= SEED_D78_MAX) ||
    (seed >= SEED_D85_MIN && seed <= SEED_D85_MAX) ||
    (seed >= SEED_D87_MIN && seed <= SEED_D87_MAX) ||
    (seed >= SEED_D91_MIN && seed <= SEED_D91_MAX) ||
    (seed >= SEED_D94_MIN && seed <= SEED_D94_MAX) ||
    (seed >= SEED_D98_MIN && seed <= SEED_D98_MAX) ||
    (seed >= SEED_D101_MIN && seed <= SEED_D101_MAX) ||
    (seed >= SEED_D104_MIN && seed <= SEED_D104_MAX) ||
    (seed >= SEED_D108_MIN && seed <= SEED_D108_MAX) ||
    (seed >= SEED_D115_MIN && seed <= SEED_D115_MAX) ||
    (seed >= SEED_D125_MIN && seed <= SEED_D125_MAX) ||
    (seed >= SEED_D129_MIN && seed <= SEED_D129_MAX) ||
    (seed >= SEED_D133_MIN && seed <= SEED_D133_MAX) ||
    (seed >= SEED_D148_MIN && seed <= SEED_D148_MAX) ||
    (seed >= SEED_D153_MIN && seed <= SEED_D153_MAX) ||
    (seed >= SEED_D160_MIN && seed <= SEED_D160_MAX) ||
    (seed >= SEED_D163_MIN && seed <= SEED_D163_MAX) ||
    (seed >= SEED_D166_MIN && seed <= SEED_D166_MAX) ||
    (seed >= SEED_D172_MIN && seed <= SEED_D172_MAX) ||
    (seed >= SEED_D178_MIN && seed <= SEED_D178_MAX) ||
    (seed >= SEED_D182_MIN && seed <= SEED_D182_MAX) ||
    (seed >= SEED_D186_MIN && seed <= SEED_D186_MAX) ||
    (seed >= SEED_D190_MIN && seed <= SEED_D190_MAX)
  );
}

export function isNonNegativeSafeInteger(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    !Object.is(value, -0) &&
    Number.isInteger(value) &&
    Number.isSafeInteger(value) &&
    value >= 0
  );
}

/**
 * Strictly scans a valid JSON string for duplicate object keys at any nesting level
 * (including Unicode-escaped duplicates such as `"a"` vs `"\u0061"`).
 */
export function hasDuplicateJsonObjectKey(raw: string): boolean {
  type Frame = { kind: 'obj'; keys: Set<string>; expectKey: boolean } | { kind: 'arr' };
  const stack: Frame[] = [];
  const len = raw.length;
  let i = 0;
  while (i < len) {
    const ch = raw.charCodeAt(i);
    if (ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d) {
      i += 1;
      continue;
    }
    if (ch === 0x7b) {
      // '{'
      stack.push({ kind: 'obj', keys: new Set<string>(), expectKey: true });
      i += 1;
      continue;
    }
    if (ch === 0x7d) {
      // '}'
      stack.pop();
      i += 1;
      continue;
    }
    if (ch === 0x5b) {
      // '['
      stack.push({ kind: 'arr' });
      i += 1;
      continue;
    }
    if (ch === 0x5d) {
      // ']'
      stack.pop();
      i += 1;
      continue;
    }
    if (ch === 0x2c) {
      // ','
      const top = stack[stack.length - 1];
      if (top && top.kind === 'obj') top.expectKey = true;
      i += 1;
      continue;
    }
    if (ch === 0x3a) {
      // ':'
      const top = stack[stack.length - 1];
      if (top && top.kind === 'obj') top.expectKey = false;
      i += 1;
      continue;
    }
    if (ch === 0x22) {
      // '"'
      const start = i;
      i += 1;
      while (i < len) {
        const sc = raw.charCodeAt(i);
        if (sc === 0x5c) {
          i += 2;
          continue;
        }
        if (sc === 0x22) {
          i += 1;
          break;
        }
        i += 1;
      }
      const top = stack[stack.length - 1];
      if (top && top.kind === 'obj' && top.expectKey) {
        let key: string;
        try {
          key = JSON.parse(raw.slice(start, i)) as string;
        } catch {
          return true;
        }
        if (top.keys.has(key)) return true;
        top.keys.add(key);
        top.expectKey = false;
      }
      continue;
    }
    i += 1;
  }
  return false;
}

export function findForbiddenOwnKey(value: unknown, path = '$'): string | null {
  if (!value || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const hit = findForbiddenOwnKey(value[i], `${path}[${i}]`);
      if (hit) return hit;
    }
    return null;
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (FORBIDDEN_KEYS.has(key)) {
      return `${path}.${key}`;
    }
    const hit = findForbiddenOwnKey(obj[key], `${path}.${key}`);
    if (hit) return hit;
  }
  return null;
}

export function assertSeedInRange(seed: number): number {
  if (!isAllowedSeed(seed)) {
    throw new RangeError(
      `Seed ${String(seed)} is outside allowed D71 [${SEED_MIN}, ${SEED_MAX}], D78 [${SEED_D78_MIN}, ${SEED_D78_MAX}], D85 [${SEED_D85_MIN}, ${SEED_D85_MAX}], D87 [${SEED_D87_MIN}, ${SEED_D87_MAX}], D91 [${SEED_D91_MIN}, ${SEED_D91_MAX}], D94 [${SEED_D94_MIN}, ${SEED_D94_MAX}], D98 [${SEED_D98_MIN}, ${SEED_D98_MAX}], D101 [${SEED_D101_MIN}, ${SEED_D101_MAX}], D104 [${SEED_D104_MIN}, ${SEED_D104_MAX}], D108 [${SEED_D108_MIN}, ${SEED_D108_MAX}], D115 [${SEED_D115_MIN}, ${SEED_D115_MAX}], D125 [${SEED_D125_MIN}, ${SEED_D125_MAX}], D129 [${SEED_D129_MIN}, ${SEED_D129_MAX}], D133 [${SEED_D133_MIN}, ${SEED_D133_MAX}], D148 [${SEED_D148_MIN}, ${SEED_D148_MAX}], D153 [${SEED_D153_MIN}, ${SEED_D153_MAX}], D160 [${SEED_D160_MIN}, ${SEED_D160_MAX}], D163 [${SEED_D163_MIN}, ${SEED_D163_MAX}], D166 [${SEED_D166_MIN}, ${SEED_D166_MAX}], D172 [${SEED_D172_MIN}, ${SEED_D172_MAX}], D178 [${SEED_D178_MIN}, ${SEED_D178_MAX}], D182 [${SEED_D182_MIN}, ${SEED_D182_MAX}], D186 [${SEED_D186_MIN}, ${SEED_D186_MAX}], or D190 [${SEED_D190_MIN}, ${SEED_D190_MAX}] range.`,
    );
  }
  return seed;
}

export function classifySeedPartition(seed: number): SeedPartition {
  assertSeedInRange(seed);
  if (seed >= SEED_MIN && seed <= SEED_MAX) {
    if (seed <= SEED_DEV_MAX) return 'dev';
    if (seed >= SEED_SEALED_MIN && seed <= SEED_MAX) return 'sealed';
  }
  if (seed >= SEED_D78_MIN && seed <= SEED_D78_MAX) {
    if (seed <= SEED_D78_DEV_MAX) return 'dev';
    if (seed >= SEED_D78_SEALED_MIN && seed <= SEED_D78_MAX) return 'sealed';
  }
  if (seed >= SEED_D85_MIN && seed <= SEED_D85_MAX) {
    if (seed <= SEED_D85_DEV_MAX) return 'dev';
    if (seed >= SEED_D85_SEALED_MIN && seed <= SEED_D85_MAX) return 'sealed';
  }
  if (seed >= SEED_D87_MIN && seed <= SEED_D87_MAX) {
    if (seed <= SEED_D87_DEV_MAX) return 'dev';
    if (seed >= SEED_D87_SEALED_MIN && seed <= SEED_D87_MAX) return 'sealed';
  }
  if (seed >= SEED_D91_MIN && seed <= SEED_D91_MAX) {
    if (seed <= SEED_D91_DEV_MAX) return 'dev';
    if (seed >= SEED_D91_SEALED_MIN && seed <= SEED_D91_MAX) return 'sealed';
  }
  if (seed >= SEED_D94_MIN && seed <= SEED_D94_MAX) {
    if (seed <= SEED_D94_DEV_MAX) return 'dev';
    if (seed >= SEED_D94_SEALED_MIN && seed <= SEED_D94_MAX) return 'sealed';
  }
  if (seed >= SEED_D98_MIN && seed <= SEED_D98_MAX) {
    if (seed <= SEED_D98_DEV_MAX) return 'dev';
    if (seed >= SEED_D98_SEALED_MIN && seed <= SEED_D98_MAX) return 'sealed';
  }
  if (seed >= SEED_D101_MIN && seed <= SEED_D101_MAX) {
    if (seed <= SEED_D101_DEV_MAX) return 'dev';
    if (seed >= SEED_D101_SEALED_MIN && seed <= SEED_D101_MAX) return 'sealed';
  }
  if (seed >= SEED_D104_MIN && seed <= SEED_D104_MAX) {
    if (seed <= SEED_D104_DEV_MAX) return 'dev';
    if (seed >= SEED_D104_SEALED_MIN && seed <= SEED_D104_MAX) return 'sealed';
  }
  if (seed >= SEED_D108_MIN && seed <= SEED_D108_MAX) {
    if (seed <= SEED_D108_DEV_MAX) return 'dev';
    if (seed >= SEED_D108_SEALED_MIN && seed <= SEED_D108_MAX) return 'sealed';
  }
  if (seed >= SEED_D115_MIN && seed <= SEED_D115_MAX) {
    if (seed <= SEED_D115_DEV_MAX) return 'dev';
    if (seed >= SEED_D115_SEALED_MIN && seed <= SEED_D115_MAX) return 'sealed';
  }
  if (seed >= SEED_D125_MIN && seed <= SEED_D125_MAX) {
    if (seed <= SEED_D125_DEV_MAX) return 'dev';
    if (seed >= SEED_D125_SEALED_MIN && seed <= SEED_D125_MAX) return 'sealed';
  }
  if (seed >= SEED_D129_MIN && seed <= SEED_D129_MAX) {
    if (seed <= SEED_D129_DEV_MAX) return 'dev';
    if (seed >= SEED_D129_SEALED_MIN && seed <= SEED_D129_MAX) return 'sealed';
  }
  if (seed >= SEED_D133_MIN && seed <= SEED_D133_MAX) {
    if (seed <= SEED_D133_DEV_MAX) return 'dev';
    if (seed >= SEED_D133_SEALED_MIN && seed <= SEED_D133_MAX) return 'sealed';
  }
  if (seed >= SEED_D148_MIN && seed <= SEED_D148_MAX) {
    if (seed <= SEED_D148_DEV_MAX) return 'dev';
    if (seed >= SEED_D148_SEALED_MIN && seed <= SEED_D148_MAX) return 'sealed';
  }
  if (seed >= SEED_D153_MIN && seed <= SEED_D153_MAX) {
    if (seed <= SEED_D153_DEV_MAX) return 'dev';
    if (seed >= SEED_D153_SEALED_MIN && seed <= SEED_D153_MAX) return 'sealed';
  }
  if (seed >= SEED_D160_MIN && seed <= SEED_D160_MAX) {
    if (seed <= SEED_D160_DEV_MAX) return 'dev';
    if (seed >= SEED_D160_SEALED_MIN && seed <= SEED_D160_MAX) return 'sealed';
  }
  if (seed >= SEED_D163_MIN && seed <= SEED_D163_MAX) {
    if (seed <= SEED_D163_DEV_MAX) return 'dev';
    if (seed >= SEED_D163_SEALED_MIN && seed <= SEED_D163_MAX) return 'sealed';
  }
  if (seed >= SEED_D166_MIN && seed <= SEED_D166_MAX) {
    if (seed <= SEED_D166_DEV_MAX) return 'dev';
    if (seed >= SEED_D166_SEALED_MIN && seed <= SEED_D166_MAX) return 'sealed';
  }
  if (seed >= SEED_D172_MIN && seed <= SEED_D172_MAX) {
    if (seed <= SEED_D172_DEV_MAX) return 'dev';
    if (seed >= SEED_D172_SEALED_MIN && seed <= SEED_D172_MAX) return 'sealed';
  }
  if (seed >= SEED_D178_MIN && seed <= SEED_D178_MAX) {
    if (seed <= SEED_D178_DEV_MAX) return 'dev';
    if (seed >= SEED_D178_SEALED_MIN && seed <= SEED_D178_MAX) return 'sealed';
  }
  if (seed >= SEED_D182_MIN && seed <= SEED_D182_MAX) {
    if (seed <= SEED_D182_DEV_MAX) return 'dev';
    if (seed >= SEED_D182_SEALED_MIN && seed <= SEED_D182_MAX) return 'sealed';
  }
  if (seed >= SEED_D186_MIN && seed <= SEED_D186_MAX) {
    if (seed <= SEED_D186_DEV_MAX) return 'dev';
    if (seed >= SEED_D186_SEALED_MIN && seed <= SEED_D186_MAX) return 'sealed';
  }
  if (seed >= SEED_D190_MIN && seed <= SEED_D190_MAX) {
    if (seed <= SEED_D190_DEV_MAX) return 'dev';
    if (seed >= SEED_D190_SEALED_MIN && seed <= SEED_D190_MAX) return 'sealed';
  }
  throw new RangeError(`Seed ${seed} does not match dev or sealed partition.`);
}

export function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function roundCoord(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(Math.max(-500, Math.min(500, value)) * 10) / 10;
}

function sanitizeModeContext(ctx?: ShareableModeContext): ShareableModeContext | undefined {
  if (!ctx) return undefined;
  const out: ShareableModeContext = {};
  if (ctx.puzzleId && VALID_PUZZLES.has(ctx.puzzleId)) {
    out.puzzleId = ctx.puzzleId;
  }
  if (typeof ctx.campaignDay === 'number' && Number.isInteger(ctx.campaignDay) && ctx.campaignDay >= 1 && ctx.campaignDay <= 8) {
    out.campaignDay = ctx.campaignDay;
  }
  if (
    typeof ctx.engagementId === 'string' &&
    ctx.engagementId.length > 0 &&
    ctx.engagementId.length <= 48 &&
    !hasForbiddenControlChars(ctx.engagementId)
  ) {
    out.engagementId = ctx.engagementId;
  }
  if (ctx.rescueAlternate === 'none' || ctx.rescueAlternate === 'east_ford') {
    out.rescueAlternate = ctx.rescueAlternate;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function canonicalCore(payload: Omit<ShareableChallengePayload, 'checksum'>): string {
  return JSON.stringify({
    v: payload.v,
    kind: payload.kind,
    mode: payload.mode,
    seed: payload.seed,
    partition: payload.partition,
    missionId: payload.missionId,
    intentPlan: payload.intentPlan,
    activeSide: payload.activeSide,
    speed: payload.speed,
    waypoints: payload.waypoints.map((w) => ({ x: roundCoord(w.x), z: roundCoord(w.z) })),
    modeContext: payload.modeContext ?? null,
  });
}

export interface ExportChallengeInput {
  mode: CommandRoomMode;
  seed: number;
  missionId: string;
  intentPlan: IntentPlanId;
  activeSide: 0 | 1;
  speed: PlaybackSpeed;
  waypoints: readonly Waypoint[];
  modeContext?: ShareableModeContext;
}

export function buildChallengePayload(input: ExportChallengeInput): ShareableChallengePayload {
  const seed = assertSeedInRange(input.seed);
  const partition = classifySeedPartition(seed);
  const mode: CommandRoomMode = VALID_MODES.has(input.mode) ? input.mode : 'standard';
  const missionId = VALID_MISSIONS.has(input.missionId) ? input.missionId : 'court';
  const waypoints = input.waypoints
    .slice(0, MAX_WAYPOINTS)
    .map((w) => ({ x: roundCoord(w.x), z: roundCoord(w.z) }));
  const modeContext = sanitizeModeContext(input.modeContext);

  const core: Omit<ShareableChallengePayload, 'checksum'> = {
    v: 2,
    kind: 'battlelab-command-room-v2-challenge',
    mode,
    seed,
    partition,
    missionId,
    intentPlan: input.intentPlan,
    activeSide: input.activeSide,
    speed: input.speed,
    waypoints,
    ...(modeContext ? { modeContext } : {}),
  };

  return {
    ...core,
    checksum: fnv1aHex(canonicalCore(core)),
  };
}

export function exportChallengeCode(input: ExportChallengeInput): string {
  return JSON.stringify(buildChallengePayload(input));
}

export interface ImportChallengeResult {
  ok: true;
  payload: ShareableChallengePayload;
}

export interface ImportChallengeError {
  ok: false;
  error: string;
}

export function importChallengeCode(raw: string): ImportChallengeResult | ImportChallengeError {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Challenge code must be a JSON string.' };
  }
  if (raw.length > 8192) {
    return { ok: false, error: 'Challenge code exceeds maximum allowed length (8192 bytes).' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Paste a challenge JSON code to import.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: 'Challenge code is not valid JSON.' };
  }

  if (hasDuplicateJsonObjectKey(trimmed)) {
    return { ok: false, error: 'Challenge code contains duplicate JSON object keys.' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Challenge code must be a JSON object.' };
  }

  const forbiddenKey = findForbiddenOwnKey(parsed);
  if (forbiddenKey) {
    return { ok: false, error: `Challenge code contains forbidden key: ${forbiddenKey}.` };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.v !== 2 || obj.kind !== 'battlelab-command-room-v2-challenge') {
    return { ok: false, error: 'Unsupported challenge format or version (expected v2).' };
  }

  if (typeof obj.mode !== 'string' || !VALID_MODES.has(obj.mode)) {
    return { ok: false, error: 'Challenge mode is not supported.' };
  }

  if (typeof obj.seed !== 'number' || Object.is(obj.seed, -0) || !Number.isInteger(obj.seed)) {
    return { ok: false, error: 'Challenge seed must be an integer.' };
  }
  if (!isAllowedSeed(obj.seed)) {
    return {
      ok: false,
      error: `Challenge seed ${obj.seed} is outside allowed D71 [${SEED_MIN}, ${SEED_MAX}] through D190 [${SEED_D190_MIN}, ${SEED_D190_MAX}] ranges.`,
    };
  }

  const expectedPartition = classifySeedPartition(obj.seed);
  if (obj.partition !== expectedPartition) {
    return { ok: false, error: 'Challenge seed partition does not match seed range.' };
  }

  if (typeof obj.missionId !== 'string' || !VALID_MISSIONS.has(obj.missionId)) {
    return { ok: false, error: 'Challenge missionId is not supported.' };
  }
  if (typeof obj.intentPlan !== 'string' || !VALID_PLANS.has(obj.intentPlan)) {
    return { ok: false, error: 'Challenge intentPlan is not recognized.' };
  }
  if (obj.activeSide !== 0 && obj.activeSide !== 1) {
    return { ok: false, error: 'Challenge activeSide must be 0 or 1.' };
  }
  if (typeof obj.speed !== 'number' || !VALID_SPEEDS.has(obj.speed)) {
    return { ok: false, error: 'Challenge speed must be 0.25, 1, or 2.' };
  }
  if (!Array.isArray(obj.waypoints) || obj.waypoints.length > MAX_WAYPOINTS) {
    return { ok: false, error: `Challenge waypoints must be an array of at most ${MAX_WAYPOINTS} items.` };
  }

  const waypoints: Array<{ x: number; z: number }> = [];
  for (const item of obj.waypoints) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, error: 'Invalid waypoint entry in challenge code.' };
    }
    const wp = item as Record<string, unknown>;
    if (
      typeof wp.x !== 'number' ||
      typeof wp.z !== 'number' ||
      !Number.isFinite(wp.x) ||
      !Number.isFinite(wp.z) ||
      Object.is(wp.x, -0) ||
      Object.is(wp.z, -0) ||
      wp.x < -500 ||
      wp.x > 500 ||
      wp.z < -500 ||
      wp.z > 500
    ) {
      return { ok: false, error: 'Waypoint coordinates must be finite numbers within [-500, 500].' };
    }
    waypoints.push({ x: roundCoord(wp.x), z: roundCoord(wp.z) });
  }

  let modeContext: ShareableModeContext | undefined;
  if (obj.modeContext !== undefined && obj.modeContext !== null) {
    if (typeof obj.modeContext !== 'object' || Array.isArray(obj.modeContext)) {
      return { ok: false, error: 'Challenge modeContext must be an object.' };
    }
    const mc = obj.modeContext as Record<string, unknown>;
    modeContext = sanitizeModeContext({
      puzzleId: typeof mc.puzzleId === 'string' ? (mc.puzzleId as PuzzleId) : undefined,
      campaignDay: typeof mc.campaignDay === 'number' ? mc.campaignDay : undefined,
      engagementId: typeof mc.engagementId === 'string' ? mc.engagementId : undefined,
      rescueAlternate:
        mc.rescueAlternate === 'none' || mc.rescueAlternate === 'east_ford' ? mc.rescueAlternate : undefined,
    });
  }

  if (typeof obj.checksum !== 'string' || !/^[0-9a-f]{8}$/.test(obj.checksum)) {
    return { ok: false, error: 'Challenge checksum is missing or malformed.' };
  }

  const core: Omit<ShareableChallengePayload, 'checksum'> = {
    v: 2,
    kind: 'battlelab-command-room-v2-challenge',
    mode: obj.mode as CommandRoomMode,
    seed: obj.seed,
    partition: expectedPartition,
    missionId: obj.missionId,
    intentPlan: obj.intentPlan as IntentPlanId,
    activeSide: obj.activeSide,
    speed: obj.speed as PlaybackSpeed,
    waypoints,
    ...(modeContext ? { modeContext } : {}),
  };

  const expectedChecksum = fnv1aHex(canonicalCore(core));
  if (obj.checksum !== expectedChecksum) {
    return { ok: false, error: 'Challenge checksum mismatch (code was modified or corrupted).' };
  }

  return {
    ok: true,
    payload: {
      ...core,
      checksum: obj.checksum,
    },
  };
}

/* ── Portable Campaign Fork/Save Token (Ashford Valley D52) ──────────────── */

function canonicalCampaignTokenCore(payload: Omit<CampaignTokenPayload, 'checksum'>): string {
  const sortedControl: Record<string, SectorControl> = {};
  for (const key of Object.keys(payload.sectorControl).sort()) {
    sortedControl[key] = payload.sectorControl[key];
  }
  return JSON.stringify({
    v: payload.v,
    kind: payload.kind,
    theaterId: payload.theaterId,
    seed: payload.seed,
    partition: payload.partition,
    day: payload.day,
    currentEngagementId: payload.currentEngagementId,
    completedEngagementIds: payload.completedEngagementIds,
    suppliesRemaining: payload.suppliesRemaining,
    totalFriendlyLosses: payload.totalFriendlyLosses,
    totalEnemyLosses: payload.totalEnemyLosses,
    consecutiveDefeats: payload.consecutiveDefeats,
    sectorControl: sortedControl,
  });
}

export function exportCampaignToken(input: Omit<CampaignTokenPayload, 'v' | 'kind' | 'theaterId' | 'partition' | 'checksum'>): string {
  const seed = assertSeedInRange(input.seed);
  const partition = classifySeedPartition(seed);
  const core: Omit<CampaignTokenPayload, 'checksum'> = {
    v: 1,
    kind: 'battlelab-ashford-campaign-token',
    theaterId: 'ashford_valley_theater',
    seed,
    partition,
    day: input.day,
    currentEngagementId: input.currentEngagementId,
    completedEngagementIds: [...input.completedEngagementIds],
    suppliesRemaining: Math.max(0, Math.round(input.suppliesRemaining)),
    totalFriendlyLosses: Math.max(0, Math.round(input.totalFriendlyLosses)),
    totalEnemyLosses: Math.max(0, Math.round(input.totalEnemyLosses)),
    consecutiveDefeats: Math.max(0, Math.round(input.consecutiveDefeats)),
    sectorControl: { ...input.sectorControl },
  };
  const payload: CampaignTokenPayload = {
    ...core,
    checksum: fnv1aHex(canonicalCampaignTokenCore(core)),
  };
  return JSON.stringify(payload);
}

export function importCampaignToken(
  raw: string,
): { ok: true; payload: CampaignTokenPayload } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Campaign token must be a JSON string.' };
  }
  if (raw.length > 8192) {
    return { ok: false, error: 'Campaign token exceeds maximum allowed length.' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Paste an Ashford campaign token to import.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: 'Campaign token is not valid JSON.' };
  }
  if (hasDuplicateJsonObjectKey(trimmed)) {
    return { ok: false, error: 'Campaign token contains duplicate JSON object keys.' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Campaign token must be a JSON object.' };
  }
  const forbiddenKey = findForbiddenOwnKey(parsed);
  if (forbiddenKey) {
    return { ok: false, error: `Campaign token contains forbidden key: ${forbiddenKey}.` };
  }
  const obj = parsed as Record<string, unknown>;
  if (
    obj.v !== 1 ||
    obj.kind !== 'battlelab-ashford-campaign-token' ||
    obj.theaterId !== 'ashford_valley_theater'
  ) {
    return { ok: false, error: 'Unsupported campaign token format or theaterId.' };
  }
  if (typeof obj.seed !== 'number' || !isAllowedSeed(obj.seed)) {
    return {
      ok: false,
      error: `Campaign token seed must be within D71 [${SEED_MIN}, ${SEED_MAX}], D78 [${SEED_D78_MIN}, ${SEED_D78_MAX}], D85 [${SEED_D85_MIN}, ${SEED_D85_MAX}], D87 [${SEED_D87_MIN}, ${SEED_D87_MAX}], D91 [${SEED_D91_MIN}, ${SEED_D91_MAX}], D94 [${SEED_D94_MIN}, ${SEED_D94_MAX}], D98 [${SEED_D98_MIN}, ${SEED_D98_MAX}], D101 [${SEED_D101_MIN}, ${SEED_D101_MAX}], D104 [${SEED_D104_MIN}, ${SEED_D104_MAX}], D108 [${SEED_D108_MIN}, ${SEED_D108_MAX}], D115 [${SEED_D115_MIN}, ${SEED_D115_MAX}], or D125 [${SEED_D125_MIN}, ${SEED_D125_MAX}].`,
    };
  }
  const expectedPartition = classifySeedPartition(obj.seed);
  if (obj.partition !== expectedPartition) {
    return { ok: false, error: 'Campaign token partition mismatch.' };
  }
  if (typeof obj.day !== 'number' || !Number.isInteger(obj.day) || obj.day < 1 || obj.day > 8) {
    return { ok: false, error: 'Campaign token day must be an integer between 1 and 8.' };
  }
  if (typeof obj.currentEngagementId !== 'string' || !VALID_ASHFORD_ENGAGEMENT_IDS.has(obj.currentEngagementId)) {
    return {
      ok: false,
      error: `Campaign token currentEngagementId "${String(obj.currentEngagementId)}" is not a valid Ashford Valley engagement.`,
    };
  }
  if (
    !Array.isArray(obj.completedEngagementIds) ||
    obj.completedEngagementIds.length > MAX_COMPLETED_ENGAGEMENTS ||
    !obj.completedEngagementIds.every((id) => typeof id === 'string' && VALID_ASHFORD_ENGAGEMENT_IDS.has(id))
  ) {
    return {
      ok: false,
      error: `Campaign token completedEngagementIds must contain at most ${MAX_COMPLETED_ENGAGEMENTS} valid Ashford Valley engagement IDs.`,
    };
  }
  if (!isNonNegativeSafeInteger(obj.suppliesRemaining)) {
    return { ok: false, error: 'Campaign token suppliesRemaining must be a finite non-negative integer.' };
  }
  if (!isNonNegativeSafeInteger(obj.totalFriendlyLosses)) {
    return { ok: false, error: 'Campaign token totalFriendlyLosses must be a finite non-negative integer.' };
  }
  if (!isNonNegativeSafeInteger(obj.totalEnemyLosses)) {
    return { ok: false, error: 'Campaign token totalEnemyLosses must be a finite non-negative integer.' };
  }
  if (!isNonNegativeSafeInteger(obj.consecutiveDefeats)) {
    return { ok: false, error: 'Campaign token consecutiveDefeats must be a finite non-negative integer.' };
  }
  if (!obj.sectorControl || typeof obj.sectorControl !== 'object' || Array.isArray(obj.sectorControl)) {
    return { ok: false, error: 'Campaign token sectorControl is missing.' };
  }
  const rawSectorControl = obj.sectorControl as Record<string, unknown>;
  const sectorKeys = Object.getOwnPropertyNames(rawSectorControl);
  if (sectorKeys.length > MAX_SECTOR_CONTROL_KEYS) {
    return { ok: false, error: `Campaign token sectorControl exceeds maximum key count (${MAX_SECTOR_CONTROL_KEYS}).` };
  }
  const sectorControl: Record<string, SectorControl> = {};
  for (const k of sectorKeys) {
    if (FORBIDDEN_KEYS.has(k)) {
      return { ok: false, error: `Campaign token sectorControl contains forbidden key: ${k}.` };
    }
    if (!SAFE_KEY_RE.test(k)) {
      return { ok: false, error: `Campaign token sectorControl contains invalid key: ${k.slice(0, 24)}.` };
    }
    const v = rawSectorControl[k];
    if (typeof v !== 'string' || !VALID_SECTOR_CONTROLS.has(v)) {
      return { ok: false, error: `Invalid sector control value for ${k}.` };
    }
    sectorControl[k] = v as SectorControl;
  }
  if (typeof obj.checksum !== 'string' || !/^[0-9a-f]{8}$/.test(obj.checksum)) {
    return { ok: false, error: 'Campaign token checksum is missing or malformed.' };
  }

  const core: Omit<CampaignTokenPayload, 'checksum'> = {
    v: 1,
    kind: 'battlelab-ashford-campaign-token',
    theaterId: 'ashford_valley_theater',
    seed: obj.seed,
    partition: expectedPartition,
    day: obj.day,
    currentEngagementId: obj.currentEngagementId,
    completedEngagementIds: [...(obj.completedEngagementIds as string[])],
    suppliesRemaining: obj.suppliesRemaining,
    totalFriendlyLosses: obj.totalFriendlyLosses,
    totalEnemyLosses: obj.totalEnemyLosses,
    consecutiveDefeats: obj.consecutiveDefeats,
    sectorControl,
  };
  const expectedChecksum = fnv1aHex(canonicalCampaignTokenCore(core));
  if (obj.checksum !== expectedChecksum) {
    return { ok: false, error: 'Campaign token checksum mismatch (token tampered or corrupted).' };
  }
  return { ok: true, payload: { ...core, checksum: obj.checksum } };
}
