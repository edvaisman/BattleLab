import {
  ALLOWED_MISSIONS,
  COMMAND_ROOM_MODES,
  D76_SEED_MAX,
  D76_SEED_MIN,
  FORBIDDEN_KEYS,
  INTENT_PLANS,
  MAX_COMPLETED_ENGAGEMENTS,
  MAX_TOKEN_BYTES,
  MAX_WAYPOINTS,
  PLAYBACK_SPEEDS,
  VALID_PUZZLES,
  VALID_SECTOR_CONTROLS,
  assertD76SeedInRange,
  classifyD76SeedPartition,
  fnv1aHex,
  type CommandRoomMode,
  type IntentPlanId,
  type PlaybackSpeed,
  type PuzzleId,
  type SectorControl,
  type SeedPartition,
} from './constants.js';

export interface ShareableModeContext {
  puzzleId?: PuzzleId;
  campaignDay?: number;
  engagementId?: string;
  rescueAlternate?: 'none' | 'east_ford';
}

export interface ShareableChallengePayload {
  v: 2;
  kind: 'battlelab-command-room-v2-challenge';
  mode: CommandRoomMode;
  seed: number;
  partition: SeedPartition;
  missionId: string;
  intentPlan: IntentPlanId;
  activeSide: 0 | 1;
  speed: PlaybackSpeed;
  waypoints: Array<{ x: number; z: number }>;
  modeContext?: ShareableModeContext;
  checksum: string;
}

export interface CampaignTokenPayload {
  v: 1;
  kind: 'battlelab-ashford-campaign-token';
  theaterId: 'ashford_valley_theater';
  seed: number;
  partition: SeedPartition;
  day: number;
  currentEngagementId: string;
  completedEngagementIds: string[];
  suppliesRemaining: number;
  totalFriendlyLosses: number;
  totalEnemyLosses: number;
  consecutiveDefeats: number;
  sectorControl: Record<string, SectorControl>;
  checksum: string;
}

export type CodecResult<T> = { ok: true; payload: T } | { ok: false; error: string; reasonCode: string };

const VALID_MODES = new Set<string>(COMMAND_ROOM_MODES);
const VALID_PLANS = new Set<string>(INTENT_PLANS);
const VALID_SPEEDS = new Set<number>(PLAYBACK_SPEEDS);
const VALID_MISSIONS = new Set<string>(ALLOWED_MISSIONS);
const VALID_PUZZLE_SET = new Set<string>(VALID_PUZZLES);
const VALID_CONTROL_SET = new Set<string>(VALID_SECTOR_CONTROLS);

export const ASHFORD_ENGAGEMENT_IDS = new Set<string>([
  'eng-1-bridgehead',
  'eng-2-crossroads',
  'eng-3-fallback-woods',
  'eng-3-rally-mill',
  'eng-4-meadow-ford',
  'eng-5-east-depot',
  'eng-5-west-flank',
  'eng-6-rail-cut',
  'eng-7-citadel-approach',
  'eng-8-decisive-finale',
  'eng-bonus-convoy-screen',
  'eng-bonus-home-defense',
]);

export const ASHFORD_SECTOR_IDS = new Set<string>([
  'sec-home-keep',
  'sec-south-road',
  'sec-old-mill',
  'sec-timber-draw',
  'sec-stone-bridge',
  'sec-meadow-ford',
  'sec-west-ridge',
  'sec-crossroads',
  'sec-east-depot',
  'sec-rail-cut',
  'sec-citadel-gate',
  'sec-north-citadel',
]);

const ALLOWED_CHALLENGE_KEYS = new Set<string>([
  'v',
  'kind',
  'mode',
  'seed',
  'partition',
  'missionId',
  'intentPlan',
  'activeSide',
  'speed',
  'waypoints',
  'modeContext',
  'checksum',
]);

const ALLOWED_MODE_CONTEXT_KEYS = new Set<string>([
  'puzzleId',
  'campaignDay',
  'engagementId',
  'rescueAlternate',
]);

const ALLOWED_CAMPAIGN_KEYS = new Set<string>([
  'v',
  'kind',
  'theaterId',
  'seed',
  'partition',
  'day',
  'currentEngagementId',
  'completedEngagementIds',
  'suppliesRemaining',
  'totalFriendlyLosses',
  'totalEnemyLosses',
  'consecutiveDefeats',
  'sectorControl',
  'checksum',
]);

function roundCoord(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(Math.max(-500, Math.min(500, value)) * 10) / 10;
}

/**
 * Checks raw parsed JSON recursively for prototype-pollution keys
 * (`__proto__`, `constructor`, `prototype`) using own-property enumeration.
 */
export function hasForbiddenKey(value: unknown, depth = 0): string | null {
  if (depth > 8 || value === null || typeof value !== 'object') return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = hasForbiddenKey(item, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  const obj = value as Record<string, unknown>;
  for (const key of Object.getOwnPropertyNames(obj)) {
    if (FORBIDDEN_KEYS.has(key)) return key;
    const hit = hasForbiddenKey(obj[key], depth + 1);
    if (hit) return hit;
  }
  return null;
}

function safeParseJson(raw: string): { ok: true; value: unknown } | { ok: false; error: string; reasonCode: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Token must be a string.', reasonCode: 'non_string' };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Token is empty.', reasonCode: 'empty' };
  }
  if (trimmed.length > MAX_TOKEN_BYTES) {
    return { ok: false, error: `Token exceeds ${MAX_TOKEN_BYTES} bytes.`, reasonCode: 'oversized' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: 'Token is not valid JSON.', reasonCode: 'malformed_json' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Token must be a JSON object.', reasonCode: 'non_object' };
  }
  const forbidden = hasForbiddenKey(parsed);
  if (forbidden) {
    return { ok: false, error: `Forbidden property detected: ${forbidden}`, reasonCode: 'prototype_pollution' };
  }
  return { ok: true, value: parsed };
}

function canonicalChallengeCore(payload: Omit<ShareableChallengePayload, 'checksum'>): string {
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

function sanitizeModeContext(ctx?: ShareableModeContext): ShareableModeContext | undefined {
  if (!ctx) return undefined;
  const out: ShareableModeContext = {};
  if (ctx.puzzleId && VALID_PUZZLE_SET.has(ctx.puzzleId)) {
    out.puzzleId = ctx.puzzleId;
  }
  if (
    typeof ctx.campaignDay === 'number' &&
    Number.isInteger(ctx.campaignDay) &&
    ctx.campaignDay >= 1 &&
    ctx.campaignDay <= 8
  ) {
    out.campaignDay = ctx.campaignDay;
  }
  if (
    typeof ctx.engagementId === 'string' &&
    ctx.engagementId.length > 0 &&
    ctx.engagementId.length <= 48 &&
    ASHFORD_ENGAGEMENT_IDS.has(ctx.engagementId)
  ) {
    out.engagementId = ctx.engagementId;
  }
  if (ctx.rescueAlternate === 'none' || ctx.rescueAlternate === 'east_ford') {
    out.rescueAlternate = ctx.rescueAlternate;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export interface ExportChallengeInput {
  mode: CommandRoomMode;
  seed: number;
  missionId: string;
  intentPlan: IntentPlanId;
  activeSide: 0 | 1;
  speed: PlaybackSpeed;
  waypoints: ReadonlyArray<{ x: number; z: number }>;
  modeContext?: ShareableModeContext;
}

export function buildChallengePayload(input: ExportChallengeInput): ShareableChallengePayload {
  const seed = assertD76SeedInRange(input.seed);
  const partition = classifyD76SeedPartition(seed);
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
    checksum: fnv1aHex(canonicalChallengeCore(core)),
  };
}

export function exportChallengeCode(input: ExportChallengeInput): string {
  return JSON.stringify(buildChallengePayload(input));
}

export function importChallengeCode(raw: string): CodecResult<ShareableChallengePayload> {
  const parsed = safeParseJson(raw);
  if (!parsed.ok) return parsed;

  const obj = parsed.value as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!ALLOWED_CHALLENGE_KEYS.has(key)) {
      return { ok: false, error: `Unexpected property: ${key}`, reasonCode: 'unexpected_key' };
    }
  }

  if (obj.v !== 2 || obj.kind !== 'battlelab-command-room-v2-challenge') {
    return { ok: false, error: 'Unsupported challenge format or version.', reasonCode: 'bad_header' };
  }
  if (typeof obj.mode !== 'string' || !VALID_MODES.has(obj.mode)) {
    return { ok: false, error: 'Unsupported mode.', reasonCode: 'bad_mode' };
  }
  if (typeof obj.seed !== 'number' || !Number.isInteger(obj.seed)) {
    return { ok: false, error: 'Seed must be an integer.', reasonCode: 'bad_seed_type' };
  }
  if (obj.seed < D76_SEED_MIN || obj.seed > D76_SEED_MAX) {
    return {
      ok: false,
      error: `Seed ${obj.seed} outside allowed D76 range [${D76_SEED_MIN}, ${D76_SEED_MAX}].`,
      reasonCode: 'out_of_range_seed',
    };
  }
  const expectedPartition = classifyD76SeedPartition(obj.seed);
  if (obj.partition !== expectedPartition) {
    return { ok: false, error: 'Partition mismatch.', reasonCode: 'partition_mismatch' };
  }
  if (typeof obj.missionId !== 'string' || !VALID_MISSIONS.has(obj.missionId)) {
    return { ok: false, error: 'Unsupported missionId.', reasonCode: 'bad_mission' };
  }
  if (typeof obj.intentPlan !== 'string' || !VALID_PLANS.has(obj.intentPlan)) {
    return { ok: false, error: 'Unsupported intentPlan.', reasonCode: 'bad_intent_plan' };
  }
  if (obj.activeSide !== 0 && obj.activeSide !== 1) {
    return { ok: false, error: 'activeSide must be 0 or 1.', reasonCode: 'bad_side' };
  }
  if (typeof obj.speed !== 'number' || !VALID_SPEEDS.has(obj.speed)) {
    return { ok: false, error: 'Invalid speed.', reasonCode: 'bad_speed' };
  }
  if (!Array.isArray(obj.waypoints) || obj.waypoints.length > MAX_WAYPOINTS) {
    return { ok: false, error: 'Invalid waypoints array.', reasonCode: 'bad_waypoints' };
  }

  const waypoints: Array<{ x: number; z: number }> = [];
  for (const item of obj.waypoints) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, error: 'Invalid waypoint entry.', reasonCode: 'bad_waypoint_entry' };
    }
    const wp = item as Record<string, unknown>;
    if (typeof wp.x !== 'number' || typeof wp.z !== 'number' || !Number.isFinite(wp.x) || !Number.isFinite(wp.z)) {
      return { ok: false, error: 'Waypoint coords must be finite numbers.', reasonCode: 'bad_waypoint_coord' };
    }
    waypoints.push({ x: roundCoord(wp.x), z: roundCoord(wp.z) });
  }

  let modeContext: ShareableModeContext | undefined;
  if (obj.modeContext !== undefined && obj.modeContext !== null) {
    if (typeof obj.modeContext !== 'object' || Array.isArray(obj.modeContext)) {
      return { ok: false, error: 'modeContext must be an object.', reasonCode: 'bad_mode_context' };
    }
    const mc = obj.modeContext as Record<string, unknown>;
    for (const key of Object.keys(mc)) {
      if (!ALLOWED_MODE_CONTEXT_KEYS.has(key)) {
        return { ok: false, error: `Unexpected modeContext key: ${key}`, reasonCode: 'unexpected_key' };
      }
    }
    modeContext = sanitizeModeContext({
      puzzleId: typeof mc.puzzleId === 'string' ? (mc.puzzleId as PuzzleId) : undefined,
      campaignDay: typeof mc.campaignDay === 'number' ? mc.campaignDay : undefined,
      engagementId: typeof mc.engagementId === 'string' ? mc.engagementId : undefined,
      rescueAlternate:
        mc.rescueAlternate === 'none' || mc.rescueAlternate === 'east_ford' ? mc.rescueAlternate : undefined,
    });
  }

  if (typeof obj.checksum !== 'string' || !/^[0-9a-f]{8}$/.test(obj.checksum)) {
    return { ok: false, error: 'Checksum missing or malformed.', reasonCode: 'bad_checksum_format' };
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

  const expectedChecksum = fnv1aHex(canonicalChallengeCore(core));
  if (obj.checksum !== expectedChecksum) {
    return { ok: false, error: 'Checksum mismatch.', reasonCode: 'checksum_mismatch' };
  }

  return { ok: true, payload: { ...core, checksum: obj.checksum } };
}

/* ── Hardened Ashford Valley Campaign Fork/Save Token Codec ──────────────── */

function canonicalCampaignTokenCore(payload: Omit<CampaignTokenPayload, 'checksum'>): string {
  const sortedControl: Record<string, SectorControl> = Object.create(null);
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

export function exportCampaignToken(
  input: Omit<CampaignTokenPayload, 'v' | 'kind' | 'theaterId' | 'partition' | 'checksum'>,
): string {
  const seed = assertD76SeedInRange(input.seed);
  const partition = classifyD76SeedPartition(seed);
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
  return JSON.stringify({
    ...core,
    checksum: fnv1aHex(canonicalCampaignTokenCore(core)),
  });
}

function isNonNegSafeInt(v: unknown, max = 1_000_000): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max;
}

export function importCampaignToken(raw: string): CodecResult<CampaignTokenPayload> {
  const parsed = safeParseJson(raw);
  if (!parsed.ok) return parsed;

  const obj = parsed.value as Record<string, unknown>;
  for (const key of Object.keys(obj)) {
    if (!ALLOWED_CAMPAIGN_KEYS.has(key)) {
      return { ok: false, error: `Unexpected property: ${key}`, reasonCode: 'unexpected_key' };
    }
  }
  if (
    obj.v !== 1 ||
    obj.kind !== 'battlelab-ashford-campaign-token' ||
    obj.theaterId !== 'ashford_valley_theater'
  ) {
    return { ok: false, error: 'Unsupported campaign token format.', reasonCode: 'bad_header' };
  }
  if (typeof obj.seed !== 'number' || !Number.isInteger(obj.seed)) {
    return { ok: false, error: 'Seed must be an integer.', reasonCode: 'bad_seed_type' };
  }
  if (obj.seed < D76_SEED_MIN || obj.seed > D76_SEED_MAX) {
    return {
      ok: false,
      error: `Campaign token seed ${obj.seed} outside D76 range [${D76_SEED_MIN}, ${D76_SEED_MAX}].`,
      reasonCode: 'out_of_range_seed',
    };
  }
  const expectedPartition = classifyD76SeedPartition(obj.seed);
  if (obj.partition !== expectedPartition) {
    return { ok: false, error: 'Partition mismatch.', reasonCode: 'partition_mismatch' };
  }
  if (typeof obj.day !== 'number' || !Number.isInteger(obj.day) || obj.day < 1 || obj.day > 8) {
    return { ok: false, error: 'Day must be an integer 1..8.', reasonCode: 'bad_day' };
  }
  if (
    typeof obj.currentEngagementId !== 'string' ||
    !ASHFORD_ENGAGEMENT_IDS.has(obj.currentEngagementId)
  ) {
    return { ok: false, error: 'Unknown currentEngagementId.', reasonCode: 'bad_engagement' };
  }
  if (
    !Array.isArray(obj.completedEngagementIds) ||
    obj.completedEngagementIds.length > MAX_COMPLETED_ENGAGEMENTS ||
    !obj.completedEngagementIds.every((id) => typeof id === 'string' && ASHFORD_ENGAGEMENT_IDS.has(id))
  ) {
    return { ok: false, error: 'Invalid completedEngagementIds.', reasonCode: 'bad_completed_ids' };
  }
  if (
    !isNonNegSafeInt(obj.suppliesRemaining, 240) ||
    !isNonNegSafeInt(obj.totalFriendlyLosses) ||
    !isNonNegSafeInt(obj.totalEnemyLosses) ||
    !isNonNegSafeInt(obj.consecutiveDefeats, 10)
  ) {
    return { ok: false, error: 'Numeric carryover counters must be valid non-negative integers.', reasonCode: 'bad_counter' };
  }
  if (!obj.sectorControl || typeof obj.sectorControl !== 'object' || Array.isArray(obj.sectorControl)) {
    return { ok: false, error: 'sectorControl missing or invalid.', reasonCode: 'bad_sector_control' };
  }

  const sectorControl: Record<string, SectorControl> = Object.create(null);
  for (const [k, v] of Object.entries(obj.sectorControl as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.has(k)) {
      return { ok: false, error: `Forbidden sectorControl key: ${k}`, reasonCode: 'prototype_pollution' };
    }
    if (!ASHFORD_SECTOR_IDS.has(k)) {
      return { ok: false, error: `Unknown sector id: ${k}`, reasonCode: 'bad_sector_id' };
    }
    if (typeof v !== 'string' || !VALID_CONTROL_SET.has(v)) {
      return { ok: false, error: `Invalid sector control value for ${k}.`, reasonCode: 'bad_sector_value' };
    }
    sectorControl[k] = v as SectorControl;
  }

  if (typeof obj.checksum !== 'string' || !/^[0-9a-f]{8}$/.test(obj.checksum)) {
    return { ok: false, error: 'Checksum missing or malformed.', reasonCode: 'bad_checksum_format' };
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
    return { ok: false, error: 'Checksum mismatch.', reasonCode: 'checksum_mismatch' };
  }

  return { ok: true, payload: { ...core, checksum: obj.checksum } };
}
