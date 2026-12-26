export const D76_SEED_MIN = 144_000_000;
export const D76_SEED_DEV_MAX = 144_849_999;
export const D76_SEED_SEALED_MIN = 144_850_000;
export const D76_SEED_MAX = 144_999_999;

export const D76_DEV_SEEDS = [
  144_000_001,
  144_100_007,
  144_420_019,
  144_849_999,
] as const;

export const D76_SEALED_SEEDS = [
  144_850_000,
  144_888_013,
  144_950_029,
  144_999_999,
] as const;

/** Astra's reserved seed partition — strictly rejected as out-of-range in D76. */
export const ASTRA_SEED_MIN = 67_000_000;
export const ASTRA_SEED_MAX = 69_999_999;

export type SeedPartition = 'dev' | 'sealed';
export type CommandRoomMode = 'standard' | 'rescue' | 'campaign' | 'puzzle';
export type IntentPlanId = 'rescue-escort' | 'hold-crossing' | 'ordered-withdrawal';
export type PlaybackSpeed = 0.25 | 1 | 2;
export type SectorControl = 'friendly' | 'enemy' | 'contested';
export type SupplyRouteStatus = 'intact' | 'congested' | 'severed';
export type PuzzleId = 'd70-v4-trimmed-depot-west' | 'd70-v5-report-conditioned-flank';
export type BridgeState = 'intact' | 'threatened' | 'damaged' | 'destroyed';

export const COMMAND_ROOM_MODES: readonly CommandRoomMode[] = [
  'standard',
  'rescue',
  'campaign',
  'puzzle',
] as const;

export const INTENT_PLANS: readonly IntentPlanId[] = [
  'rescue-escort',
  'hold-crossing',
  'ordered-withdrawal',
] as const;

export const PLAYBACK_SPEEDS: readonly PlaybackSpeed[] = [0.25, 1, 2] as const;

export const ALLOWED_MISSIONS = ['court', 'ridge', 'crossroads', 'junction', 'gate'] as const;
export type CommandRoomMissionId = (typeof ALLOWED_MISSIONS)[number];

export const VALID_PUZZLES: readonly PuzzleId[] = [
  'd70-v4-trimmed-depot-west',
  'd70-v5-report-conditioned-flank',
] as const;

export const VALID_SECTOR_CONTROLS: readonly SectorControl[] = [
  'friendly',
  'enemy',
  'contested',
] as const;

export const MAX_TOKEN_BYTES = 8192;
export const MAX_WAYPOINTS = 12;
export const MAX_COMPLETED_ENGAGEMENTS = 64;

export const FORBIDDEN_KEYS = new Set<string>(['__proto__', 'constructor', 'prototype']);

export function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function assertD76SeedInRange(seed: number): number {
  if (!Number.isInteger(seed) || seed < D76_SEED_MIN || seed > D76_SEED_MAX) {
    throw new RangeError(
      `Seed ${String(seed)} is outside allowed D76 range [${D76_SEED_MIN}, ${D76_SEED_MAX}].`,
    );
  }
  return seed;
}

export function classifyD76SeedPartition(seed: number): SeedPartition {
  assertD76SeedInRange(seed);
  if (seed <= D76_SEED_DEV_MAX) return 'dev';
  return 'sealed';
}
