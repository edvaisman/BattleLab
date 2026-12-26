import { describe, expect, it } from 'vitest';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';
import {
  D155_ROUTER_V4_DIGEST,
  routeTheaterV4,
} from '../packages/simulation-core/src/v4/d155_router_v4_championship/router.js';
import {
  CommandRoomSession,
  D155_BENCHMARKS,
  D155_MATCH_COUNT,
  D155_OVERALL_VERDICT,
  D155_REPORT_DIGEST,
  D155_ROUTER_V4_DIGEST_LITERAL,
  D155_SEED_COUNT,
  D155_TOP_COMMANDER,
  D157_MATCH_COUNT,
  D157_OVERALL_SEAT0_BIAS,
  D157_REPORT_DIGEST,
  D157_RIDGE_H2H_BENCHMARKS,
  D157_SEED_COUNT,
  SEED_D133_DEFAULT,
  SEED_D148_DEFAULT,
  SEED_D153_DEFAULT,
  SEED_D160_DEFAULT,
  SEED_D160_DEV_MAX,
  SEED_D160_MAX,
  SEED_D160_MIN,
  SEED_D160_SEALED_MIN,
  TRUE_SYMMETRIC_ARENA_IDS,
  classifySeedPartition,
  fnv1aHex,
  isAllowedSeed,
  renderCommandRoomMarkup,
  renderNeuralControls,
  renderSymmetryHud,
  renderTelemetryStrip,
  resolveTheaterMetaRouterV4,
  verifyCheckpointJson,
  type AiDoctrine,
  type TrueSymmetricArenaId,
} from '../apps/web/src/commandRoom/index.js';

const D160_DEV_SEED = SEED_D160_DEFAULT; // 229,100,001
const D160_SEALED_SEED = SEED_D160_SEALED_MIN + 101; // 229,850,101

const ALL_9_DOCTRINES: readonly AiDoctrine[] = [
  'scripted',
  'neural_nemesis',
  'distilled_v3',
  'attention_v2',
  'attention_memory_v3',
  'theater_meta_router_v1',
  'theater_meta_router_v2',
  'theater_meta_router_v3_hybrid',
  'theater_meta_router_v4',
];

function resignChecksum(raw: string): string {
  const obj = JSON.parse(raw) as Record<string, unknown>;
  const { checksum: _old, ...rest } = obj;
  const core: Record<string, unknown> = {
    v: rest.v,
    kind: rest.kind,
    mode: rest.mode,
    seed: rest.seed,
    partition: rest.partition,
    missionId: rest.missionId,
    activeSide: rest.activeSide,
    intentPlan: rest.intentPlan,
    aiDoctrine: rest.aiDoctrine,
    resolvedDoctrine: rest.resolvedDoctrine,
    resolvedWeightDigest: rest.resolvedWeightDigest,
    refusalGateMode: rest.refusalGateMode,
    speed: rest.speed,
    spectator: rest.spectator,
    spectatorUsed: rest.spectatorUsed,
    decisionStepTicks: rest.decisionStepTicks,
    decisionsIssued: rest.decisionsIssued,
    tick: rest.tick,
    simTime: rest.simTime,
    stateHash: rest.stateHash,
    sides: rest.sides,
    totalInitial: rest.totalInitial,
    totalAlive: rest.totalAlive,
    totalCasualties: rest.totalCasualties,
    waypoints: rest.waypoints,
    commandLog: rest.commandLog,
  };
  if (rest.puzzleId !== undefined) core.puzzleId = rest.puzzleId;
  if (rest.initialIntentPlan !== undefined) core.initialIntentPlan = rest.initialIntentPlan;
  if (rest.subsystems !== undefined) core.subsystems = rest.subsystems;
  if (rest.initialSubsystems !== undefined) core.initialSubsystems = rest.initialSubsystems;
  if (rest.symmetricArenaMode !== undefined) core.symmetricArenaMode = rest.symmetricArenaMode;
  if (rest.symmetricArenaId !== undefined) core.symmetricArenaId = rest.symmetricArenaId;
  return JSON.stringify({ ...rest, checksum: fnv1aHex(JSON.stringify(core)) });
}

describe('BattleLab D160 — Command Room v3.9 (Playable theater_meta_router_v4 + D155/D157 Telemetry)', () => {
  it('enforces D160 seed partition (229,000,000–229,999,999) disjoint from Astra', () => {
    expect(SEED_D160_MIN).toBe(229_000_000);
    expect(SEED_D160_DEV_MAX).toBe(229_849_999);
    expect(SEED_D160_SEALED_MIN).toBe(229_850_000);
    expect(SEED_D160_MAX).toBe(229_999_999);
    expect(isAllowedSeed(D160_DEV_SEED)).toBe(true);
    expect(isAllowedSeed(D160_SEALED_SEED)).toBe(true);
    expect(classifySeedPartition(D160_DEV_SEED)).toBe('dev');
    expect(classifySeedPartition(D160_SEALED_SEED)).toBe('sealed');
    expect(isAllowedSeed(67_500_000)).toBe(false);
    expect(isAllowedSeed(69_999_999)).toBe(false);
  });

  it('cycles all 9 playable doctrines and wires D155 router v4 digest d62f8badd72b860a', () => {
    expect(D155_ROUTER_V4_DIGEST).toBe('d62f8badd72b860a');
    expect(D155_ROUTER_V4_DIGEST_LITERAL).toBe(D155_ROUTER_V4_DIGEST);

    const rawCrossing = routeTheaterV4('v4_true_symmetric_crossing');
    expect(rawCrossing.selectedCommander).toBe('rules_baseline');
    const rawRidge = routeTheaterV4('v4_true_symmetric_ridge');
    expect(rawRidge.selectedCommander).toBe('attention_memory_v2');
    const rawSupply = routeTheaterV4('v4_true_symmetric_supply');
    expect(rawSupply.selectedCommander).toBe('rules_baseline');

    const crossing = resolveTheaterMetaRouterV4('v4_true_symmetric_crossing');
    expect(crossing.d155SelectedCommander).toBe('rules_baseline');
    expect(crossing.resolvedDoctrine).toBe('rules_baseline');
    expect(crossing.weightDigest).toBe('rules_baseline_0p');
    expect(crossing.paramCount).toBe(0);
    expect(crossing.routerDigest).toBe('d62f8badd72b860a');

    const ridge = resolveTheaterMetaRouterV4('v4_true_symmetric_ridge');
    expect(ridge.d155SelectedCommander).toBe('attention_memory_v2');
    expect(ridge.resolvedDoctrine).toBe('attention_v2');
    expect(ridge.weightDigest).toBe('03471acd56ab9389');
    expect(ridge.paramCount).toBe(495);

    const supply = resolveTheaterMetaRouterV4('v4_true_symmetric_supply');
    expect(supply.d155SelectedCommander).toBe('rules_baseline');
    expect(supply.resolvedDoctrine).toBe('rules_baseline');
    expect(supply.weightDigest).toBe('rules_baseline_0p');
    expect(supply.paramCount).toBe(0);

    const s = new CommandRoomSession({ mode: 'standard', seed: D160_DEV_SEED });
    expect(s.isSymmetricArenaMode()).toBe(false);
    const seen: AiDoctrine[] = [s.getState().aiDoctrine];
    for (let i = 0; i < 9; i++) {
      s.toggleAiDoctrine();
      seen.push(s.getState().aiDoctrine);
    }
    expect(seen.slice(0, 9)).toEqual(ALL_9_DOCTRINES);
    expect(seen[9]).toBe('scripted');
  });

  it('executes theater_meta_router_v4 live across all 3 arenas with active sub-policy switching', () => {
    const expectedByArena: Record<TrueSymmetricArenaId, { resolved: string; digest: string }> = {
      v4_true_symmetric_crossing: { resolved: 'rules_baseline', digest: 'rules_baseline_0p' },
      v4_true_symmetric_ridge: { resolved: 'attention_v2', digest: '03471acd56ab9389' },
      v4_true_symmetric_supply: { resolved: 'rules_baseline', digest: 'rules_baseline_0p' },
    };

    for (const arenaId of TRUE_SYMMETRIC_ARENA_IDS) {
      const s = new CommandRoomSession({
        mode: 'standard',
        seed: D160_DEV_SEED,
        symmetricArenaMode: true,
        symmetricArenaId: arenaId,
        aiDoctrine: 'theater_meta_router_v4',
      });
      s.stepTicks(60);
      const st = s.getState();
      expect(st.aiDoctrine).toBe('theater_meta_router_v4');
      expect(st.resolvedDoctrine).toBe(expectedByArena[arenaId].resolved);
      expect(st.resolvedWeightDigest).toBe(expectedByArena[arenaId].digest);
      expect(st.lastNeuralDecision).not.toBeNull();
      expect(st.lastNeuralDecision?.doctrine).toBe('theater_meta_router_v4');
      expect(st.lastNeuralDecision?.resolvedDoctrine).toBe(expectedByArena[arenaId].resolved);
      expect(st.lastNeuralDecision?.fogSafe).toBe(true);
      expect(st.symmetricArenaMode).toBe(true);
      expect(st.symmetricArenaId).toBe(arenaId);
      const nav = renderNeuralControls(st);
      expect(nav).toContain(expectedByArena[arenaId].resolved);
      expect(nav).toContain(expectedByArena[arenaId].digest);
      expect(nav).toContain('Meta-Router v4');
    }
  });

  it('preserves 9-way fog-of-war isolation across all 9 playable doctrines', () => {
    for (const doctrine of ALL_9_DOCTRINES) {
      const s = new CommandRoomSession({
        mode: 'standard',
        seed: D160_SEALED_SEED,
        symmetricArenaMode: true,
        symmetricArenaId: 'v4_true_symmetric_ridge',
        aiDoctrine: doctrine,
      });
      s.stepTicks(40);
      const st = s.getState();
      expect(st.spectator).toBe(false);
      if (st.lastNeuralDecision) {
        expect(st.lastNeuralDecision.fogSafe).toBe(true);
      }
      // Verify no raw unspotted enemy units leak into player snapshot.
      const unspotted = st.snapshot.units.filter((u) => u.side !== st.activeSide && !u.isGhost && u.alive <= 0);
      expect(unspotted.length).toBe(0);
    }
  });

  it('round-trips v3.9 checkpoints bit-exact, keeps v3.6/v3.7/v3.8 compatibility, and rejects spoofed fuzz', () => {
    // Backward compatibility with v3.6, v3.7, and v3.8 seeds/doctrines
    const v36 = new CommandRoomSession({ mode: 'standard', seed: SEED_D133_DEFAULT, aiDoctrine: 'theater_meta_router_v2' });
    v36.stepTicks(20);
    expect(verifyCheckpointJson(v36.exportCheckpoint()).ok).toBe(true);

    const v37 = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D148_DEFAULT,
      symmetricArenaMode: true,
      symmetricArenaId: 'v4_true_symmetric_supply',
      aiDoctrine: 'attention_v2',
    });
    v37.stepTicks(20);
    expect(verifyCheckpointJson(v37.exportCheckpoint()).ok).toBe(true);

    const v38 = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D153_DEFAULT,
      symmetricArenaMode: true,
      symmetricArenaId: 'v4_true_symmetric_ridge',
      aiDoctrine: 'theater_meta_router_v3_hybrid',
    });
    v38.stepTicks(20);
    expect(verifyCheckpointJson(v38.exportCheckpoint()).ok).toBe(true);

    // v3.9 checkpoint round-trip across all 3 arenas with theater_meta_router_v4
    for (const arenaId of TRUE_SYMMETRIC_ARENA_IDS) {
      const s = new CommandRoomSession({
        mode: 'standard',
        seed: D160_DEV_SEED,
        symmetricArenaMode: true,
        symmetricArenaId: arenaId,
        aiDoctrine: 'theater_meta_router_v4',
      });
      s.stepTicks(40);
      const raw = s.exportCheckpoint();
      const verified = verifyCheckpointJson(raw);
      expect(verified.ok).toBe(true);
      if (verified.ok) {
        expect(verified.payload.aiDoctrine).toBe('theater_meta_router_v4');
        expect(verified.payload.symmetricArenaMode).toBe(true);
        expect(verified.payload.symmetricArenaId).toBe(arenaId);
      }
      const restored = new CommandRoomSession({ mode: 'standard', seed: D160_DEV_SEED });
      const importRes = restored.importCheckpoint(raw);
      expect(importRes.ok).toBe(true);
      expect(restored.getState().aiDoctrine).toBe('theater_meta_router_v4');
      expect(restored.getState().resolvedDoctrine).toBe(s.getState().resolvedDoctrine);
      expect(restored.getState().resolvedWeightDigest).toBe(s.getState().resolvedWeightDigest);
      expect(restored.getStateHash()).toBe(s.getStateHash());
    }

    // Spoofed route fuzz: supply should resolve to rules_baseline/rules_baseline_0p under router v4, NOT attention_v2
    const supply = new CommandRoomSession({
      mode: 'standard',
      seed: D160_DEV_SEED,
      symmetricArenaMode: true,
      symmetricArenaId: 'v4_true_symmetric_supply',
      aiDoctrine: 'theater_meta_router_v4',
    });
    supply.stepTicks(20);
    const supplyObj = JSON.parse(supply.exportCheckpoint()) as Record<string, unknown>;
    const spoofedSupply = resignChecksum(
      JSON.stringify({
        ...supplyObj,
        resolvedDoctrine: 'attention_v2',
        resolvedWeightDigest: '03471acd56ab9389',
      }),
    );
    const spoofRes = verifyCheckpointJson(spoofedSupply);
    expect(spoofRes.ok).toBe(false);
    if (!spoofRes.ok) {
      expect(spoofRes.error).toContain('meta-router v4 spoof');
    }

    // Unknown doctrine fuzz
    const unknownDoc = resignChecksum(
      JSON.stringify({
        ...supplyObj,
        aiDoctrine: 'theater_meta_router_v99',
      }),
    );
    expect(verifyCheckpointJson(unknownDoc).ok).toBe(false);

    // Invalid checksum fuzz
    const badCsum = JSON.stringify({ ...supplyObj, checksum: '00000000' });
    expect(verifyCheckpointJson(badCsum).ok).toBe(false);
  });

  it('renders D155 and D157 verified zero-bias telemetry HUD in Command Room v3.9', () => {
    const s = new CommandRoomSession({
      mode: 'standard',
      seed: D160_DEV_SEED,
      aiDoctrine: 'theater_meta_router_v4',
    });
    const st = s.getState();
    const hud = renderSymmetryHud(st);
    expect(hud).toContain('id="cr-symmetry-hud"');
    expect(hud).toContain('v3.16');
    expect(hud).toContain(D155_OVERALL_VERDICT);
    expect(hud).toContain(D155_TOP_COMMANDER);
    expect(hud).toContain('1575.30');
    expect(hud).toContain('61.81%');
    expect(hud).toContain('+0.0556');
    expect(hud).toContain(D155_REPORT_DIGEST);
    expect(hud).toContain('d62f8badd72b860a');
    expect(hud).toContain(`${D155_SEED_COUNT}s/${D155_MATCH_COUNT}m`);
    expect(hud).toContain(D155_BENCHMARKS[0].commander);

    // D157 telemetry assertions
    expect(hud).toContain(D157_REPORT_DIGEST);
    expect(hud).toContain(D157_OVERALL_SEAT0_BIAS);
    expect(hud).toContain('78.13%');
    expect(hud).toContain('4.20e-5');
    expect(hud).toContain('6.60e-5');
    expect(hud).toContain(`${D157_SEED_COUNT}s/${D157_MATCH_COUNT}m`);
    expect(hud).toContain(D157_RIDGE_H2H_BENCHMARKS[0].recordWdl);

    const strip = renderTelemetryStrip(st);
    expect(strip).toContain('Meta-Router v4');

    const full = renderCommandRoomMarkup(st, '', '', '', '');
    expect(full).toContain('Command Room v3.16');
    expect(full).toContain('id="cr-symmetry-hud"');
  });

  it('preserves exact V3 parity (contestedRidge 133000010 tick 200 digest 261fe2f9743dce02)', () => {
    const parity = runD142V3ParityCheck();
    expect(parity.seed).toBe(133_000_010);
    expect(parity.tick).toBe(200);
    expect(parity.pass).toBe(true);
    expect(parity.digest).toBe('261fe2f9743dce02');
    expect(parity.expected).toBe('261fe2f9743dce02');
  });
});
