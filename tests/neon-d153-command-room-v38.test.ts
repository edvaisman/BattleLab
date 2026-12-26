import { describe, expect, it } from 'vitest';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';
import { D151_ROUTER_V3_HYBRID_DIGEST } from '../packages/simulation-core/src/v4/d151_router_v3_hybrid_championship/router.js';
import {
  CommandRoomSession,
  D145_OVERALL_VERDICT,
  D145_REPORT_DIGEST,
  D151_MATCH_COUNT,
  D151_OVERALL_VERDICT,
  D151_PROMOTED_COMMANDER,
  D151_PROMOTION_BENCHMARKS,
  D151_REPORT_DIGEST,
  D151_ROUTER_DIGEST,
  D151_SEED_COUNT,
  SEED_D133_DEFAULT,
  SEED_D148_DEFAULT,
  SEED_D153_DEFAULT,
  SEED_D153_DEV_MAX,
  SEED_D153_MAX,
  SEED_D153_MIN,
  SEED_D153_SEALED_MIN,
  TRUE_SYMMETRIC_ARENA_IDS,
  classifySeedPartition,
  fnv1aHex,
  isAllowedSeed,
  renderCommandRoomMarkup,
  renderNeuralControls,
  renderSymmetryHud,
  renderTelemetryStrip,
  resolveTheaterMetaRouterV3Hybrid,
  verifyCheckpointJson,
  type AiDoctrine,
  type TrueSymmetricArenaId,
} from '../apps/web/src/commandRoom/index.js';

const D153_DEV_SEED = SEED_D153_DEFAULT; // 222,100,001
const D153_SEALED_SEED = SEED_D153_SEALED_MIN + 101; // 222,850,101

const ALL_8_DOCTRINES: readonly AiDoctrine[] = [
  'scripted',
  'neural_nemesis',
  'distilled_v3',
  'attention_v2',
  'attention_memory_v3',
  'theater_meta_router_v1',
  'theater_meta_router_v2',
  'theater_meta_router_v3_hybrid',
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

describe('BattleLab D153 — Command Room v3.8 (Playable theater_meta_router_v3_hybrid + D151 Telemetry + D149 Supply Fix)', () => {
  it('enforces D153 seed partition (222,000,000–222,999,999) disjoint from Astra', () => {
    expect(SEED_D153_MIN).toBe(222_000_000);
    expect(SEED_D153_DEV_MAX).toBe(222_849_999);
    expect(SEED_D153_SEALED_MIN).toBe(222_850_000);
    expect(SEED_D153_MAX).toBe(222_999_999);
    expect(isAllowedSeed(D153_DEV_SEED)).toBe(true);
    expect(isAllowedSeed(D153_SEALED_SEED)).toBe(true);
    expect(classifySeedPartition(D153_DEV_SEED)).toBe('dev');
    expect(classifySeedPartition(D153_SEALED_SEED)).toBe('sealed');
    expect(isAllowedSeed(67_500_000)).toBe(false);
    expect(isAllowedSeed(69_999_999)).toBe(false);
  });

  it('cycles all 8 playable doctrines and wires D151 router digest c66dc9c7c25c368d', () => {
    expect(D151_ROUTER_DIGEST).toBe('c66dc9c7c25c368d');
    expect(D151_ROUTER_V3_HYBRID_DIGEST).toBe('c66dc9c7c25c368d');

    const crossing = resolveTheaterMetaRouterV3Hybrid('v4_true_symmetric_crossing');
    expect(crossing.d151SelectedCommander).toBe('rules_baseline');
    expect(crossing.resolvedDoctrine).toBe('rules_baseline');
    expect(crossing.weightDigest).toBe('rules_baseline_0p');
    expect(crossing.paramCount).toBe(0);

    const ridge = resolveTheaterMetaRouterV3Hybrid('v4_true_symmetric_ridge');
    expect(ridge.d151SelectedCommander).toBe('attention_memory_v2');
    expect(ridge.resolvedDoctrine).toBe('attention_v2');
    expect(ridge.weightDigest).toBe('03471acd56ab9389');
    expect(ridge.paramCount).toBe(495);

    const supply = resolveTheaterMetaRouterV3Hybrid('v4_true_symmetric_supply');
    expect(supply.d151SelectedCommander).toBe('attention_memory_v2');
    expect(supply.resolvedDoctrine).toBe('attention_v2');
    expect(supply.weightDigest).toBe('03471acd56ab9389');
    expect(supply.paramCount).toBe(495);

    const s = new CommandRoomSession({ mode: 'standard', seed: D153_DEV_SEED });
    expect(s.isSymmetricArenaMode()).toBe(false);
    const seen: AiDoctrine[] = [s.getState().aiDoctrine];
    for (let i = 0; i < 9; i++) {
      s.toggleAiDoctrine();
      seen.push(s.getState().aiDoctrine);
    }
    expect(seen.slice(0, 8)).toEqual(ALL_8_DOCTRINES);
    expect(seen[8]).toBe('theater_meta_router_v4');
    expect(seen[9]).toBe('scripted');
  });

  it('executes theater_meta_router_v3_hybrid live across all 3 arenas with active sub-policy switching', () => {
    const expectedByArena: Record<TrueSymmetricArenaId, { resolved: string; digest: string }> = {
      v4_true_symmetric_crossing: { resolved: 'rules_baseline', digest: 'rules_baseline_0p' },
      v4_true_symmetric_ridge: { resolved: 'attention_v2', digest: '03471acd56ab9389' },
      v4_true_symmetric_supply: { resolved: 'attention_v2', digest: '03471acd56ab9389' },
    };

    for (const arenaId of TRUE_SYMMETRIC_ARENA_IDS) {
      const s = new CommandRoomSession({
        mode: 'standard',
        seed: D153_DEV_SEED,
        aiDoctrine: 'theater_meta_router_v3_hybrid',
        symmetricArenaMode: true,
        symmetricArenaId: arenaId,
      });
      s.stepTicks(40);
      const st = s.getState();
      expect(st.aiDoctrine).toBe('theater_meta_router_v3_hybrid');
      expect(st.resolvedDoctrine).toBe(expectedByArena[arenaId].resolved);
      expect(st.resolvedWeightDigest).toBe(expectedByArena[arenaId].digest);
      expect(st.lastNeuralDecision).not.toBeNull();
      expect(st.lastNeuralDecision?.fogSafe).toBe(true);
      expect(st.lastNeuralDecision?.doctrine).toBe('theater_meta_router_v3_hybrid');
      expect(st.lastNeuralDecision?.resolvedDoctrine).toBe(expectedByArena[arenaId].resolved);
      expect(st.lastNeuralDecision?.resolvedWeightDigest).toBe(expectedByArena[arenaId].digest);

      const controlsHtml = renderNeuralControls(st);
      expect(controlsHtml).toContain('Meta-Router v3 Hybrid');
      expect(controlsHtml).toContain('D151 PROMOTE');
      const stripHtml = renderTelemetryStrip(st);
      expect(stripHtml).toContain('Meta-Router v3 Hybrid');
      expect(stripHtml).toContain(expectedByArena[arenaId].digest);
    }
  });

  it('maintains 8-way fog-of-war isolation under True-Symmetric Arena Mode', () => {
    for (const doctrine of ALL_8_DOCTRINES) {
      const session = new CommandRoomSession({
        mode: 'standard',
        seed: D153_DEV_SEED,
        aiDoctrine: doctrine,
        symmetricArenaMode: true,
        symmetricArenaId: 'v4_true_symmetric_supply',
      });
      session.stepTicks(40);
      const snap = session.getState().snapshot;
      expect(snap.fogActive).toBe(true);
      expect(snap.spectator).toBe(false);
      for (const u of snap.units) {
        if (u.side !== snap.activeSide && !u.isGhost) {
          expect(u.visible).toBe(true);
        }
      }
      const last = session.getState().lastNeuralDecision;
      if (last) {
        expect(last.fogSafe).toBe(true);
      }
    }
  }, 60_000);

  it('round-trips v3.8 checkpoints bit-exact with router_v3_hybrid + stays backward-compatible with v3.6/v3.7', () => {
    // v3.6 checkpoint compatibility
    const v36 = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D133_DEFAULT,
      aiDoctrine: 'theater_meta_router_v2',
    });
    v36.stepTicks(30);
    const v36Json = v36.exportCheckpoint();
    expect(verifyCheckpointJson(v36Json).ok).toBe(true);
    const restored36 = new CommandRoomSession({ mode: 'standard', seed: D153_DEV_SEED });
    expect(restored36.importCheckpoint(v36Json).ok).toBe(true);
    expect(restored36.getStateHash()).toBe(v36.getStateHash());

    // v3.7 checkpoint compatibility
    const v37 = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D148_DEFAULT,
      aiDoctrine: 'attention_memory_v3',
      symmetricArenaMode: true,
      symmetricArenaId: 'v4_true_symmetric_ridge',
    });
    v37.stepTicks(30);
    const v37Json = v37.exportCheckpoint();
    expect(verifyCheckpointJson(v37Json).ok).toBe(true);

    // v3.8 checkpoint round-trip across all 3 arenas with theater_meta_router_v3_hybrid
    for (const arenaId of TRUE_SYMMETRIC_ARENA_IDS) {
      const s = new CommandRoomSession({
        mode: 'standard',
        seed: D153_DEV_SEED,
        aiDoctrine: 'theater_meta_router_v3_hybrid',
        symmetricArenaMode: true,
        symmetricArenaId: arenaId,
      });
      s.stepTicks(40);
      const json = s.exportCheckpoint();
      const verified = verifyCheckpointJson(json);
      expect(verified.ok).toBe(true);
      if (verified.ok) {
        expect(verified.payload.aiDoctrine).toBe('theater_meta_router_v3_hybrid');
        expect(verified.payload.symmetricArenaId).toBe(arenaId);
      }

      const restored = new CommandRoomSession({ mode: 'standard', seed: D153_DEV_SEED });
      expect(restored.importCheckpoint(json).ok).toBe(true);
      expect(restored.getState().aiDoctrine).toBe('theater_meta_router_v3_hybrid');
      expect(restored.getStateHash()).toBe(s.getStateHash());
    }
  });

  it('rejects adversarial v3.8 router_v3_hybrid checkpoint spoof and fuzz vectors', () => {
    const base = new CommandRoomSession({
      mode: 'standard',
      seed: D153_DEV_SEED,
      aiDoctrine: 'theater_meta_router_v3_hybrid',
      symmetricArenaMode: true,
      symmetricArenaId: 'v4_true_symmetric_crossing',
    });
    base.stepTicks(20);
    const validObj = JSON.parse(base.exportCheckpoint()) as Record<string, unknown>;

    const vectors: Array<{ label: string; mutate: (o: Record<string, unknown>) => void }> = [
      {
        label: 'spoofed resolvedDoctrine for Crossing (attention_v2 instead of rules_baseline)',
        mutate: (o) => {
          o.resolvedDoctrine = 'attention_v2';
          o.resolvedWeightDigest = '03471acd56ab9389';
        },
      },
      {
        label: 'spoofed resolvedWeightDigest on Crossing',
        mutate: (o) => {
          o.resolvedWeightDigest = '92ebc3f5edb62f6b';
        },
      },
      {
        label: 'arena mismatch (Ridge arena with Crossing resolvedDoctrine)',
        mutate: (o) => {
          o.symmetricArenaId = 'v4_true_symmetric_ridge';
        },
      },
      {
        label: 'unknown doctrine string',
        mutate: (o) => {
          o.aiDoctrine = 'theater_meta_router_v9_fake';
        },
      },
      {
        label: 'tampered checksum',
        mutate: (o) => {
          o.checksum = String(o.checksum).slice(0, 7) + (String(o.checksum).endsWith('0') ? '1' : '0');
        },
      },
    ];

    for (const v of vectors) {
      const clone = structuredClone(validObj);
      v.mutate(clone);
      const raw = v.label.includes('tampered')
        ? JSON.stringify(clone)
        : resignChecksum(JSON.stringify(clone));
      const res = verifyCheckpointJson(raw);
      expect(res.ok, `Expected rejection for: ${v.label}`).toBe(false);
    }
  });

  it('renders D151 PROMOTE champion scorecard and D145 history inside #cr-symmetry-hud', () => {
    const s = new CommandRoomSession({
      mode: 'standard',
      seed: D153_DEV_SEED,
      aiDoctrine: 'theater_meta_router_v3_hybrid',
    });
    const st = s.getState();
    const hud = renderSymmetryHud(st);
    expect(hud).toContain('id="cr-symmetry-hud"');
    expect(hud).toContain('id="cr-d151-verdict"');
    expect(hud).toContain('id="cr-d151-benchmarks"');
    expect(hud).toContain('id="cr-d151-routing"');
    expect(hud).toContain(D151_OVERALL_VERDICT);
    expect(hud).toContain(D151_PROMOTED_COMMANDER);
    expect(hud).toContain(D151_REPORT_DIGEST);
    expect(hud).toContain(D151_ROUTER_DIGEST);
    expect(hud).toContain(`${D151_SEED_COUNT} seeds / ${D151_MATCH_COUNT} matches`);
    expect(hud).toContain('1619.64');
    expect(hud).toContain('65.51%');
    expect(hud).toContain('40-15-17');
    expect(hud).toContain('0.003202');
    expect(hud).toContain('3/3');
    expect(hud).toContain('Crossing → <code>rules_baseline</code>');
    expect(hud).toContain('Ridge → <code>attention_memory_v2</code>');
    expect(hud).toContain('Supply → <code>attention_memory_v2</code>');
    expect(D151_PROMOTION_BENCHMARKS[0].commander).toBe('theater_meta_router_v3_hybrid');
    // Backward-compatible D145 history block retained
    expect(hud).toContain('id="cr-d145-benchmarks"');
    expect(hud).toContain(D145_OVERALL_VERDICT);
    expect(hud).toContain(D145_REPORT_DIGEST);

    const fullHtml = renderCommandRoomMarkup(st, '', '', '', '');
    expect(fullHtml).toContain('Command Room v3.8');
    expect(fullHtml).toContain('Command Room v3.7');
    expect(fullHtml).toContain('Command Room v3.5');
  });

  it('preserves V3 parity: contestedRidge(133000010) tick 200 digest === 261fe2f9743dce02', () => {
    const check = runD142V3ParityCheck();
    expect(check.seed).toBe(133_000_010);
    expect(check.tick).toBe(200);
    expect(check.digest).toBe('261fe2f9743dce02');
    expect(check.expected).toBe('261fe2f9743dce02');
    expect(check.pass).toBe(true);
  });
});
