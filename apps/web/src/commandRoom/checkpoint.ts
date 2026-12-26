import { parseGameJson } from './jsonInput.js';
import { sessionTheater } from './routing.js';
import {
  ALLOWED_MISSIONS,
  classifySeedPartition,
  findForbiddenOwnKey,
  fnv1aHex,
  hasForbiddenControlChars,
  isAllowedSeed,
  isNonNegativeSafeInteger,
} from './challenge.js';
import {
  COMMAND_ROOM_MODES,
  FIELD_ORDERS,
  type FieldOrder,
  INTENT_PLANS,
  PLAYBACK_SPEEDS,
  SEED_D78_MAX,
  SEED_D78_MIN,
  SEED_D85_MAX,
  SEED_D85_MIN,
  SEED_D87_MAX,
  SEED_D87_MIN,
  SEED_D91_MAX,
  SEED_D91_MIN,
  SEED_D94_MAX,
  SEED_D94_MIN,
  SEED_D98_MAX,
  SEED_D98_MIN,
  SEED_D101_MAX,
  SEED_D101_MIN,
  SEED_D104_MAX,
  SEED_D104_MIN,
  SEED_D108_MAX,
  SEED_D108_MIN,
  SEED_D115_MAX,
  SEED_D115_MIN,
  SEED_D125_MAX,
  SEED_D125_MIN,
  SEED_D129_MAX,
  SEED_D129_MIN,
  SEED_D133_MAX,
  SEED_D133_MIN,
  SEED_D148_MAX,
  SEED_D148_MIN,
  SEED_D153_MAX,
  SEED_D153_MIN,
  SEED_D160_MAX,
  SEED_D160_MIN,
  SEED_D163_MAX,
  SEED_D163_MIN,
  SEED_D166_MAX,
  SEED_D166_MIN,
  SEED_D172_MAX,
  SEED_D172_MIN,
  SEED_D178_MAX,
  SEED_D178_MIN,
  SEED_D182_MAX,
  SEED_D182_MIN,
  SEED_D186_MAX,
  SEED_D186_MIN,
  SEED_D190_MAX,
  SEED_D190_MIN,
  SEED_MAX,
  SEED_MIN,
  TRUE_SYMMETRIC_ARENA_IDS,
  type AiDoctrine,
  type CheckpointCommand,
  type CheckpointPayload,
  type CombinedOpsSubsystemConfig,
  type CombinedOpsSubsystemKey,
  type CommandRoomMode,
  type IntentPlanId,
  type PlaybackSpeed,
  type PuzzleChoiceId,
  type PuzzleId,
  type RefusalGateMode,
  type ResolvedDoctrineId,
  type SideSummaryView,
  type TrueSymmetricArenaId,
} from './types.js';
import {
  getDoctrineWeightDigest,
  resolveTheaterMetaRouter,
  resolveTheaterMetaRouterV2,
  resolveTheaterMetaRouterV3Hybrid,
  resolveTheaterMetaRouterV4,
} from './neuralModels.js';

export const MAX_CHECKPOINT_BYTES = 131_072;
export const MAX_CHECKPOINT_WAYPOINTS = 12;
export const MAX_CHECKPOINT_COMMANDS = 2_000;
const MAX_WORLD_COORD = 2_000;
const MAX_SIM_TIME = 1_000_000;
const MAX_TICKS = 1_000_000;
const SAFE_STATE_HASH_RE = /^[0-9a-zA-Z_-]{1,64}$/;
const SAFE_DIGEST_RE = /^[0-9a-zA-Z_-]{1,48}$/;

const VALID_MODES = new Set<string>(COMMAND_ROOM_MODES.map((m) => m.id));
const VALID_MISSIONS = new Set<string>(ALLOWED_MISSIONS);
const VALID_PLANS = new Set<string>(INTENT_PLANS.map((p) => p.id));
const VALID_SPEEDS = new Set<number>(PLAYBACK_SPEEDS);
const VALID_AI_DOCTRINES = new Set<string>([
  'scripted',
  'neural_nemesis',
  'distilled_v3',
  'attention_v2',
  'attention_memory_v3',
  'theater_meta_router_v1',
  'theater_meta_router_v2',
  'theater_meta_router_v3_hybrid',
  'theater_meta_router_v4',
]);
const VALID_SUBSYSTEM_KEYS = new Set<string>([
  'refusalGateEnabled',
  'medicRescueEnabled',
  'bridgeArbitrationEnabled',
]);
const VALID_RESOLVED_DOCTRINES = new Set<string>([
  'scripted',
  'neural_nemesis',
  'distilled_v3',
  'attention_v2',
  'attention_memory_v3',
  'rules_baseline',
]);
const VALID_REFUSAL_GATES = new Set<string>(['rules', 'mlp_v4']);
const VALID_PUZZLE_IDS = new Set<string>([
  'd70-v4-trimmed-depot-west',
  'd70-v5-report-conditioned-flank',
]);
const VALID_PUZZLE_CHOICES = new Set<string>([
  'candidate',
  'obvious_alternative',
  'hold_default',
]);
const VALID_WEIGHT_DIGESTS = new Set<string>([
  'scripted_0p',
  'rules_baseline_0p',
  'e308baf28fcbdb1f',
  'a702d73db6a57f5f',
  '03471acd56ab9389',
  '92ebc3f5edb62f6b',
]);
const VALID_TRUE_SYMMETRIC_ARENAS = new Set<string>(TRUE_SYMMETRIC_ARENA_IDS);

const UTF8_ENCODER = new TextEncoder();

function utf8ByteLength(value: string): number {
  return UTF8_ENCODER.encode(value).byteLength;
}

function isBoundedFiniteNumber(value: unknown, min: number, max: number): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    !Object.is(value, -0) &&
    value >= min &&
    value <= max
  );
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function validateSubsystemConfig(raw: unknown): CombinedOpsSubsystemConfig | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (keys.length !== 3) return null;
  for (const k of keys) {
    if (!VALID_SUBSYSTEM_KEYS.has(k)) return null;
  }
  if (
    typeof obj.refusalGateEnabled !== 'boolean' ||
    typeof obj.medicRescueEnabled !== 'boolean' ||
    typeof obj.bridgeArbitrationEnabled !== 'boolean'
  ) {
    return null;
  }
  return {
    refusalGateEnabled: obj.refusalGateEnabled,
    medicRescueEnabled: obj.medicRescueEnabled,
    bridgeArbitrationEnabled: obj.bridgeArbitrationEnabled,
  };
}

function normalizeSubsystemConfig(cfg: CombinedOpsSubsystemConfig): CombinedOpsSubsystemConfig {
  return {
    refusalGateEnabled: Boolean(cfg.refusalGateEnabled),
    medicRescueEnabled: Boolean(cfg.medicRescueEnabled),
    bridgeArbitrationEnabled: Boolean(cfg.bridgeArbitrationEnabled),
  };
}

function normalizeCommand(cmd: CheckpointCommand): CheckpointCommand {
  const tick = Math.max(0, Math.round(cmd.tick));
  switch (cmd.kind) {
    case 'field':
      return { tick, kind: 'field', order: cmd.order, group: cmd.group };
    case 'plan':
      return { tick, kind: 'plan', planId: cmd.planId };
    case 'waypoint':
      return { tick, kind: 'waypoint', x: round2(cmd.x), z: round2(cmd.z) };
    case 'clear_waypoints':
      return { tick, kind: 'clear_waypoints' };
    case 'ai_doctrine':
      return { tick, kind: 'ai_doctrine', doctrine: cmd.doctrine };
    case 'refusal_gate':
      return { tick, kind: 'refusal_gate', mode: cmd.mode };
    case 'subsystem_toggle':
      return { tick, kind: 'subsystem_toggle', subsystem: cmd.subsystem, enabled: Boolean(cmd.enabled) };
    case 'rescue_reroute':
      return { tick, kind: 'rescue_reroute' };
    case 'puzzle_choice':
      return { tick, kind: 'puzzle_choice', choiceId: cmd.choiceId };
    case 'puzzle_reveal':
      return { tick, kind: 'puzzle_reveal' };
  }
}

function canonicalCheckpointCore(cp: Omit<CheckpointPayload, 'checksum'>): string {
  const base: Record<string, unknown> = {
    v: cp.v,
    kind: cp.kind,
    mode: cp.mode,
    seed: cp.seed,
    partition: cp.partition,
    missionId: cp.missionId,
    activeSide: cp.activeSide,
    intentPlan: cp.intentPlan,
    aiDoctrine: cp.aiDoctrine,
    resolvedDoctrine: cp.resolvedDoctrine,
    resolvedWeightDigest: cp.resolvedWeightDigest,
    refusalGateMode: cp.refusalGateMode,
    speed: cp.speed,
    spectator: cp.spectator,
    spectatorUsed: cp.spectatorUsed,
    decisionStepTicks: cp.decisionStepTicks,
    decisionsIssued: cp.decisionsIssued,
    tick: cp.tick,
    simTime: round3(cp.simTime),
    stateHash: cp.stateHash,
    sides: cp.sides.map((s) => ({
      side: s.side,
      initial: s.initial,
      alive: s.alive,
      casualties: s.casualties,
      routing: s.routing,
      withdrawn: s.withdrawn,
      kills: s.kills,
      avgMorale: Math.round(s.avgMorale * 10) / 10,
      avgCohesion: round3(s.avgCohesion),
    })),
    totalInitial: cp.totalInitial,
    totalAlive: cp.totalAlive,
    totalCasualties: cp.totalCasualties,
    waypoints: cp.waypoints.map((wp) => ({ x: round2(wp.x), z: round2(wp.z) })),
    commandLog: cp.commandLog.map(normalizeCommand),
  };
  if (cp.puzzleId !== undefined) {
    base.puzzleId = cp.puzzleId;
  }
  if (cp.fieldOrders) base.fieldOrders = true;
  if (cp.initialAiDoctrine !== undefined) base.initialAiDoctrine = cp.initialAiDoctrine;
  if (cp.initialRefusalGateMode !== undefined) base.initialRefusalGateMode = cp.initialRefusalGateMode;
  if (cp.orderedCommandCount !== undefined) base.orderedCommandCount = cp.orderedCommandCount;
  if (cp.campaignToken !== undefined) base.campaignToken = cp.campaignToken;
  if (cp.initialIntentPlan !== undefined) {
    base.initialIntentPlan = cp.initialIntentPlan;
  }
  if (cp.subsystems !== undefined) {
    base.subsystems = normalizeSubsystemConfig(cp.subsystems);
  }
  if (cp.initialSubsystems !== undefined) {
    base.initialSubsystems = normalizeSubsystemConfig(cp.initialSubsystems);
  }
  if (cp.symmetricArenaMode !== undefined) {
    base.symmetricArenaMode = Boolean(cp.symmetricArenaMode);
  }
  if (cp.symmetricArenaId !== undefined) {
    base.symmetricArenaId = cp.symmetricArenaId;
  }
  return JSON.stringify(base);
}

export function buildCheckpointPayload(
  input: Omit<CheckpointPayload, 'v' | 'kind' | 'partition' | 'totalInitial' | 'totalAlive' | 'totalCasualties' | 'checksum'>,
): CheckpointPayload {
  const partition = classifySeedPartition(input.seed);
  const s0 = input.sides[0];
  const s1 = input.sides[1];
  const totalInitial = s0.initial + s1.initial;
  const totalAlive = s0.alive + s1.alive;
  const totalCasualties = s0.casualties + s1.casualties;
  const core: Omit<CheckpointPayload, 'checksum'> = {
    v: 1,
    kind: 'battlelab-command-room-v35-checkpoint',
    mode: input.mode,
    seed: input.seed,
    partition,
    missionId: input.missionId,
    activeSide: input.activeSide,
    intentPlan: input.intentPlan,
    aiDoctrine: input.aiDoctrine,
    resolvedDoctrine: input.resolvedDoctrine,
    resolvedWeightDigest: input.resolvedWeightDigest,
    refusalGateMode: input.refusalGateMode,
    ...(input.subsystems !== undefined ? { subsystems: normalizeSubsystemConfig(input.subsystems) } : {}),
    ...(input.initialSubsystems !== undefined ? { initialSubsystems: normalizeSubsystemConfig(input.initialSubsystems) } : {}),
    ...(input.symmetricArenaMode !== undefined ? { symmetricArenaMode: Boolean(input.symmetricArenaMode) } : {}),
    ...(input.symmetricArenaId !== undefined ? { symmetricArenaId: input.symmetricArenaId } : {}),
    speed: input.speed,
    spectator: Boolean(input.spectator),
    spectatorUsed: Boolean(input.spectatorUsed),
    decisionStepTicks: Math.max(5, Math.min(100, Math.round(input.decisionStepTicks))),
    decisionsIssued: Math.max(0, Math.round(input.decisionsIssued)),
    tick: Math.max(0, Math.round(input.tick)),
    simTime: round3(Math.max(0, input.simTime)),
    stateHash: String(input.stateHash).slice(0, 64),
    sides: [
      { ...s0, avgMorale: Math.round(s0.avgMorale * 10) / 10, avgCohesion: round3(s0.avgCohesion) },
      { ...s1, avgMorale: Math.round(s1.avgMorale * 10) / 10, avgCohesion: round3(s1.avgCohesion) },
    ],
    totalInitial,
    totalAlive,
    totalCasualties,
    waypoints: input.waypoints.slice(0, MAX_CHECKPOINT_WAYPOINTS).map((wp) => ({
      x: round2(wp.x),
      z: round2(wp.z),
    })),
    ...(input.puzzleId !== undefined ? { puzzleId: input.puzzleId } : {}),
    ...(input.fieldOrders ? { fieldOrders: true } : {}),
    ...(input.initialAiDoctrine !== undefined ? { initialAiDoctrine: input.initialAiDoctrine } : {}),
    ...(input.initialRefusalGateMode !== undefined ? { initialRefusalGateMode: input.initialRefusalGateMode } : {}),
    ...(input.orderedCommandCount !== undefined ? { orderedCommandCount: input.orderedCommandCount } : {}),
    ...(input.campaignToken !== undefined ? { campaignToken: input.campaignToken } : {}),
    ...(input.initialIntentPlan !== undefined ? { initialIntentPlan: input.initialIntentPlan } : {}),
    commandLog: input.commandLog.slice(0, MAX_CHECKPOINT_COMMANDS).map(normalizeCommand),
  };
  return {
    ...core,
    checksum: fnv1aHex(canonicalCheckpointCore(core)),
  };
}

export function exportCheckpointJson(
  input: Omit<CheckpointPayload, 'v' | 'kind' | 'partition' | 'totalInitial' | 'totalAlive' | 'totalCasualties' | 'checksum'>,
): string {
  return JSON.stringify(buildCheckpointPayload(input));
}

function validateSideConservation(raw: unknown, expectedSide: 0 | 1): SideSummaryView | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const s = raw as Record<string, unknown>;
  if (s.side !== expectedSide) return null;
  if (
    !isNonNegativeSafeInteger(s.initial) ||
    !isNonNegativeSafeInteger(s.alive) ||
    !isNonNegativeSafeInteger(s.casualties) ||
    !isNonNegativeSafeInteger(s.routing) ||
    !isNonNegativeSafeInteger(s.withdrawn) ||
    !isNonNegativeSafeInteger(s.kills) ||
    !isBoundedFiniteNumber(s.avgMorale, 0, 100) ||
    !isBoundedFiniteNumber(s.avgCohesion, 0, 1)
  ) {
    return null;
  }
  // Conservation laws: alive + casualties + withdrawn === initial, routing <= alive
  if (s.alive + s.casualties + s.withdrawn !== s.initial) {
    return null;
  }
  if (s.routing > s.alive) {
    return null;
  }
  return {
    side: expectedSide,
    initial: s.initial,
    alive: s.alive,
    casualties: s.casualties,
    routing: s.routing,
    withdrawn: s.withdrawn,
    kills: s.kills,
    avgMorale: Math.round(s.avgMorale * 10) / 10,
    avgCohesion: round3(s.avgCohesion),
  };
}

function validateCommand(raw: unknown, maxTick: number): CheckpointCommand | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const c = raw as Record<string, unknown>;
  if (!isNonNegativeSafeInteger(c.tick) || c.tick > maxTick) return null;
  const tick = c.tick;
  switch (c.kind) {
    case 'field':
      if (!FIELD_ORDERS.includes(c.order as FieldOrder) || !(c.group === null || isNonNegativeSafeInteger(c.group))) return null;
      return { tick, kind: 'field', order: c.order as FieldOrder, group: c.group };
    case 'plan':
      if (typeof c.planId !== 'string' || !VALID_PLANS.has(c.planId)) return null;
      return { tick, kind: 'plan', planId: c.planId as IntentPlanId };
    case 'waypoint':
      if (
        !isBoundedFiniteNumber(c.x, -MAX_WORLD_COORD, MAX_WORLD_COORD) ||
        !isBoundedFiniteNumber(c.z, -MAX_WORLD_COORD, MAX_WORLD_COORD)
      ) {
        return null;
      }
      return { tick, kind: 'waypoint', x: round2(c.x), z: round2(c.z) };
    case 'clear_waypoints':
      return { tick, kind: 'clear_waypoints' };
    case 'ai_doctrine':
      if (typeof c.doctrine !== 'string' || !VALID_AI_DOCTRINES.has(c.doctrine)) return null;
      return { tick, kind: 'ai_doctrine', doctrine: c.doctrine as AiDoctrine };
    case 'refusal_gate':
      if (typeof c.mode !== 'string' || !VALID_REFUSAL_GATES.has(c.mode)) return null;
      return { tick, kind: 'refusal_gate', mode: c.mode as RefusalGateMode };
    case 'subsystem_toggle':
      if (
        typeof c.subsystem !== 'string' ||
        !VALID_SUBSYSTEM_KEYS.has(c.subsystem) ||
        typeof c.enabled !== 'boolean'
      ) {
        return null;
      }
      return { tick, kind: 'subsystem_toggle', subsystem: c.subsystem as CombinedOpsSubsystemKey, enabled: c.enabled };
    case 'rescue_reroute':
      return { tick, kind: 'rescue_reroute' };
    case 'puzzle_choice':
      if (typeof c.choiceId !== 'string' || !VALID_PUZZLE_CHOICES.has(c.choiceId)) return null;
      return { tick, kind: 'puzzle_choice', choiceId: c.choiceId as PuzzleChoiceId };
    case 'puzzle_reveal':
      return { tick, kind: 'puzzle_reveal' };
    default:
      return null;
  }
}

export function verifyCheckpointJson(
  raw: string,
): { ok: true; payload: CheckpointPayload } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Checkpoint must be a JSON string.' };
  }
  if (raw.length > MAX_CHECKPOINT_BYTES || utf8ByteLength(raw) > MAX_CHECKPOINT_BYTES) {
    return { ok: false, error: `Checkpoint exceeds max allowed size (${MAX_CHECKPOINT_BYTES} bytes).` };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Paste a checkpoint JSON payload to import.' };
  }

  let parsed: unknown;
  try {
    parsed = parseGameJson(trimmed);
  } catch {
    return { ok: false, error: 'Checkpoint is not valid JSON.' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Checkpoint must be a JSON object.' };
  }

  const forbiddenKey = findForbiddenOwnKey(parsed);
  if (forbiddenKey) {
    return { ok: false, error: `Checkpoint contains forbidden key: ${forbiddenKey}.` };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.v !== 1 || obj.kind !== 'battlelab-command-room-v35-checkpoint') {
    return { ok: false, error: 'Unsupported checkpoint format or version (expected v1).' };
  }
  if (typeof obj.mode !== 'string' || !VALID_MODES.has(obj.mode)) {
    return { ok: false, error: 'Checkpoint mode is not supported.' };
  }
  if (typeof obj.seed !== 'number' || Object.is(obj.seed, -0) || !isAllowedSeed(obj.seed)) {
    return {
      ok: false,
      error: `Checkpoint seed ${String(obj.seed)} is outside allowed D71 [${SEED_MIN}, ${SEED_MAX}], D78 [${SEED_D78_MIN}, ${SEED_D78_MAX}], D85 [${SEED_D85_MIN}, ${SEED_D85_MAX}], D87 [${SEED_D87_MIN}, ${SEED_D87_MAX}], D91 [${SEED_D91_MIN}, ${SEED_D91_MAX}], D94 [${SEED_D94_MIN}, ${SEED_D94_MAX}], D98 [${SEED_D98_MIN}, ${SEED_D98_MAX}], D101 [${SEED_D101_MIN}, ${SEED_D101_MAX}], D104 [${SEED_D104_MIN}, ${SEED_D104_MAX}], D108 [${SEED_D108_MIN}, ${SEED_D108_MAX}], D115 [${SEED_D115_MIN}, ${SEED_D115_MAX}], D125 [${SEED_D125_MIN}, ${SEED_D125_MAX}], D129 [${SEED_D129_MIN}, ${SEED_D129_MAX}], D133 [${SEED_D133_MIN}, ${SEED_D133_MAX}], D148 [${SEED_D148_MIN}, ${SEED_D148_MAX}], D153 [${SEED_D153_MIN}, ${SEED_D153_MAX}], D160 [${SEED_D160_MIN}, ${SEED_D160_MAX}], D163 [${SEED_D163_MIN}, ${SEED_D163_MAX}], D166 [${SEED_D166_MIN}, ${SEED_D166_MAX}], D172 [${SEED_D172_MIN}, ${SEED_D172_MAX}], D178 [${SEED_D178_MIN}, ${SEED_D178_MAX}], D182 [${SEED_D182_MIN}, ${SEED_D182_MAX}], D186 [${SEED_D186_MIN}, ${SEED_D186_MAX}], or D190 [${SEED_D190_MIN}, ${SEED_D190_MAX}] range.`,
    };
  }
  const expectedPartition = classifySeedPartition(obj.seed);
  if (obj.partition !== expectedPartition) {
    return { ok: false, error: 'Checkpoint seed partition mismatch.' };
  }
  if (typeof obj.missionId !== 'string' || !VALID_MISSIONS.has(obj.missionId)) {
    return { ok: false, error: 'Checkpoint missionId is not supported.' };
  }
  if (obj.activeSide !== 0 && obj.activeSide !== 1) {
    return { ok: false, error: 'Checkpoint activeSide must be 0 or 1.' };
  }
  if (typeof obj.intentPlan !== 'string' || !VALID_PLANS.has(obj.intentPlan)) {
    return { ok: false, error: 'Checkpoint intentPlan is not recognized.' };
  }
  if (typeof obj.aiDoctrine !== 'string' || !VALID_AI_DOCTRINES.has(obj.aiDoctrine)) {
    return { ok: false, error: 'Checkpoint aiDoctrine is not recognized.' };
  }
  if (typeof obj.resolvedDoctrine !== 'string' || !VALID_RESOLVED_DOCTRINES.has(obj.resolvedDoctrine)) {
    return { ok: false, error: 'Checkpoint resolvedDoctrine is not recognized.' };
  }
  if (
    typeof obj.resolvedWeightDigest !== 'string' ||
    !SAFE_DIGEST_RE.test(obj.resolvedWeightDigest) ||
    !VALID_WEIGHT_DIGESTS.has(obj.resolvedWeightDigest) ||
    hasForbiddenControlChars(obj.resolvedWeightDigest)
  ) {
    return { ok: false, error: 'Checkpoint resolvedWeightDigest is invalid or unrecognized.' };
  }
  // Cross-validate (aiDoctrine, mode) -> (resolvedDoctrine, resolvedWeightDigest)
  const theater = sessionTheater(obj.mode as CommandRoomMode, obj.symmetricArenaId as TrueSymmetricArenaId | undefined);
  if (obj.aiDoctrine === 'theater_meta_router_v1') {
    const expectedRoute = resolveTheaterMetaRouter(theater);
    if (
      obj.resolvedDoctrine !== expectedRoute.resolvedDoctrine ||
      obj.resolvedWeightDigest !== expectedRoute.weightDigest
    ) {
      return {
        ok: false,
        error: `Checkpoint meta-router spoof detected (expected ${expectedRoute.resolvedDoctrine}/${expectedRoute.weightDigest} for mode ${obj.mode}).`,
      };
    }
  } else if (obj.aiDoctrine === 'theater_meta_router_v2') {
    const expectedRoute = resolveTheaterMetaRouterV2(theater);
    if (
      obj.resolvedDoctrine !== expectedRoute.resolvedDoctrine ||
      obj.resolvedWeightDigest !== expectedRoute.weightDigest
    ) {
      return {
        ok: false,
        error: `Checkpoint meta-router v2 spoof detected (expected ${expectedRoute.resolvedDoctrine}/${expectedRoute.weightDigest} for mode ${obj.mode}).`,
      };
    }
  } else if (obj.aiDoctrine === 'theater_meta_router_v3_hybrid' || obj.aiDoctrine === 'theater_meta_router_v4') {
    // Cross-checked after symmetricArenaMode/symmetricArenaId validation below.
  } else {
    const expectedDigest = getDoctrineWeightDigest(obj.aiDoctrine, theater);
    if (obj.resolvedDoctrine !== obj.aiDoctrine || obj.resolvedWeightDigest !== expectedDigest) {
      return {
        ok: false,
        error: `Checkpoint cross-doctrine/digest mismatch (expected ${obj.aiDoctrine}/${expectedDigest}).`,
      };
    }
  }
  if (typeof obj.refusalGateMode !== 'string' || !VALID_REFUSAL_GATES.has(obj.refusalGateMode)) {
    return { ok: false, error: 'Checkpoint refusalGateMode must be "rules" or "mlp_v4".' };
  }
  if (typeof obj.speed !== 'number' || !VALID_SPEEDS.has(obj.speed)) {
    return { ok: false, error: 'Checkpoint playback speed is not supported.' };
  }
  if (typeof obj.spectator !== 'boolean' || typeof obj.spectatorUsed !== 'boolean') {
    return { ok: false, error: 'Checkpoint spectator flags must be booleans.' };
  }
  if (!isNonNegativeSafeInteger(obj.decisionStepTicks) || obj.decisionStepTicks < 5 || obj.decisionStepTicks > 100) {
    return { ok: false, error: 'Checkpoint decisionStepTicks must be an integer in [5, 100].' };
  }
  if (!isNonNegativeSafeInteger(obj.decisionsIssued) || obj.decisionsIssued > 10_000) {
    return { ok: false, error: 'Checkpoint decisionsIssued must be a bounded non-negative integer.' };
  }
  if (!isNonNegativeSafeInteger(obj.tick) || Object.is(obj.tick, -0) || obj.tick > MAX_TICKS) {
    return { ok: false, error: `Checkpoint tick must be an integer in [0, ${MAX_TICKS}].` };
  }
  if (!isBoundedFiniteNumber(obj.simTime, 0, MAX_SIM_TIME)) {
    return { ok: false, error: `Checkpoint simTime must be a finite number in [0, ${MAX_SIM_TIME}].` };
  }
  if (
    typeof obj.stateHash !== 'string' ||
    !SAFE_STATE_HASH_RE.test(obj.stateHash) ||
    hasForbiddenControlChars(obj.stateHash)
  ) {
    return { ok: false, error: 'Checkpoint stateHash is missing or invalid.' };
  }

  if (!Array.isArray(obj.sides) || obj.sides.length !== 2) {
    return { ok: false, error: 'Checkpoint sides must be a 2-element tuple.' };
  }
  const s0 = validateSideConservation(obj.sides[0], 0);
  const s1 = validateSideConservation(obj.sides[1], 1);
  if (!s0 || !s1) {
    return { ok: false, error: 'Checkpoint side summaries violate conservation or bounds.' };
  }
  if (s0.kills > s1.initial || s1.kills > s0.initial) {
    return { ok: false, error: 'Checkpoint kills exceed opposing initial force.' };
  }
  if (
    obj.totalInitial !== s0.initial + s1.initial ||
    obj.totalAlive !== s0.alive + s1.alive ||
    obj.totalCasualties !== s0.casualties + s1.casualties
  ) {
    return { ok: false, error: 'Checkpoint aggregate force totals violate conservation.' };
  }

  if (!Array.isArray(obj.waypoints) || obj.waypoints.length > MAX_CHECKPOINT_WAYPOINTS) {
    return { ok: false, error: `Checkpoint waypoints must be an array of at most ${MAX_CHECKPOINT_WAYPOINTS} points.` };
  }
  const waypoints: Array<{ x: number; z: number }> = [];
  for (const wp of obj.waypoints) {
    if (!wp || typeof wp !== 'object' || Array.isArray(wp)) {
      return { ok: false, error: 'Checkpoint waypoint entry is invalid.' };
    }
    const w = wp as Record<string, unknown>;
    if (
      !isBoundedFiniteNumber(w.x, -MAX_WORLD_COORD, MAX_WORLD_COORD) ||
      !isBoundedFiniteNumber(w.z, -MAX_WORLD_COORD, MAX_WORLD_COORD)
    ) {
      return { ok: false, error: 'Checkpoint waypoint coordinates out of bounds.' };
    }
    waypoints.push({ x: round2(w.x), z: round2(w.z) });
  }

  if (obj.puzzleId !== undefined) {
    if (obj.mode !== 'puzzle') {
      return { ok: false, error: 'Checkpoint puzzleId is only allowed in puzzle mode.' };
    }
    if (typeof obj.puzzleId !== 'string' || !VALID_PUZZLE_IDS.has(obj.puzzleId)) {
      return { ok: false, error: 'Checkpoint puzzleId is not supported.' };
    }
  }
  if (obj.fieldOrders !== undefined && (obj.fieldOrders !== true || obj.symmetricArenaMode !== true || obj.mode !== 'standard')) {
    return { ok: false, error: 'Field orders require a mirrored battle.' };
  }
  if (obj.initialAiDoctrine !== undefined && (typeof obj.initialAiDoctrine !== 'string' || !VALID_AI_DOCTRINES.has(obj.initialAiDoctrine))) {
    return { ok: false, error: 'Checkpoint initial AI is not recognized.' };
  }
  if (obj.initialRefusalGateMode !== undefined && (typeof obj.initialRefusalGateMode !== 'string' || !VALID_REFUSAL_GATES.has(obj.initialRefusalGateMode))) {
    return { ok: false, error: 'Checkpoint initial refusal mode is not recognized.' };
  }
  if (obj.campaignToken !== undefined && (obj.mode !== 'campaign' || typeof obj.campaignToken !== 'string' || obj.campaignToken.length > 8192)) {
    return { ok: false, error: 'Checkpoint campaign history is invalid.' };
  }
  if (obj.initialIntentPlan !== undefined && (typeof obj.initialIntentPlan !== 'string' || !VALID_PLANS.has(obj.initialIntentPlan))) {
    return { ok: false, error: 'Checkpoint initialIntentPlan is not recognized.' };
  }
  let validatedSubsystems: CombinedOpsSubsystemConfig | undefined;
  if (obj.subsystems !== undefined) {
    const parsedSubsystems = validateSubsystemConfig(obj.subsystems);
    if (!parsedSubsystems) {
      return { ok: false, error: 'Checkpoint subsystems configuration is invalid or spoofed.' };
    }
    validatedSubsystems = parsedSubsystems;
  }
  let validatedInitialSubsystems: CombinedOpsSubsystemConfig | undefined;
  if (obj.initialSubsystems !== undefined) {
    const parsedInitSubsystems = validateSubsystemConfig(obj.initialSubsystems);
    if (!parsedInitSubsystems) {
      return { ok: false, error: 'Checkpoint initialSubsystems configuration is invalid or spoofed.' };
    }
    validatedInitialSubsystems = parsedInitSubsystems;
  }

  let validatedSymmetricArenaMode: boolean | undefined;
  let validatedSymmetricArenaId: TrueSymmetricArenaId | undefined;
  if (obj.symmetricArenaMode !== undefined) {
    if (typeof obj.symmetricArenaMode !== 'boolean') {
      return { ok: false, error: 'Checkpoint symmetricArenaMode must be a boolean.' };
    }
    validatedSymmetricArenaMode = obj.symmetricArenaMode;
  }
  if (obj.symmetricArenaId !== undefined) {
    if (typeof obj.symmetricArenaId !== 'string' || !VALID_TRUE_SYMMETRIC_ARENAS.has(obj.symmetricArenaId)) {
      return { ok: false, error: 'Checkpoint symmetricArenaId is invalid or unrecognized.' };
    }
    if (validatedSymmetricArenaMode !== true) {
      return { ok: false, error: 'Checkpoint symmetricArenaId requires symmetricArenaMode=true.' };
    }
    validatedSymmetricArenaId = obj.symmetricArenaId as TrueSymmetricArenaId;
  }
  if (validatedSymmetricArenaMode === true && validatedSymmetricArenaId === undefined) {
    return { ok: false, error: 'Checkpoint symmetricArenaMode=true requires a valid symmetricArenaId.' };
  }
  if (obj.aiDoctrine === 'theater_meta_router_v3_hybrid') {
    const routingKey =
      validatedSymmetricArenaMode === true && validatedSymmetricArenaId !== undefined
        ? validatedSymmetricArenaId
        : theater;
    const expectedRoute = resolveTheaterMetaRouterV3Hybrid(routingKey);
    if (
      obj.resolvedDoctrine !== expectedRoute.resolvedDoctrine ||
      obj.resolvedWeightDigest !== expectedRoute.weightDigest
    ) {
      return {
        ok: false,
        error: `Checkpoint meta-router v3 hybrid spoof detected (expected ${expectedRoute.resolvedDoctrine}/${expectedRoute.weightDigest} for theater ${routingKey}).`,
      };
    }
  }
  if (obj.aiDoctrine === 'theater_meta_router_v4') {
    const routingKey =
      validatedSymmetricArenaMode === true && validatedSymmetricArenaId !== undefined
        ? validatedSymmetricArenaId
        : theater;
    const expectedRoute = resolveTheaterMetaRouterV4(routingKey);
    if (
      obj.resolvedDoctrine !== expectedRoute.resolvedDoctrine ||
      obj.resolvedWeightDigest !== expectedRoute.weightDigest
    ) {
      return {
        ok: false,
        error: `Checkpoint meta-router v4 spoof detected (expected ${expectedRoute.resolvedDoctrine}/${expectedRoute.weightDigest} for theater ${routingKey}).`,
      };
    }
  }

  if (!Array.isArray(obj.commandLog) || obj.commandLog.length > MAX_CHECKPOINT_COMMANDS) {
    return { ok: false, error: `Checkpoint commandLog must be an array of at most ${MAX_CHECKPOINT_COMMANDS} commands.` };
  }
  // The original format rejected a second identical click while paused, even
  // after other commands. New saves authenticate the full ordered list and length.
  if (obj.orderedCommandCount !== undefined && (!isNonNegativeSafeInteger(obj.orderedCommandCount) || obj.orderedCommandCount !== obj.commandLog.length)) {
    return { ok: false, error: 'The saved command count does not match the ordered command log.' };
  }
  const commandLog: CheckpointCommand[] = [];
  let prevTick = 0;
  let seenAtTick = new Set<string>();
  for (const rawCmd of obj.commandLog) {
    const validated = validateCommand(rawCmd, obj.tick);
    if (!validated || (validated.kind === 'field' && !obj.fieldOrders)) {
      return { ok: false, error: 'Checkpoint commandLog contains an invalid command.' };
    }
    if (validated.tick < prevTick) {
      return { ok: false, error: 'Checkpoint commandLog ticks must be monotonically non-decreasing.' };
    }
    if (validated.tick > prevTick) {
      seenAtTick = new Set<string>();
    }
    const cmdKey = JSON.stringify(validated);
    if (obj.orderedCommandCount === undefined && seenAtTick.has(cmdKey)) {
      return { ok: false, error: 'Checkpoint commandLog contains a duplicate command at the same tick.' };
    }
    seenAtTick.add(cmdKey);
    prevTick = validated.tick;
    commandLog.push(validated);
  }

  if (typeof obj.checksum !== 'string' || !/^[0-9a-f]{8}$/.test(obj.checksum)) {
    return { ok: false, error: 'Checkpoint checksum is missing or malformed.' };
  }

  const core: Omit<CheckpointPayload, 'checksum'> = {
    v: 1,
    kind: 'battlelab-command-room-v35-checkpoint',
    mode: obj.mode as CommandRoomMode,
    seed: obj.seed,
    partition: expectedPartition,
    missionId: obj.missionId,
    activeSide: obj.activeSide,
    intentPlan: obj.intentPlan as IntentPlanId,
    aiDoctrine: obj.aiDoctrine as AiDoctrine,
    resolvedDoctrine: obj.resolvedDoctrine as ResolvedDoctrineId,
    resolvedWeightDigest: obj.resolvedWeightDigest,
    refusalGateMode: obj.refusalGateMode as RefusalGateMode,
    ...(validatedSubsystems !== undefined ? { subsystems: validatedSubsystems } : {}),
    ...(validatedInitialSubsystems !== undefined ? { initialSubsystems: validatedInitialSubsystems } : {}),
    ...(validatedSymmetricArenaMode !== undefined ? { symmetricArenaMode: validatedSymmetricArenaMode } : {}),
    ...(validatedSymmetricArenaId !== undefined ? { symmetricArenaId: validatedSymmetricArenaId } : {}),
    speed: obj.speed as PlaybackSpeed,
    spectator: obj.spectator,
    spectatorUsed: obj.spectatorUsed,
    decisionStepTicks: obj.decisionStepTicks,
    decisionsIssued: obj.decisionsIssued,
    tick: obj.tick,
    simTime: round3(obj.simTime),
    stateHash: obj.stateHash,
    sides: [s0, s1],
    totalInitial: obj.totalInitial,
    totalAlive: obj.totalAlive,
    totalCasualties: obj.totalCasualties,
    waypoints,
    ...(obj.puzzleId !== undefined ? { puzzleId: obj.puzzleId as PuzzleId } : {}),
    ...(obj.fieldOrders ? { fieldOrders: true } : {}),
    ...(obj.initialAiDoctrine !== undefined ? { initialAiDoctrine: obj.initialAiDoctrine as AiDoctrine } : {}),
    ...(obj.initialRefusalGateMode !== undefined ? { initialRefusalGateMode: obj.initialRefusalGateMode as RefusalGateMode } : {}),
    ...(obj.orderedCommandCount !== undefined ? { orderedCommandCount: obj.orderedCommandCount as number } : {}),
    ...(obj.campaignToken !== undefined ? { campaignToken: obj.campaignToken as string } : {}),
    ...(obj.initialIntentPlan !== undefined ? { initialIntentPlan: obj.initialIntentPlan as IntentPlanId } : {}),
    commandLog,
  };

  const expectedChecksum = fnv1aHex(canonicalCheckpointCore(core));
  if (obj.checksum !== expectedChecksum) {
    return { ok: false, error: 'Checkpoint checksum mismatch (payload tampered or corrupted).' };
  }

  return {
    ok: true,
    payload: {
      ...core,
      checksum: obj.checksum,
    },
  };
}
