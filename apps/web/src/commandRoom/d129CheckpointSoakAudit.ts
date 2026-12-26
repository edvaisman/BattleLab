import {
  buildAarExportBundle,
  exportAarJson,
  verifyAarJson,
} from './aarExport.js';
import {
  buildCheckpointPayload,
  MAX_CHECKPOINT_BYTES,
  verifyCheckpointJson,
} from './checkpoint.js';
import { fnv1aHex } from './challenge.js';
import { CommandRoomSession } from './engine.js';
import { renderTelemetryStrip } from './render.js';
import {
  SEED_D129_DEFAULT,
  type AiDoctrine,
  type CheckpointCommand,
  type CheckpointPayload,
  type CommandRoomMode,
  type CommandRoomState,
  type IntentPlanId,
} from './types.js';

export const D129_DOCTRINES: readonly AiDoctrine[] = [
  'scripted',
  'neural_nemesis',
  'distilled_v3',
  'attention_v2',
  'attention_memory_v3',
  'theater_meta_router_v1',
];

export const D129_DOCTRINE_LABELS: Readonly<Record<AiDoctrine, string>> = {
  scripted: 'rules_baseline (scripted)',
  neural_nemesis: 'neural_nemesis (v1)',
  distilled_v3: 'distilled_45k_v3',
  attention_v2: 'attention_v2',
  attention_memory_v3: 'attention_v3',
  theater_meta_router_v1: 'theater_meta_router_v1',
  theater_meta_router_v2: 'theater_meta_router_v2',
  theater_meta_router_v3_hybrid: 'theater_meta_router_v3_hybrid',
  theater_meta_router_v4: 'theater_meta_router_v4',
};

export const D129_HOP_TICKS = [20, 40, 60, 80, 100, 120, 140, 160, 180, 200] as const;

export interface D129HopSample {
  hop: number;
  tick: number;
  payloadBytes: number;
  commandCount: number;
  serializeMs: number;
  verifyMs: number;
  importMs: number;
  rssMB: number;
  heapUsedMB: number;
}

export interface D129DoctrineSoakResult {
  doctrine: AiDoctrine;
  label: string;
  seed: number;
  mode: CommandRoomMode;
  hopsCompleted: number;
  finalTick: number;
  controlStateHash: string;
  soakStateHash: string;
  stateHashMatch: boolean;
  controlAarChecksum: string;
  soakAarChecksum: string;
  aarChecksumMatch: boolean;
  resolvedDoctrine: string;
  resolvedWeightDigest: string;
  routeMatch: boolean;
  conservationOk: boolean;
  pass: boolean;
  minPayloadBytes: number;
  maxPayloadBytes: number;
  payloadGrowthBytes: number;
  avgSerializeMs: number;
  avgVerifyMs: number;
  avgImportMs: number;
  totalSerializeMs: number;
  totalImportMs: number;
  startRssMB: number;
  peakRssMB: number;
  endRssMB: number;
  rssGrowthMB: number;
  maxHeapUsedMB: number;
  hops: D129HopSample[];
}

export interface D129SoakReport {
  doctrinesTested: number;
  doctrinesPassed: number;
  totalHopsExecuted: number;
  allBitExact: boolean;
  globalPeakRssMB: number;
  globalMaxPayloadBytes: number;
  unboundedMemoryGrowth: boolean;
  results: D129DoctrineSoakResult[];
}

export interface D129FuzzVector {
  category:
    | 'checkpoint-malformed-and-size'
    | 'checkpoint-seed-and-partition'
    | 'checkpoint-conservation-and-bounds'
    | 'checkpoint-proto-pollution'
    | 'checkpoint-cross-doctrine-spoof'
    | 'checkpoint-mid-hop-command-log'
    | 'checkpoint-tick-rollback-replay'
    | 'checkpoint-checksum-and-bidi'
    | 'aar-router-and-tamper'
    | 'telemetry-xss-and-bounds';
  label: string;
  run: () => { rejected: boolean; reason?: string };
}

export interface D129FuzzSummary {
  totalVectors: number;
  rejectedVectors: number;
  unexpectedlyAccepted: number;
  uncaughtCrashes: number;
  byCategory: Record<string, { total: number; rejected: number }>;
  failures: string[];
}

const UTF8_ENCODER = new TextEncoder();

function utf8Bytes(s: string): number {
  return UTF8_ENCODER.encode(s).byteLength;
}

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function sampleMemoryMB(): { rssMB: number; heapUsedMB: number } {
  if (typeof process !== 'undefined' && typeof process.memoryUsage === 'function') {
    const m = process.memoryUsage();
    return {
      rssMB: Math.round((m.rss / (1024 * 1024)) * 100) / 100,
      heapUsedMB: Math.round((m.heapUsed / (1024 * 1024)) * 100) / 100,
    };
  }
  return { rssMB: 0, heapUsedMB: 0 };
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function resignCheckpoint(
  cp: Omit<CheckpointPayload, 'v' | 'kind' | 'partition' | 'totalInitial' | 'totalAlive' | 'totalCasualties' | 'checksum'>,
): string {
  return JSON.stringify(buildCheckpointPayload(cp));
}

function toResignInput(
  cp: CheckpointPayload,
): Omit<CheckpointPayload, 'v' | 'kind' | 'partition' | 'totalInitial' | 'totalAlive' | 'totalCasualties' | 'checksum'> {
  return {
    mode: cp.mode,
    seed: cp.seed,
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
    simTime: cp.simTime,
    stateHash: cp.stateHash,
    sides: [cp.sides[0], cp.sides[1]],
    waypoints: cp.waypoints.map((w) => ({ x: w.x, z: w.z })),
    ...(cp.puzzleId !== undefined ? { puzzleId: cp.puzzleId } : {}),
    ...(cp.initialIntentPlan !== undefined ? { initialIntentPlan: cp.initialIntentPlan } : {}),
    commandLog: cp.commandLog.map((c) => ({ ...c })),
  };
}

function applyScheduledPlayerCommand(session: CommandRoomSession, hopIndex: number): void {
  const planCycle: readonly IntentPlanId[] = [
    'hold-crossing',
    'rescue-escort',
    'ordered-withdrawal',
  ];
  switch (hopIndex % 4) {
    case 0:
      session.addWaypoint(-20 + hopIndex * 7, -15 + hopIndex * 3);
      break;
    case 1:
      session.applyIntentPlan(planCycle[hopIndex % planCycle.length]);
      break;
    case 2:
      session.addWaypoint(18 - hopIndex * 2, 12 + hopIndex * 4);
      break;
    case 3:
      session.clearWaypoints();
      session.applyIntentPlan(planCycle[(hopIndex + 1) % planCycle.length]);
      break;
  }
}

function checkSidesConserved(state: CommandRoomState): boolean {
  const [s0, s1] = state.aar.sides;
  return (
    s0.alive + s0.casualties + s0.withdrawn === s0.initial &&
    s1.alive + s1.casualties + s1.withdrawn === s1.initial &&
    s0.routing <= s0.alive &&
    s1.routing <= s1.alive &&
    s0.kills <= s1.initial &&
    s1.kills <= s0.initial
  );
}

export function runD129DoctrineTenHopSoak(
  doctrine: AiDoctrine,
  seed: number,
  mode: CommandRoomMode = 'standard',
): D129DoctrineSoakResult {
  // 1. Continuous 200-tick control battle with identical mid-battle commands
  const control = new CommandRoomSession({ mode, seed, aiDoctrine: doctrine, spectator: false });
  for (let hop = 0; hop < D129_HOP_TICKS.length; hop++) {
    control.stepTicks(10);
    applyScheduledPlayerCommand(control, hop);
    control.stepTicks(10);
  }
  const normalizeDeterministicAar = (aar: CommandRoomState['aar']): CommandRoomState['aar'] => ({
    ...aar,
    lastAiDecisionLatencyMs: undefined,
    highlights: aar.highlights.map((h) => ({
      ...h,
      text: h.text.replace(/\b\d+\.\d+ms\)/g, '0.00ms)'),
    })),
  });

  const ctrlState = control.getState();
  const ctrlRawAarJson = exportAarJson(ctrlState.aar);
  const ctrlAarObj = JSON.parse(exportAarJson(normalizeDeterministicAar(ctrlState.aar))) as {
    checksum: string;
  };
  const ctrlAarValid = verifyAarJson(ctrlRawAarJson).ok;

  // 2. 10-hop sequential export -> serialize -> parse -> verify -> import -> resume battle
  let active = new CommandRoomSession({ mode, seed, aiDoctrine: doctrine, spectator: false });
  const startMem = sampleMemoryMB();
  let peakRssMB = startMem.rssMB;
  let maxHeapUsedMB = startMem.heapUsedMB;
  const hops: D129HopSample[] = [];
  let hopsCompleted = 0;

  for (let hop = 0; hop < D129_HOP_TICKS.length; hop++) {
    active.stepTicks(10);
    applyScheduledPlayerCommand(active, hop);
    active.stepTicks(10);

    const t0 = nowMs();
    const exportedJson = active.exportCheckpoint();
    const t1 = nowMs();

    const parsedCheck = verifyCheckpointJson(exportedJson);
    const t2 = nowMs();
    if (!parsedCheck.ok) {
      throw new Error(
        `D129 soak verify failed for ${doctrine} at hop ${hop + 1} (tick ${D129_HOP_TICKS[hop]}): ${parsedCheck.error}`,
      );
    }

    const nextSession = new CommandRoomSession({ mode, seed, aiDoctrine: doctrine, spectator: false });
    const imported = nextSession.importCheckpoint(exportedJson);
    const t3 = nowMs();
    if (!imported.ok) {
      throw new Error(
        `D129 soak import failed for ${doctrine} at hop ${hop + 1} (tick ${D129_HOP_TICKS[hop]}): ${imported.error}`,
      );
    }

    active = nextSession;
    hopsCompleted += 1;

    const mem = sampleMemoryMB();
    if (mem.rssMB > peakRssMB) peakRssMB = mem.rssMB;
    if (mem.heapUsedMB > maxHeapUsedMB) maxHeapUsedMB = mem.heapUsedMB;

    hops.push({
      hop: hop + 1,
      tick: D129_HOP_TICKS[hop],
      payloadBytes: utf8Bytes(exportedJson),
      commandCount: parsedCheck.payload.commandLog.length,
      serializeMs: round3(t1 - t0),
      verifyMs: round3(t2 - t1),
      importMs: round3(t3 - t2),
      rssMB: mem.rssMB,
      heapUsedMB: mem.heapUsedMB,
    });
  }

  const endMem = sampleMemoryMB();
  if (endMem.rssMB > peakRssMB) peakRssMB = endMem.rssMB;
  if (endMem.heapUsedMB > maxHeapUsedMB) maxHeapUsedMB = endMem.heapUsedMB;

  const soakState = active.getState();
  const soakRawAarJson = exportAarJson(soakState.aar);
  const soakAarObj = JSON.parse(exportAarJson(normalizeDeterministicAar(soakState.aar))) as {
    checksum: string;
  };
  const soakAarValid = verifyAarJson(soakRawAarJson).ok;

  const stateHashMatch =
    soakState.snapshot.tick === ctrlState.snapshot.tick &&
    soakState.aar.stateHash === ctrlState.aar.stateHash;
  const aarChecksumMatch = ctrlAarValid && soakAarValid && soakAarObj.checksum === ctrlAarObj.checksum;
  const routeMatch =
    soakState.resolvedDoctrine === ctrlState.resolvedDoctrine &&
    soakState.resolvedWeightDigest === ctrlState.resolvedWeightDigest;
  const conservationOk = checkSidesConserved(ctrlState) && checkSidesConserved(soakState);

  const bytes = hops.map((h) => h.payloadBytes);
  const minPayloadBytes = Math.min(...bytes);
  const maxPayloadBytes = Math.max(...bytes);
  const totalSerializeMs = round3(hops.reduce((acc, h) => acc + h.serializeMs, 0));
  const totalVerifyMs = round3(hops.reduce((acc, h) => acc + h.verifyMs, 0));
  const totalImportMs = round3(hops.reduce((acc, h) => acc + h.importMs, 0));

  return {
    doctrine,
    label: D129_DOCTRINE_LABELS[doctrine],
    seed,
    mode,
    hopsCompleted,
    finalTick: soakState.snapshot.tick,
    controlStateHash: ctrlState.aar.stateHash,
    soakStateHash: soakState.aar.stateHash,
    stateHashMatch,
    controlAarChecksum: ctrlAarObj.checksum,
    soakAarChecksum: soakAarObj.checksum,
    aarChecksumMatch,
    resolvedDoctrine: soakState.resolvedDoctrine,
    resolvedWeightDigest: soakState.resolvedWeightDigest,
    routeMatch,
    conservationOk,
    pass: hopsCompleted === 10 && stateHashMatch && aarChecksumMatch && routeMatch && conservationOk,
    minPayloadBytes,
    maxPayloadBytes,
    payloadGrowthBytes: maxPayloadBytes - minPayloadBytes,
    avgSerializeMs: round3(totalSerializeMs / hops.length),
    avgVerifyMs: round3(totalVerifyMs / hops.length),
    avgImportMs: round3(totalImportMs / hops.length),
    totalSerializeMs,
    totalImportMs,
    startRssMB: startMem.rssMB,
    peakRssMB,
    endRssMB: endMem.rssMB,
    rssGrowthMB: Math.round((endMem.rssMB - startMem.rssMB) * 100) / 100,
    maxHeapUsedMB,
    hops,
  };
}

export function runD129TenHopSoak(
  baseSeed: number = SEED_D129_DEFAULT,
  mode: CommandRoomMode = 'standard',
): D129SoakReport {
  const results: D129DoctrineSoakResult[] = [];
  for (let i = 0; i < D129_DOCTRINES.length; i++) {
    results.push(runD129DoctrineTenHopSoak(D129_DOCTRINES[i], baseSeed + i, mode));
  }

  const globalPeakRssMB = Math.max(...results.map((r) => r.peakRssMB));
  const globalMaxPayloadBytes = Math.max(...results.map((r) => r.maxPayloadBytes));
  const maxRssGrowth = Math.max(...results.map((r) => r.rssGrowthMB));
  const unboundedMemoryGrowth = globalMaxPayloadBytes > MAX_CHECKPOINT_BYTES || maxRssGrowth > 256;

  return {
    doctrinesTested: results.length,
    doctrinesPassed: results.filter((r) => r.pass).length,
    totalHopsExecuted: results.reduce((acc, r) => acc + r.hopsCompleted, 0),
    allBitExact: results.every((r) => r.pass),
    globalPeakRssMB,
    globalMaxPayloadBytes,
    unboundedMemoryGrowth,
    results,
  };
}

export function buildD129FuzzVectors(seed: number = SEED_D129_DEFAULT): D129FuzzVector[] {
  const vectors: D129FuzzVector[] = [];

  // Create a rich mid-battle session at tick 60 with multiple commands for hop/replay fuzzing
  const sess = new CommandRoomSession({
    seed,
    mode: 'standard',
    aiDoctrine: 'theater_meta_router_v1',
  });
  sess.stepTicks(10);
  sess.addWaypoint(10, -5);
  sess.stepTicks(10);
  const hop20Json = sess.exportCheckpoint();
  const hop20Cp = JSON.parse(hop20Json) as CheckpointPayload;

  sess.stepTicks(10);
  sess.applyIntentPlan('rescue-escort');
  sess.stepTicks(10);
  sess.addWaypoint(-15, 8);
  sess.stepTicks(10);
  sess.applyIntentPlan('ordered-withdrawal');
  sess.stepTicks(10);

  const baseState: CommandRoomState = sess.getState();
  const baseCpJson = sess.exportCheckpoint();
  const baseCp = JSON.parse(baseCpJson) as CheckpointPayload;
  const baseCpRaw = baseCp as unknown as Record<string, unknown>;
  const baseAarBundle = buildAarExportBundle(baseState.aar);
  const baseAarJson = exportAarJson(baseState.aar);

  const verifyTarget = new CommandRoomSession({
    seed,
    mode: 'standard',
    aiDoctrine: 'theater_meta_router_v1',
  });

  const safeVerifyCp = (raw: string): { rejected: boolean; reason?: string } => {
    try {
      const res = verifyCheckpointJson(raw);
      return { rejected: !res.ok, reason: res.ok ? 'accepted' : res.error };
    } catch (err) {
      return {
        rejected: false,
        reason: `uncaught-throw:${err instanceof Error ? err.message : String(err)}`,
      };
    }
  };

  const safeImportCp = (raw: string): { rejected: boolean; reason?: string } => {
    try {
      const res = verifyTarget.importCheckpoint(raw);
      return { rejected: !res.ok, reason: res.ok ? 'accepted' : res.error };
    } catch (err) {
      return {
        rejected: false,
        reason: `uncaught-throw:${err instanceof Error ? err.message : String(err)}`,
      };
    }
  };

  const safeVerifyAar = (raw: string): { rejected: boolean; reason?: string } => {
    try {
      const res = verifyAarJson(raw);
      return { rejected: !res.ok, reason: res.ok ? 'accepted' : res.error };
    } catch (err) {
      return {
        rejected: false,
        reason: `uncaught-throw:${err instanceof Error ? err.message : String(err)}`,
      };
    }
  };

  // 1. Malformed JSON, wrong types, oversized ASCII & multi-byte UTF-8 payloads (16 vectors)
  const malformedInputs = [
    '',
    '   ',
    '{',
    '[]',
    'null',
    '123',
    '"hello"',
    'true',
    '{"v":2,"kind":"battlelab-command-room-v35-checkpoint"}',
    '{"v":1,"kind":"wrong-kind"}',
    'x'.repeat(MAX_CHECKPOINT_BYTES + 1),
    'x'.repeat(MAX_CHECKPOINT_BYTES + 2048),
    // Multi-byte UTF-8 bypass attempt: < MAX_CHECKPOINT_BYTES chars, > MAX_CHECKPOINT_BYTES bytes
    `{"pad":"${'é'.repeat(Math.floor(MAX_CHECKPOINT_BYTES * 0.6))}"}`,
    `{"pad":"${'🚀'.repeat(Math.floor(MAX_CHECKPOINT_BYTES * 0.35))}"}`,
    `{"pad":"${'界'.repeat(Math.floor(MAX_CHECKPOINT_BYTES * 0.45))}"}`,
    baseCpJson.slice(0, Math.floor(baseCpJson.length / 2)),
  ];
  for (let i = 0; i < malformedInputs.length; i++) {
    vectors.push({
      category: 'checkpoint-malformed-and-size',
      label: `malformed:${i}`,
      run: () => safeVerifyCp(malformedInputs[i]),
    });
  }

  // 2. Seed & partition attacks including Astra 67M–69.99M & D125/D129 boundaries (16 vectors)
  const badSeeds: unknown[] = [
    67_000_000,
    68_500_000,
    69_999_999,
    192_999_999,
    194_000_000,
    196_999_999,
    198_000_000,
    0,
    -1,
    1.5,
    '197100001',
    null,
    1e12,
    Number.MAX_SAFE_INTEGER,
    Number.MIN_SAFE_INTEGER,
  ];
  for (const s of badSeeds) {
    vectors.push({
      category: 'checkpoint-seed-and-partition',
      label: `cp-seed:${String(s)}`,
      run: () => safeVerifyCp(JSON.stringify({ ...baseCpRaw, seed: s })),
    });
  }
  vectors.push({
    category: 'checkpoint-seed-and-partition',
    label: 'cp-partition-flip',
    run: () => safeVerifyCp(JSON.stringify({ ...baseCpRaw, partition: 'sealed' })),
  });

  // 3. Conservation, NaN/Infinity/-0 & finite bounds violations (30 vectors)
  const cpSides = baseCpRaw.sides as Array<Record<string, unknown>>;
  const sideMutators: Array<{ name: string; mutate: (cp: Record<string, unknown>) => void }> = [
    { name: 'alive-plus-1', mutate: (cp) => { (cp.sides as Array<Record<string, unknown>>)[0].alive = Number(cpSides[0].alive) + 1; } },
    { name: 'casualties-neg', mutate: (cp) => { (cp.sides as Array<Record<string, unknown>>)[0].casualties = -1; } },
    { name: 'initial-mismatch', mutate: (cp) => { (cp.sides as Array<Record<string, unknown>>)[1].initial = Number(cpSides[1].initial) + 5; } },
    { name: 'routing-gt-alive', mutate: (cp) => { (cp.sides as Array<Record<string, unknown>>)[0].routing = Number(cpSides[0].alive) + 10; } },
    { name: 'kills-gt-opp-initial', mutate: (cp) => { (cp.sides as Array<Record<string, unknown>>)[0].kills = Number(cpSides[1].initial) + 1; } },
    { name: 'morale-gt-100', mutate: (cp) => { (cp.sides as Array<Record<string, unknown>>)[0].avgMorale = 100.1; } },
    { name: 'morale-neg', mutate: (cp) => { (cp.sides as Array<Record<string, unknown>>)[0].avgMorale = -0.1; } },
    { name: 'morale-null', mutate: (cp) => { (cp.sides as Array<Record<string, unknown>>)[0].avgMorale = null; } },
    { name: 'cohesion-gt-1', mutate: (cp) => { (cp.sides as Array<Record<string, unknown>>)[0].avgCohesion = 1.01; } },
    { name: 'cohesion-neg', mutate: (cp) => { (cp.sides as Array<Record<string, unknown>>)[0].avgCohesion = -0.01; } },
    { name: 'cohesion-null', mutate: (cp) => { (cp.sides as Array<Record<string, unknown>>)[0].avgCohesion = null; } },
    { name: 'totalAlive-tamper', mutate: (cp) => { cp.totalAlive = Number(cp.totalAlive) + 1; } },
    { name: 'totalCasualties-tamper', mutate: (cp) => { cp.totalCasualties = Number(cp.totalCasualties) + 1; } },
    { name: 'totalInitial-tamper', mutate: (cp) => { cp.totalInitial = Number(cp.totalInitial) + 1; } },
    { name: 'sides-length-1', mutate: (cp) => { cp.sides = [cpSides[0]]; } },
    { name: 'sides-length-3', mutate: (cp) => { cp.sides = [cpSides[0], cpSides[1], cpSides[0]]; } },
    { name: 'tick-neg', mutate: (cp) => { cp.tick = -1; } },
    { name: 'tick-huge', mutate: (cp) => { cp.tick = 1e9; } },
    { name: 'tick-float', mutate: (cp) => { cp.tick = 20.5; } },
    { name: 'simTime-neg', mutate: (cp) => { cp.simTime = -1; } },
    { name: 'simTime-huge', mutate: (cp) => { cp.simTime = 1e9; } },
    { name: 'speed-invalid', mutate: (cp) => { cp.speed = 4; } },
    { name: 'stepTicks-low', mutate: (cp) => { cp.decisionStepTicks = 1; } },
    { name: 'stepTicks-high', mutate: (cp) => { cp.decisionStepTicks = 500; } },
    { name: 'decisionsIssued-neg', mutate: (cp) => { cp.decisionsIssued = -1; } },
    { name: 'waypoint-oob-x', mutate: (cp) => { cp.waypoints = [{ x: 99999, z: 0 }]; } },
    { name: 'waypoint-oob-z', mutate: (cp) => { cp.waypoints = [{ x: 0, z: -99999 }]; } },
    { name: 'waypoint-too-many', mutate: (cp) => { cp.waypoints = Array.from({ length: 13 }, (_, i) => ({ x: i, z: i })); } },
    { name: 'puzzleId-in-standard', mutate: (cp) => { cp.puzzleId = 'd70-v4-trimmed-depot-west'; } },
  ];
  for (const m of sideMutators) {
    vectors.push({
      category: 'checkpoint-conservation-and-bounds',
      label: `conservation:${m.name}`,
      run: () => {
        const copy = JSON.parse(baseCpJson) as Record<string, unknown>;
        m.mutate(copy);
        return safeVerifyCp(JSON.stringify(copy));
      },
    });
  }
  vectors.push({
    category: 'checkpoint-conservation-and-bounds',
    label: 'conservation:raw-nan-simTime',
    run: () => safeVerifyCp(baseCpJson.replace(/"simTime":[^,]+/, '"simTime":NaN')),
  });
  vectors.push({
    category: 'checkpoint-conservation-and-bounds',
    label: 'conservation:raw-infinity-wp',
    run: () => safeVerifyCp(baseCpJson.replace(/"waypoints":\[[^\]]*\]/, '"waypoints":[{"x":Infinity,"z":0}]')),
  });
  vectors.push({
    category: 'checkpoint-conservation-and-bounds',
    label: 'conservation:raw-neg-zero-simTime',
    run: () => safeVerifyCp(baseCpJson.replace(/"simTime":[^,]+/, '"simTime":-0')),
  });

  // 4. Prototype pollution payloads (nested, array, command-level, top-level) (21 vectors)
  const protoSnippets = [
    '{"__proto__":{"polluted":true}}',
    '{"constructor":{"prototype":{"polluted":true}}}',
    '{"prototype":{"polluted":true}}',
  ];
  for (let i = 0; i < protoSnippets.length; i++) {
    for (let j = 0; j < 5; j++) {
      vectors.push({
        category: 'checkpoint-proto-pollution',
        label: `cp-proto-top:${i}:${j}`,
        run: () => safeVerifyCp(`${baseCpJson.slice(0, -1)},"x_${j}":${protoSnippets[i]}}`),
      });
    }
    vectors.push({
      category: 'checkpoint-proto-pollution',
      label: `cp-proto-cmd:${i}`,
      run: () => {
        const injectedCmd = `[{"tick":10,"kind":"clear_waypoints","evil":${protoSnippets[i]}}]`;
        return safeVerifyCp(baseCpJson.replace(/"commandLog":\[.*\]/, `"commandLog":${injectedCmd}`));
      },
    });
    vectors.push({
      category: 'checkpoint-proto-pollution',
      label: `cp-proto-wp:${i}`,
      run: () => {
        const injectedWp = `[{"x":1,"z":2,"evil":${protoSnippets[i]}}]`;
        return safeVerifyCp(baseCpJson.replace(/"waypoints":\[[^\]]*\]/, `"waypoints":${injectedWp}`));
      },
    });
  }

  // 5. Cross-doctrine & weight-digest spoofing (RE-SIGNED with valid FNV-1a!) (54 vectors)
  const allDoctrines: readonly AiDoctrine[] = D129_DOCTRINES;
  const resolvedPairs: Array<{ resolved: CheckpointPayload['resolvedDoctrine']; digest: string }> = [
    { resolved: 'scripted', digest: 'scripted_0p' },
    { resolved: 'neural_nemesis', digest: 'e308baf28fcbdb1f' },
    { resolved: 'distilled_v3', digest: 'a702d73db6a57f5f' },
    { resolved: 'attention_v2', digest: '03471acd56ab9389' },
    { resolved: 'attention_memory_v3', digest: '92ebc3f5edb62f6b' },
    { resolved: 'rules_baseline', digest: 'rules_baseline_0p' },
  ];
  for (const d of allDoctrines) {
    for (const pair of resolvedPairs) {
      const isLegit =
        (d === 'theater_meta_router_v1' && pair.resolved === 'neural_nemesis') ||
        (d !== 'theater_meta_router_v1' && d === pair.resolved);
      if (isLegit) continue;
      vectors.push({
        category: 'checkpoint-cross-doctrine-spoof',
        label: `resigned-spoof:${d}->${pair.resolved}`,
        run: () =>
          safeVerifyCp(
            resignCheckpoint({
              ...toResignInput(baseCp),
              aiDoctrine: d,
              resolvedDoctrine: pair.resolved,
              resolvedWeightDigest: pair.digest,
            }),
          ),
      });
    }
  }
  // Bad strings in doctrine/digest fields
  const badDoctrines = [
    'theater_meta_router_v3',
    'THEATER_META_ROUTER_V1',
    'theater_meta_router_v1 ',
    'meta_router',
    'attention_memory_v4',
    '__proto__',
    '<script>alert(1)</script>',
    '',
  ];
  for (const d of badDoctrines) {
    vectors.push({
      category: 'checkpoint-cross-doctrine-spoof',
      label: `bad-aiDoctrine:${d}`,
      run: () => safeVerifyCp(JSON.stringify({ ...baseCpRaw, aiDoctrine: d })),
    });
    vectors.push({
      category: 'checkpoint-cross-doctrine-spoof',
      label: `bad-resolvedDoctrine:${d}`,
      run: () => safeVerifyCp(JSON.stringify({ ...baseCpRaw, resolvedDoctrine: d })),
    });
    vectors.push({
      category: 'checkpoint-cross-doctrine-spoof',
      label: `bad-weightDigest:${d}`,
      run: () => safeVerifyCp(JSON.stringify({ ...baseCpRaw, resolvedWeightDigest: d })),
    });
  }

  // 6. Mid-hop command-log truncation, reordering, duplication & schema tampering (26 vectors)
  const badCommands: unknown[] = [
    { tick: -1, kind: 'plan', planId: 'hold-crossing' },
    { tick: 999, kind: 'plan', planId: 'hold-crossing' },
    { tick: 10, kind: 'plan', planId: 'evil-plan' },
    { tick: 10, kind: 'waypoint', x: 50000, z: 0 },
    { tick: 10, kind: 'waypoint', x: 'bad', z: 0 },
    { tick: 10, kind: 'ai_doctrine', doctrine: 'oracle_god' },
    { tick: 10, kind: 'refusal_gate', mode: 'bypass' },
    { tick: 10, kind: 'puzzle_choice', choiceId: 'cheat' },
    { tick: 10, kind: 'shell_exec', cmd: 'ls' },
    null,
    'bad-cmd',
  ];
  for (let i = 0; i < badCommands.length; i++) {
    vectors.push({
      category: 'checkpoint-mid-hop-command-log',
      label: `bad-cmd:${i}`,
      run: () => {
        const copy = JSON.parse(baseCpJson) as Record<string, unknown>;
        copy.commandLog = [badCommands[i]];
        return safeVerifyCp(JSON.stringify(copy));
      },
    });
  }
  // Truncation (re-signed) tested through importCheckpoint replay hash verification
  const origLog = baseCp.commandLog;
  for (let dropIdx = 0; dropIdx < origLog.length; dropIdx++) {
    vectors.push({
      category: 'checkpoint-mid-hop-command-log',
      label: `resigned-truncate-drop:${dropIdx}`,
      run: () => {
        const truncated = origLog.filter((_, idx) => idx !== dropIdx);
        return safeImportCp(
          resignCheckpoint({ ...toResignInput(baseCp), commandLog: truncated }),
        );
      },
    });
  }
  // Full truncation to empty commandLog (re-signed)
  vectors.push({
    category: 'checkpoint-mid-hop-command-log',
    label: 'resigned-truncate-empty',
    run: () =>
      safeImportCp(resignCheckpoint({ ...toResignInput(baseCp), commandLog: [] })),
  });
  // Reordering (swapping adjacent commands)
  vectors.push({
    category: 'checkpoint-mid-hop-command-log',
    label: 'reorder-swap-0-1',
    run: () => {
      const swapped = [...origLog];
      if (swapped.length >= 2) {
        const tmp = swapped[0];
        swapped[0] = swapped[1];
        swapped[1] = tmp;
      }
      return safeVerifyCp(resignCheckpoint({ ...toResignInput(baseCp), commandLog: swapped }));
    },
  });
  vectors.push({
    category: 'checkpoint-mid-hop-command-log',
    label: 'reorder-reverse',
    run: () =>
      safeVerifyCp(resignCheckpoint({ ...toResignInput(baseCp), commandLog: [...origLog].reverse() })),
  });
  // Non-monotonic explicit
  vectors.push({
    category: 'checkpoint-mid-hop-command-log',
    label: 'non-monotonic-ticks',
    run: () =>
      safeVerifyCp(
        resignCheckpoint({
          ...toResignInput(baseCp),
          commandLog: [
            { tick: 20, kind: 'clear_waypoints' } satisfies CheckpointCommand,
            { tick: 10, kind: 'clear_waypoints' } satisfies CheckpointCommand,
          ],
        }),
      ),
  });
  // Duplication of mid-hop commands (re-signed) tested through importCheckpoint replay hash verification
  for (let dupIdx = 0; dupIdx < Math.min(4, origLog.length); dupIdx++) {
    vectors.push({
      category: 'checkpoint-mid-hop-command-log',
      label: `resigned-duplicate-cmd:${dupIdx}`,
      run: () => {
        const duped = [...origLog.slice(0, dupIdx + 1), { ...origLog[dupIdx] }, ...origLog.slice(dupIdx + 1)];
        return safeImportCp(resignCheckpoint({ ...toResignInput(baseCp), commandLog: duped }));
      },
    });
  }

  // 7. Tick-rollback & replay attacks (re-signed with valid FNV-1a!) (12 vectors)
  const rollbackTicks = [0, 5, 10, 19, 20, 39, 40, 59];
  for (const rt of rollbackTicks) {
    vectors.push({
      category: 'checkpoint-tick-rollback-replay',
      label: `resigned-rollback-tick:${rt}`,
      run: () =>
        safeImportCp(
          resignCheckpoint({
            ...toResignInput(baseCp),
            tick: rt,
            commandLog: origLog.filter((c) => c.tick <= rt),
          }),
        ),
    });
  }
  // Replay tick 20 stateHash at tick 60 / tick 40 / tick 80
  for (const futureTick of [40, 60, 80, 100]) {
    vectors.push({
      category: 'checkpoint-tick-rollback-replay',
      label: `resigned-replay-hop20-hash-at:${futureTick}`,
      run: () =>
        safeImportCp(
          resignCheckpoint({
            ...toResignInput(hop20Cp),
            tick: futureTick,
          }),
        ),
    });
  }

  // 8. Checksum tampering & bidi/control characters (38 vectors)
  const bidiChars = [
    '\u0000', '\u0008', '\u000b', '\u000c', '\u001b',
    '\u202a', '\u202b', '\u202c', '\u202d', '\u202e',
    '\u2066', '\u2067', '\u2068', '\u2069',
  ];
  for (const ch of bidiChars) {
    vectors.push({
      category: 'checkpoint-checksum-and-bidi',
      label: `cp-bidi-stateHash:U+${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`,
      run: () => safeVerifyCp(JSON.stringify({ ...baseCpRaw, stateHash: `ab${ch}cd` })),
    });
    vectors.push({
      category: 'checkpoint-checksum-and-bidi',
      label: `cp-bidi-digest:U+${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`,
      run: () => safeVerifyCp(JSON.stringify({ ...baseCpRaw, resolvedWeightDigest: `e308${ch}baf2` })),
    });
  }
  const badChecksums = ['', 'deadbeef', '00000000', 'ZZZZZZZZ', '1234567', '123456789', null, 12345678];
  for (const cs of badChecksums) {
    vectors.push({
      category: 'checkpoint-checksum-and-bidi',
      label: `cp-checksum:${String(cs)}`,
      run: () => safeVerifyCp(JSON.stringify({ ...baseCpRaw, checksum: cs })),
    });
  }
  vectors.push({
    category: 'checkpoint-checksum-and-bidi',
    label: 'cp-single-hex-flip',
    run: () => {
      const orig = String(baseCp.checksum);
      const flipped = `${orig[0] === '0' ? '1' : '0'}${orig.slice(1)}`;
      return safeVerifyCp(JSON.stringify({ ...baseCpRaw, checksum: flipped }));
    },
  });
  vectors.push({
    category: 'checkpoint-checksum-and-bidi',
    label: 'cp-post-sign-stateHash-mutation',
    run: () => safeVerifyCp(JSON.stringify({ ...baseCpRaw, stateHash: 'dcba4321' })),
  });

  // 9. Tampered AAR bundles (31 vectors)
  for (const d of badDoctrines) {
    vectors.push({
      category: 'aar-router-and-tamper',
      label: `aar-aiDoctrine:${d}`,
      run: () => safeVerifyAar(JSON.stringify({ ...baseAarBundle, aiDoctrine: d })),
    });
    vectors.push({
      category: 'aar-router-and-tamper',
      label: `aar-resolvedDoctrine:${d}`,
      run: () => safeVerifyAar(JSON.stringify({ ...baseAarBundle, resolvedDoctrine: d })),
    });
    vectors.push({
      category: 'aar-router-and-tamper',
      label: `aar-weightDigest:${d}`,
      run: () => safeVerifyAar(JSON.stringify({ ...baseAarBundle, resolvedWeightDigest: d })),
    });
  }
  const aarTamperFields: Array<{ name: string; patch: Record<string, unknown> }> = [
    { name: 'seed-astra', patch: { seed: 67_123_456 } },
    { name: 'seed-oob-high', patch: { seed: 198_000_000 } },
    { name: 'elapsedTicks-neg', patch: { elapsedTicks: -5 } },
    { name: 'elapsedSeconds-huge', patch: { elapsedSeconds: 1e9 } },
    { name: 'refusalCount-neg', patch: { refusalCount: -1 } },
    { name: 'checksum-bad', patch: { checksum: fnv1aHex('tampered') } },
    { name: 'proto-inject', patch: {} },
  ];
  for (const t of aarTamperFields) {
    vectors.push({
      category: 'aar-router-and-tamper',
      label: `aar-tamper:${t.name}`,
      run: () => {
        if (t.name === 'proto-inject') {
          return safeVerifyAar(`${baseAarJson.slice(0, -1)},"__proto__":{"polluted":true}}`);
        }
        return safeVerifyAar(JSON.stringify({ ...baseAarBundle, ...t.patch }));
      },
    });
  }

  // 10. Telemetry strip XSS escaping & bounds (12 vectors)
  const xssPayloads = [
    '<script>alert(1)</script>',
    '"><svg onload=alert(1)>',
    '<img src=x onerror=alert(1)>',
  ];
  for (let i = 0; i < xssPayloads.length; i++) {
    for (const numVal of [Number.NaN, Number.POSITIVE_INFINITY, -99, 1e300]) {
      vectors.push({
        category: 'telemetry-xss-and-bounds',
        label: `telemetry:${i}:${String(numVal)}`,
        run: () => {
          const hostile: CommandRoomState = {
            ...baseState,
            aiDoctrine: 'theater_meta_router_v1',
            resolvedDoctrine: xssPayloads[i] as unknown as CommandRoomState['resolvedDoctrine'],
            resolvedWeightDigest: xssPayloads[i],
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

export function runD129FuzzAudit(seed: number = SEED_D129_DEFAULT): D129FuzzSummary {
  const vectors = buildD129FuzzVectors(seed);
  const byCategory: Record<string, { total: number; rejected: number }> = {};
  const failures: string[] = [];
  let rejectedVectors = 0;
  let uncaughtCrashes = 0;

  for (const v of vectors) {
    if (!byCategory[v.category]) {
      byCategory[v.category] = { total: 0, rejected: 0 };
    }
    byCategory[v.category].total += 1;
    let res: { rejected: boolean; reason?: string };
    try {
      res = v.run();
    } catch (err) {
      uncaughtCrashes += 1;
      res = {
        rejected: false,
        reason: `uncaught-throw:${err instanceof Error ? err.message : String(err)}`,
      };
    }
    if (res.rejected) {
      rejectedVectors += 1;
      byCategory[v.category].rejected += 1;
    } else {
      if (res.reason?.startsWith('uncaught-throw:')) uncaughtCrashes += 1;
      failures.push(`${v.category}/${v.label}: ${res.reason ?? 'accepted'}`);
    }
  }

  return {
    totalVectors: vectors.length,
    rejectedVectors,
    unexpectedlyAccepted: vectors.length - rejectedVectors,
    uncaughtCrashes,
    byCategory,
    failures,
  };
}
