import {
  ASTRA_SEED_MAX,
  ASTRA_SEED_MIN,
  D76_DEV_SEEDS,
  D76_SEALED_SEEDS,
  D76_SEED_MAX,
  D76_SEED_MIN,
  MAX_TOKEN_BYTES,
  fnv1aHex,
  mulberry32,
  type CommandRoomMode,
  type IntentPlanId,
  type PlaybackSpeed,
  type SectorControl,
} from './constants.js';
import {
  exportCampaignToken,
  exportChallengeCode,
  importCampaignToken,
  importChallengeCode,
} from './codecs.js';

export type FuzzCategory =
  | 'malformed_json'
  | 'truncated'
  | 'bit_flipped'
  | 'out_of_range_seed'
  | 'partition_mismatch'
  | 'oversized'
  | 'prototype_pollution'
  | 'schema_violation'
  | 'bad_checksum';

export interface FuzzCaseResult {
  id: string;
  codec: 'challenge' | 'campaign';
  category: FuzzCategory;
  rejectedCleanly: boolean;
  threwException: boolean;
  reasonCode: string;
}

export interface FuzzAuditReport {
  seed: number;
  totalCases: number;
  challengeCases: number;
  campaignCases: number;
  cleanRejections: number;
  uncaughtExceptions: number;
  falseAccepts: number;
  prototypePolluted: boolean;
  rejectionRatePct: number;
  byCategory: Record<FuzzCategory, { total: number; rejected: number; exceptions: number; falseAccepts: number }>;
  validRoundTrips: { total: number; passed: number };
  knownD71AuditFindings: string[];
}

function flipChar(str: string, rng: () => number): string {
  if (str.length === 0) return 'x';
  const idx = Math.floor(rng() * str.length);
  const code = str.charCodeAt(idx);
  const flipped = code ^ (1 << Math.floor(rng() * 6));
  const safeChar = flipped >= 32 && flipped <= 126 ? String.fromCharCode(flipped) : '#';
  const out = str.slice(0, idx) + safeChar + str.slice(idx + 1);
  return out === str ? str.slice(0, idx) + (str[idx] === 'a' ? 'b' : 'a') + str.slice(idx + 1) : out;
}

function buildValidChallenge(seed: number, mode: CommandRoomMode = 'standard'): string {
  const plans: IntentPlanId[] = ['rescue-escort', 'hold-crossing', 'ordered-withdrawal'];
  const speeds: PlaybackSpeed[] = [0.25, 1, 2];
  return exportChallengeCode({
    mode,
    seed,
    missionId: mode === 'rescue' ? 'junction' : mode === 'campaign' ? 'ridge' : mode === 'puzzle' ? 'crossroads' : 'court',
    intentPlan: plans[seed % plans.length],
    activeSide: (seed % 2) as 0 | 1,
    speed: speeds[seed % speeds.length],
    waypoints: [{ x: 10.5, z: -12.3 }],
    modeContext:
      mode === 'puzzle'
        ? { puzzleId: 'd70-v4-trimmed-depot-west' }
        : mode === 'campaign'
          ? { campaignDay: 4, engagementId: 'eng-4-meadow-ford' }
          : mode === 'rescue'
            ? { rescueAlternate: 'east_ford' }
            : undefined,
  });
}

function buildValidCampaign(seed: number): string {
  const sectorControl: Record<string, SectorControl> = {
    'sec-home-keep': 'friendly',
    'sec-south-road': 'friendly',
    'sec-old-mill': 'friendly',
    'sec-stone-bridge': 'friendly',
    'sec-crossroads': 'contested',
    'sec-north-citadel': 'enemy',
  };
  return exportCampaignToken({
    seed,
    day: 4,
    currentEngagementId: 'eng-4-meadow-ford',
    completedEngagementIds: ['eng-1-bridgehead', 'eng-2-crossroads', 'eng-3-rally-mill'],
    suppliesRemaining: 192,
    totalFriendlyLosses: 45,
    totalEnemyLosses: 88,
    consecutiveDefeats: 0,
    sectorControl,
  });
}

export function runCommandRoomFuzzAudit(masterSeed = 144_760_001): FuzzAuditReport {
  const rng = mulberry32(masterSeed);

  const byCategory: FuzzAuditReport['byCategory'] = {
    malformed_json: { total: 0, rejected: 0, exceptions: 0, falseAccepts: 0 },
    truncated: { total: 0, rejected: 0, exceptions: 0, falseAccepts: 0 },
    bit_flipped: { total: 0, rejected: 0, exceptions: 0, falseAccepts: 0 },
    out_of_range_seed: { total: 0, rejected: 0, exceptions: 0, falseAccepts: 0 },
    partition_mismatch: { total: 0, rejected: 0, exceptions: 0, falseAccepts: 0 },
    oversized: { total: 0, rejected: 0, exceptions: 0, falseAccepts: 0 },
    prototype_pollution: { total: 0, rejected: 0, exceptions: 0, falseAccepts: 0 },
    schema_violation: { total: 0, rejected: 0, exceptions: 0, falseAccepts: 0 },
    bad_checksum: { total: 0, rejected: 0, exceptions: 0, falseAccepts: 0 },
  };

  const results: FuzzCaseResult[] = [];
  const baseValidChallenge = buildValidChallenge(D76_DEV_SEEDS[1], 'standard');
  const baseValidCampaign = buildValidCampaign(D76_DEV_SEEDS[1]);

  const outOfRangeSeeds: number[] = [
    ASTRA_SEED_MIN,
    ASTRA_SEED_MIN + 123_456,
    68_500_000,
    ASTRA_SEED_MAX,
    139_100_001, // D71 range (must be rejected by D76)
    138_850_021, // D70 range
    D76_SEED_MIN - 1,
    D76_SEED_MAX + 1,
    -1,
    0,
    144_100_001.5,
  ];

  const testCase = (codec: 'challenge' | 'campaign', category: FuzzCategory, raw: string, idx: number) => {
    let threw = false;
    let rejected = false;
    let reasonCode = 'unknown';
    try {
      const res = codec === 'challenge' ? importChallengeCode(raw) : importCampaignToken(raw);
      if (!res.ok) {
        rejected = true;
        reasonCode = res.reasonCode;
      } else {
        rejected = false;
        reasonCode = 'FALSE_ACCEPT';
      }
    } catch {
      threw = true;
      rejected = false;
      reasonCode = 'EXCEPTION';
    }
    byCategory[category].total++;
    if (rejected && !threw) byCategory[category].rejected++;
    if (threw) byCategory[category].exceptions++;
    if (!rejected && !threw) byCategory[category].falseAccepts++;
    results.push({ id: `${codec}-${category}-${idx}`, codec, category, rejectedCleanly: rejected && !threw, threwException: threw, reasonCode });
  };

  // Generate 320 challenge fuzz cases + 320 campaign fuzz cases = 640 total cases
  for (const codec of ['challenge', 'campaign'] as const) {
    const base = codec === 'challenge' ? baseValidChallenge : baseValidCampaign;
    const baseObj = JSON.parse(base) as Record<string, unknown>;

    // 1. malformed_json (40 each)
    const malformedSamples = ['', '   ', 'null', '[]', '123', '"hello"', '{', '{"v":2,', '{bad:json}', 'undefined'];
    for (let i = 0; i < 40; i++) {
      const raw =
        i < malformedSamples.length
          ? malformedSamples[i]
          : base.slice(0, Math.floor(rng() * (base.length - 10))) + '{{{';
      testCase(codec, 'malformed_json', raw, i);
    }

    // 2. truncated (40 each)
    for (let i = 0; i < 40; i++) {
      const cut = 1 + Math.floor((i / 40) * (base.length - 2));
      testCase(codec, 'truncated', base.slice(0, cut), i);
    }

    // 3. bit_flipped (60 each)
    for (let i = 0; i < 60; i++) {
      testCase(codec, 'bit_flipped', flipChar(base, rng), i);
    }

    // 4. out_of_range_seed (35 each — includes Astra 67M–69.99M)
    for (let i = 0; i < 35; i++) {
      const badSeed = outOfRangeSeeds[i % outOfRangeSeeds.length];
      const mutated = { ...baseObj, seed: badSeed };
      testCase(codec, 'out_of_range_seed', JSON.stringify(mutated), i);
    }

    // 5. partition_mismatch (20 each)
    for (let i = 0; i < 20; i++) {
      const isDev = i % 2 === 0;
      const seed = isDev ? D76_DEV_SEEDS[i % D76_DEV_SEEDS.length] : D76_SEALED_SEEDS[i % D76_SEALED_SEEDS.length];
      const wrongPartition = isDev ? 'sealed' : 'dev';
      testCase(codec, 'partition_mismatch', JSON.stringify({ ...baseObj, seed, partition: wrongPartition }), i);
    }

    // 6. oversized (20 each)
    for (let i = 0; i < 20; i++) {
      const padLen = MAX_TOKEN_BYTES + 1 + i * 64;
      testCase(codec, 'oversized', `{"pad":"${'A'.repeat(padLen)}"}`, i);
    }

    // 7. prototype_pollution (35 each)
    for (let i = 0; i < 35; i++) {
      let raw: string;
      const variant = i % 5;
      if (variant === 0) {
        raw = `{"__proto__":{"polluted":true},${base.slice(1)}`;
      } else if (variant === 1) {
        raw = `{"constructor":{"prototype":{"polluted":true}},${base.slice(1)}`;
      } else if (variant === 2) {
        raw = `{"prototype":{"polluted":true},${base.slice(1)}`;
      } else if (variant === 3 && codec === 'campaign') {
        const sc = '{"__proto__":"friendly","sec-home-keep":"friendly"}';
        raw = base.replace(/"sectorControl":\{[^}]*\}/, `"sectorControl":${sc}`);
      } else if (variant === 3 && codec === 'challenge') {
        raw = base.replace(/"modeContext":\{/, '"modeContext":{"__proto__":{"polluted":true},');
        if (raw === base) raw = `{"__proto__":{"x":1},${base.slice(1)}`;
      } else {
        raw = base.replace('"checksum"', '"constructor":"evil","checksum"');
      }
      testCase(codec, 'prototype_pollution', raw, i);
    }

    // 8. schema_violation (45 each)
    for (let i = 0; i < 45; i++) {
      let mutated: Record<string, unknown> = { ...baseObj };
      const v = i % 9;
      if (codec === 'challenge') {
        if (v === 0) mutated.v = 99;
        else if (v === 1) mutated.kind = 'wrong-kind';
        else if (v === 2) mutated.mode = 'invalid-mode';
        else if (v === 3) mutated.missionId = 'secret-map';
        else if (v === 4) mutated.intentPlan = 'nuke-all';
        else if (v === 5) mutated.activeSide = 2;
        else if (v === 6) mutated.speed = 99;
        else if (v === 7) mutated.waypoints = Array.from({ length: 15 }, () => ({ x: 1, z: 2 }));
        else mutated.extraField = 'injected';
      } else {
        if (v === 0) mutated.v = 2;
        else if (v === 1) mutated.theaterId = 'wrong-theater';
        else if (v === 2) mutated.day = 9;
        else if (v === 3) mutated.currentEngagementId = 'eng-nonexistent';
        else if (v === 4) mutated.completedEngagementIds = ['eng-bogus'];
        else if (v === 5) mutated.suppliesRemaining = -50;
        else if (v === 6) mutated.totalFriendlyLosses = 'NaN';
        else if (v === 7) mutated.sectorControl = { 'sec-home-keep': 'neutral' };
        else mutated.extraField = 'injected';
      }
      testCase(codec, 'schema_violation', JSON.stringify(mutated), i);
    }

    // 9. bad_checksum (25 each)
    for (let i = 0; i < 25; i++) {
      const badChecksum = i % 3 === 0 ? 'ZZZZZZZZ' : i % 3 === 1 ? '1234' : fnv1aHex(`bad-${i}-${codec}`);
      const mutated = { ...baseObj, checksum: badChecksum };
      testCase(codec, 'bad_checksum', JSON.stringify(mutated), i);
    }
  }

  // Verify zero prototype pollution occurred anywhere in JS runtime
  const probe = {} as Record<string, unknown>;
  const prototypePolluted = probe['polluted'] !== undefined;

  // Verify valid round trips across all 4 modes on dev & sealed D76 seeds
  let validTotal = 0;
  let validPassed = 0;
  const allModes: CommandRoomMode[] = ['standard', 'rescue', 'campaign', 'puzzle'];
  for (const seed of [D76_DEV_SEEDS[1], D76_SEALED_SEEDS[1]]) {
    for (const mode of allModes) {
      validTotal++;
      const encoded = buildValidChallenge(seed, mode);
      const decoded = importChallengeCode(encoded);
      if (decoded.ok && decoded.payload.seed === seed && decoded.payload.mode === mode) {
        validPassed++;
      }
    }
    validTotal++;
    const campEnc = buildValidCampaign(seed);
    const campDec = importCampaignToken(campEnc);
    if (campDec.ok && campDec.payload.seed === seed) validPassed++;
  }

  const totalCases = results.length;
  const challengeCases = results.filter((r) => r.codec === 'challenge').length;
  const campaignCases = results.filter((r) => r.codec === 'campaign').length;
  const cleanRejections = results.filter((r) => r.rejectedCleanly).length;
  const uncaughtExceptions = results.filter((r) => r.threwException).length;
  const falseAccepts = results.filter((r) => !r.rejectedCleanly && !r.threwException).length;

  return {
    seed: masterSeed,
    totalCases,
    challengeCases,
    campaignCases,
    cleanRejections,
    uncaughtExceptions,
    falseAccepts,
    prototypePolluted,
    rejectionRatePct: Math.round((cleanRejections / totalCases) * 10000) / 100,
    byCategory,
    validRoundTrips: { total: validTotal, passed: validPassed },
    knownD71AuditFindings: [
      'D71 challenge.ts importCampaignToken lines 385-388 coerce suppliesRemaining/losses/consecutiveDefeats via Number(...) without rejecting negative, float, or NaN values.',
      'D71 challenge.ts does not reject __proto__/constructor/prototype own keys before copying sectorControl.',
      'D71 challenge.ts does not validate currentEngagementId or completedEngagementIds against the 12 Ashford engagements.',
      'D71 engine.ts buildFogSnapshot lines 364-395 freeze ghost x/z coordinates but still leak live facing/alive/routing/engaged/morale/sightRadius for ghost enemy contacts.',
    ],
  };
}
