import { describe, expect, it } from 'vitest';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';
import {
  CommandRoomSession,
  D145_OVERALL_VERDICT,
  D145_PROMOTION_BENCHMARKS,
  D145_REPORT_DIGEST,
  SEED_D133_DEFAULT,
  SEED_D148_DEFAULT,
  SEED_D148_DEV_MAX,
  SEED_D148_MAX,
  SEED_D148_MIN,
  SEED_D148_SEALED_MIN,
  TRUE_SYMMETRIC_ARENA_IDS,
  classifySeedPartition,
  fnv1aHex,
  isAllowedSeed,
  renderCommandRoomMarkup,
  renderSymmetryHud,
  verifyCheckpointJson,
  type AiDoctrine,
  type TrueSymmetricArenaId,
} from '../apps/web/src/commandRoom/index.js';

const D148_DEV_SEED = SEED_D148_DEFAULT; // 217,100,001
const D148_SEALED_SEED = SEED_D148_SEALED_MIN + 101; // 217,850,101

const ALL_7_DOCTRINES: readonly AiDoctrine[] = [
  'scripted',
  'neural_nemesis',
  'distilled_v3',
  'attention_v2',
  'attention_memory_v3',
  'theater_meta_router_v1',
  'theater_meta_router_v2',
];

function resignChecksum(raw: string): string {
  const obj = JSON.parse(raw) as Record<string, unknown>;
  const { checksum: _old, ...rest } = obj;
  // Re-compute canonical core matching checkpoint.ts ordering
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

describe('BattleLab D148 — Command Room v3.7 (Opt-In True-Symmetric Arena Mode + Live Promotion HUD)', () => {
  it('enforces D148 seed partition (217,000,000–217,999,999)', () => {
    expect(SEED_D148_MIN).toBe(217_000_000);
    expect(SEED_D148_DEV_MAX).toBe(217_849_999);
    expect(SEED_D148_SEALED_MIN).toBe(217_850_000);
    expect(SEED_D148_MAX).toBe(217_999_999);
    expect(isAllowedSeed(D148_DEV_SEED)).toBe(true);
    expect(isAllowedSeed(D148_SEALED_SEED)).toBe(true);
    expect(classifySeedPartition(D148_DEV_SEED)).toBe('dev');
    expect(classifySeedPartition(D148_SEALED_SEED)).toBe('sealed');
    // Ensure disjoint from Astra seeds (67M–69.99M)
    expect(isAllowedSeed(67_500_000)).toBe(false);
  });

  it('defaults symmetricArenaMode to false (preserving v3.6) and toggles opt-in true across all 3 arenas', () => {
    const legacy = new CommandRoomSession({ mode: 'standard', seed: D148_DEV_SEED });
    expect(legacy.isSymmetricArenaMode()).toBe(false);
    expect(legacy.getState().symmetryTelemetry.modeLabel).toBe('legacy');
    expect(legacy.getState().symmetryTelemetry.symmetricExecution).toBe(false);
    legacy.stepTicks(30);

    // Compare against explicit symmetricArenaMode: false — must be bit-identical
    const explicitOff = new CommandRoomSession({
      mode: 'standard',
      seed: D148_DEV_SEED,
      symmetricArenaMode: false,
    });
    explicitOff.stepTicks(30);
    expect(explicitOff.getStateHash()).toBe(legacy.getStateHash());

    // Opt-in across all 3 true-symmetric arenas
    for (const arenaId of TRUE_SYMMETRIC_ARENA_IDS) {
      legacy.setSymmetricArenaId(arenaId);
      expect(legacy.isSymmetricArenaMode()).toBe(true);
      expect(legacy.getSymmetricArenaId()).toBe(arenaId);
      expect(legacy.getState().symmetryTelemetry.modeLabel).toBe('true-symmetric');
      expect(legacy.getState().symmetryTelemetry.symmetricExecution).toBe(true);
      legacy.stepTicks(40);
      const tel = legacy.getSymmetryTelemetry();
      expect(tel.controlTickDelta).toBe(tel.seat0ControlTicks - tel.seat1ControlTicks);
      expect(tel.casualtyDelta).toBe(tel.seat0Casualties - tel.seat1Casualties);
    }

    // Toggle back OFF restores legacy mode
    legacy.toggleSymmetricArenaMode();
    expect(legacy.isSymmetricArenaMode()).toBe(false);
    expect(legacy.getState().symmetryTelemetry.modeLabel).toBe('legacy');
  });

  it('renders Live Symmetry & D145 Promotion-Gate Telemetry HUD with verified benchmarks', () => {
    const s = new CommandRoomSession({
      mode: 'standard',
      seed: D148_DEV_SEED,
      aiDoctrine: 'theater_meta_router_v2',
    });
    const st = s.getState();
    const hud = renderSymmetryHud(st);
    expect(hud).toContain('id="cr-symmetry-hud"');
    expect(hud).toContain('id="cr-sym-toggle"');
    expect(hud).toContain('id="cr-sym-arena-crossing"');
    expect(hud).toContain('id="cr-sym-arena-ridge"');
    expect(hud).toContain('id="cr-sym-arena-supply"');
    expect(hud).toContain('id="cr-sym-mode-label"');
    expect(hud).toContain('id="cr-sym-ctrl-delta"');
    expect(hud).toContain('id="cr-sym-cas-delta"');
    expect(hud).toContain('id="cr-d145-benchmarks"');
    expect(hud).toContain('legacy');
    expect(hud).toContain('symmetricExecution=false');
    expect(hud).toContain(D145_OVERALL_VERDICT);
    expect(hud).toContain(D145_REPORT_DIGEST);
    expect(hud).toContain('attention_memory_v3');
    expect(hud).toContain('1594.83');
    expect(D145_PROMOTION_BENCHMARKS[0].commander).toBe('attention_memory_v3');

    const fullHtml = renderCommandRoomMarkup(st, '', '', '', '');
    expect(fullHtml).toContain('Command Room v3.7');
    expect(fullHtml).toContain('Command Room v3.5'); // backward-compatible kicker
    expect(fullHtml).toContain('cr-symmetry-hud');

    // Verify true-symmetric HUD label updates when enabled
    s.setSymmetricArenaMode(true, 'v4_true_symmetric_crossing');
    const symHud = renderSymmetryHud(s.getState());
    expect(symHud).toContain('true-symmetric');
    expect(symHud).toContain('symmetricExecution=true');
    expect(symHud).toContain('v4_true_symmetric_crossing');
  });

  it('round-trips checkpoints bit-exact with symmetricArenaMode OFF and ON + backward-compatible with v3.6', () => {
    // 1. Legacy v3.6 checkpoint (D133 seed, symmetricArenaMode omitted)
    const v36 = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D133_DEFAULT,
      aiDoctrine: 'theater_meta_router_v2',
    });
    v36.stepTicks(40);
    const v36Json = v36.exportCheckpoint();
    const v36Parsed = JSON.parse(v36Json) as Record<string, unknown>;
    expect(v36Parsed.symmetricArenaMode).toBeUndefined();
    expect(v36Parsed.symmetricArenaId).toBeUndefined();
    const v36Verified = verifyCheckpointJson(v36Json);
    expect(v36Verified.ok).toBe(true);
    const v36Restored = new CommandRoomSession({ mode: 'standard', seed: D148_DEV_SEED });
    expect(v36Restored.importCheckpoint(v36Json).ok).toBe(true);
    expect(v36Restored.isSymmetricArenaMode()).toBe(false);
    expect(v36Restored.getStateHash()).toBe(v36.getStateHash());

    // 2. Explicit symmetricArenaMode=false checkpoint
    const explicitFalseJson = resignChecksum(JSON.stringify({ ...v36Parsed, symmetricArenaMode: false }));
    expect(verifyCheckpointJson(explicitFalseJson).ok).toBe(true);

    // 3. All 3 true-symmetric arenas round-trip bit-exact with symmetricArenaMode=true
    for (const arenaId of TRUE_SYMMETRIC_ARENA_IDS as readonly TrueSymmetricArenaId[]) {
      const sym = new CommandRoomSession({
        mode: 'standard',
        seed: D148_DEV_SEED,
        aiDoctrine: 'attention_memory_v3',
        symmetricArenaMode: true,
        symmetricArenaId: arenaId,
      });
      sym.stepTicks(60);
      const json = sym.exportCheckpoint();
      const verified = verifyCheckpointJson(json);
      expect(verified.ok).toBe(true);
      if (verified.ok) {
        expect(verified.payload.symmetricArenaMode).toBe(true);
        expect(verified.payload.symmetricArenaId).toBe(arenaId);
      }

      const restored = new CommandRoomSession({ mode: 'standard', seed: D148_DEV_SEED });
      const imp = restored.importCheckpoint(json);
      expect(imp.ok).toBe(true);
      expect(restored.isSymmetricArenaMode()).toBe(true);
      expect(restored.getSymmetricArenaId()).toBe(arenaId);
      expect(restored.getStateHash()).toBe(sym.getStateHash());
      expect(restored.getSymmetryTelemetry().seat0ControlTicks).toBe(
        sym.getSymmetryTelemetry().seat0ControlTicks,
      );
      expect(restored.getSymmetryTelemetry().seat1ControlTicks).toBe(
        sym.getSymmetryTelemetry().seat1ControlTicks,
      );
    }
  });

  it('rejects adversarial symmetricArenaMode/symmetricArenaId fuzz vectors', () => {
    const base = new CommandRoomSession({
      mode: 'standard',
      seed: D148_DEV_SEED,
      symmetricArenaMode: true,
      symmetricArenaId: 'v4_true_symmetric_ridge',
    });
    base.stepTicks(20);
    const validObj = JSON.parse(base.exportCheckpoint()) as Record<string, unknown>;

    const vectors: Array<{ label: string; mutate: (o: Record<string, unknown>) => void }> = [
      { label: 'tampered mode without re-signing', mutate: (o) => { o.symmetricArenaMode = false; } },
      { label: 'tampered arenaId without re-signing', mutate: (o) => { o.symmetricArenaId = 'v4_true_symmetric_crossing'; } },
      { label: 'non-boolean string symmetricArenaMode', mutate: (o) => { o.symmetricArenaMode = 'true'; } },
      { label: 'non-boolean number symmetricArenaMode', mutate: (o) => { o.symmetricArenaMode = 1; } },
      { label: 'unknown symmetricArenaId', mutate: (o) => { o.symmetricArenaId = 'v4_fake_arena'; } },
      { label: 'symmetricArenaId with symmetricArenaMode=false', mutate: (o) => { o.symmetricArenaMode = false; } },
      { label: 'symmetricArenaId omitted with symmetricArenaMode=true', mutate: (o) => { delete o.symmetricArenaId; } },
      { label: 'flipped checksum digit', mutate: (o) => { o.checksum = String(o.checksum).slice(0, 7) + (String(o.checksum).endsWith('0') ? '1' : '0'); } },
    ];

    for (const v of vectors) {
      const clone = structuredClone(validObj);
      v.mutate(clone);
      const raw = v.label.includes('without re-signing') || v.label.includes('flipped')
        ? JSON.stringify(clone)
        : resignChecksum(JSON.stringify(clone));
      const res = verifyCheckpointJson(raw);
      expect(res.ok, `Expected rejection for: ${v.label}`).toBe(false);
    }
  });

  it('maintains 7-way fog-of-war isolation under True-Symmetric Arena Mode', () => {
    for (const doctrine of ALL_7_DOCTRINES) {
      const session = new CommandRoomSession({
        mode: 'standard',
        seed: D148_DEV_SEED,
        aiDoctrine: doctrine,
        symmetricArenaMode: true,
        symmetricArenaId: 'v4_true_symmetric_ridge',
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

  it('preserves V3 parity: contestedRidge(133000010) tick 200 digest === 261fe2f9743dce02', () => {
    const check = runD142V3ParityCheck();
    expect(check.seed).toBe(133_000_010);
    expect(check.tick).toBe(200);
    expect(check.digest).toBe('261fe2f9743dce02');
    expect(check.expected).toBe('261fe2f9743dce02');
    expect(check.pass).toBe(true);
  });
});
