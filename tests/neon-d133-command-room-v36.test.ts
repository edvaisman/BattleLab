import { describe, expect, it } from 'vitest';
import {
  CommandRoomSession,
  SEED_D133_DEFAULT,
  SEED_D133_DEV_MAX,
  SEED_D133_MAX,
  SEED_D133_MIN,
  SEED_D133_SEALED_MIN,
  classifySeedPartition,
  isAllowedSeed,
  renderCombinedOpsInspector,
  renderCommandRoomMarkup,
  renderNeuralControls,
  resolveTheaterMetaRouterV2,
  verifyCheckpointJson,
  type AiDoctrine,
} from '../apps/web/src/commandRoom/index.js';
import {
  runD133FuzzAudit,
  runD133SevenWayFogAudit,
} from '../apps/web/src/commandRoom/d133AuditHarness.js';

const D133_DEV_SEED = SEED_D133_DEFAULT; // 201,100,001
const D133_SEALED_SEED = SEED_D133_SEALED_MIN + 101; // 201,850,101

describe('BattleLab D133 — Command Room v3.6 (7-Doctrine Router v2 + Combined-Ops Inspector)', () => {
  it('enforces D133 seed partition (201,000,000–201,999,999)', () => {
    expect(SEED_D133_MIN).toBe(201_000_000);
    expect(SEED_D133_DEV_MAX).toBe(201_849_999);
    expect(SEED_D133_SEALED_MIN).toBe(201_850_000);
    expect(SEED_D133_MAX).toBe(201_999_999);
    expect(isAllowedSeed(D133_DEV_SEED)).toBe(true);
    expect(isAllowedSeed(D133_SEALED_SEED)).toBe(true);
    expect(classifySeedPartition(D133_DEV_SEED)).toBe('dev');
    expect(classifySeedPartition(D133_SEALED_SEED)).toBe('sealed');
  });

  it('routes theater_meta_router_v2 strictly to v3 (Ridge) and v2 (Crossing & Supply) with zero rejected v1', () => {
    const ridge = resolveTheaterMetaRouterV2('contested_ridge');
    const crossing = resolveTheaterMetaRouterV2('river_crossing');
    const supply = resolveTheaterMetaRouterV2('supply_lines');

    expect(ridge.resolvedDoctrine).toBe('attention_memory_v3');
    expect(ridge.weightDigest).toBe('92ebc3f5edb62f6b');
    expect(crossing.resolvedDoctrine).toBe('attention_v2');
    expect(crossing.weightDigest).toBe('03471acd56ab9389');
    expect(supply.resolvedDoctrine).toBe('attention_v2');
    expect(supply.weightDigest).toBe('03471acd56ab9389');

    for (const r of [ridge, crossing, supply]) {
      expect(r.resolvedDoctrine).not.toBe('neural_nemesis');
    }

    const std = new CommandRoomSession({ mode: 'standard', seed: D133_DEV_SEED, aiDoctrine: 'theater_meta_router_v2' });
    std.stepTicks(20);
    expect(std.getState().resolvedDoctrine).toBe('attention_memory_v3');
    expect(std.getState().resolvedWeightDigest).toBe('92ebc3f5edb62f6b');

    const res = new CommandRoomSession({ mode: 'rescue', seed: D133_DEV_SEED, aiDoctrine: 'theater_meta_router_v2' });
    res.stepTicks(20);
    expect(res.getState().resolvedDoctrine).toBe('attention_v2');
    expect(res.getState().resolvedWeightDigest).toBe('03471acd56ab9389');

    const camp = new CommandRoomSession({ mode: 'campaign', seed: D133_DEV_SEED, aiDoctrine: 'theater_meta_router_v2' });
    camp.stepTicks(20);
    expect(camp.getState().resolvedDoctrine).toBe('attention_v2');
    expect(camp.getState().resolvedWeightDigest).toBe('03471acd56ab9389');
  });

  it('cycles all 7 doctrines and renders Meta-Router v2 + Combined-Ops Inspector UI', () => {
    const session = new CommandRoomSession({ mode: 'standard', seed: D133_DEV_SEED, aiDoctrine: 'theater_meta_router_v2' });
    session.stepTicks(20);
    const st = session.getState();

    const controls = renderNeuralControls(st);
    expect(controls).toContain('Meta-Router v2');
    expect(controls).toContain('attention_memory_v3');
    expect(controls).toContain('92ebc3f5edb62f6b');

    const inspector = renderCombinedOpsInspector(st);
    expect(inspector).toContain('id="cr-combined-ops-inspector"');
    expect(inspector).toContain('id="cr-sub-refusal"');
    expect(inspector).toContain('id="cr-sub-medic"');
    expect(inspector).toContain('id="cr-sub-bridge"');
    expect(inspector).toContain('id="cr-co-rescues"');
    expect(inspector).toContain('id="cr-co-refusals"');
    expect(inspector).toContain('id="cr-co-deadlocks"');
    expect(inspector).toContain('id="cr-co-supply"');

    const fullHtml = renderCommandRoomMarkup(st, '', '', '', '');
    expect(fullHtml).toContain('cr-combined-ops-inspector');

    const seen: AiDoctrine[] = [];
    session.setAiDoctrine('scripted');
    seen.push(session.getState().aiDoctrine);
    for (let i = 0; i < 9; i++) {
      session.toggleAiDoctrine();
      seen.push(session.getState().aiDoctrine);
    }
    expect(seen).toEqual([
      'scripted',
      'neural_nemesis',
      'distilled_v3',
      'attention_v2',
      'attention_memory_v3',
      'theater_meta_router_v1',
      'theater_meta_router_v2',
      'theater_meta_router_v3_hybrid',
      'theater_meta_router_v4',
      'scripted',
    ]);
  });

  it('persists Combined-Ops subsystem toggles & telemetry deterministically across checkpoints', () => {
    const s = new CommandRoomSession({
      mode: 'rescue',
      seed: D133_DEV_SEED,
      aiDoctrine: 'theater_meta_router_v2',
    });
    expect(s.getSubsystems()).toEqual({
      refusalGateEnabled: true,
      medicRescueEnabled: true,
      bridgeArbitrationEnabled: true,
    });

    // Disabling refusalGateEnabled bypasses refusal evaluation
    s.setSubsystemEnabled('refusalGateEnabled', false);
    expect(s.evaluateRefusalForFormation(0, 'rescue-escort', [0.99, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99, 0.99])).toBeNull();

    // Disable bridgeArbitrationEnabled to observe deadlock counting during crossing
    s.setSubsystemEnabled('bridgeArbitrationEnabled', false);
    s.stepTicks(60);

    const exported = s.exportCheckpoint();
    const verified = verifyCheckpointJson(exported);
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.payload.aiDoctrine).toBe('theater_meta_router_v2');
      expect(verified.payload.resolvedDoctrine).toBe('attention_v2');
      expect(verified.payload.resolvedWeightDigest).toBe('03471acd56ab9389');
      expect(verified.payload.subsystems).toEqual({
        refusalGateEnabled: false,
        medicRescueEnabled: true,
        bridgeArbitrationEnabled: false,
      });
      expect(verified.payload.initialSubsystems).toEqual({
        refusalGateEnabled: true,
        medicRescueEnabled: true,
        bridgeArbitrationEnabled: true,
      });
    }

    const restored = new CommandRoomSession({ mode: 'standard', seed: D133_DEV_SEED });
    const importRes = restored.importCheckpoint(exported);
    expect(importRes.ok).toBe(true);
    expect(restored.getStateHash()).toBe(s.getStateHash());
    expect(restored.getSubsystems()).toEqual(s.getSubsystems());
    expect(restored.getState().resolvedDoctrine).toBe('attention_v2');
    expect(restored.getState().combinedOpsTelemetry.supplyDeliveryRatio).toBeGreaterThanOrEqual(0);
    expect(restored.getState().combinedOpsTelemetry.supplyDeliveryRatio).toBeLessThanOrEqual(1);
  });

  it('passes 7-way fog-of-war isolation audit (7 doctrines × 4 modes × 2 seeds = 56/56 checks)', () => {
    const matrix = runD133SevenWayFogAudit(D133_DEV_SEED, D133_SEALED_SEED);
    expect(matrix.doctrines).toBe(7);
    expect(matrix.modes).toBe(4);
    expect(matrix.seedsPerMode).toBe(2);
    expect(matrix.totalChecks).toBe(56);
    expect(matrix.failures).toEqual([]);
    expect(matrix.passed).toBe(56);
  }, 120_000);

  it('rejects 270+ adversarial checkpoint fuzz vectors incl. router_v2 spoofs & tampered subsystems', () => {
    const summary = runD133FuzzAudit(D133_DEV_SEED);
    expect(summary.totalVectors).toBeGreaterThanOrEqual(270);
    expect(summary.failures).toEqual([]);
    expect(summary.unexpectedlyAccepted).toBe(0);
    expect(summary.uncaughtErrors).toBe(0);
    expect(summary.rejectedVectors).toBe(summary.totalVectors);
  });
});
