import { describe, expect, it } from 'vitest';
import {
  ASHFORD_ENGAGEMENT_IDS,
  ASHFORD_ENGAGEMENTS,
  CommandRoomSession,
  exportCampaignToken,
  exportChallengeCode,
  fnv1aHex,
  importCampaignToken,
  importChallengeCode,
  SEED_D78_DEFAULT,
  SEED_D78_DEV_MAX,
  SEED_D78_MAX,
  SEED_D78_MIN,
  SEED_D78_SEALED_MIN,
  type CampaignTokenPayload,
  type SectorControl,
} from '../apps/web/src/commandRoom/index.js';

const DEV_SEED = SEED_D78_DEFAULT; // 146,100,001
const SEALED_SEED = SEED_D78_SEALED_MIN + 21; // 146,850,021

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildValidCampaignObj(seed: number, partition: 'dev' | 'sealed'): Record<string, unknown> {
  return {
    v: 1,
    kind: 'battlelab-ashford-campaign-token',
    theaterId: 'ashford_valley_theater',
    seed,
    partition,
    day: 4,
    currentEngagementId: 'eng-4-meadow-ford',
    completedEngagementIds: ['eng-1-bridgehead', 'eng-2-crossroads', 'eng-3-rally-mill'],
    suppliesRemaining: 820,
    totalFriendlyLosses: 45,
    totalEnemyLosses: 112,
    consecutiveDefeats: 0,
    sectorControl: {
      'sec-home-keep': 'friendly',
      'sec-stone-bridge': 'friendly',
      'sec-crossroads': 'contested',
      'sec-north-citadel': 'enemy',
    },
  };
}

function signCampaignObj(core: Record<string, unknown>): string {
  const sortedControl: Record<string, SectorControl> = {};
  const rawControl = (core.sectorControl ?? {}) as Record<string, SectorControl>;
  for (const key of Object.keys(rawControl).sort()) {
    sortedControl[key] = rawControl[key];
  }
  const canonical = JSON.stringify({
    v: core.v,
    kind: core.kind,
    theaterId: core.theaterId,
    seed: core.seed,
    partition: core.partition,
    day: core.day,
    currentEngagementId: core.currentEngagementId,
    completedEngagementIds: core.completedEngagementIds,
    suppliesRemaining: core.suppliesRemaining,
    totalFriendlyLosses: core.totalFriendlyLosses,
    totalEnemyLosses: core.totalEnemyLosses,
    consecutiveDefeats: core.consecutiveDefeats,
    sectorControl: sortedControl,
  });
  return JSON.stringify({ ...core, checksum: fnv1aHex(canonical) });
}

describe('BattleLab D78 Command Room v2.1 Security & Fog-Hardening Patch', () => {
  it('enforces D78 seed partitions (146M-146.99M; final 15% sealed) and rejects Astra/out-of-range seeds', () => {
    const dev = new CommandRoomSession({ seed: DEV_SEED });
    expect(dev.getState().partition).toBe('dev');

    const devMax = new CommandRoomSession({ seed: SEED_D78_DEV_MAX });
    expect(devMax.getState().partition).toBe('dev');

    const sealedMin = new CommandRoomSession({ seed: SEED_D78_SEALED_MIN });
    expect(sealedMin.getState().partition).toBe('sealed');

    const sealed = new CommandRoomSession({ seed: SEALED_SEED });
    expect(sealed.getState().partition).toBe('sealed');

    const outOfRange = [
      67_000_000, // Astra
      67_500_000, // Astra
      69_999_999, // Astra
      136_100_001, // D68
      138_850_021, // D70
      144_000_001, // D76
      SEED_D78_MIN - 1,
      SEED_D78_MAX + 1,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      146_100_001.5,
    ];
    for (const bad of outOfRange) {
      expect(() => new CommandRoomSession({ seed: bad })).toThrow(RangeError);
    }
  });

  it('FIX 1: rejects NaN, Infinity, floats, negative, and non-number campaign numeric stats even with valid checksum', () => {
    const fields = [
      'suppliesRemaining',
      'totalFriendlyLosses',
      'totalEnemyLosses',
      'consecutiveDefeats',
    ] as const;
    const badValues: unknown[] = [-1, -100, 1.5, 0.001, '100', null, undefined, true, false, {}, []];

    for (const field of fields) {
      for (const bad of badValues) {
        const core = buildValidCampaignObj(DEV_SEED, 'dev');
        core[field] = bad;
        const token = signCampaignObj(core);
        const res = importCampaignToken(token);
        expect(res.ok, `Expected rejection for ${field}=${JSON.stringify(bad)}`).toBe(false);
      }

      // Raw JSON with non-finite / NaN literal or exponent overflow
      const rawOverflow = signCampaignObj({ ...buildValidCampaignObj(DEV_SEED, 'dev'), [field]: 1e309 });
      expect(importCampaignToken(rawOverflow).ok).toBe(false);
    }

    // Explicitly test literal NaN / Infinity text injection
    const baseToken = signCampaignObj(buildValidCampaignObj(DEV_SEED, 'dev'));
    expect(importCampaignToken(baseToken.replace('"suppliesRemaining":820', '"suppliesRemaining":NaN')).ok).toBe(false);
    expect(importCampaignToken(baseToken.replace('"suppliesRemaining":820', '"suppliesRemaining":Infinity')).ok).toBe(false);
    expect(importCampaignToken(baseToken.replace('"totalFriendlyLosses":45', '"totalFriendlyLosses":-5')).ok).toBe(false);
    expect(importCampaignToken(baseToken.replace('"consecutiveDefeats":0', '"consecutiveDefeats":1.25')).ok).toBe(false);
  });

  it('FIX 2: rejects __proto__, constructor, and prototype own keys in parsed JSON and sectorControl without polluting Object.prototype', () => {
    const forbidden = ['__proto__', 'constructor', 'prototype'] as const;

    for (const key of forbidden) {
      // Campaign token top-level
      const topCampaign = `{"${key}":{"d78Polluted":true},` + signCampaignObj(buildValidCampaignObj(DEV_SEED, 'dev')).slice(1);
      expect(importCampaignToken(topCampaign).ok).toBe(false);

      // Campaign token sectorControl
      const validCampaign = signCampaignObj(buildValidCampaignObj(SEALED_SEED, 'sealed'));
      const poisonedSector = validCampaign.replace(
        '"sectorControl":{',
        `"sectorControl":{"${key}":"friendly",`,
      );
      expect(importCampaignToken(poisonedSector).ok).toBe(false);

      // Challenge code top-level
      const validChallenge = exportChallengeCode({
        mode: 'standard',
        seed: DEV_SEED,
        missionId: 'court',
        intentPlan: 'hold-crossing',
        activeSide: 0,
        speed: 1,
        waypoints: [],
      });
      const topChallenge = `{"${key}":{"d78Polluted":true},` + validChallenge.slice(1);
      expect(importChallengeCode(topChallenge).ok).toBe(false);

      // Challenge code nested inside modeContext
      const nestedChallenge = exportChallengeCode({
        mode: 'puzzle',
        seed: SEALED_SEED,
        missionId: 'crossroads',
        intentPlan: 'hold-crossing',
        activeSide: 0,
        speed: 1,
        waypoints: [],
        modeContext: { puzzleId: 'd70-v5-report-conditioned-flank' },
      }).replace('"modeContext":{', `"modeContext":{"${key}":"bad",`);
      expect(importChallengeCode(nestedChallenge).ok).toBe(false);
    }

    expect(({} as Record<string, unknown>).d78Polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(Object.prototype, 'd78Polluted')).toBe(false);
  });

  it('FIX 3: strictly validates currentEngagementId and completedEngagementIds against the 12 Ashford engagements', () => {
    expect(ASHFORD_ENGAGEMENT_IDS.length).toBe(12);
    expect(ASHFORD_ENGAGEMENTS.length).toBe(12);
    for (const spec of ASHFORD_ENGAGEMENTS) {
      expect(ASHFORD_ENGAGEMENT_IDS).toContain(spec.id);
    }

    // All 12 valid IDs pass round-trip
    for (const engId of ASHFORD_ENGAGEMENT_IDS) {
      const token = exportCampaignToken({
        seed: DEV_SEED,
        day: 4,
        currentEngagementId: engId,
        completedEngagementIds: [engId],
        suppliesRemaining: 500,
        totalFriendlyLosses: 10,
        totalEnemyLosses: 20,
        consecutiveDefeats: 0,
        sectorControl: { 'sec-home-keep': 'friendly' },
      });
      const res = importCampaignToken(token);
      expect(res.ok, `Expected valid engagement ${engId} to pass`).toBe(true);
    }

    // Invalid engagement IDs rejected even with valid checksum
    const invalidIds = [
      '',
      'eng-0-bogus',
      'eng-9-fake',
      'eng-1-bridgehead ',
      '__proto__',
      'constructor',
      'drop-table',
      'ENG-1-BRIDGEHEAD',
    ];
    for (const badId of invalidIds) {
      const badCur = signCampaignObj({ ...buildValidCampaignObj(DEV_SEED, 'dev'), currentEngagementId: badId });
      expect(importCampaignToken(badCur).ok, `Expected invalid currentEngagementId=${badId} rejected`).toBe(false);

      const badDone = signCampaignObj({
        ...buildValidCampaignObj(SEALED_SEED, 'sealed'),
        completedEngagementIds: ['eng-1-bridgehead', badId],
      });
      expect(importCampaignToken(badDone).ok, `Expected invalid completedEngagementId=${badId} rejected`).toBe(false);
    }
  });

  it('FIX 4: freezes ALL 8 ghost attributes (x, z, facing, alive, routing, engaged, morale, sightRadius) after enemy leaves sight on dev and sealed seeds', () => {
    for (const seed of [DEV_SEED, SEALED_SEED]) {
      const session = new CommandRoomSession({ mode: 'standard', seed, activeSide: 0 });
      expect(session.getState().snapshot.fogActive).toBe(true);

      // Access internal sim solely to test exact post-disappearance ground-truth mutation
      const sim = (session as unknown as {
        sim: {
          formations: Array<{
            index: number;
            armyId: number;
            centroidX: number;
            centroidZ: number;
            facing: number;
            aliveCount: number;
            routingCount: number;
            engagedCount: number;
          }>;
        };
      }).sim;

      const friendly = sim.formations.find((f) => f.armyId === 0)!;
      const enemy = sim.formations.find((f) => f.armyId === 1)!;

      // Bring enemy inside friendly sight radius so it is spotted and cached
      enemy.centroidX = friendly.centroidX + 5;
      enemy.centroidZ = friendly.centroidZ + 5;
      enemy.facing = 0.75;
      enemy.aliveCount = 40;
      enemy.routingCount = 4;
      enemy.engagedCount = 6;

      const spottedSnap = session.getState().snapshot;
      const spottedEnemy = spottedSnap.units.find((u) => u.index === enemy.index);
      expect(spottedEnemy).toBeDefined();
      expect(spottedEnemy!.visible).toBe(true);
      expect(spottedEnemy!.isGhost).toBe(false);

      const frozenBaseline = {
        x: spottedEnemy!.x,
        z: spottedEnemy!.z,
        facing: spottedEnemy!.facing,
        alive: spottedEnemy!.alive,
        routing: spottedEnemy!.routing,
        engaged: spottedEnemy!.engaged,
        morale: spottedEnemy!.morale,
        sightRadius: spottedEnemy!.sightRadius,
      };

      // Move enemy far outside sight radius and mutate EVERY live stat
      enemy.centroidX = friendly.centroidX + 350;
      enemy.centroidZ = friendly.centroidZ + 350;
      enemy.facing = -2.41;
      enemy.aliveCount = 12;
      enemy.routingCount = 11;
      enemy.engagedCount = 0;

      // Fog view: ghost contact MUST freeze all 8 attributes
      const ghostSnap = session.getState().snapshot;
      expect(ghostSnap.fogActive).toBe(true);
      const ghostEnemy = ghostSnap.units.find((u) => u.index === enemy.index);
      expect(ghostEnemy).toBeDefined();
      expect(ghostEnemy!.visible).toBe(false);
      expect(ghostEnemy!.isGhost).toBe(true);

      expect(ghostEnemy!.x).toBe(frozenBaseline.x);
      expect(ghostEnemy!.z).toBe(frozenBaseline.z);
      expect(ghostEnemy!.facing).toBe(frozenBaseline.facing);
      expect(ghostEnemy!.alive).toBe(frozenBaseline.alive);
      expect(ghostEnemy!.routing).toBe(frozenBaseline.routing);
      expect(ghostEnemy!.engaged).toBe(frozenBaseline.engaged);
      expect(ghostEnemy!.morale).toBe(frozenBaseline.morale);
      expect(ghostEnemy!.sightRadius).toBe(frozenBaseline.sightRadius);

      // Spectator mode explicitly reveals live ground truth
      session.setSpectator(true);
      const specSnap = session.getState().snapshot;
      expect(specSnap.fogActive).toBe(false);
      const specEnemy = specSnap.units.find((u) => u.index === enemy.index);
      expect(specEnemy).toBeDefined();
      expect(specEnemy!.visible).toBe(true);
      expect(specEnemy!.isGhost).toBe(false);
      expect(specEnemy!.x).toBe(enemy.centroidX);
      expect(specEnemy!.alive).toBe(12);
      expect(specEnemy!.routing).toBe(11);
      expect(specEnemy!.engaged).toBe(0);
      expect(specEnemy!.facing).toBe(-2.41);

      // Turning Spectator back OFF restores frozen ghost contact and preserves AAR flag
      session.setSpectator(false);
      const restoredGhost = session.getState().snapshot.units.find((u) => u.index === enemy.index)!;
      expect(restoredGhost.isGhost).toBe(true);
      expect(restoredGhost.alive).toBe(frozenBaseline.alive);
      expect(restoredGhost.routing).toBe(frozenBaseline.routing);
      expect(restoredGhost.morale).toBe(frozenBaseline.morale);
      expect(restoredGhost.sightRadius).toBe(frozenBaseline.sightRadius);
      expect(session.getState().aar.spectatorUsed).toBe(true);
    }
  });

  it('passes 640 deterministic fuzz cases (malformed, truncated, bit-flipped, Astra seeds, prototype pollution, bad stats, invalid engagements)', () => {
    const rng = mulberry32(146_780_001);
    const validChallenge = exportChallengeCode({
      mode: 'puzzle',
      seed: DEV_SEED,
      missionId: 'crossroads',
      intentPlan: 'hold-crossing',
      activeSide: 0,
      speed: 1,
      waypoints: [{ id: 'wp-1', x: 12, z: -8 }],
      modeContext: { puzzleId: 'd70-v5-report-conditioned-flank', campaignDay: 4 },
    });
    const validCampaign = signCampaignObj(buildValidCampaignObj(SEALED_SEED, 'sealed'));

    let totalCases = 0;
    let cleanRejections = 0;
    let uncaughtExceptions = 0;
    let falseAccepts = 0;

    const runCase = (fn: () => { ok: boolean }) => {
      totalCases += 1;
      try {
        const res = fn();
        if (res.ok) falseAccepts += 1;
        else cleanRejections += 1;
      } catch {
        uncaughtExceptions += 1;
      }
    };

    // 1. malformed_json (80)
    for (let i = 0; i < 80; i++) {
      const bad = `{broken_${i}: "unterminated`;
      runCase(() => (i % 2 === 0 ? importChallengeCode(bad) : importCampaignToken(bad)));
    }

    // 2. truncated (80)
    for (let i = 0; i < 80; i++) {
      const src = i % 2 === 0 ? validChallenge : validCampaign;
      const cut = Math.max(0, Math.floor(rng() * (src.length - 1)));
      const trunc = src.slice(0, cut);
      runCase(() => (i % 2 === 0 ? importChallengeCode(trunc) : importCampaignToken(trunc)));
    }

    // 3. bit_flipped (120)
    for (let i = 0; i < 120; i++) {
      const isChal = i % 2 === 0;
      const src = isChal ? validChallenge : validCampaign;
      const pos = Math.floor(rng() * src.length);
      const flipped = src.slice(0, pos) + (src[pos] === 'a' ? 'b' : 'a') + src.slice(pos + 1);
      runCase(() => (isChal ? importChallengeCode(flipped) : importCampaignToken(flipped)));
    }

    // 4. out_of_range_seed incl. Astra 67M-69.99M (70)
    for (let i = 0; i < 70; i++) {
      const isAstra = i < 35;
      const badSeed = isAstra
        ? 67_000_000 + Math.floor(rng() * 2_999_999)
        : 147_000_000 + Math.floor(rng() * 5_000_000);
      const obj = { ...buildValidCampaignObj(DEV_SEED, 'dev'), seed: badSeed };
      runCase(() =>
        i % 2 === 0
          ? importCampaignToken(signCampaignObj(obj))
          : importChallengeCode(validChallenge.replace(String(DEV_SEED), String(badSeed))),
      );
    }

    // 5. partition_mismatch (40)
    for (let i = 0; i < 40; i++) {
      const obj = buildValidCampaignObj(i % 2 === 0 ? DEV_SEED : SEALED_SEED, i % 2 === 0 ? 'sealed' : 'dev');
      runCase(() => importCampaignToken(signCampaignObj(obj)));
    }

    // 6. oversized > 8192 bytes (40)
    for (let i = 0; i < 40; i++) {
      const pad = ' '.repeat(8200 + i);
      runCase(() =>
        i % 2 === 0
          ? importChallengeCode(validChallenge + pad)
          : importCampaignToken(validCampaign + pad),
      );
    }

    // 7. prototype_pollution (70)
    const pollKeys = ['__proto__', 'constructor', 'prototype'] as const;
    for (let i = 0; i < 70; i++) {
      const k = pollKeys[i % 3];
      const bad =
        i % 2 === 0
          ? `{"${k}":{"evil":1},` + validChallenge.slice(1)
          : validCampaign.replace('"sectorControl":{', `"sectorControl":{"${k}":"friendly",`);
      runCase(() => (i % 2 === 0 ? importChallengeCode(bad) : importCampaignToken(bad)));
    }

    // 8. invalid_stats_nan_neg_float (70)
    const statKeys = ['suppliesRemaining', 'totalFriendlyLosses', 'totalEnemyLosses', 'consecutiveDefeats'] as const;
    for (let i = 0; i < 70; i++) {
      const k = statKeys[i % statKeys.length];
      const badVal = i % 3 === 0 ? -(i + 1) : i % 3 === 1 ? i + 0.37 : 'bad_num';
      const core = { ...buildValidCampaignObj(DEV_SEED, 'dev'), [k]: badVal };
      runCase(() => importCampaignToken(signCampaignObj(core)));
    }

    // 9. invalid_engagement_id (70)
    for (let i = 0; i < 70; i++) {
      const badEng = `eng-invalid-${i}`;
      const core =
        i % 2 === 0
          ? { ...buildValidCampaignObj(DEV_SEED, 'dev'), currentEngagementId: badEng }
          : { ...buildValidCampaignObj(SEALED_SEED, 'sealed'), completedEngagementIds: ['eng-1-bridgehead', badEng] };
      runCase(() => importCampaignToken(signCampaignObj(core)));
    }

    expect(totalCases).toBe(640);
    expect(uncaughtExceptions).toBe(0);
    expect(falseAccepts).toBe(0);
    expect(cleanRejections).toBe(640);
    expect(({} as Record<string, unknown>).evil).toBeUndefined();
  });

  it('round-trips valid challenge codes and campaign fork tokens on D78 dev and sealed seeds', () => {
    for (const [seed, partition] of [
      [DEV_SEED, 'dev'],
      [SEALED_SEED, 'sealed'],
    ] as const) {
      const challenge = exportChallengeCode({
        mode: 'campaign',
        seed,
        missionId: 'ridge',
        intentPlan: 'rescue-escort',
        activeSide: 0,
        speed: 1,
        waypoints: [{ id: 'wp-1', x: 18, z: -12 }],
        modeContext: { campaignDay: 4, engagementId: 'eng-4-meadow-ford' },
      });
      const parsedChal = importChallengeCode(challenge);
      expect(parsedChal.ok).toBe(true);
      if (parsedChal.ok) {
        expect(parsedChal.payload.seed).toBe(seed);
        expect(parsedChal.payload.partition).toBe(partition);
      }

      const token = exportCampaignToken(
        buildValidCampaignObj(seed, partition) as Omit<CampaignTokenPayload, 'v' | 'kind' | 'theaterId' | 'partition' | 'checksum'>,
      );
      const parsedCamp = importCampaignToken(token);
      expect(parsedCamp.ok).toBe(true);
      if (parsedCamp.ok) {
        expect(parsedCamp.payload.seed).toBe(seed);
        expect(parsedCamp.payload.partition).toBe(partition);
        expect(parsedCamp.payload.currentEngagementId).toBe('eng-4-meadow-ford');
      }
    }
  });
});
