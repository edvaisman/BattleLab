import {
  ALLOWED_MISSIONS,
  classifySeedPartition,
  findForbiddenOwnKey,
  fnv1aHex,
  hasDuplicateJsonObjectKey,
  hasForbiddenControlChars,
  isAllowedSeed,
  isNonNegativeSafeInteger,
} from './challenge.js';
import { HEATMAP_LAYERS } from './heatmap.js';
import {
  getDoctrineWeightDigest,
  resolveTheaterMetaRouter,
  resolveTheaterMetaRouterV2,
  resolveTheaterMetaRouterV3Hybrid,
  resolveTheaterMetaRouterV4,
  type D84Theater,
} from './neuralModels.js';
import {
  COMMAND_ROOM_MODES,
  INTENT_PLANS,
  SEED_D190_MAX,
  SEED_D190_MIN,
  SEED_MAX,
  SEED_MIN,
  TRUE_SYMMETRIC_ARENA_IDS,
  type AarExportBundle,
  type AarExportHeatmapSummary,
  type AarExportHighlight,
  type AarReport,
  type AiDoctrine,
  type CommandRoomMode,
  type HeatmapLayer,
  type IntentPlanId,
  type MessageSeverity,
  type RefusalGateMode,
  type ResolvedDoctrineId,
  type SideSummaryView,
  type TacticalHeatmapGrid,
} from './types.js';

export const MAX_AAR_EXPORT_BYTES = 65_536;
const MAX_HIGHLIGHTS = 20;
const MAX_STRING_LEN = 240;
const MAX_HEATMAP_CELLS = 32 * 24; // Max supported grid dimensions in heatmap.ts
const MAX_ELAPSED_SECONDS = 1_000_000;
const MAX_AI_LATENCY_MS = 60_000;
const MAX_SOLDIERS_SAVED = 100_000;
const SAFE_STATE_HASH_RE = /^[0-9a-zA-Z_-]{1,64}$/;
const CONTROL_STRIP_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g;

const VALID_MODES = new Set<string>(COMMAND_ROOM_MODES.map((m) => m.id));
const VALID_MISSIONS = new Set<string>(ALLOWED_MISSIONS);
const VALID_PLANS = new Set<string>(INTENT_PLANS.map((p) => p.id));
const VALID_OUTCOMES = new Set<string>(['ongoing', 'victory', 'defeat', 'draw']);
const VALID_SEVERITIES = new Set<string>(['order', 'contact', 'intel', 'system', 'outcome']);
const VALID_HEATMAP_LAYERS = new Set<string>(HEATMAP_LAYERS);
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
const VALID_RESOLVED_DOCTRINES = new Set<string>([
  'scripted',
  'neural_nemesis',
  'distilled_v3',
  'attention_v2',
  'attention_memory_v3',
  'rules_baseline',
]);
const VALID_WEIGHT_DIGESTS = new Set<string>([
  'scripted_0p',
  'rules_baseline_0p',
  'e308baf28fcbdb1f',
  'a702d73db6a57f5f',
  '03471acd56ab9389',
  '92ebc3f5edb62f6b',
]);
const VALID_REFUSAL_GATE_MODES = new Set<string>(['rules', 'mlp_v4']);

const UTF8_ENCODER = new TextEncoder();

function utf8ByteLength(value: string): number {
  return UTF8_ENCODER.encode(value).byteLength;
}

function modeToTheater(mode: CommandRoomMode): D84Theater {
  if (mode === 'rescue') return 'river_crossing';
  if (mode === 'campaign' || mode === 'puzzle') return 'supply_lines';
  return 'contested_ridge';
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

function escapeHtmlForMarkdown(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeMarkdownInline(raw: string): string {
  const cleaned = raw.replace(CONTROL_STRIP_RE, '').replace(/[\r\n]+/g, ' ');
  return escapeHtmlForMarkdown(cleaned).replace(/`/g, "'");
}

function sanitizeMarkdownBlock(raw: string): string {
  return escapeHtmlForMarkdown(raw.replace(CONTROL_STRIP_RE, '').replace(/\r/g, '')).replace(/`/g, "'");
}

function canonicalAarCore(bundle: Omit<AarExportBundle, 'checksum'>): string {
  const base: Record<string, unknown> = {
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
  if (bundle.aiDoctrine !== undefined) base.aiDoctrine = bundle.aiDoctrine;
  if (bundle.resolvedDoctrine !== undefined) base.resolvedDoctrine = bundle.resolvedDoctrine;
  if (bundle.resolvedWeightDigest !== undefined) base.resolvedWeightDigest = bundle.resolvedWeightDigest;
  if (bundle.refusalGateMode !== undefined) base.refusalGateMode = bundle.refusalGateMode;
  if (bundle.refusalCount !== undefined) base.refusalCount = bundle.refusalCount;
  if (bundle.lastAiDecisionLatencyMs !== undefined) {
    base.lastAiDecisionLatencyMs = Math.round(bundle.lastAiDecisionLatencyMs * 1000) / 1000;
  }
  if (bundle.estimatedSoldiersSaved !== undefined) base.estimatedSoldiersSaved = bundle.estimatedSoldiersSaved;
  return JSON.stringify(base);
}

export interface AarExportMeta {
  replayFrameCount?: number;
  heatmap?: TacticalHeatmapGrid | null;
}

export function buildAarExportBundle(report: AarReport, meta: AarExportMeta = {}): AarExportBundle {
  const partition = classifySeedPartition(report.seed);
  const hm = meta.heatmap;
  const heatmapSummary: AarExportHeatmapSummary = hm
    ? {
        layer: hm.layer,
        contestedCells: hm.contestedCells,
        friendlyControlledCells: hm.friendlyControlledCells,
        enemyControlledCells: hm.enemyControlledCells,
        hash: hm.hash,
      }
    : {
        layer: 'off',
        contestedCells: 0,
        friendlyControlledCells: 0,
        enemyControlledCells: 0,
        hash: '00000000',
      };

  const highlights: AarExportHighlight[] = report.highlights.slice(0, MAX_HIGHLIGHTS).map((h) => ({
    tick: Math.max(0, Math.round(h.tick)),
    simTimeLabel: h.simTimeLabel.slice(0, 32),
    severity: h.severity,
    source: h.source.slice(0, 48),
    text: h.text.slice(0, MAX_STRING_LEN),
  }));

  const core: Omit<AarExportBundle, 'checksum'> = {
    v: 1,
    kind: 'battlelab-command-room-v3-aar',
    mode: report.mode,
    seed: report.seed,
    partition,
    missionId: report.missionId,
    outcome: report.outcome,
    activeSide: report.activeSide,
    elapsedTicks: Number.isFinite(report.elapsedTicks) ? Math.max(0, Math.round(report.elapsedTicks)) : 0,
    elapsedSeconds: Number.isFinite(report.elapsedSeconds)
      ? Math.min(MAX_ELAPSED_SECONDS, Math.max(0, Math.round(report.elapsedSeconds * 100) / 100))
      : 0,
    intentPlan: report.intentPlan,
    spectatorUsed: Boolean(report.spectatorUsed),
    decisionsIssued: Number.isFinite(report.decisionsIssued) ? Math.max(0, Math.round(report.decisionsIssued)) : 0,
    stateHash: String(report.stateHash).slice(0, 64),
    fogSafeReplayFrames: Number.isFinite(meta.replayFrameCount ?? 0)
      ? Math.max(0, Math.round(meta.replayFrameCount ?? 0))
      : 0,
    heatmapSummary,
    sides: [
      { ...report.sides[0] },
      { ...report.sides[1] },
    ],
    highlights,
    modeSummary: report.modeSummary.slice(0, MAX_STRING_LEN),
    ...(report.aiDoctrine !== undefined ? { aiDoctrine: report.aiDoctrine } : {}),
    ...(report.resolvedDoctrine !== undefined ? { resolvedDoctrine: report.resolvedDoctrine } : {}),
    ...(report.resolvedWeightDigest !== undefined ? { resolvedWeightDigest: report.resolvedWeightDigest } : {}),
    ...(report.refusalGateMode !== undefined ? { refusalGateMode: report.refusalGateMode } : {}),
    ...(report.refusalCount !== undefined
      ? {
          refusalCount: Number.isFinite(report.refusalCount)
            ? Math.min(10_000, Math.max(0, Math.round(report.refusalCount)))
            : 0,
        }
      : {}),
    ...(report.lastAiDecisionLatencyMs !== undefined
      ? {
          lastAiDecisionLatencyMs: Number.isFinite(report.lastAiDecisionLatencyMs)
            ? Math.min(MAX_AI_LATENCY_MS, Math.max(0, Math.round(report.lastAiDecisionLatencyMs * 1000) / 1000))
            : 0,
        }
      : {}),
    ...(report.estimatedSoldiersSaved !== undefined
      ? {
          estimatedSoldiersSaved: Number.isFinite(report.estimatedSoldiersSaved)
            ? Math.min(MAX_SOLDIERS_SAVED, Math.max(0, Math.round(report.estimatedSoldiersSaved)))
            : 0,
        }
      : {}),
  };

  return {
    ...core,
    checksum: fnv1aHex(canonicalAarCore(core)),
  };
}

export function exportAarJson(report: AarReport, meta: AarExportMeta = {}): string {
  return JSON.stringify(buildAarExportBundle(report, meta));
}

export function exportAarMarkdown(report: AarReport, meta: AarExportMeta = {}): string {
  const bundle = buildAarExportBundle(report, meta);
  const own = bundle.sides[bundle.activeSide];
  const opp = bundle.sides[bundle.activeSide === 0 ? 1 : 0];
  const lines: string[] = [
    `# BattleLab Command Room v3 — After-Action Report`,
    ``,
    `- **Desk Version**: \`Command Room v3.16 (post-Command Room v3.5 / Command Room v3.4 / Command Room v3.3 / Command Room v3.2 / Command Room v3.1 hardened)\``,
    `- **Mode**: \`${bundle.mode}\` (${bundle.missionId})`,
    `- **Outcome**: **${bundle.outcome.toUpperCase()}**`,
    `- **Seed**: \`${bundle.seed}\` (\`${bundle.partition}\`)`,
    `- **Intent Plan**: \`${bundle.intentPlan}\``,
    `- **AI Doctrine**: \`${sanitizeMarkdownInline(bundle.aiDoctrine ?? 'scripted')}\``,
    ...(bundle.resolvedDoctrine !== undefined
      ? [`- **Resolved Doctrine**: \`${sanitizeMarkdownInline(bundle.resolvedDoctrine)}\` (digest: \`${sanitizeMarkdownInline(bundle.resolvedWeightDigest ?? 'unknown')}\`)`]
      : []),
    `- **Refusal Gate**: \`${sanitizeMarkdownInline(bundle.refusalGateMode ?? 'rules')}\` (refusals: ${bundle.refusalCount ?? 0})`,
    `- **Elapsed**: ${bundle.elapsedTicks} ticks (${bundle.elapsedSeconds.toFixed(2)}s)`,
    `- **Decisions Issued**: ${bundle.decisionsIssued}`,
    `- **Spectator Used**: ${bundle.spectatorUsed ? 'Yes' : 'No (Fog-Safe)'}`,
    `- **Replay Frames Recorded**: ${bundle.fogSafeReplayFrames}`,
    `- **State Hash**: \`${sanitizeMarkdownInline(bundle.stateHash)}\``,
    `- **FNV-1a Checksum**: \`${bundle.checksum}\``,
    ``,
    `## Mode Summary`,
    ``,
    sanitizeMarkdownBlock(bundle.modeSummary),
    ``,
    `## Force Summary`,
    ``,
    `| Side | Alive / Initial | Casualties | Routing | Kills | Avg Morale | Avg Cohesion |`,
    `| --- | --- | --- | --- | --- | --- | --- |`,
    `| Own (Side ${own.side}) | ${own.alive}/${own.initial} | ${own.casualties} | ${own.routing} | ${own.kills} | ${own.avgMorale} | ${own.avgCohesion} |`,
    `| Opp (Side ${opp.side}) | ${opp.alive}/${opp.initial} | ${opp.casualties} | ${opp.routing} | ${opp.kills} | ${opp.avgMorale} | ${opp.avgCohesion} |`,
    ``,
    `## Tactical Heatmap Summary`,
    ``,
    `- **Layer**: \`${bundle.heatmapSummary.layer}\``,
    `- **Friendly Controlled Cells**: ${bundle.heatmapSummary.friendlyControlledCells}`,
    `- **Enemy Controlled Cells**: ${bundle.heatmapSummary.enemyControlledCells}`,
    `- **Contested Cells**: ${bundle.heatmapSummary.contestedCells}`,
    `- **Heatmap Hash**: \`${bundle.heatmapSummary.hash}\``,
    ``,
    `## Key Dispatches`,
    ``,
  ];

  if (bundle.highlights.length === 0) {
    lines.push(`- _No dispatches recorded._`);
  } else {
    for (const h of bundle.highlights) {
      lines.push(
        `- **[${sanitizeMarkdownInline(h.simTimeLabel)} · tick ${h.tick}] ${sanitizeMarkdownInline(h.source)}** (${h.severity}): ${sanitizeMarkdownInline(h.text)}`,
      );
    }
  }
  lines.push(``);
  return lines.join('\n');
}

function validateSideSummary(raw: unknown, expectedSide: 0 | 1): SideSummaryView | null {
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
    avgCohesion: Math.round(s.avgCohesion * 1000) / 1000,
  };
}

export function verifyAarJson(
  raw: string,
): { ok: true; bundle: AarExportBundle } | { ok: false; error: string } {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'AAR bundle must be a JSON string.' };
  }
  if (raw.length > MAX_AAR_EXPORT_BYTES || utf8ByteLength(raw) > MAX_AAR_EXPORT_BYTES) {
    return { ok: false, error: `AAR bundle exceeds maximum allowed length (${MAX_AAR_EXPORT_BYTES} bytes).` };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: false, error: 'Paste an AAR JSON bundle to verify.' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { ok: false, error: 'AAR bundle is not valid JSON.' };
  }
  if (hasDuplicateJsonObjectKey(trimmed)) {
    return { ok: false, error: 'AAR bundle contains duplicate JSON object keys.' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'AAR bundle must be a JSON object.' };
  }

  const forbiddenKey = findForbiddenOwnKey(parsed);
  if (forbiddenKey) {
    return { ok: false, error: `AAR bundle contains forbidden key: ${forbiddenKey}.` };
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.v !== 1 || obj.kind !== 'battlelab-command-room-v3-aar') {
    return { ok: false, error: 'Unsupported AAR bundle format or version (expected v1).' };
  }
  if (typeof obj.mode !== 'string' || !VALID_MODES.has(obj.mode)) {
    return { ok: false, error: 'AAR bundle mode is not supported.' };
  }
  if (typeof obj.seed !== 'number' || Object.is(obj.seed, -0) || !isAllowedSeed(obj.seed)) {
    return {
      ok: false,
      error: `AAR seed ${String(obj.seed)} is outside allowed D71 [${SEED_MIN}, ${SEED_MAX}] through D190 [${SEED_D190_MIN}, ${SEED_D190_MAX}] ranges.`,
    };
  }
  const expectedPartition = classifySeedPartition(obj.seed);
  if (obj.partition !== expectedPartition) {
    return { ok: false, error: 'AAR bundle seed partition mismatch.' };
  }
  if (typeof obj.missionId !== 'string' || !VALID_MISSIONS.has(obj.missionId)) {
    return { ok: false, error: 'AAR bundle missionId is not supported.' };
  }
  if (typeof obj.outcome !== 'string' || !VALID_OUTCOMES.has(obj.outcome)) {
    return { ok: false, error: 'AAR bundle outcome is invalid.' };
  }
  if (obj.activeSide !== 0 && obj.activeSide !== 1) {
    return { ok: false, error: 'AAR bundle activeSide must be 0 or 1.' };
  }
  if (!isNonNegativeSafeInteger(obj.elapsedTicks)) {
    return { ok: false, error: 'AAR bundle elapsedTicks must be a non-negative integer.' };
  }
  if (!isBoundedFiniteNumber(obj.elapsedSeconds, 0, MAX_ELAPSED_SECONDS)) {
    return { ok: false, error: `AAR bundle elapsedSeconds must be a finite number in [0, ${MAX_ELAPSED_SECONDS}].` };
  }
  if (typeof obj.intentPlan !== 'string' || !VALID_PLANS.has(obj.intentPlan)) {
    return { ok: false, error: 'AAR bundle intentPlan is not recognized.' };
  }
  if (typeof obj.spectatorUsed !== 'boolean') {
    return { ok: false, error: 'AAR bundle spectatorUsed must be a boolean.' };
  }
  if (!isNonNegativeSafeInteger(obj.decisionsIssued)) {
    return { ok: false, error: 'AAR bundle decisionsIssued must be a non-negative integer.' };
  }
  if (typeof obj.stateHash !== 'string' || !SAFE_STATE_HASH_RE.test(obj.stateHash)) {
    return { ok: false, error: 'AAR bundle stateHash is missing or invalid.' };
  }
  if (!isNonNegativeSafeInteger(obj.fogSafeReplayFrames)) {
    return { ok: false, error: 'AAR bundle fogSafeReplayFrames must be a non-negative integer.' };
  }
  if (
    typeof obj.modeSummary !== 'string' ||
    obj.modeSummary.length > MAX_STRING_LEN ||
    hasForbiddenControlChars(obj.modeSummary)
  ) {
    return { ok: false, error: 'AAR bundle modeSummary is invalid, too long, or contains control characters.' };
  }

  if (!obj.heatmapSummary || typeof obj.heatmapSummary !== 'object' || Array.isArray(obj.heatmapSummary)) {
    return { ok: false, error: 'AAR bundle heatmapSummary is missing.' };
  }
  const hmRaw = obj.heatmapSummary as Record<string, unknown>;
  if (
    typeof hmRaw.layer !== 'string' ||
    !VALID_HEATMAP_LAYERS.has(hmRaw.layer) ||
    !isNonNegativeSafeInteger(hmRaw.contestedCells) ||
    hmRaw.contestedCells > MAX_HEATMAP_CELLS ||
    !isNonNegativeSafeInteger(hmRaw.friendlyControlledCells) ||
    hmRaw.friendlyControlledCells > MAX_HEATMAP_CELLS ||
    !isNonNegativeSafeInteger(hmRaw.enemyControlledCells) ||
    hmRaw.enemyControlledCells > MAX_HEATMAP_CELLS ||
    typeof hmRaw.hash !== 'string' ||
    !/^[0-9a-f]{8}$/.test(hmRaw.hash)
  ) {
    return { ok: false, error: 'AAR bundle heatmapSummary fields are invalid.' };
  }

  if (!Array.isArray(obj.sides) || obj.sides.length !== 2) {
    return { ok: false, error: 'AAR bundle sides must be a 2-element tuple.' };
  }
  const s0 = validateSideSummary(obj.sides[0], 0);
  const s1 = validateSideSummary(obj.sides[1], 1);
  if (!s0 || !s1) {
    return { ok: false, error: 'AAR bundle side summaries violate conservation or contain invalid stats.' };
  }
  if (s0.kills > s1.initial || s1.kills > s0.initial) {
    return { ok: false, error: 'AAR bundle kills exceed opposing initial force.' };
  }

  if (!Array.isArray(obj.highlights) || obj.highlights.length > MAX_HIGHLIGHTS) {
    return { ok: false, error: `AAR bundle highlights must be an array of at most ${MAX_HIGHLIGHTS} items.` };
  }
  const highlights: AarExportHighlight[] = [];
  for (const item of obj.highlights) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      return { ok: false, error: 'AAR bundle highlight entry is invalid.' };
    }
    const h = item as Record<string, unknown>;
    if (
      !isNonNegativeSafeInteger(h.tick) ||
      typeof h.simTimeLabel !== 'string' ||
      h.simTimeLabel.length > 32 ||
      hasForbiddenControlChars(h.simTimeLabel) ||
      typeof h.severity !== 'string' ||
      !VALID_SEVERITIES.has(h.severity) ||
      typeof h.source !== 'string' ||
      h.source.length > 48 ||
      hasForbiddenControlChars(h.source) ||
      typeof h.text !== 'string' ||
      h.text.length > MAX_STRING_LEN ||
      hasForbiddenControlChars(h.text)
    ) {
      return { ok: false, error: 'AAR bundle highlight entry has invalid fields.' };
    }
    highlights.push({
      tick: h.tick,
      simTimeLabel: h.simTimeLabel,
      severity: h.severity as MessageSeverity,
      source: h.source,
      text: h.text,
    });
  }

  if (obj.aiDoctrine !== undefined && (typeof obj.aiDoctrine !== 'string' || !VALID_AI_DOCTRINES.has(obj.aiDoctrine))) {
    return {
      ok: false,
      error: 'AAR bundle aiDoctrine must be "scripted", "neural_nemesis", "distilled_v3", "attention_v2", "attention_memory_v3", "theater_meta_router_v1", "theater_meta_router_v2", "theater_meta_router_v3_hybrid", or "theater_meta_router_v4".',
    };
  }
  if (
    obj.resolvedDoctrine !== undefined &&
    (typeof obj.resolvedDoctrine !== 'string' || !VALID_RESOLVED_DOCTRINES.has(obj.resolvedDoctrine))
  ) {
    return { ok: false, error: 'AAR bundle resolvedDoctrine is not recognized.' };
  }
  if (
    obj.resolvedWeightDigest !== undefined &&
    (typeof obj.resolvedWeightDigest !== 'string' ||
      hasForbiddenControlChars(obj.resolvedWeightDigest) ||
      !VALID_WEIGHT_DIGESTS.has(obj.resolvedWeightDigest))
  ) {
    return { ok: false, error: 'AAR bundle resolvedWeightDigest is invalid or unrecognized.' };
  }
  if (
    obj.aiDoctrine !== undefined &&
    (obj.resolvedDoctrine !== undefined || obj.resolvedWeightDigest !== undefined)
  ) {
    const theater = modeToTheater(obj.mode as CommandRoomMode);
    const matchesRoute = (expectedDoc: string, expectedDigest: string): boolean =>
      (obj.resolvedDoctrine === undefined || obj.resolvedDoctrine === expectedDoc) &&
      (obj.resolvedWeightDigest === undefined || obj.resolvedWeightDigest === expectedDigest);

    let routeValid = false;
    if (obj.aiDoctrine === 'theater_meta_router_v1') {
      const r = resolveTheaterMetaRouter(theater);
      routeValid = matchesRoute(r.resolvedDoctrine, r.weightDigest);
    } else if (obj.aiDoctrine === 'theater_meta_router_v2') {
      const r = resolveTheaterMetaRouterV2(theater);
      routeValid = matchesRoute(r.resolvedDoctrine, r.weightDigest);
    } else if (obj.aiDoctrine === 'theater_meta_router_v3_hybrid') {
      const keys: string[] = [theater, ...TRUE_SYMMETRIC_ARENA_IDS];
      routeValid = keys.some((k) => {
        const r = resolveTheaterMetaRouterV3Hybrid(k);
        return matchesRoute(r.resolvedDoctrine, r.weightDigest);
      });
    } else if (obj.aiDoctrine === 'theater_meta_router_v4') {
      const keys: string[] = [theater, ...TRUE_SYMMETRIC_ARENA_IDS];
      routeValid = keys.some((k) => {
        const r = resolveTheaterMetaRouterV4(k);
        return matchesRoute(r.resolvedDoctrine, r.weightDigest);
      });
    } else {
      routeValid = matchesRoute(obj.aiDoctrine, getDoctrineWeightDigest(obj.aiDoctrine, theater));
    }
    if (!routeValid) {
      return { ok: false, error: 'AAR bundle cross-doctrine/resolvedWeightDigest spoof detected.' };
    }
  }
  if (
    obj.refusalGateMode !== undefined &&
    (typeof obj.refusalGateMode !== 'string' || !VALID_REFUSAL_GATE_MODES.has(obj.refusalGateMode))
  ) {
    return { ok: false, error: 'AAR bundle refusalGateMode must be "rules" or "mlp_v4".' };
  }
  if (obj.refusalCount !== undefined && (!isNonNegativeSafeInteger(obj.refusalCount) || obj.refusalCount > 10_000)) {
    return { ok: false, error: 'AAR bundle refusalCount must be a bounded non-negative integer.' };
  }
  if (
    obj.lastAiDecisionLatencyMs !== undefined &&
    !isBoundedFiniteNumber(obj.lastAiDecisionLatencyMs, 0, MAX_AI_LATENCY_MS)
  ) {
    return {
      ok: false,
      error: `AAR bundle lastAiDecisionLatencyMs must be a finite number in [0, ${MAX_AI_LATENCY_MS}].`,
    };
  }
  if (
    obj.estimatedSoldiersSaved !== undefined &&
    (!isNonNegativeSafeInteger(obj.estimatedSoldiersSaved) || obj.estimatedSoldiersSaved > MAX_SOLDIERS_SAVED)
  ) {
    return {
      ok: false,
      error: `AAR bundle estimatedSoldiersSaved must be a non-negative integer in [0, ${MAX_SOLDIERS_SAVED}].`,
    };
  }

  if (typeof obj.checksum !== 'string' || !/^[0-9a-f]{8}$/.test(obj.checksum)) {
    return { ok: false, error: 'AAR bundle checksum is missing or malformed.' };
  }

  const core: Omit<AarExportBundle, 'checksum'> = {
    v: 1,
    kind: 'battlelab-command-room-v3-aar',
    mode: obj.mode as CommandRoomMode,
    seed: obj.seed,
    partition: expectedPartition,
    missionId: obj.missionId,
    outcome: obj.outcome as AarExportBundle['outcome'],
    activeSide: obj.activeSide,
    elapsedTicks: obj.elapsedTicks,
    elapsedSeconds: Math.round(obj.elapsedSeconds * 100) / 100,
    intentPlan: obj.intentPlan as IntentPlanId,
    spectatorUsed: obj.spectatorUsed,
    decisionsIssued: obj.decisionsIssued,
    stateHash: obj.stateHash,
    fogSafeReplayFrames: obj.fogSafeReplayFrames,
    heatmapSummary: {
      layer: hmRaw.layer as HeatmapLayer,
      contestedCells: hmRaw.contestedCells,
      friendlyControlledCells: hmRaw.friendlyControlledCells,
      enemyControlledCells: hmRaw.enemyControlledCells,
      hash: hmRaw.hash,
    },
    sides: [s0, s1],
    highlights,
    modeSummary: obj.modeSummary,
    ...(obj.aiDoctrine !== undefined ? { aiDoctrine: obj.aiDoctrine as AiDoctrine } : {}),
    ...(obj.resolvedDoctrine !== undefined ? { resolvedDoctrine: obj.resolvedDoctrine as ResolvedDoctrineId } : {}),
    ...(obj.resolvedWeightDigest !== undefined ? { resolvedWeightDigest: obj.resolvedWeightDigest as string } : {}),
    ...(obj.refusalGateMode !== undefined ? { refusalGateMode: obj.refusalGateMode as RefusalGateMode } : {}),
    ...(obj.refusalCount !== undefined ? { refusalCount: obj.refusalCount } : {}),
    ...(obj.lastAiDecisionLatencyMs !== undefined
      ? { lastAiDecisionLatencyMs: Math.round(obj.lastAiDecisionLatencyMs * 1000) / 1000 }
      : {}),
    ...(obj.estimatedSoldiersSaved !== undefined ? { estimatedSoldiersSaved: obj.estimatedSoldiersSaved } : {}),
  };

  const expectedChecksum = fnv1aHex(canonicalAarCore(core));
  if (obj.checksum !== expectedChecksum) {
    return { ok: false, error: 'AAR bundle checksum mismatch (bundle tampered or corrupted).' };
  }

  return {
    ok: true,
    bundle: {
      ...core,
      checksum: obj.checksum,
    },
  };
}
