import {
  buildAarExportBundle,
  exportAarJson,
  MAX_AAR_EXPORT_BYTES,
  verifyAarJson,
} from './aarExport.js';
import {
  buildChallengePayload,
  exportCampaignToken,
  exportChallengeCode,
  fnv1aHex,
  importCampaignToken,
  importChallengeCode,
} from './challenge.js';
import {
  ASHFORD_ENGAGEMENT_IDS,
  SEED_D87_DEFAULT,
  type AarExportBundle,
  type AarReport,
} from './types.js';

export type FuzzTarget = 'aar' | 'challenge' | 'campaign_token';

export interface FuzzVector {
  id: string;
  target: FuzzTarget;
  category: string;
  input: unknown;
}

export interface FuzzRunSummary {
  totalVectors: number;
  rejectedVectors: number;
  unexpectedlyAccepted: string[];
  byTarget: Record<FuzzTarget, { total: number; rejected: number }>;
  byCategory: Record<string, { total: number; rejected: number }>;
}

function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function recomputeAarChecksum(bundle: Omit<AarExportBundle, 'checksum'>): string {
  const core = JSON.stringify({
    v: bundle.v,
    kind: bundle.kind,
    mode: bundle.mode,
    seed: bundle.seed,
    partition: bundle.partition,
    missionId: bundle.missionId,
    outcome: bundle.outcome,
    activeSide: bundle.activeSide,
    elapsedTicks: bundle.elapsedTicks,
    elapsedSeconds: Math.round(bundle.elapsedSeconds * 100) / 100,
    intentPlan: bundle.intentPlan,
    spectatorUsed: bundle.spectatorUsed,
    decisionsIssued: bundle.decisionsIssued,
    stateHash: bundle.stateHash,
    fogSafeReplayFrames: bundle.fogSafeReplayFrames,
    heatmapSummary: {
      layer: bundle.heatmapSummary.layer,
      contestedCells: bundle.heatmapSummary.contestedCells,
      friendlyControlledCells: bundle.heatmapSummary.friendlyControlledCells,
      enemyControlledCells: bundle.heatmapSummary.enemyControlledCells,
      hash: bundle.heatmapSummary.hash,
    },
    sides: bundle.sides.map((s) => ({
      side: s.side,
      initial: s.initial,
      alive: s.alive,
      casualties: s.casualties,
      routing: s.routing,
      withdrawn: s.withdrawn,
      kills: s.kills,
      avgMorale: Math.round(s.avgMorale * 10) / 10,
      avgCohesion: Math.round(s.avgCohesion * 1000) / 1000,
    })),
    highlights: bundle.highlights.map((h) => ({
      tick: h.tick,
      simTimeLabel: h.simTimeLabel,
      severity: h.severity,
      source: h.source,
      text: h.text,
    })),
    modeSummary: bundle.modeSummary,
  });
  return fnv1aHex(core);
}

export function createBaseAarReport(seed: number = SEED_D87_DEFAULT): AarReport {
  return {
    mode: 'standard',
    seed,
    partition: seed >= 155_850_000 ? 'sealed' : 'dev',
    missionId: 'court',
    outcome: 'victory',
    activeSide: 0,
    elapsedTicks: 120,
    elapsedSeconds: 6,
    intentPlan: 'hold-crossing',
    spectatorUsed: false,
    decisionsIssued: 6,
    stateHash: 'deadbeef',
    sides: [
      {
        side: 0,
        initial: 100,
        alive: 80,
        casualties: 20,
        routing: 2,
        withdrawn: 0,
        kills: 35,
        avgMorale: 76.5,
        avgCohesion: 0.842,
      },
      {
        side: 1,
        initial: 100,
        alive: 65,
        casualties: 35,
        routing: 8,
        withdrawn: 0,
        kills: 20,
        avgMorale: 52.1,
        avgCohesion: 0.615,
      },
    ],
    highlights: [
      {
        id: 1,
        tick: 20,
        simTimeLabel: '00:01',
        dateStamp: '2026-12-24 08:00:01Z',
        severity: 'order',
        source: 'HQ',
        text: 'Hold Crossing + Reserve engaged.',
      },
    ],
    modeSummary: 'D87 audit baseline battle summary.',
  };
}

export function generateD87FuzzVectors(rngSeed: number = 155_087_001): FuzzVector[] {
  const rng = makeRng(rngSeed);
  const vectors: FuzzVector[] = [];
  let seq = 1;
  const push = (target: FuzzTarget, category: string, input: unknown): void => {
    vectors.push({
      id: `D87-${String(seq++).padStart(4, '0')}`,
      target,
      category,
      input,
    });
  };

  const baseAar = buildAarExportBundle(createBaseAarReport(SEED_D87_DEFAULT));
  const baseAarJson = exportAarJson(createBaseAarReport(SEED_D87_DEFAULT));
  const baseChallenge = buildChallengePayload({
    mode: 'standard',
    seed: SEED_D87_DEFAULT,
    missionId: 'court',
    intentPlan: 'hold-crossing',
    activeSide: 0,
    speed: 1,
    waypoints: [{ id: 'w1', x: 10, z: -5 }],
  });
  const baseChallengeJson = exportChallengeCode({
    mode: 'standard',
    seed: SEED_D87_DEFAULT,
    missionId: 'court',
    intentPlan: 'hold-crossing',
    activeSide: 0,
    speed: 1,
    waypoints: [{ id: 'w1', x: 10, z: -5 }],
  });
  const baseTokenJson = exportCampaignToken({
    seed: SEED_D87_DEFAULT,
    day: 2,
    currentEngagementId: ASHFORD_ENGAGEMENT_IDS[1],
    completedEngagementIds: [ASHFORD_ENGAGEMENT_IDS[0]],
    suppliesRemaining: 80,
    totalFriendlyLosses: 12,
    totalEnemyLosses: 20,
    consecutiveDefeats: 0,
    sectorControl: { s1: 'friendly', s2: 'contested' },
  });
  const baseToken = JSON.parse(baseTokenJson) as Record<string, unknown>;

  // 1. Non-string / malformed JSON (60 vectors)
  const badRoots: unknown[] = [null, undefined, 0, 123, true, {}, [], () => 'x'];
  const badJsonStrings = [
    '',
    '   ',
    '{',
    '}',
    '[]',
    '"hello"',
    'null',
    'true',
    '42',
    '{"v":1,}',
    '{v:1}',
    '{"v":1',
    baseAarJson.slice(0, 40),
    baseChallengeJson.slice(0, 30),
    baseTokenJson.slice(0, 30),
    'NaN',
    'Infinity',
    'undefined',
  ];
  for (const r of badRoots) {
    push('aar', 'non_string', r);
    push('challenge', 'non_string', r);
    push('campaign_token', 'non_string', r);
  }
  for (const s of badJsonStrings) {
    push('aar', 'malformed_json', s);
    push('challenge', 'malformed_json', s);
    push('campaign_token', 'malformed_json', s);
  }

  // 2. Oversized / whitespace-padded payloads (48 vectors)
  for (let i = 0; i < 16; i++) {
    const padA = ' '.repeat(MAX_AAR_EXPORT_BYTES + 1 + i * 7);
    const padC = '\t'.repeat(8193 + i * 11);
    const padT = '\n'.repeat(8193 + i * 13);
    push('aar', 'oversized_payload', i % 2 === 0 ? padA + baseAarJson : baseAarJson + padA);
    push('challenge', 'oversized_payload', i % 2 === 0 ? padC + baseChallengeJson : baseChallengeJson + padC);
    push('campaign_token', 'oversized_payload', i % 2 === 0 ? padT + baseTokenJson : baseTokenJson + padT);
  }

  // 3. Prototype pollution vectors (60 vectors)
  const protoPayloads = [
    '{"__proto__":{"polluted":true}}',
    '{"constructor":{"prototype":{"polluted":true}}}',
    '{"prototype":{"polluted":true}}',
    baseAarJson.replace('{', '{"__proto__":{"admin":true},'),
    baseAarJson.replace('"highlights":[', '"highlights":[{"__proto__":{"x":1}},'),
    baseAarJson.replace('"heatmapSummary":{', '"heatmapSummary":{"constructor":{"x":1},'),
    baseChallengeJson.replace('{', '{"__proto__":{"p":1},'),
    baseChallengeJson.replace('"waypoints":[', '"waypoints":[{"prototype":{"p":1}},'),
    baseTokenJson.replace('"sectorControl":{', '"sectorControl":{"__proto__":"friendly",'),
    baseTokenJson.replace('"sectorControl":{', '"sectorControl":{"constructor":"friendly",'),
    baseTokenJson.replace('"sectorControl":{', '"sectorControl":{"prototype":"friendly",'),
  ];
  for (const p of protoPayloads) {
    push('aar', 'prototype_pollution', p);
    push('challenge', 'prototype_pollution', p);
    push('campaign_token', 'prototype_pollution', p);
  }
  for (let i = 0; i < 9; i++) {
    push(
      'aar',
      'prototype_pollution',
      JSON.stringify({ ...baseAar, ['nested' + i]: { constructor: { prototype: { ok: true } } } }),
    );
    push(
      'challenge',
      'prototype_pollution',
      baseChallengeJson.replace('}', `,"extra_${i}":{"__proto__":{"bad":${i}}}}`),
    );
    push(
      'campaign_token',
      'prototype_pollution',
      baseTokenJson.replace('"sectorControl":{', `"sectorControl":{"__proto__":"enemy",`),
    );
  }

  // 4. Astra seed (67M–69.99M) & out-of-range / partition mismatch injection (90 vectors)
  const badSeeds = [
    67_000_000,
    67_500_000,
    68_123_456,
    69_000_001,
    69_999_999,
    0,
    -1,
    -155_100_001,
    138_999_999,
    140_000_000,
    145_999_999,
    147_000_000,
    152_999_999,
    154_000_000,
    154_999_999,
    156_000_000,
    155_100_001.5,
    1e12,
  ];
  for (const badSeed of badSeeds) {
    const aarBad = { ...baseAar, seed: badSeed };
    push('aar', 'astra_or_bad_seed', JSON.stringify(aarBad));
    const chBad = { ...baseChallenge, seed: badSeed };
    push('challenge', 'astra_or_bad_seed', JSON.stringify(chBad));
    const tkBad = { ...baseToken, seed: badSeed };
    push('campaign_token', 'astra_or_bad_seed', JSON.stringify(tkBad));
  }
  // Partition mismatches (12 * 3 = 36)
  for (let i = 0; i < 12; i++) {
    const devSeed = 155_000_000 + Math.floor(rng() * 800_000);
    const sealedSeed = 155_850_000 + Math.floor(rng() * 149_000);
    const s = i % 2 === 0 ? devSeed : sealedSeed;
    const wrongPart = i % 2 === 0 ? 'sealed' : 'dev';
    const aarCore: Omit<AarExportBundle, 'checksum'> = { ...baseAar, seed: s, partition: wrongPart };
    push('aar', 'partition_mismatch', JSON.stringify({ ...aarCore, checksum: recomputeAarChecksum(aarCore) }));
    push('challenge', 'partition_mismatch', JSON.stringify({ ...baseChallenge, seed: s, partition: wrongPart }));
    push('campaign_token', 'partition_mismatch', JSON.stringify({ ...baseToken, seed: s, partition: wrongPart }));
  }

  // 5. NaN / Infinity / negative / float / out-of-range numeric stats (108 vectors)
  const badStats: Array<[string, number | string]> = [
    ['neg', -1],
    ['neg_big', -9999],
    ['float', 1.25],
    ['morale_neg', -0.5],
    ['morale_over', 100.1],
    ['morale_huge', 9999],
    ['cohesion_neg', -0.01],
    ['cohesion_over', 1.001],
    ['cells_over', 769],
    ['cells_huge', 999999],
    ['str_num', '42'],
    ['unsafe_int', Number.MAX_SAFE_INTEGER + 1],
  ];
  for (let i = 0; i < badStats.length; i++) {
    const [, val] = badStats[i];
    const side0 = { ...baseAar.sides[0], initial: val };
    const side0Morale = { ...baseAar.sides[0], avgMorale: val };
    const side0Coh = { ...baseAar.sides[0], avgCohesion: val };
    push('aar', 'numeric_bounds', JSON.stringify({ ...baseAar, elapsedTicks: val }));
    push('aar', 'numeric_bounds', JSON.stringify({ ...baseAar, elapsedSeconds: val }));
    push('aar', 'numeric_bounds', JSON.stringify({ ...baseAar, decisionsIssued: val }));
    push('aar', 'numeric_bounds', JSON.stringify({ ...baseAar, fogSafeReplayFrames: val }));
    push('aar', 'numeric_bounds', JSON.stringify({ ...baseAar, sides: [side0, baseAar.sides[1]] }));
    push('aar', 'numeric_bounds', JSON.stringify({ ...baseAar, sides: [side0Morale, baseAar.sides[1]] }));
    push('aar', 'numeric_bounds', JSON.stringify({ ...baseAar, sides: [side0Coh, baseAar.sides[1]] }));
    push(
      'aar',
      'numeric_bounds',
      JSON.stringify({ ...baseAar, heatmapSummary: { ...baseAar.heatmapSummary, contestedCells: val } }),
    );
    push(
      'aar',
      'numeric_bounds',
      JSON.stringify({ ...baseAar, heatmapSummary: { ...baseAar.heatmapSummary, friendlyControlledCells: val } }),
    );
  }

  // Raw JSON NaN / Infinity tokens (18 vectors)
  for (const rawNum of ['NaN', 'Infinity', '-Infinity']) {
    push('aar', 'non_finite_literal', baseAarJson.replace('"elapsedSeconds":6', `"elapsedSeconds":${rawNum}`));
    push('aar', 'non_finite_literal', baseAarJson.replace('"avgMorale":76.5', `"avgMorale":${rawNum}`));
    push('aar', 'non_finite_literal', baseAarJson.replace('"avgCohesion":0.842', `"avgCohesion":${rawNum}`));
    push('challenge', 'non_finite_literal', baseChallengeJson.replace('"x":10', `"x":${rawNum}`));
    push('challenge', 'non_finite_literal', baseChallengeJson.replace('"z":-5', `"z":${rawNum}`));
    push('campaign_token', 'non_finite_literal', baseTokenJson.replace('"suppliesRemaining":80', `"suppliesRemaining":${rawNum}`));
  }

  // 6. Unicode / control characters & XSS injection strings (72 vectors)
  const ctrlAndXss = [
    '\u0000null',
    'bell\u0007',
    'esc\u001b[31m',
    'del\u007f',
    'bidi\u202erev',
    'bidi\u2066iso',
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '<svg onload=alert(1)>',
    'deadbeef\n# INJECT',
    'deadbeef; DROP TABLE',
    '`code` <a href="javascript:alert(1)">x</a>',
  ];
  for (const payload of ctrlAndXss) {
    // State hash rejects all XSS / ctrl / whitespace strings
    push('aar', 'xss_or_ctrl_statehash', JSON.stringify({ ...baseAar, stateHash: payload }));
    // Highlights & modeSummary reject control chars and bidi overrides (even with valid checksum!)
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(payload)) {
      const coreMode: Omit<AarExportBundle, 'checksum'> = { ...baseAar, modeSummary: payload };
      push('aar', 'control_chars', JSON.stringify({ ...coreMode, checksum: recomputeAarChecksum(coreMode) }));
      const coreH: Omit<AarExportBundle, 'checksum'> = {
        ...baseAar,
        highlights: [{ ...baseAar.highlights[0], text: payload }],
      };
      push('aar', 'control_chars', JSON.stringify({ ...coreH, checksum: recomputeAarChecksum(coreH) }));
      const coreS: Omit<AarExportBundle, 'checksum'> = {
        ...baseAar,
        highlights: [{ ...baseAar.highlights[0], source: payload }],
      };
      push('aar', 'control_chars', JSON.stringify({ ...coreS, checksum: recomputeAarChecksum(coreS) }));
      const coreT: Omit<AarExportBundle, 'checksum'> = {
        ...baseAar,
        highlights: [{ ...baseAar.highlights[0], simTimeLabel: payload }],
      };
      push('aar', 'control_chars', JSON.stringify({ ...coreT, checksum: recomputeAarChecksum(coreT) }));
    } else {
      // XSS with tampered checksum still rejected
      push('aar', 'xss_tampered_checksum', JSON.stringify({ ...baseAar, modeSummary: payload }));
    }
    push('challenge', 'xss_or_ctrl_key', JSON.stringify({ ...baseChallenge, missionId: payload }));
    push('campaign_token', 'xss_or_ctrl_key', JSON.stringify({ ...baseToken, currentEngagementId: payload }));
  }

  // 7. Tampered FNV-1a checksums & swapped replay/heatmap hashes (120 vectors)
  for (let i = 0; i < 40; i++) {
    const fakeHex = Math.floor(rng() * 0xffffffff)
      .toString(16)
      .padStart(8, '0');
    const badCsum =
      i % 4 === 0
        ? fakeHex.toUpperCase()
        : i % 4 === 1
          ? fakeHex.slice(0, 7)
          : i % 4 === 2
            ? fakeHex + '0'
            : fakeHex === baseAar.checksum
              ? '00000000'
              : fakeHex;
    push('aar', 'tampered_checksum', JSON.stringify({ ...baseAar, checksum: badCsum }));
    push('challenge', 'tampered_checksum', JSON.stringify({ ...baseChallenge, checksum: badCsum }));
    push('campaign_token', 'tampered_checksum', JSON.stringify({ ...baseToken, checksum: badCsum }));
  }

  // 8. Swapped fog-frame / heatmap hashes inside AAR without matching checksum (60 vectors)
  for (let i = 0; i < 30; i++) {
    const swappedHash = Math.floor(rng() * 0xffffffff)
      .toString(16)
      .padStart(8, '0');
    if (swappedHash === baseAar.heatmapSummary.hash) continue;
    push(
      'aar',
      'swapped_hash',
      JSON.stringify({
        ...baseAar,
        heatmapSummary: { ...baseAar.heatmapSummary, hash: swappedHash },
      }),
    );
    push(
      'aar',
      'swapped_hash',
      JSON.stringify({
        ...baseAar,
        fogSafeReplayFrames: baseAar.fogSafeReplayFrames + i + 1,
      }),
    );
  }

  // 9. Campaign token unbounded completedEngagementIds & sectorControl keys (40 vectors)
  for (let i = 0; i < 20; i++) {
    const tooManyCompleted = Array.from({ length: 25 + i }, () => ASHFORD_ENGAGEMENT_IDS[0]);
    push(
      'campaign_token',
      'unbounded_collection',
      JSON.stringify({ ...baseToken, completedEngagementIds: tooManyCompleted }),
    );
    const tooManySectors: Record<string, 'friendly'> = {};
    for (let k = 0; k < 33 + i; k++) {
      tooManySectors[`s${k}`] = 'friendly';
    }
    push('campaign_token', 'unbounded_collection', JSON.stringify({ ...baseToken, sectorControl: tooManySectors }));
  }

  // 10. Invalid enums / versions / extra structural corruption (75 vectors)
  for (let i = 0; i < 25; i++) {
    push('aar', 'bad_version_or_enum', JSON.stringify({ ...baseAar, v: i + 2 }));
    push('challenge', 'bad_version_or_enum', JSON.stringify({ ...baseChallenge, v: i + 3 }));
    push('campaign_token', 'bad_version_or_enum', JSON.stringify({ ...baseToken, v: i + 2 }));
  }

  return vectors;
}

export function runD87FuzzAudit(vectors: readonly FuzzVector[] = generateD87FuzzVectors()): FuzzRunSummary {
  const byTarget: FuzzRunSummary['byTarget'] = {
    aar: { total: 0, rejected: 0 },
    challenge: { total: 0, rejected: 0 },
    campaign_token: { total: 0, rejected: 0 },
  };
  const byCategory: FuzzRunSummary['byCategory'] = {};
  const unexpectedlyAccepted: string[] = [];

  for (const v of vectors) {
    byTarget[v.target].total += 1;
    if (!byCategory[v.category]) {
      byCategory[v.category] = { total: 0, rejected: 0 };
    }
    byCategory[v.category].total += 1;

    let ok = false;
    if (v.target === 'aar') {
      ok = verifyAarJson(v.input as string).ok;
    } else if (v.target === 'challenge') {
      ok = importChallengeCode(v.input as string).ok;
    } else {
      ok = importCampaignToken(v.input as string).ok;
    }

    if (!ok) {
      byTarget[v.target].rejected += 1;
      byCategory[v.category].rejected += 1;
    } else {
      unexpectedlyAccepted.push(`${v.id} (${v.target}/${v.category})`);
    }
  }

  return {
    totalVectors: vectors.length,
    rejectedVectors: vectors.length - unexpectedlyAccepted.length,
    unexpectedlyAccepted,
    byTarget,
    byCategory,
  };
}
