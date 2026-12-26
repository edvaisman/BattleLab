import {
  buildAarExportBundle,
  exportAarJson,
  verifyAarJson,
} from './aarExport.js';
import {
  exportCampaignToken,
  exportChallengeCode,
  importCampaignToken,
  importChallengeCode,
} from './challenge.js';
import { clampReplayIndex } from './replay.js';
import { renderTelemetryStrip } from './render.js';
import { CommandRoomSession } from './engine.js';
import type {
  AiDoctrine,
  CommandRoomState,
} from './types.js';
import {
  SEED_D115_DEFAULT,
} from './types.js';

export interface D115FuzzVector {
  category:
    | 'aar-doctrine-spoof'
    | 'aar-telemetry-bounds'
    | 'aar-proto-pollution'
    | 'aar-bidi-control'
    | 'challenge-seed-and-tamper'
    | 'campaign-token-bounds'
    | 'replay-bounds'
    | 'telemetry-xss-and-bounds';
  label: string;
  run: () => { rejected: boolean; reason?: string };
}

export interface D115FuzzSummary {
  totalVectors: number;
  rejectedVectors: number;
  unexpectedlyAccepted: number;
  byCategory: Record<string, { total: number; rejected: number }>;
  failures: string[];
}

export function buildD115FuzzVectors(seed: number = SEED_D115_DEFAULT): D115FuzzVector[] {
  const vectors: D115FuzzVector[] = [];
  const sess = new CommandRoomSession({
    seed,
    mode: 'standard',
    aiDoctrine: 'attention_memory_v3',
  });
  sess.stepTicks(40);
  const baseState: CommandRoomState = sess.getState();
  const baseBundle = buildAarExportBundle(baseState.aar);
  const baseJson = exportAarJson(baseState.aar);

  // 1. Doctrine spoofs (incl. attention_memory_v3 variants)
  const badDoctrines = [
    'attention_v3',
    'attention_v4',
    'ATTENTION_MEMORY_V3',
    'attention_memory_v3 ',
    ' attention_memory_v3',
    'attention_memory_v2',
    'attention_memory_trained',
    'distilled_45k_v3',
    'rules_baseline',
    'scripted\u0000',
    'attention_memory_v3\u202e',
    'attention_memory_v3\u200b',
    '<script>alert(1)</script>',
    '__proto__',
    'constructor',
    'toString',
    '',
    'null',
    'undefined',
    'oracle_spectator',
  ];

  for (const d of badDoctrines) {
    for (let variant = 0; variant < 5; variant++) {
      const payload =
        variant === 0
          ? d
          : `${d}${variant === 1 ? ' ' : variant === 2 ? '\n' : variant === 3 ? '\u202e' : '_x'}`;
      vectors.push({
        category: 'aar-doctrine-spoof',
        label: `doctrine-spoof:${JSON.stringify(payload)}`,
        run: () => {
          const obj = { ...baseBundle, aiDoctrine: payload };
          const res = verifyAarJson(JSON.stringify(obj));
          return { rejected: !res.ok, reason: res.ok ? 'accepted' : res.error };
        },
      });
    }
  }

  // 2. Telemetry numeric bounds & non-finite / wrong-type vectors
  const badNumbers: Array<{ name: string; val: unknown }> = [
    { name: 'neg-1', val: -1 },
    { name: 'neg-small', val: -0.001 },
    { name: 'huge-1e9', val: 1e9 },
    { name: 'huge-1e300', val: 1e300 },
    { name: 'str-num', val: '12' },
    { name: 'str-xss', val: '<img src=x onerror=alert(1)>' },
    { name: 'bool-true', val: true },
    { name: 'null', val: null },
    { name: 'arr', val: [1] },
    { name: 'obj', val: { valueOf: 1 } },
  ];
  const numericFields = [
    'refusalCount',
    'lastAiDecisionLatencyMs',
    'estimatedSoldiersSaved',
    'elapsedTicks',
    'elapsedSeconds',
    'decisionsIssued',
    'fogSafeReplayFrames',
  ] as const;

  for (const field of numericFields) {
    for (const item of badNumbers) {
      vectors.push({
        category: 'aar-telemetry-bounds',
        label: `aar-bounds:${field}:${item.name}`,
        run: () => {
          const obj = { ...baseBundle, [field]: item.val };
          const res = verifyAarJson(JSON.stringify(obj));
          return { rejected: !res.ok, reason: res.ok ? 'accepted' : res.error };
        },
      });
    }
  }

  // 3. Prototype pollution keys
  const protoPayloads = [
    '{"__proto__":{"polluted":true}}',
    '{"constructor":{"prototype":{"polluted":true}}}',
    '{"prototype":{"polluted":true}}',
  ];
  for (let i = 0; i < protoPayloads.length; i++) {
    for (let j = 0; j < 10; j++) {
      vectors.push({
        category: 'aar-proto-pollution',
        label: `proto:${i}:${j}`,
        run: () => {
          const merged = `${baseJson.slice(0, -1)},"extra_${j}":${protoPayloads[i]}}`;
          const res = verifyAarJson(merged);
          return { rejected: !res.ok, reason: res.ok ? 'accepted' : res.error };
        },
      });
    }
  }

  // 4. Bidi / control characters in highlights, stateHash, and modeSummary
  const bidiChars = [
    '\u0000', '\u0008', '\u000b', '\u000c', '\u001b',
    '\u202a', '\u202b', '\u202c', '\u202d', '\u202e',
    '\u2066', '\u2067', '\u2068', '\u2069',
    '\u200e', '\u200f',
  ];
  for (let i = 0; i < bidiChars.length; i++) {
    const ch = bidiChars[i];
    for (const target of ['modeSummary', 'stateHash', 'source', 'text'] as const) {
      vectors.push({
        category: 'aar-bidi-control',
        label: `bidi:${target}:U+${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`,
        run: () => {
          const copy = JSON.parse(JSON.stringify(baseBundle));
          if (target === 'modeSummary') copy.modeSummary = `ok${ch}bad`;
          else if (target === 'stateHash') copy.stateHash = `ab${ch}cd`;
          else if (target === 'source') {
            copy.highlights = [
              { tick: 20, simTimeLabel: '0:01', severity: 'intel', source: `AI${ch}spoof`, text: 'ok' },
            ];
          } else {
            copy.highlights = [
              { tick: 20, simTimeLabel: '0:01', severity: 'intel', source: 'AI', text: `Note${ch}spoof` },
            ];
          }
          const res = verifyAarJson(JSON.stringify(copy));
          return { rejected: !res.ok, reason: res.ok ? 'accepted' : res.error };
        },
      });
    }
  }

  // 5. Challenge seeds (including Astra 67M-69.99M) & tampered codes
  const badSeeds = [
    67_000_000, 68_123_456, 69_999_999,
    182_999_999, 184_000_000, -1, 0, 1.5, 999_999_999,
  ];
  for (const s of badSeeds) {
    vectors.push({
      category: 'challenge-seed-and-tamper',
      label: `challenge-seed:${s}`,
      run: () => {
        try {
          const code = exportChallengeCode({
            mode: 'standard',
            seed: s,
            missionId: 'court',
            intentPlan: 'hold-crossing',
            activeSide: 0,
            speed: 1,
            waypoints: [],
          });
          const parsed = importChallengeCode(code);
          return { rejected: !parsed.ok, reason: parsed.ok ? 'accepted' : parsed.error };
        } catch (err) {
          return { rejected: true, reason: err instanceof Error ? err.message : 'threw' };
        }
      },
    });
  }

  const validChallengeCode = exportChallengeCode({
    mode: 'standard',
    seed: SEED_D115_DEFAULT,
    missionId: 'court',
    intentPlan: 'hold-crossing',
    activeSide: 0,
    speed: 1,
    waypoints: [],
  });
  const xssPayloads = [
    '<script>alert(1)</script>',
    '"><svg onload=alert(1)>',
    'javascript:alert(1)',
    '<img src=x onerror=alert(1)>',
  ];
  for (let i = 0; i < xssPayloads.length; i++) {
    vectors.push({
      category: 'challenge-seed-and-tamper',
      label: `challenge-tamper-xss:${i}`,
      run: () => {
        const parsed = importChallengeCode(`${validChallengeCode}${xssPayloads[i]}`);
        return { rejected: !parsed.ok, reason: parsed.ok ? 'accepted' : parsed.error };
      },
    });
  }

  // 6. Campaign token bounds & Astra rejection
  const badCampaignSeeds = [67_000_000, 69_999_999, 182_999_999, 184_000_000];
  for (const s of badCampaignSeeds) {
    vectors.push({
      category: 'campaign-token-bounds',
      label: `campaign-seed:${s}`,
      run: () => {
        try {
          const tok = exportCampaignToken({
            seed: s,
            day: 1,
            currentEngagementId: 'eng-1-bridgehead',
            completedEngagementIds: [],
            suppliesRemaining: 100,
            totalFriendlyLosses: 0,
            totalEnemyLosses: 0,
            consecutiveDefeats: 0,
            sectorControl: {},
          });
          const parsed = importCampaignToken(tok);
          return { rejected: !parsed.ok, reason: parsed.ok ? 'accepted' : parsed.error };
        } catch (err) {
          return { rejected: true, reason: err instanceof Error ? err.message : 'threw' };
        }
      },
    });
  }

  // 7. Replay clamp bounds (NaN / Infinity / negative / overflow always clamped safely)
  const frameCount = Math.max(1, baseState.replay.frameCount);
  for (const idx of [-10, -1, frameCount, frameCount + 50, 999, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0.5]) {
    vectors.push({
      category: 'replay-bounds',
      label: `replay-clamp:${String(idx)}`,
      run: () => {
        const clamped = clampReplayIndex(idx, frameCount);
        const ok = Number.isInteger(clamped) && clamped >= 0 && clamped < frameCount;
        return { rejected: ok, reason: ok ? 'clamped' : `out-of-bounds:${clamped}` };
      },
    });
  }

  // 8. Telemetry strip XSS escaping & huge-number clamping
  for (let i = 0; i < xssPayloads.length; i++) {
    const xss = xssPayloads[i];
    for (const numVal of [Number.NaN, Number.POSITIVE_INFINITY, -50, 1e300]) {
      vectors.push({
        category: 'telemetry-xss-and-bounds',
        label: `telemetry:${i}:${String(numVal)}`,
        run: () => {
          const hostile: CommandRoomState = {
            ...baseState,
            aiDoctrine: (i % 2 === 0 ? xss : 'attention_memory_v3') as AiDoctrine,
            lastAiDecisionLatencyMs: numVal,
            estimatedSoldiersSaved: numVal,
            refusalEvents: [],
          };
          const html = renderTelemetryStrip(hostile);
          const leakedRawXss = html.includes('<script>') || html.includes('<svg ') || html.includes('<img ');
          const leakedBadNum = html.includes('NaN') || html.includes('Infinity') || html.includes('1e+');
          return {
            rejected: !leakedRawXss && !leakedBadNum,
            reason: leakedRawXss ? 'raw-xss-leaked' : leakedBadNum ? 'bad-num-leaked' : 'sanitized',
          };
        },
      });
    }
  }

  return vectors;
}

export function runD115FuzzAudit(seed: number = SEED_D115_DEFAULT): D115FuzzSummary {
  const vectors = buildD115FuzzVectors(seed);
  const byCategory: Record<string, { total: number; rejected: number }> = {};
  const failures: string[] = [];
  let rejectedVectors = 0;

  for (const v of vectors) {
    if (!byCategory[v.category]) {
      byCategory[v.category] = { total: 0, rejected: 0 };
    }
    byCategory[v.category].total += 1;
    const res = v.run();
    if (res.rejected) {
      rejectedVectors += 1;
      byCategory[v.category].rejected += 1;
    } else {
      failures.push(`${v.category}/${v.label}: ${res.reason ?? 'accepted'}`);
    }
  }

  return {
    totalVectors: vectors.length,
    rejectedVectors,
    unexpectedlyAccepted: vectors.length - rejectedVectors,
    byCategory,
    failures,
  };
}
