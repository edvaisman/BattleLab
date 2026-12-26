import { describe, expect, it } from 'vitest';
import {
  classifySeedPartition,
  CommandRoomSession,
  D84_ATTENTION_MEMORY_CHECKPOINT,
  D97_ATTENTION_V2_CHECKPOINT,
  exportAarMarkdown,
  isAllowedSeed,
  META_ROUTER_V1_TABLE,
  renderCommandRoomMarkup,
  renderNeuralControls,
  renderTelemetryStrip,
  resolveTheaterMetaRouter,
  RULES_BASELINE_DIGEST,
  SEED_D125_DEFAULT,
  SEED_D125_DEV_MAX,
  SEED_D125_MAX,
  SEED_D125_MIN,
  SEED_D125_SEALED_MIN,
  verifyAarJson,
  verifyCheckpointJson,
  type AiDoctrine,
} from '../apps/web/src/commandRoom/index.js';
import {
  runD125FogIsolationMatrix,
  runD125FuzzAudit,
} from '../apps/web/src/commandRoom/d125AuditHarness.js';

const D125_DEV_SEED = SEED_D125_DEFAULT;
const D125_SEALED_SEED = SEED_D125_SEALED_MIN + 101;

describe('BattleLab D125 — Command Room v3.5 (6-Way AI Meta-Router + Crash-Recovery Checkpoints)', () => {
  it('enforces D125 seed partition (193M–193.99M) and rejects Astra (67M–69.99M) & out-of-range seeds', () => {
    expect(isAllowedSeed(SEED_D125_MIN)).toBe(true);
    expect(isAllowedSeed(SEED_D125_DEV_MAX)).toBe(true);
    expect(isAllowedSeed(SEED_D125_SEALED_MIN)).toBe(true);
    expect(isAllowedSeed(SEED_D125_MAX)).toBe(true);

    expect(classifySeedPartition(SEED_D125_MIN)).toBe('dev');
    expect(classifySeedPartition(SEED_D125_DEV_MAX)).toBe('dev');
    expect(classifySeedPartition(SEED_D125_SEALED_MIN)).toBe('sealed');
    expect(classifySeedPartition(SEED_D125_MAX)).toBe('sealed');

    expect(isAllowedSeed(67_000_000)).toBe(false);
    expect(isAllowedSeed(68_500_000)).toBe(false);
    expect(isAllowedSeed(69_999_999)).toBe(false);
    expect(isAllowedSeed(SEED_D125_MIN - 1)).toBe(false);
    expect(isAllowedSeed(SEED_D125_MAX + 1)).toBe(false);
  });

  it('auto-routes theater_meta_router_v1 deterministically by theater with exact weight digests', () => {
    const ridge = resolveTheaterMetaRouter('contested_ridge');
    expect(ridge.resolvedDoctrine).toBe('neural_nemesis');
    expect(ridge.weightDigest).toBe(D84_ATTENTION_MEMORY_CHECKPOINT.weightDigest);

    const crossing = resolveTheaterMetaRouter('river_crossing');
    expect(crossing.resolvedDoctrine).toBe('attention_v2');
    expect(crossing.weightDigest).toBe(D97_ATTENTION_V2_CHECKPOINT.weightDigest);

    const supply = resolveTheaterMetaRouter('supply_lines');
    expect(supply.resolvedDoctrine).toBe('rules_baseline');
    expect(supply.weightDigest).toBe(RULES_BASELINE_DIGEST);

    expect(META_ROUTER_V1_TABLE.contested_ridge.shortTag).toBe('v1');
    expect(META_ROUTER_V1_TABLE.river_crossing.shortTag).toBe('v2');
    expect(META_ROUTER_V1_TABLE.supply_lines.shortTag).toBe('rules_baseline');

    // Verify in live session across modes
    const std = new CommandRoomSession({ mode: 'standard', seed: D125_DEV_SEED, aiDoctrine: 'theater_meta_router_v1' });
    std.stepTicks(20);
    expect(std.getState().resolvedDoctrine).toBe('neural_nemesis');
    expect(std.getState().resolvedWeightDigest).toBe('e308baf28fcbdb1f');

    const res = new CommandRoomSession({ mode: 'rescue', seed: D125_DEV_SEED, aiDoctrine: 'theater_meta_router_v1' });
    res.stepTicks(20);
    expect(res.getState().resolvedDoctrine).toBe('attention_v2');
    expect(res.getState().resolvedWeightDigest).toBe('03471acd56ab9389');

    const camp = new CommandRoomSession({ mode: 'campaign', seed: D125_DEV_SEED, aiDoctrine: 'theater_meta_router_v1' });
    camp.stepTicks(20);
    expect(camp.getState().resolvedDoctrine).toBe('rules_baseline');
    expect(camp.getState().resolvedWeightDigest).toBe('rules_baseline_0p');
  });

  it('cycles all 7 AI doctrines via #cr-ai-toggle and renders v3.5 meta-router & checkpoint UI', () => {
    const session = new CommandRoomSession({ mode: 'standard', seed: D125_DEV_SEED });
    const seen: AiDoctrine[] = [session.getState().aiDoctrine];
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

    session.setAiDoctrine('theater_meta_router_v1');
    session.stepTicks(20);
    const st = session.getState();
    const controls = renderNeuralControls(st);
    expect(controls).toContain('id="cr-ai-toggle"');
    expect(controls).toContain('data-doctrine="theater_meta_router_v1"');
    expect(controls).toContain('data-resolved-doctrine="neural_nemesis"');
    expect(controls).toContain('data-weight-digest="e308baf28fcbdb1f"');

    const telemetry = renderTelemetryStrip(st);
    expect(telemetry).toContain('Meta-Router v1');
    expect(telemetry).toContain('e308baf28fcbdb1f');

    const markup = renderCommandRoomMarkup(st, '', '', '', '');
    expect(markup).toContain('Command Room v3.5');
    expect(markup).toContain('id="cr-export-checkpoint"');
    expect(markup).toContain('id="cr-import-checkpoint"');
    expect(markup).toContain('id="cr-checkpoint-io"');
    expect(markup).toContain('id="cr-checkpoint-status"');
  });

  it('round-trips checksummed AAR JSON & Markdown with theater_meta_router_v1 + resolved doctrine & digest', () => {
    for (const [mode, expectedResolved, expectedDigest] of [
      ['standard', 'neural_nemesis', 'e308baf28fcbdb1f'],
      ['rescue', 'attention_v2', '03471acd56ab9389'],
      ['campaign', 'rules_baseline', 'rules_baseline_0p'],
    ] as const) {
      const session = new CommandRoomSession({ mode, seed: D125_DEV_SEED, aiDoctrine: 'theater_meta_router_v1' });
      session.stepTicks(40);
      const json = session.exportAarJson();
      const verified = verifyAarJson(json);
      expect(verified.ok).toBe(true);
      if (verified.ok) {
        expect(verified.bundle.aiDoctrine).toBe('theater_meta_router_v1');
        expect(verified.bundle.resolvedDoctrine).toBe(expectedResolved);
        expect(verified.bundle.resolvedWeightDigest).toBe(expectedDigest);
      }
      const md = exportAarMarkdown(session.getState().aar);
      expect(md).toContain('BattleLab V4 · Command Room');
      expect(md).toContain('theater_meta_router_v1');
      expect(md).toContain(expectedResolved);
      expect(md).toContain(expectedDigest);
    }
  });

  it('preserves bit-exact mid-battle checkpoint export -> import -> resume parity across modes', () => {
    const live = new CommandRoomSession({
      mode: 'standard',
      seed: D125_DEV_SEED,
      aiDoctrine: 'theater_meta_router_v1',
      refusalGateMode: 'mlp_v4',
    });
    live.stepTicks(30);
    live.applyIntentPlan('rescue-escort');
    live.addWaypoint(12, -8);
    live.stepTicks(30);

    const cpJson = live.exportCheckpoint();
    const verified = verifyCheckpointJson(cpJson);
    expect(verified.ok).toBe(true);

    const restored = new CommandRoomSession({ mode: 'rescue', seed: D125_SEALED_SEED });
    const importRes = restored.importCheckpoint(cpJson);
    expect(importRes.ok).toBe(true);
    expect(restored.getState().checkpointStatus).toContain('restored bit-exact');
    expect(restored.getState().aar.stateHash).toBe(live.getState().aar.stateHash);
    expect(restored.getState().snapshot.tick).toBe(live.getState().snapshot.tick);
    expect(restored.getState().resolvedDoctrine).toBe('neural_nemesis');
    expect(restored.getState().resolvedWeightDigest).toBe('e308baf28fcbdb1f');

    // Step BOTH forward 60 more ticks and assert bit-exact resume parity
    live.stepTicks(60);
    restored.stepTicks(60);
    expect(restored.getState().snapshot.tick).toBe(live.getState().snapshot.tick);
    expect(restored.getState().aar.stateHash).toBe(live.getState().aar.stateHash);
    expect(restored.getState().aar.sides[0].alive).toBe(live.getState().aar.sides[0].alive);
    expect(restored.getState().aar.sides[1].alive).toBe(live.getState().aar.sides[1].alive);

    // Reject tampered checkpoint cleanly without clobbering restored session
    const beforeHash = restored.getState().aar.stateHash;
    const tampered = cpJson.replace('"neural_nemesis"', '"attention_v2"');
    const badRes = restored.importCheckpoint(tampered);
    expect(badRes.ok).toBe(false);
    expect(restored.getState().checkpointStatus).toContain('REJECTED');
    expect(restored.getState().aar.stateHash).toBe(beforeHash);
  });

  it('passes 6-way fog-isolation matrix (6 doctrines × 4 modes × 2 seeds = 48 checks)', () => {
    const matrix = runD125FogIsolationMatrix(D125_DEV_SEED, D125_SEALED_SEED);
    expect(matrix.doctrines).toBe(6);
    expect(matrix.modes).toBe(4);
    expect(matrix.seedsPerMode).toBe(2);
    expect(matrix.totalChecks).toBe(48);
    expect(matrix.failures).toEqual([]);
    expect(matrix.passed).toBe(48);
  }, 120_000);

  it('rejects >= 150 adversarial corrupted-checkpoint & tampered-AAR fuzz vectors with 0 silent accepts', () => {
    const summary = runD125FuzzAudit(D125_DEV_SEED);
    expect(summary.totalVectors).toBeGreaterThanOrEqual(150);
    expect(summary.failures).toEqual([]);
    expect(summary.unexpectedlyAccepted).toBe(0);
    expect(summary.rejectedVectors).toBe(summary.totalVectors);
  });
});
