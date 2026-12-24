import {
  buildCheckpointPayload,
  verifyCheckpointJson,
} from './checkpoint.js';
import {
  buildD129FuzzVectors,
} from './d129CheckpointSoakAudit.js';
import { CommandRoomSession } from './engine.js';
import {
  SEED_D133_DEFAULT,
  SEED_D133_SEALED_MIN,
  type AiDoctrine,
  type CommandRoomMode,
} from './types.js';

export interface D133FogMatrixResult {
  doctrines: number;
  modes: number;
  seedsPerMode: number;
  totalChecks: number;
  passed: number;
  failures: string[];
}

export interface D133FuzzVector {
  category: string;
  label: string;
  run: () => { rejected: boolean; reason?: string };
}

export interface D133FuzzSummary {
  totalVectors: number;
  rejectedVectors: number;
  unexpectedlyAccepted: number;
  uncaughtErrors: number;
  categoryCounts: Record<string, number>;
  failures: string[];
}

export const ALL_SEVEN_DOCTRINES: readonly AiDoctrine[] = [
  'scripted',
  'neural_nemesis',
  'distilled_v3',
  'attention_v2',
  'attention_memory_v3',
  'theater_meta_router_v1',
  'theater_meta_router_v2',
];

const ALL_FOUR_MODES: readonly CommandRoomMode[] = [
  'standard',
  'rescue',
  'campaign',
  'puzzle',
];

export function runD133SevenWayFogAudit(
  devSeed: number = SEED_D133_DEFAULT,
  sealedSeed: number = SEED_D133_SEALED_MIN + 101,
): D133FogMatrixResult {
  const seeds = [devSeed, sealedSeed];
  const failures: string[] = [];
  let totalChecks = 0;
  let passed = 0;

  for (const doctrine of ALL_SEVEN_DOCTRINES) {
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
        const noV1Leak =
          doctrine !== 'theater_meta_router_v2' ||
          (stOff.resolvedDoctrine !== 'neural_nemesis' && stOn.resolvedDoctrine !== 'neural_nemesis');

        if (hashMatch && tickMatch && sidesMatch && routeMatch && obsSafe && noV1Leak) {
          passed += 1;
        } else {
          failures.push(
            `${doctrine}/${mode}/${seed}: hash=${hashMatch} tick=${tickMatch} sides=${sidesMatch} route=${routeMatch} obsSafe=${obsSafe} noV1Leak=${noV1Leak}`,
          );
        }
      }
    }
  }

  return {
    doctrines: ALL_SEVEN_DOCTRINES.length,
    modes: ALL_FOUR_MODES.length,
    seedsPerMode: seeds.length,
    totalChecks,
    passed,
    failures,
  };
}

function safeVerifyCp(raw: string): { rejected: boolean; reason: string } {
  try {
    const res = verifyCheckpointJson(raw);
    return res.ok ? { rejected: false, reason: 'ACCEPTED' } : { rejected: true, reason: res.error };
  } catch (err) {
    return { rejected: false, reason: `UNCAUGHT:${err instanceof Error ? err.message : String(err)}` };
  }
}

export function buildD133FuzzVectors(seed: number = SEED_D133_DEFAULT): D133FuzzVector[] {
  const vectors: D133FuzzVector[] = [...buildD129FuzzVectors(seed)];

  const baseInput = {
    mode: 'standard' as const,
    seed,
    missionId: 'court' as const,
    activeSide: 0 as const,
    intentPlan: 'hold-crossing' as const,
    aiDoctrine: 'theater_meta_router_v2' as const,
    resolvedDoctrine: 'attention_memory_v3' as const,
    resolvedWeightDigest: '92ebc3f5edb62f6b',
    refusalGateMode: 'rules' as const,
    subsystems: {
      refusalGateEnabled: true,
      medicRescueEnabled: true,
      bridgeArbitrationEnabled: true,
    },
    speed: 1 as const,
    spectator: false,
    spectatorUsed: false,
    decisionStepTicks: 20,
    decisionsIssued: 0,
    tick: 0,
    simTime: 0,
    stateHash: 'abcd1234',
    sides: [
      { side: 0 as const, initial: 100, alive: 100, casualties: 0, routing: 0, withdrawn: 0, kills: 0, avgMorale: 85, avgCohesion: 0.9 },
      { side: 1 as const, initial: 100, alive: 100, casualties: 0, routing: 0, withdrawn: 0, kills: 0, avgMorale: 85, avgCohesion: 0.9 },
    ] as [
      { side: 0; initial: number; alive: number; casualties: number; routing: number; withdrawn: number; kills: number; avgMorale: number; avgCohesion: number },
      { side: 1; initial: number; alive: number; casualties: number; routing: number; withdrawn: number; kills: number; avgMorale: number; avgCohesion: number },
    ],
    waypoints: [] as Array<{ x: number; z: number }>,
    commandLog: [],
  };

  const validV36 = buildCheckpointPayload(baseInput);

  // 1. Meta-router v2 digest & rejected-v1 spoofing (re-signed!)
  const routerV2Spoofs: Array<{ label: string; mode: CommandRoomMode; resolved: string; digest: string }> = [
    { label: 'v2-ridge-spoof-rejected-v1', mode: 'standard', resolved: 'neural_nemesis', digest: 'e308baf28fcbdb1f' },
    { label: 'v2-ridge-spoof-attention-v2', mode: 'standard', resolved: 'attention_v2', digest: '03471acd56ab9389' },
    { label: 'v2-ridge-spoof-rules', mode: 'standard', resolved: 'rules_baseline', digest: 'rules_baseline_0p' },
    { label: 'v2-ridge-spoof-scripted', mode: 'standard', resolved: 'scripted', digest: 'scripted_0p' },
    { label: 'v2-ridge-spoof-digest', mode: 'standard', resolved: 'attention_memory_v3', digest: '03471acd56ab9389' },
    { label: 'v2-rescue-spoof-rejected-v1', mode: 'rescue', resolved: 'neural_nemesis', digest: 'e308baf28fcbdb1f' },
    { label: 'v2-rescue-spoof-v3', mode: 'rescue', resolved: 'attention_memory_v3', digest: '92ebc3f5edb62f6b' },
    { label: 'v2-campaign-spoof-rules', mode: 'campaign', resolved: 'rules_baseline', digest: 'rules_baseline_0p' },
    { label: 'v2-campaign-spoof-rejected-v1', mode: 'campaign', resolved: 'neural_nemesis', digest: 'e308baf28fcbdb1f' },
    { label: 'v2-puzzle-spoof-v3', mode: 'puzzle', resolved: 'attention_memory_v3', digest: '92ebc3f5edb62f6b' },
  ];
  for (const s of routerV2Spoofs) {
    vectors.push({
      category: 'd133-router-v2-spoof',
      label: s.label,
      run: () =>
        safeVerifyCp(
          JSON.stringify(
            buildCheckpointPayload({
              ...baseInput,
              mode: s.mode,
              resolvedDoctrine: s.resolved as typeof baseInput.resolvedDoctrine,
              resolvedWeightDigest: s.digest,
            }),
          ),
        ),
    });
  }

  // 2. Tampered / spoofed subsystem flags (post-sign & malformed schemas)
  const badSubsystems: Array<{ label: string; value: unknown }> = [
    { label: 'subsystems-null', value: null },
    { label: 'subsystems-array', value: [] },
    { label: 'subsystems-missing-key', value: { refusalGateEnabled: true, medicRescueEnabled: true } },
    { label: 'subsystems-extra-key', value: { refusalGateEnabled: true, medicRescueEnabled: true, bridgeArbitrationEnabled: true, godMode: true } },
    { label: 'subsystems-string-bool', value: { refusalGateEnabled: 'true', medicRescueEnabled: true, bridgeArbitrationEnabled: true } },
    { label: 'subsystems-numeric-bool', value: { refusalGateEnabled: 1, medicRescueEnabled: 0, bridgeArbitrationEnabled: true } },
    { label: 'subsystems-proto-key', value: JSON.parse('{"refusalGateEnabled":true,"medicRescueEnabled":true,"bridgeArbitrationEnabled":true,"__proto__":{"admin":true}}') },
  ];
  for (const b of badSubsystems) {
    vectors.push({
      category: 'd133-subsystems-spoof',
      label: b.label,
      run: () => safeVerifyCp(JSON.stringify({ ...validV36, subsystems: b.value })),
    });
    vectors.push({
      category: 'd133-initial-subsystems-spoof',
      label: `init-${b.label}`,
      run: () => safeVerifyCp(JSON.stringify({ ...validV36, initialSubsystems: b.value })),
    });
  }

  // 3. Post-sign subsystem flip without recomputing checksum
  vectors.push({
    category: 'd133-subsystems-tamper',
    label: 'post-sign-flip-refusalGateEnabled',
    run: () =>
      safeVerifyCp(
        JSON.stringify({
          ...validV36,
          subsystems: { ...validV36.subsystems!, refusalGateEnabled: false },
        }),
      ),
  });
  vectors.push({
    category: 'd133-subsystems-tamper',
    label: 'post-sign-flip-medicRescueEnabled',
    run: () =>
      safeVerifyCp(
        JSON.stringify({
          ...validV36,
          subsystems: { ...validV36.subsystems!, medicRescueEnabled: false },
        }),
      ),
  });
  vectors.push({
    category: 'd133-subsystems-tamper',
    label: 'post-sign-flip-bridgeArbitrationEnabled',
    run: () =>
      safeVerifyCp(
        JSON.stringify({
          ...validV36,
          subsystems: { ...validV36.subsystems!, bridgeArbitrationEnabled: false },
        }),
      ),
  });

  // 4. Invalid subsystem_toggle commands in commandLog
  vectors.push({
    category: 'd133-subsystem-cmd-spoof',
    label: 'cmd-unknown-subsystem',
    run: () =>
      safeVerifyCp(
        JSON.stringify({
          ...validV36,
          commandLog: [{ tick: 0, kind: 'subsystem_toggle', subsystem: 'cheatEnabled', enabled: true }],
        }),
      ),
  });
  vectors.push({
    category: 'd133-subsystem-cmd-spoof',
    label: 'cmd-non-boolean-enabled',
    run: () =>
      safeVerifyCp(
        JSON.stringify({
          ...validV36,
          commandLog: [{ tick: 0, kind: 'subsystem_toggle', subsystem: 'refusalGateEnabled', enabled: 'yes' }],
        }),
      ),
  });

  return vectors;
}

export function runD133FuzzAudit(seed: number = SEED_D133_DEFAULT): D133FuzzSummary {
  const vectors = buildD133FuzzVectors(seed);
  const categoryCounts: Record<string, number> = {};
  const failures: string[] = [];
  let rejectedVectors = 0;
  let unexpectedlyAccepted = 0;
  let uncaughtErrors = 0;

  for (const v of vectors) {
    categoryCounts[v.category] = (categoryCounts[v.category] ?? 0) + 1;
    const outcome = v.run();
    const reason = outcome.reason ?? '';
    if (outcome.rejected) {
      rejectedVectors += 1;
    } else if (reason.startsWith('UNCAUGHT:')) {
      uncaughtErrors += 1;
      failures.push(`[${v.category}] ${v.label}: ${reason}`);
    } else {
      unexpectedlyAccepted += 1;
      failures.push(`[${v.category}] ${v.label}: unexpectedly accepted (${reason})`);
    }
  }

  return {
    totalVectors: vectors.length,
    rejectedVectors,
    unexpectedlyAccepted,
    uncaughtErrors,
    categoryCounts,
    failures,
  };
}
