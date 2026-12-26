import {
  buildAarExportBundle,
  exportAarJson,
  exportAarMarkdown,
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
  clampReplayIndex,
  createReplayFrame,
  getReplayFrameSnapshot,
} from './replay.js';
import {
  escapeHtml,
  renderAarModal,
  renderMessageFeed,
  renderNeuralControls,
  renderRefusalBadges,
} from './render.js';
import {
  ASHFORD_ENGAGEMENT_IDS,
  SEED_D94_DEFAULT,
  type AarExportBundle,
  type AarReport,
  type CommandRoomState,
  type FogSnapshot,
} from './types.js';

export type D94FuzzTarget = 'aar' | 'challenge' | 'campaign_token' | 'replay';

export interface D94FuzzVector {
  id: string;
  target: D94FuzzTarget;
  category: string;
  input: unknown;
}

export interface D94FuzzSummary {
  totalVectors: number;
  rejectedVectors: number;
  unexpectedlyAccepted: string[];
  byTarget: Record<D94FuzzTarget, { total: number; rejected: number }>;
  byCategory: Record<string, { total: number; rejected: number }>;
}

export interface XssAuditResult {
  payloadCount: number;
  failures: string[];
  prototypePolluted: boolean;
}

const ASTRA_SEEDS = [67_000_000, 67_500_000, 68_123_456, 69_000_000, 69_999_999] as const;
const OUT_OF_RANGE_SEEDS = [0, -1, 100, 138_999_999, 140_000_000, 161_999_999, 163_000_000, 200_000_000] as const;

export const ADVERSARIAL_XSS_PAYLOADS: readonly string[] = [
  '<script>alert(1)</script>',
  '<img src=x onerror="alert(1)">',
  '<svg onload=alert(1)>',
  '"><script>fetch("https://evil.test")</script>',
  "'><iframe src=javascript:alert(1)></iframe>",
  'normal\u202espoofed\u202c',
  'bidi\u2066isolate\u2069end',
  'ctrl\u0000null\u0007bell\u001bESC\u007fDEL',
  '__proto__[polluted]=1',
  'constructor.prototype.isAdmin=true',
  '`onclick=alert(1)`',
  'line1\n<script>alert(2)</script>\r\nline2',
];

const BIDI_AND_CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/;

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
  const core: Record<string, unknown> = {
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
  };
  if (bundle.aiDoctrine !== undefined) core.aiDoctrine = bundle.aiDoctrine;
  if (bundle.refusalGateMode !== undefined) core.refusalGateMode = bundle.refusalGateMode;
  if (bundle.refusalCount !== undefined) core.refusalCount = bundle.refusalCount;
  return fnv1aHex(JSON.stringify(core));
}

export function createBaseD94AarReport(seed: number = SEED_D94_DEFAULT): AarReport {
  return {
    mode: 'standard',
    seed,
    partition: seed >= 162_850_000 ? 'sealed' : 'dev',
    missionId: 'court',
    outcome: 'victory',
    activeSide: 0,
    elapsedTicks: 160,
    elapsedSeconds: 8,
    intentPlan: 'hold-crossing',
    spectatorUsed: false,
    decisionsIssued: 8,
    stateHash: 'cafebabe',
    sides: [
      {
        side: 0,
        initial: 100,
        alive: 78,
        casualties: 22,
        routing: 1,
        withdrawn: 0,
        kills: 40,
        avgMorale: 74.2,
        avgCohesion: 0.81,
      },
      {
        side: 1,
        initial: 100,
        alive: 60,
        casualties: 40,
        routing: 4,
        withdrawn: 0,
        kills: 22,
        avgMorale: 52.1,
        avgCohesion: 0.62,
      },
    ],
    highlights: [
      {
        id: 1,
        tick: 40,
        simTimeLabel: '00:02',
        dateStamp: 'Day 1',
        severity: 'order',
        source: 'REFUSED · MLP v4',
        text: '1st Infantry refused ordered-withdrawal (p=0.71 >= 0.53): Depleted / Routing.',
      },
    ],
    modeSummary: 'D94 neural audit standard battle.',
    aiDoctrine: 'neural_nemesis',
    refusalGateMode: 'mlp_v4',
    refusalCount: 1,
  };
}

export function runXssAndRefusalBadgeAudit(baseState: CommandRoomState): XssAuditResult {
  const failures: string[] = [];
  const beforePolluted = ({} as Record<string, unknown>).polluted;

  for (let i = 0; i < ADVERSARIAL_XSS_PAYLOADS.length; i++) {
    const payload = ADVERSARIAL_XSS_PAYLOADS[i];
    const mutated: CommandRoomState = {
      ...baseState,
      aarOpen: true,
      aiDoctrine: 'neural_nemesis',
      refusalGateMode: 'mlp_v4',
      lastNeuralDecision: {
        tick: 20,
        action: payload,
        targetSector: payload as 'left',
        commitment: 0.9,
        rationaleTag: payload,
        visibleEnemyCount: 2,
        ghostCount: 0,
        fogSafe: true,
      },
      refusalEvents: [
        {
          id: i + 1,
          tick: 20,
          simTimeLabel: '00:01',
          formationIndex: 0,
          formationName: payload,
          planId: 'rescue-escort',
          gateMode: 'mlp_v4',
          refuseProb: i % 3 === 0 ? Number.NaN : i % 3 === 1 ? Number.POSITIVE_INFINITY : 0.87,
          threshold: 0.53,
          action: 'refuse_with_reason',
          rationale: payload,
          reasonLabel: payload,
        },
      ],
      messages: [
        {
          id: i + 1,
          tick: 20,
          simTimeLabel: '00:01',
          dateStamp: payload,
          severity: 'order',
          source: payload,
          text: payload,
        },
      ],
      aar: {
        ...baseState.aar,
        modeSummary: payload,
        highlights: [
          {
            id: i + 1,
            tick: 20,
            simTimeLabel: '00:01',
            dateStamp: payload,
            severity: 'order',
            source: payload,
            text: payload,
          },
        ],
        aiDoctrine: 'neural_nemesis',
        refusalGateMode: 'mlp_v4',
        refusalCount: i % 2 === 0 ? Number.NaN : 1,
      },
    };

    const badgeHtml = renderRefusalBadges(mutated, 4);
    const neuralHtml = renderNeuralControls(mutated);
    const feedHtml = renderMessageFeed(mutated);
    const aarHtml = renderAarModal(mutated, payload);
    const md = exportAarMarkdown(mutated.aar);

    const renderedParts: Array<[string, string]> = [
      ['badgeHtml', badgeHtml],
      ['neuralHtml', neuralHtml],
      ['feedHtml', feedHtml],
      ['aarHtml', aarHtml],
      ['aarMarkdown', md],
    ];

    for (const [label, html] of renderedParts) {
      if (/<script|<img|<svg|<iframe/i.test(html)) {
        failures.push(`${label}[${i}]: unescaped HTML tag`);
      }
      if (BIDI_AND_CONTROL_RE.test(html)) {
        failures.push(`${label}[${i}]: raw bidi/control char survived`);
      }
    }
    if (badgeHtml.includes('NaN') || badgeHtml.includes('Infinity')) {
      failures.push(`badgeHtml[${i}]: non-finite refuseProb leaked`);
    }
    if (md.includes('`onclick=')) {
      failures.push(`aarMarkdown[${i}]: unescaped backtick in markdown`);
    }
    if (escapeHtml(payload).includes('<') || escapeHtml(payload).includes('>')) {
      failures.push(`escapeHtml[${i}]: angle bracket survived`);
    }
  }

  const afterPolluted = ({} as Record<string, unknown>).polluted;
  const prototypePolluted = beforePolluted !== afterPolluted;
  if (prototypePolluted) {
    failures.push('Object.prototype.polluted was modified');
  }

  return {
    payloadCount: ADVERSARIAL_XSS_PAYLOADS.length,
    failures,
    prototypePolluted,
  };
}

export function generateD94FuzzVectors(seed: number = SEED_D94_DEFAULT): D94FuzzVector[] {
  const rng = makeRng(seed);
  const vectors: D94FuzzVector[] = [];
  let seq = 1;
  const add = (target: D94FuzzTarget, category: string, input: unknown): void => {
    vectors.push({ id: `d94-fuzz-${seq++}`, target, category, input });
  };

  const baseAar = buildAarExportBundle(createBaseD94AarReport(SEED_D94_DEFAULT));
  const cloneAar = (): Record<string, unknown> => JSON.parse(JSON.stringify(baseAar)) as Record<string, unknown>;
  const withAarChecksum = (obj: Record<string, unknown>): string => {
    const { checksum: _ignore, ...rest } = obj;
    obj.checksum = recomputeAarChecksum(rest as Omit<AarExportBundle, 'checksum'>);
    return JSON.stringify(obj);
  };

  // 1. AAR v3.1 neural fields: aiDoctrine, refusalGateMode, refusalCount (260 vectors)
  const badDoctrines: unknown[] = [
    '', 'neural', 'NEMESIS', 'scripted ', ' neural_nemesis', 'random', 'gpt', 'oracle',
    null, true, false, 0, 1, [], {}, '__proto__', 'constructor', '<script>', 'x'.repeat(80),
  ];
  for (let i = 0; i < 60; i++) {
    const obj = cloneAar();
    obj.aiDoctrine = badDoctrines[i % badDoctrines.length];
    add('aar', 'invalid_ai_doctrine', withAarChecksum(obj));
  }
  const badGateModes: unknown[] = [
    '', 'mlp', 'mlp_v3', 'MLP_V4', 'rules ', 'off', 'bypass', 'none',
    null, true, false, 0, 4, [], {}, '__proto__', 'prototype', '<img src=x>',
  ];
  for (let i = 0; i < 60; i++) {
    const obj = cloneAar();
    obj.refusalGateMode = badGateModes[i % badGateModes.length];
    add('aar', 'invalid_refusal_gate_mode', withAarChecksum(obj));
  }
  const badRefusalCounts: unknown[] = [
    -1, -100, -0.5, 0.1, 1.5, 99.99, 10_001, 1_000_000, Number.MAX_SAFE_INTEGER,
    '1', '0', null, true, false, [], {},
  ];
  for (let i = 0; i < 90; i++) {
    const obj = cloneAar();
    obj.refusalCount = i < badRefusalCounts.length ? badRefusalCounts[i] : -(1 + Math.floor(rng() * 5000));
    add('aar', 'invalid_refusal_count', withAarChecksum(obj));
  }
  // 2. AAR Astra seed injection & out-of-range seeds (70 vectors)
  for (let i = 0; i < 40; i++) {
    const obj = cloneAar();
    obj.seed = i < ASTRA_SEEDS.length ? ASTRA_SEEDS[i] : 67_000_000 + Math.floor(rng() * 2_999_999);
    obj.partition = 'dev';
    add('aar', 'astra_seed_injection', JSON.stringify(obj));
  }
  for (let i = 0; i < 30; i++) {
    const obj = cloneAar();
    obj.seed = OUT_OF_RANGE_SEEDS[i % OUT_OF_RANGE_SEEDS.length];
    add('aar', 'out_of_range_seed', JSON.stringify(obj));
  }
  // 3. AAR tampered checksums, prototype pollution, control chars, oversized (170 vectors)
  for (let i = 0; i < 60; i++) {
    const obj = cloneAar();
    obj.checksum = i % 2 === 0 ? fnv1aHex(`tamper-${i}`) : 'ZZZZZZZZ';
    add('aar', 'tampered_checksum', JSON.stringify(obj));
  }
  const protoPayloads = [
    '{"__proto__":{"polluted":true}}',
    '{"constructor":{"prototype":{"polluted":true}}}',
    '{"prototype":{"polluted":true}}',
  ];
  for (let i = 0; i < 40; i++) {
    const base = exportAarJson(createBaseD94AarReport(SEED_D94_DEFAULT));
    const injected = base.slice(0, -1) + `,${protoPayloads[i % protoPayloads.length].slice(1, -1)}}`;
    add('aar', 'prototype_pollution', injected);
  }
  for (let i = 0; i < 40; i++) {
    const obj = cloneAar();
    const ctrl = i % 3 === 0 ? '\u202e' : i % 3 === 1 ? '\u0000' : '\u2066';
    obj.modeSummary = `bad${ctrl}summary${i}`;
    add('aar', 'control_bidi_char', withAarChecksum(obj));
  }
  for (let i = 0; i < 30; i++) {
    add('aar', 'oversized_or_malformed', i % 2 === 0 ? 'x'.repeat(MAX_AAR_EXPORT_BYTES + 1 + i) : `{not-json-${i}`);
  }

  // 4. Challenge code fuzzing (180 vectors)
  const baseChallenge = buildChallengePayload({
    mode: 'standard',
    seed: SEED_D94_DEFAULT,
    missionId: 'court',
    intentPlan: 'hold-crossing',
    activeSide: 0,
    speed: 1,
    waypoints: [{ id: 'w1', x: 0, z: 0 }],
  });
  const cloneChallenge = (): Record<string, unknown> =>
    JSON.parse(JSON.stringify(baseChallenge)) as Record<string, unknown>;

  for (let i = 0; i < 40; i++) {
    const obj = cloneChallenge();
    obj.seed = i < ASTRA_SEEDS.length ? ASTRA_SEEDS[i] : 67_000_000 + Math.floor(rng() * 2_999_999);
    add('challenge', 'astra_seed_injection', JSON.stringify(obj));
  }
  for (let i = 0; i < 40; i++) {
    const obj = cloneChallenge();
    obj.mode = `invalid_mode_${i}`;
    add('challenge', 'invalid_mode', JSON.stringify(obj));
  }
  for (let i = 0; i < 40; i++) {
    const obj = cloneChallenge();
    obj.checksum = fnv1aHex(`bad-challenge-${i}`);
    add('challenge', 'tampered_checksum', JSON.stringify(obj));
  }
  for (let i = 0; i < 30; i++) {
    const raw = exportChallengeCode({
      mode: 'standard',
      seed: SEED_D94_DEFAULT,
      missionId: 'court',
      intentPlan: 'hold-crossing',
      activeSide: 0,
      speed: 1,
      waypoints: [],
    });
    const injected = raw.slice(0, -1) + `,"__proto__":{"p":${i}}}`;
    add('challenge', 'prototype_pollution', injected);
  }
  for (let i = 0; i < 30; i++) {
    const obj = cloneChallenge();
    obj.speed = [0, -1, 0.5, 3, 100, '1'][i % 6];
    add('challenge', 'invalid_speed', JSON.stringify(obj));
  }

  // 5. Campaign token fuzzing (160 vectors)
  const baseTokenStr = exportCampaignToken({
    seed: SEED_D94_DEFAULT,
    day: 1,
    currentEngagementId: ASHFORD_ENGAGEMENT_IDS[0],
    completedEngagementIds: [],
    suppliesRemaining: 100,
    totalFriendlyLosses: 0,
    totalEnemyLosses: 0,
    consecutiveDefeats: 0,
    sectorControl: { valley: 'contested' },
  });
  const cloneToken = (): Record<string, unknown> => JSON.parse(baseTokenStr) as Record<string, unknown>;

  for (let i = 0; i < 40; i++) {
    const obj = cloneToken();
    obj.seed = 67_000_000 + Math.floor(rng() * 2_999_999);
    add('campaign_token', 'astra_seed_injection', JSON.stringify(obj));
  }
  for (let i = 0; i < 40; i++) {
    const obj = cloneToken();
    obj.day = i % 2 === 0 ? 0 : 9 + (i % 5);
    add('campaign_token', 'invalid_day', JSON.stringify(obj));
  }
  for (let i = 0; i < 40; i++) {
    const obj = cloneToken();
    obj.sectorControl = { ['bad key ' + i]: 'friendly' };
    add('campaign_token', 'invalid_sector_key', JSON.stringify(obj));
  }
  for (let i = 0; i < 40; i++) {
    const obj = cloneToken();
    obj.checksum = fnv1aHex(`bad-token-${i}`);
    add('campaign_token', 'tampered_checksum', JSON.stringify(obj));
  }

  // 6. Replay scrubber clamping & fog-safety fuzzing (80 vectors)
  const badIndices: unknown[] = [
    Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1, -9999, 100, 999_999, 1.5, -0.1,
  ];
  for (let i = 0; i < 40; i++) {
    add('replay', 'clamp_index_bounds', badIndices[i % badIndices.length]);
  }
  for (let i = 0; i < 40; i++) {
    add('replay', 'fog_isolation_hidden_enemy', i);
  }

  return vectors;
}

export function runD94FuzzSuite(vectors: readonly D94FuzzVector[] = generateD94FuzzVectors()): D94FuzzSummary {
  const byTarget: Record<D94FuzzTarget, { total: number; rejected: number }> = {
    aar: { total: 0, rejected: 0 },
    challenge: { total: 0, rejected: 0 },
    campaign_token: { total: 0, rejected: 0 },
    replay: { total: 0, rejected: 0 },
  };
  const byCategory: Record<string, { total: number; rejected: number }> = {};
  const unexpectedlyAccepted: string[] = [];
  let rejectedVectors = 0;

  for (const v of vectors) {
    byTarget[v.target].total += 1;
    if (!byCategory[v.category]) byCategory[v.category] = { total: 0, rejected: 0 };
    byCategory[v.category].total += 1;

    let rejected = false;
    if (v.target === 'aar') {
      rejected = !verifyAarJson(v.input as string).ok;
    } else if (v.target === 'challenge') {
      rejected = !importChallengeCode(v.input as string).ok;
    } else if (v.target === 'campaign_token') {
      rejected = !importCampaignToken(v.input as string).ok;
    } else if (v.target === 'replay') {
      if (v.category === 'clamp_index_bounds') {
        const clamped = clampReplayIndex(v.input as number, 10);
        rejected = Number.isInteger(clamped) && clamped >= 0 && clamped < 10;
      } else {
        const fogSnap: FogSnapshot = {
          mode: 'standard',
          tick: 10,
          simTime: 0.5,
          worldHalfW: 100,
          worldHalfD: 100,
          activeSide: 0,
          spectator: true,
          fogActive: false,
          units: [
            {
              index: 0, id: 'f0', name: 'Friendly', side: 0, unitType: 'infantry',
              x: -50, z: 0, facing: 0, width: 4, depth: 2, alive: 50, initial: 50,
              routing: 0, engaged: 0, morale: 90, sightRadius: 30, visible: true, isGhost: false, selected: false,
            },
            {
              index: 1, id: 'e1', name: 'HiddenEnemy', side: 1, unitType: 'infantry',
              x: 90, z: 90, facing: 0, width: 4, depth: 2, alive: 50, initial: 50,
              routing: 0, engaged: 0, morale: 90, sightRadius: 30, visible: false, isGhost: false, selected: false,
            },
          ],
          objectives: [],
          waypoints: [],
        };
        const frame = createReplayFrame(0, fogSnap, fogSnap);
        const restored = getReplayFrameSnapshot(frame, false);
        rejected =
          restored.spectator === false &&
          restored.fogActive === true &&
          restored.units.every((u) => u.side === 0 || u.visible || u.isGhost);
      }
    }

    if (rejected) {
      rejectedVectors += 1;
      byTarget[v.target].rejected += 1;
      byCategory[v.category].rejected += 1;
    } else {
      unexpectedlyAccepted.push(`${v.id} (${v.target}/${v.category})`);
    }
  }

  return {
    totalVectors: vectors.length,
    rejectedVectors,
    unexpectedlyAccepted,
    byTarget,
    byCategory,
  };
}
