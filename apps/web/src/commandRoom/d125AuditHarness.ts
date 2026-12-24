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
import type {
  AiDoctrine,
  CheckpointCommand,
  CommandRoomMode,
  CommandRoomState,
} from './types.js';
import {
  SEED_D125_DEFAULT,
  SEED_D125_SEALED_MIN,
} from './types.js';

export interface D125FuzzVector {
  category:
    | 'checkpoint-malformed-and-size'
    | 'checkpoint-seed-and-partition'
    | 'checkpoint-conservation-and-bounds'
    | 'checkpoint-proto-pollution'
    | 'checkpoint-command-log-tamper'
    | 'checkpoint-router-and-digest-spoof'
    | 'checkpoint-checksum-and-bidi'
    | 'aar-router-and-tamper'
    | 'telemetry-xss-and-bounds';
  label: string;
  run: () => { rejected: boolean; reason?: string };
}

export interface D125FuzzSummary {
  totalVectors: number;
  rejectedVectors: number;
  unexpectedlyAccepted: number;
  byCategory: Record<string, { total: number; rejected: number }>;
  failures: string[];
}

export interface D125FogMatrixResult {
  doctrines: number;
  modes: number;
  seedsPerMode: number;
  totalChecks: number;
  passed: number;
  failures: string[];
}

const ALL_SIX_DOCTRINES: readonly AiDoctrine[] = [
  'scripted',
  'neural_nemesis',
  'distilled_v3',
  'attention_v2',
  'attention_memory_v3',
  'theater_meta_router_v1',
];

const ALL_FOUR_MODES: readonly CommandRoomMode[] = [
  'standard',
  'rescue',
  'campaign',
  'puzzle',
];

export function runD125FogIsolationMatrix(
  devSeed: number = SEED_D125_DEFAULT,
  sealedSeed: number = SEED_D125_SEALED_MIN + 101,
): D125FogMatrixResult {
  const seeds = [devSeed, sealedSeed];
  const failures: string[] = [];
  let totalChecks = 0;
  let passed = 0;

  for (const doctrine of ALL_SIX_DOCTRINES) {
    for (const mode of ALL_FOUR_MODES) {
      for (const seed of seeds) {
        totalChecks += 1;
        const off = new CommandRoomSession({ mode, seed, aiDoctrine: doctrine, spectator: false });
        const on = new CommandRoomSession({ mode, seed, aiDoctrine: doctrine, spectator: true });
        off.stepTicks(40);
        on.stepTicks(40);
        const stOff = off.getState();
        const stOn = on.getState();

        const hashMatch = stOff.aar.stateHash === stOn.aar.stateHash;
        const tickMatch = stOff.snapshot.tick === stOn.snapshot.tick;
        const sidesMatch =
          stOff.aar.sides[0].alive === stOn.aar.sides[0].alive &&
          stOff.aar.sides[1].alive === stOn.aar.sides[1].alive;
        const routeMatch =
          stOff.resolvedDoctrine === stOn.resolvedDoctrine &&
          stOff.resolvedWeightDigest === stOn.resolvedWeightDigest;
        const obsSafe =
          (stOff.lastNeuralDecision === null || stOff.lastNeuralDecision.fogSafe === true) &&
          (stOn.lastNeuralDecision === null || stOn.lastNeuralDecision.fogSafe === true);

        if (hashMatch && tickMatch && sidesMatch && routeMatch && obsSafe) {
          passed += 1;
        } else {
          failures.push(
            `${doctrine}/${mode}/${seed}: hash=${hashMatch} tick=${tickMatch} sides=${sidesMatch} route=${routeMatch} obsSafe=${obsSafe}`,
          );
        }
      }
    }
  }

  return {
    doctrines: ALL_SIX_DOCTRINES.length,
    modes: ALL_FOUR_MODES.length,
    seedsPerMode: seeds.length,
    totalChecks,
    passed,
    failures,
  };
}

export function buildD125FuzzVectors(seed: number = SEED_D125_DEFAULT): D125FuzzVector[] {
  const vectors: D125FuzzVector[] = [];
  const sess = new CommandRoomSession({
    seed,
    mode: 'standard',
    aiDoctrine: 'theater_meta_router_v1',
  });
  sess.stepTicks(40);
  sess.addWaypoint(10, -5);
  sess.stepTicks(20);
  const baseState: CommandRoomState = sess.getState();
  const baseCpJson = sess.exportCheckpoint();
  const baseCp = JSON.parse(baseCpJson) as Record<string, unknown>;
  const baseAarBundle = buildAarExportBundle(baseState.aar);
  const baseAarJson = exportAarJson(baseState.aar);

  const safeVerifyCp = (raw: string): { rejected: boolean; reason?: string } => {
    try {
      const res = verifyCheckpointJson(raw);
      return { rejected: !res.ok, reason: res.ok ? 'accepted' : res.error };
    } catch (err) {
      return { rejected: false, reason: `uncaught-throw:${err instanceof Error ? err.message : String(err)}` };
    }
  };

  const safeVerifyAar = (raw: string): { rejected: boolean; reason?: string } => {
    try {
      const res = verifyAarJson(raw);
      return { rejected: !res.ok, reason: res.ok ? 'accepted' : res.error };
    } catch (err) {
      return { rejected: false, reason: `uncaught-throw:${err instanceof Error ? err.message : String(err)}` };
    }
  };

  // 1. Malformed JSON, wrong types, oversized payloads, version/kind spoofs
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
    'x'.repeat(MAX_CHECKPOINT_BYTES + 10),
    baseCpJson.slice(0, Math.floor(baseCpJson.length / 2)),
  ];
  for (let i = 0; i < malformedInputs.length; i++) {
    vectors.push({
      category: 'checkpoint-malformed-and-size',
      label: `malformed:${i}`,
      run: () => safeVerifyCp(malformedInputs[i]),
    });
  }

  // 2. Seed & partition attacks (including Astra 67M–69.99M)
  const badSeeds: unknown[] = [
    67_000_000,
    68_500_000,
    69_999_999,
    192_999_999,
    194_000_000,
    0,
    -1,
    1.5,
    '193100001',
    null,
    1e12,
  ];
  for (const s of badSeeds) {
    vectors.push({
      category: 'checkpoint-seed-and-partition',
      label: `cp-seed:${String(s)}`,
      run: () => safeVerifyCp(JSON.stringify({ ...baseCp, seed: s })),
    });
  }
  vectors.push({
    category: 'checkpoint-seed-and-partition',
    label: 'cp-partition-flip',
    run: () => safeVerifyCp(JSON.stringify({ ...baseCp, partition: 'sealed' })),
  });

  // 3. Conservation & finite bounds violations on sides / totals / tick / simTime / speed
  const cpSides = baseCp.sides as Array<Record<string, unknown>>;
  const sideMutators: Array<{ name: string; mutate: (cp: Record<string, unknown>) => void }> = [
    { name: 'alive-plus-1', mutate: (cp) => { (cp.sides as Array<Record<string, unknown>>)[0].alive = Number(cpSides[0].alive) + 1; } },
    { name: 'casualties-neg', mutate: (cp) => { (cp.sides as Array<Record<string, unknown>>)[0].casualties = -1; } },
    { name: 'initial-mismatch', mutate: (cp) => { (cp.sides as Array<Record<string, unknown>>)[1].initial = Number(cpSides[1].initial) + 5; } },
    { name: 'routing-gt-alive', mutate: (cp) => { (cp.sides as Array<Record<string, unknown>>)[0].routing = Number(cpSides[0].alive) + 10; } },
    { name: 'kills-gt-opp-initial', mutate: (cp) => { (cp.sides as Array<Record<string, unknown>>)[0].kills = Number(cpSides[1].initial) + 1; } },
    { name: 'morale-gt-100', mutate: (cp) => { (cp.sides as Array<Record<string, unknown>>)[0].avgMorale = 100.1; } },
    { name: 'morale-neg', mutate: (cp) => { (cp.sides as Array<Record<string, unknown>>)[0].avgMorale = -0.1; } },
    { name: 'cohesion-gt-1', mutate: (cp) => { (cp.sides as Array<Record<string, unknown>>)[0].avgCohesion = 1.01; } },
    { name: 'cohesion-neg', mutate: (cp) => { (cp.sides as Array<Record<string, unknown>>)[0].avgCohesion = -0.01; } },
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

  // 4. Prototype pollution payloads (nested & top-level)
  const protoSnippets = [
    '{"__proto__":{"polluted":true}}',
    '{"constructor":{"prototype":{"polluted":true}}}',
    '{"prototype":{"polluted":true}}',
  ];
  for (let i = 0; i < protoSnippets.length; i++) {
    for (let j = 0; j < 6; j++) {
      vectors.push({
        category: 'checkpoint-proto-pollution',
        label: `cp-proto:${i}:${j}`,
        run: () => {
          const injected = `${baseCpJson.slice(0, -1)},"x_${j}":${protoSnippets[i]}}`;
          return safeVerifyCp(injected);
        },
      });
    }
  }

  // 5. Command log tampering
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
      category: 'checkpoint-command-log-tamper',
      label: `bad-cmd:${i}`,
      run: () => {
        const copy = JSON.parse(baseCpJson) as Record<string, unknown>;
        copy.commandLog = [badCommands[i]];
        return safeVerifyCp(JSON.stringify(copy));
      },
    });
  }
  // Non-monotonic command log
  vectors.push({
    category: 'checkpoint-command-log-tamper',
    label: 'non-monotonic-ticks',
    run: () => {
      const copy = JSON.parse(baseCpJson) as Record<string, unknown>;
      copy.commandLog = [
        { tick: 20, kind: 'clear_waypoints' } satisfies CheckpointCommand,
        { tick: 10, kind: 'clear_waypoints' } satisfies CheckpointCommand,
      ];
      return safeVerifyCp(JSON.stringify(copy));
    },
  });

  // 6. Router & weight-digest spoofs in checkpoint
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
      category: 'checkpoint-router-and-digest-spoof',
      label: `cp-aiDoctrine:${d}`,
      run: () => safeVerifyCp(JSON.stringify({ ...baseCp, aiDoctrine: d })),
    });
    vectors.push({
      category: 'checkpoint-router-and-digest-spoof',
      label: `cp-resolvedDoctrine:${d}`,
      run: () => safeVerifyCp(JSON.stringify({ ...baseCp, resolvedDoctrine: d })),
    });
    vectors.push({
      category: 'checkpoint-router-and-digest-spoof',
      label: `cp-weightDigest:${d}`,
      run: () => safeVerifyCp(JSON.stringify({ ...baseCp, resolvedWeightDigest: d })),
    });
  }

  // 7. Checksum tampering & bidi/control characters in stateHash
  const bidiChars = [
    '\u0000', '\u0008', '\u000b', '\u000c', '\u001b',
    '\u202a', '\u202b', '\u202c', '\u202d', '\u202e',
    '\u2066', '\u2067', '\u2068', '\u2069',
  ];
  for (const ch of bidiChars) {
    vectors.push({
      category: 'checkpoint-checksum-and-bidi',
      label: `cp-bidi-stateHash:U+${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`,
      run: () => safeVerifyCp(JSON.stringify({ ...baseCp, stateHash: `ab${ch}cd` })),
    });
    vectors.push({
      category: 'checkpoint-checksum-and-bidi',
      label: `cp-bidi-digest:U+${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`,
      run: () => safeVerifyCp(JSON.stringify({ ...baseCp, resolvedWeightDigest: `e308${ch}baf2` })),
    });
  }
  const badChecksums = ['', 'deadbeef', '00000000', 'ZZZZZZZZ', '1234567', '123456789', null, 12345678];
  for (const cs of badChecksums) {
    vectors.push({
      category: 'checkpoint-checksum-and-bidi',
      label: `cp-checksum:${String(cs)}`,
      run: () => safeVerifyCp(JSON.stringify({ ...baseCp, checksum: cs })),
    });
  }
  // Flip a single char in checksum deterministically
  vectors.push({
    category: 'checkpoint-checksum-and-bidi',
    label: 'cp-single-hex-flip',
    run: () => {
      const orig = String(baseCp.checksum);
      const flipped = `${orig[0] === '0' ? '1' : '0'}${orig.slice(1)}`;
      return safeVerifyCp(JSON.stringify({ ...baseCp, checksum: flipped }));
    },
  });

  // 8. Tampered AAR bundles (including meta-router & resolved fields)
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
    { name: 'seed-oob-high', patch: { seed: 194_000_000 } },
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

  // 9. Telemetry strip XSS escaping & bounds for meta-router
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

  // Extra valid-builder sanity vector: mutating stateHash after signing must reject
  vectors.push({
    category: 'checkpoint-checksum-and-bidi',
    label: 'cp-post-sign-stateHash-mutation',
    run: () => {
      const signed = buildCheckpointPayload({
        mode: 'standard',
        seed: SEED_D125_DEFAULT,
        missionId: 'court',
        activeSide: 0,
        intentPlan: 'hold-crossing',
        aiDoctrine: 'theater_meta_router_v1',
        resolvedDoctrine: 'neural_nemesis',
        resolvedWeightDigest: 'e308baf28fcbdb1f',
        refusalGateMode: 'rules',
        speed: 1,
        spectator: false,
        spectatorUsed: false,
        decisionStepTicks: 20,
        decisionsIssued: 0,
        tick: 0,
        simTime: 0,
        stateHash: 'abcd1234',
        sides: [
          { side: 0, initial: 100, alive: 100, casualties: 0, routing: 0, withdrawn: 0, kills: 0, avgMorale: 100, avgCohesion: 1 },
          { side: 1, initial: 100, alive: 100, casualties: 0, routing: 0, withdrawn: 0, kills: 0, avgMorale: 100, avgCohesion: 1 },
        ],
        waypoints: [],
        commandLog: [],
      });
      return safeVerifyCp(JSON.stringify({ ...signed, stateHash: 'dcba4321' }));
    },
  });

  return vectors;
}

export function runD125FuzzAudit(seed: number = SEED_D125_DEFAULT): D125FuzzSummary {
  const vectors = buildD125FuzzVectors(seed);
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
