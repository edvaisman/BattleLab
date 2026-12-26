import { describe, expect, it } from 'vitest';
import {
  D83_MLP_REFUSAL_V4_CHECKPOINT,
  D84_ATTENTION_MEMORY_CHECKPOINT,
  SEED_D78_DEFAULT,
  SEED_D85_DEFAULT,
  SEED_D87_DEFAULT,
  SEED_D91_DEFAULT,
  SEED_D91_DEV_MAX,
  SEED_D91_MAX,
  SEED_D91_MIN,
  SEED_D91_SEALED_MIN,
  SEED_DEFAULT,
  CommandRoomSession,
  assertSeedInRange,
  classifySeedPartition,
  computeResponsiveLayout,
  decideNeuralNemesis,
  createNeuralNemesisMemory,
  evaluateMlpRefusalGateV4,
  exportAarJson,
  exportAarMarkdown,
  isAllowedSeed,
  renderCommandRoomMarkup,
  verifyAarJson,
  type CommandRoomMode,
} from '../apps/web/src/commandRoom/index.js';

describe('BattleLab D91 — Command Room v3.1 (Neural Nemesis + MLP v4 Refusal Gate)', () => {
  it('registers D91 seed partition (159M–159.99M, sealed 159.85M+) while keeping D71/D78/D85/D87 and rejecting Astra', () => {
    expect(isAllowedSeed(SEED_DEFAULT)).toBe(true);
    expect(isAllowedSeed(SEED_D78_DEFAULT)).toBe(true);
    expect(isAllowedSeed(SEED_D85_DEFAULT)).toBe(true);
    expect(isAllowedSeed(SEED_D87_DEFAULT)).toBe(true);
    expect(isAllowedSeed(SEED_D91_MIN)).toBe(true);
    expect(isAllowedSeed(SEED_D91_DEFAULT)).toBe(true);
    expect(isAllowedSeed(SEED_D91_DEV_MAX)).toBe(true);
    expect(isAllowedSeed(SEED_D91_SEALED_MIN)).toBe(true);
    expect(isAllowedSeed(SEED_D91_MAX)).toBe(true);

    expect(classifySeedPartition(SEED_D91_MIN)).toBe('dev');
    expect(classifySeedPartition(SEED_D91_DEV_MAX)).toBe('dev');
    expect(classifySeedPartition(SEED_D91_SEALED_MIN)).toBe('sealed');
    expect(classifySeedPartition(SEED_D91_MAX)).toBe('sealed');

    // Astra seed range strictly forbidden
    expect(isAllowedSeed(67_000_000)).toBe(false);
    expect(isAllowedSeed(68_500_000)).toBe(false);
    expect(isAllowedSeed(69_999_999)).toBe(false);
    expect(() => assertSeedInRange(67_123_456)).toThrow(RangeError);
    expect(isAllowedSeed(158_999_999)).toBe(false);
    expect(isAllowedSeed(160_000_000)).toBe(false);
  });

  it('embeds exact frozen D83 (462p, τ=0.53) and D84 (495p) checkpoints with zero Node/env dependencies', () => {
    expect(D83_MLP_REFUSAL_V4_CHECKPOINT.paramCount).toBe(462);
    expect(D83_MLP_REFUSAL_V4_CHECKPOINT.refuseThreshold).toBe(0.53);
    expect(D83_MLP_REFUSAL_V4_CHECKPOINT.checkpointSha256).toBe(
      '4320e491936d19b1e19f1a4b46b0b0eb4faed7131c2dc298d59e473a565d7cb8',
    );
    expect(
      D83_MLP_REFUSAL_V4_CHECKPOINT.W1.length +
        D83_MLP_REFUSAL_V4_CHECKPOINT.b1.length +
        D83_MLP_REFUSAL_V4_CHECKPOINT.W2.length +
        D83_MLP_REFUSAL_V4_CHECKPOINT.b2.length,
    ).toBe(462);

    expect(D84_ATTENTION_MEMORY_CHECKPOINT.id).toBe('attention_memory_trained');
    expect(D84_ATTENTION_MEMORY_CHECKPOINT.paramCount).toBe(495);
    expect(D84_ATTENTION_MEMORY_CHECKPOINT.weightDigest).toBe('e308baf28fcbdb1f');
    expect(
      D84_ATTENTION_MEMORY_CHECKPOINT.w1.length +
        D84_ATTENTION_MEMORY_CHECKPOINT.b1.length +
        D84_ATTENTION_MEMORY_CHECKPOINT.w2.length +
        D84_ATTENTION_MEMORY_CHECKPOINT.b2.length +
        D84_ATTENTION_MEMORY_CHECKPOINT.wc.length +
        1,
    ).toBe(495);
  });

  it('runs Neural Nemesis strictly on fog-safe observations across all 4 modes', () => {
    const modes: CommandRoomMode[] = ['standard', 'rescue', 'campaign', 'puzzle'];
    for (const mode of modes) {
      const session = new CommandRoomSession({
        mode,
        seed: SEED_D91_DEFAULT,
        aiDoctrine: 'neural_nemesis',
        spectator: false,
      });
      const obsBefore = session.getEnemyFogObservation();
      expect(obsBefore.fogSafe).toBe(true);
      expect(obsBefore.visibleEnemyCount).toBeGreaterThanOrEqual(0);

      // Even if player turns Spectator ON, Neural Nemesis observation remains strictly fog-safe
      session.setSpectator(true);
      const obsDuringSpectator = session.getEnemyFogObservation();
      expect(obsDuringSpectator.fogSafe).toBe(true);
      expect(obsDuringSpectator.visibleEnemyCount).toBe(obsBefore.visibleEnemyCount);

      session.stepTicks(20);
      const st = session.getState();
      expect(st.aiDoctrine).toBe('neural_nemesis');
      expect(st.lastNeuralDecision).not.toBeNull();
      expect(st.lastNeuralDecision?.fogSafe).toBe(true);
      expect(st.lastNeuralDecision?.rationaleTag).toBe('attention_memory_trained_mlp');
    }

    // Direct determinism check on decideNeuralNemesis
    const memA = createNeuralNemesisMemory();
    const memB = createNeuralNemesisMemory();
    const obs = {
      tick: 120,
      theater: 'contested_ridge' as const,
      theaterPhase: 'mid' as const,
      objectiveDelta: -0.1,
      ownTotalAlive: 600,
      ownCenterAlive: 250,
      ownRouting: 20,
      ownReserveReady: 120,
      ownMorale: 0.78,
      ownSupply: 0.85,
      ownObjectiveControl: 0.5,
      reports: [{ sector: 'left' as const, estimatedStrength: 180, decayedConfidence: 0.9, ageTicks: 0 }],
      visibleEnemyCount: 1,
      ghostCount: 0,
      fogSafe: true as const,
    };
    expect(decideNeuralNemesis(obs, memA)).toEqual(decideNeuralNemesis(obs, memB));
  });

  it('fires MLP v4 Refusal Gate on suicidal/exhausted orders and displays rationale badges in live log & AAR', () => {
    // Borderline v4_supply_lines exhaustion case from D83 root-cause analysis
    const exhaustedSupplyOrder = [0.74, 0.43, 0.62, 0.38, 1.0, 0.0, 0.68, 0.72, 1.0, 0.95, 0.0, 1.0];
    const evalRes = evaluateMlpRefusalGateV4(exhaustedSupplyOrder);
    expect(evalRes.refuse).toBe(true);
    expect(evalRes.refuseProb).toBeGreaterThanOrEqual(0.53);
    expect(evalRes.action).toBe('refuse_with_reason');
    expect(evalRes.reasonLabel).toBe('Exhausted Under High-Risk Order');

    const session = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D91_DEFAULT,
      refusalGateMode: 'mlp_v4',
    });
    const firstFriendly = session.getState().snapshot.units.find((u) => u.side === 0);
    expect(firstFriendly).toBeDefined();
    const rec = session.evaluateRefusalForFormation(
      firstFriendly!.index,
      'rescue-escort',
      exhaustedSupplyOrder,
    );
    expect(rec).not.toBeNull();
    expect(rec?.gateMode).toBe('mlp_v4');
    expect(rec?.reasonLabel).toBe('Exhausted Under High-Risk Order');

    session.setAarOpen(true);
    const markup = renderCommandRoomMarkup(session.getState());
    expect(markup).toContain('cr-refusal-badge');
    expect(markup).toContain('Exhausted Under High-Risk Order');
    expect(markup).toContain('MLP v4');
  });

  it('round-trips AAR JSON + Markdown with aiDoctrine/refusalGateMode and rejects tampered/fuzz payloads', () => {
    const session = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D91_SEALED_MIN + 7,
      aiDoctrine: 'neural_nemesis',
      refusalGateMode: 'mlp_v4',
    });
    const u0 = session.getState().snapshot.units.find((u) => u.side === 0)!;
    session.evaluateRefusalForFormation(u0.index, 'rescue-escort', [
      0.74, 0.43, 0.62, 0.38, 1.0, 0.0, 0.68, 0.72, 1.0, 0.95, 0.0, 1.0,
    ]);
    session.stepTicks(20);

    const aarJson = session.exportAarJson();
    const verified = verifyAarJson(aarJson);
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.bundle.seed).toBe(SEED_D91_SEALED_MIN + 7);
      expect(verified.bundle.partition).toBe('sealed');
      expect(verified.bundle.aiDoctrine).toBe('neural_nemesis');
      expect(verified.bundle.refusalGateMode).toBe('mlp_v4');
      expect(verified.bundle.refusalCount).toBe(1);
    }

    const md = session.exportAarMarkdown();
    expect(md).toContain('BattleLab V4 · Command Room');
    expect(md).toContain('neural_nemesis');
    expect(md).toContain('mlp_v4');

    // XSS escaping check in Markdown export
    const xssReport = {
      ...session.getState().aar,
      modeSummary: '<script>alert(1)</script> summary',
      stateHash: 'abc123',
    };
    const xssMd = exportAarMarkdown(xssReport);
    expect(xssMd).not.toContain('<script>');
    expect(xssMd).toContain('&lt;script&gt;');

    // Fuzz rejection: invalid aiDoctrine, refusalGateMode, refusalCount, and tampered checksum
    const parsed = JSON.parse(aarJson) as Record<string, unknown>;
    expect(verifyAarJson(JSON.stringify({ ...parsed, aiDoctrine: 'cheat_ai' })).ok).toBe(false);
    expect(verifyAarJson(JSON.stringify({ ...parsed, refusalGateMode: 'bypass' })).ok).toBe(false);
    expect(verifyAarJson(JSON.stringify({ ...parsed, refusalCount: -1 })).ok).toBe(false);
    expect(verifyAarJson(JSON.stringify({ ...parsed, refusalCount: 99_999 })).ok).toBe(false);
    expect(verifyAarJson(JSON.stringify({ ...parsed, aiDoctrine: 'scripted' })).ok).toBe(false);
    expect(
      verifyAarJson(
        exportAarJson({ ...session.getState().aar, aiDoctrine: 'scripted', refusalGateMode: 'rules' }),
      ).ok,
    ).toBe(false); // Re-signing cannot turn a neural run into a scripted one.
    session.setAiDoctrine('scripted');
    session.setRefusalGateMode('rules');
    expect(verifyAarJson(session.exportAarJson()).ok).toBe(true);
  });

  it('renders #cr-ai-toggle and #cr-gate-toggle with 320px mobile touch targets (>= 44px)', () => {
    const layout = computeResponsiveLayout(320, 640);
    expect(layout.mode).toBe('mobile');
    expect(layout.minTouchTargetPx).toBeGreaterThanOrEqual(44);

    const session = new CommandRoomSession({ mode: 'standard', seed: SEED_D91_DEFAULT });
    const htmlOff = renderCommandRoomMarkup(session.getState());
    expect(htmlOff).toContain('id="cr-ai-toggle"');
    expect(htmlOff).toContain('AI: Scripted');
    expect(htmlOff).toContain('id="cr-gate-toggle"');
    expect(htmlOff).toContain('Gate: Rules Gate');
    expect(htmlOff).toContain('Command Room v3.1');

    session.toggleAiDoctrine();
    session.toggleRefusalGateMode();
    const htmlOn = renderCommandRoomMarkup(session.getState());
    expect(htmlOn).toContain('AI: Neural Nemesis');
    expect(htmlOn).toContain('Gate: MLP v4 Gate');
    expect(htmlOn).toContain('aria-pressed="true"');
  });
});
