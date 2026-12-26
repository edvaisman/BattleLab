import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  exportAarJson,
  exportAarMarkdown,
  verifyAarJson,
} from '../apps/web/src/commandRoom/aarExport.js';
import {
  assertSeedInRange,
  classifySeedPartition,
  isAllowedSeed,
} from '../apps/web/src/commandRoom/challenge.js';
import { CommandRoomSession } from '../apps/web/src/commandRoom/engine.js';
import {
  D93_DISTILLED_V3_CHECKPOINT,
  createDistilledV3Memory,
  decideDistilledV3,
} from '../apps/web/src/commandRoom/neuralModels.js';
import {
  escapeHtml,
  renderCommandRoomMarkup,
  renderTelemetryStrip,
} from '../apps/web/src/commandRoom/render.js';
import {
  SEED_D78_DEFAULT,
  SEED_D85_DEFAULT,
  SEED_D87_DEFAULT,
  SEED_D91_DEFAULT,
  SEED_D94_DEFAULT,
  SEED_D98_DEFAULT,
  SEED_D98_DEV_MAX,
  SEED_D98_MAX,
  SEED_D98_MIN,
  SEED_D98_SEALED_MIN,
  SEED_DEFAULT,
  type CommandRoomMode,
} from '../apps/web/src/commandRoom/types.js';

const D98_DEV_SEED = SEED_D98_DEFAULT;
const D98_SEALED_SEED = 166_900_007;
const ASTRA_SEEDS = [67_000_000, 68_500_000, 69_999_999];

describe('BattleLab D98 — Command Room v3.2 (3-Way Neural AI, Telemetry Strip & D94 Hardening)', () => {
  it('validates D98 seed partition, preserves D71-D94 partitions, and rejects Astra seeds', () => {
    expect(isAllowedSeed(SEED_D98_MIN)).toBe(true);
    expect(isAllowedSeed(SEED_D98_DEV_MAX)).toBe(true);
    expect(isAllowedSeed(SEED_D98_SEALED_MIN)).toBe(true);
    expect(isAllowedSeed(SEED_D98_MAX)).toBe(true);

    expect(classifySeedPartition(SEED_D98_MIN)).toBe('dev');
    expect(classifySeedPartition(SEED_D98_DEV_MAX)).toBe('dev');
    expect(classifySeedPartition(SEED_D98_SEALED_MIN)).toBe('sealed');
    expect(classifySeedPartition(SEED_D98_MAX)).toBe('sealed');

    // Prior partitions remain intact
    for (const s of [
      SEED_DEFAULT,
      SEED_D78_DEFAULT,
      SEED_D85_DEFAULT,
      SEED_D87_DEFAULT,
      SEED_D91_DEFAULT,
      SEED_D94_DEFAULT,
    ]) {
      expect(isAllowedSeed(s)).toBe(true);
      expect(classifySeedPartition(s)).toBe('dev');
    }

    // Out-of-bounds and Astra seeds (67M-69.99M) rejected
    expect(isAllowedSeed(SEED_D98_MIN - 1)).toBe(false);
    expect(isAllowedSeed(SEED_D98_MAX + 1)).toBe(false);
    for (const astraSeed of ASTRA_SEEDS) {
      expect(isAllowedSeed(astraSeed)).toBe(false);
      expect(() => assertSeedInRange(astraSeed)).toThrow(RangeError);
    }
  });

  it('embeds frozen D93 distilled_45k_v3 checkpoint with exact 275 params and digest a702d73db6a57f5f', () => {
    const ckpt = D93_DISTILLED_V3_CHECKPOINT;
    expect(ckpt.id).toBe('distilled_45k_v3');
    expect(ckpt.weightDigest).toBe('a702d73db6a57f5f');
    expect(ckpt.inputDim).toBe(16);
    expect(ckpt.hiddenDim).toBe(10);
    expect(ckpt.outputDim).toBe(8);
    expect(ckpt.w1.length).toBe(160);
    expect(ckpt.b1.length).toBe(10);
    expect(ckpt.w2.length).toBe(80);
    expect(ckpt.b2.length).toBe(8);
    expect(ckpt.wc.length).toBe(16);
    const totalParams = ckpt.w1.length + ckpt.b1.length + ckpt.w2.length + ckpt.b2.length + ckpt.wc.length + 1;
    expect(totalParams).toBe(275);
    expect(ckpt.paramCount).toBe(275);
  });

  it('cycles #cr-ai-toggle across all 3 doctrines (Scripted -> Neural Nemesis 495p -> Distilled v3 275p)', () => {
    const session = new CommandRoomSession({ mode: 'standard', seed: D98_DEV_SEED });

    let st = session.getState();
    let html = renderCommandRoomMarkup(st);
    expect(st.aiDoctrine).toBe('scripted');
    expect(html).toContain('id="cr-ai-toggle"');
    expect(html).toContain('AI: Scripted');
    expect(html).toContain('Command Room v3.2');

    session.toggleAiDoctrine();
    st = session.getState();
    html = renderCommandRoomMarkup(st);
    expect(st.aiDoctrine).toBe('neural_nemesis');
    expect(html).toContain('AI: Neural Nemesis 495p');

    session.toggleAiDoctrine();
    st = session.getState();
    html = renderCommandRoomMarkup(st);
    expect(st.aiDoctrine).toBe('distilled_v3');
    expect(html).toContain('AI: Distilled v3 275p');
    expect(html).toContain('Distilled v3 Armed · 275p Fog-Safe');

    session.toggleAiDoctrine();
    st = session.getState();
    html = renderCommandRoomMarkup(st);
    expect(st.aiDoctrine).toBe('attention_v2');
    expect(html).toContain('AI: Attention v2 495p');

    session.toggleAiDoctrine();
    st = session.getState();
    html = renderCommandRoomMarkup(st);
    expect(st.aiDoctrine).toBe('attention_memory_v3');
    expect(html).toContain('AI: Attention v3 495p');

    session.toggleAiDoctrine();
    st = session.getState();
    expect(st.aiDoctrine).toBe('theater_meta_router_v1');

    session.toggleAiDoctrine();
    st = session.getState();
    expect(st.aiDoctrine).toBe('theater_meta_router_v2');

    session.toggleAiDoctrine();
    st = session.getState();
    expect(st.aiDoctrine).toBe('theater_meta_router_v3_hybrid');

    session.toggleAiDoctrine();
    st = session.getState();
    expect(st.aiDoctrine).toBe('theater_meta_router_v4');

    session.toggleAiDoctrine();
    st = session.getState();
    expect(st.aiDoctrine).toBe('scripted');
  });

  it('guarantees distilled_v3 fog-isolation even under Spectator ON across all 4 modes on dev & sealed seeds', () => {
    const modes: CommandRoomMode[] = ['standard', 'rescue', 'campaign', 'puzzle'];
    const seeds = [D98_DEV_SEED, D98_SEALED_SEED];

    for (const mode of modes) {
      for (const seed of seeds) {
        const sFogOff = new CommandRoomSession({
          mode,
          seed,
          aiDoctrine: 'distilled_v3',
          spectator: false,
        });
        const sSpecOn = new CommandRoomSession({
          mode,
          seed,
          aiDoctrine: 'distilled_v3',
          spectator: true,
        });

        // Advance past a distilled_v3 decision beat (every 20 ticks)
        sFogOff.stepTicks(20);
        sSpecOn.stepTicks(20);

        const obsOff = sFogOff.getEnemyFogObservation();
        const obsSpec = sSpecOn.getEnemyFogObservation();
        expect(obsOff.fogSafe).toBe(true);
        expect(obsSpec.fogSafe).toBe(true);
        expect(obsSpec).toEqual(obsOff);

        const stOff = sFogOff.getState();
        const stSpec = sSpecOn.getState();
        expect(stOff.aiDoctrine).toBe('distilled_v3');
        expect(stSpec.spectator).toBe(true);
        expect(stOff.lastNeuralDecision).not.toBeNull();
        expect(stOff.lastNeuralDecision?.doctrine).toBe('distilled_v3');
        expect(stOff.lastNeuralDecision?.paramCount).toBe(275);
        expect(stOff.lastNeuralDecision?.fogSafe).toBe(true);
        expect(stSpec.lastNeuralDecision?.action).toBe(stOff.lastNeuralDecision?.action);
        expect(stSpec.lastNeuralDecision?.targetSector).toBe(stOff.lastNeuralDecision?.targetSector);
        expect(stSpec.lastNeuralDecision?.commitment).toBe(stOff.lastNeuralDecision?.commitment);

        // Verify deterministic inference when replayed on identical fog observation
        const d1 = decideDistilledV3(obsOff, createDistilledV3Memory());
        const d2 = decideDistilledV3(obsSpec, createDistilledV3Memory());
        expect(d1).toEqual(d2);
        expect(d1.rationaleTag).toBe('distilled_45k_v3_student');
      }
    }
  });

  it('renders #cr-telemetry-strip with all 5 live metrics and escapes hostile XSS payloads', () => {
    const session = new CommandRoomSession({
      mode: 'standard',
      seed: D98_DEV_SEED,
      aiDoctrine: 'distilled_v3',
      refusalGateMode: 'mlp_v4',
    });
    session.stepTicks(20);
    // Force a refusal event so refusalsCount & estimatedSoldiersSaved are non-zero
    session.evaluateRefusalForFormation(0, 'rescue-escort', [
      0.15, 0.2, 0.2, 0.1, 0.95, 0.9, 0.9, 0.95, 0.05, 0.5, 1.0, 0.9,
    ]);

    const st = session.getState();
    expect(st.lastAiDecisionLatencyMs).not.toBeNull();
    expect(st.lastAiDecisionLatencyMs!).toBeGreaterThanOrEqual(0);
    expect(st.refusalEvents.length).toBeGreaterThan(0);
    expect(st.estimatedSoldiersSaved).toBeGreaterThan(0);

    const stripHtml = renderTelemetryStrip(st);
    expect(stripHtml).toContain('id="cr-telemetry-strip"');
    expect(stripHtml).toContain('Distilled v3 (275p)');
    expect(stripHtml).toContain('ms');
    expect(stripHtml).toContain('MLP v4');
    expect(stripHtml).toContain('Refusals Fired');
    expect(stripHtml).toContain('Est. Soldiers Saved');

    // XSS safety verification: hostile control/bidi/script payloads are sanitized via escapeHtml
    const xssPayload = '<script>alert("xss")</script>\u202e\u0007\x1b';
    const tamperedState = {
      ...st,
      aiDoctrine: xssPayload as unknown as typeof st.aiDoctrine,
      statusBanner: xssPayload,
      refusalEvents: [
        {
          ...st.refusalEvents[0],
          formationName: xssPayload,
          reasonLabel: xssPayload,
        },
      ],
    };
    const fullHtml = renderCommandRoomMarkup(tamperedState);
    expect(fullHtml).not.toContain('<script>');
    expect(fullHtml).not.toContain('\u202e');
    expect(fullHtml).not.toContain('\u0007');
    expect(escapeHtml(xssPayload)).toBe('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
  });

  it('round-trips AAR JSON and Markdown with aiDoctrine=distilled_v3 on D98 dev & sealed seeds', () => {
    for (const seed of [D98_DEV_SEED, D98_SEALED_SEED]) {
      const session = new CommandRoomSession({
        mode: 'standard',
        seed,
        aiDoctrine: 'distilled_v3',
        refusalGateMode: 'mlp_v4',
      });
      session.stepTicks(20);
      const st = session.getState();

      const json = exportAarJson(st.aar, { replayFrameCount: st.replay.frameCount, heatmap: st.heatmap });
      const verified = verifyAarJson(json);
      expect(verified.ok).toBe(true);
      if (verified.ok) {
        expect(verified.bundle.seed).toBe(seed);
        expect(verified.bundle.partition).toBe(classifySeedPartition(seed));
        expect(verified.bundle.aiDoctrine).toBe('distilled_v3');
        expect(verified.bundle.refusalGateMode).toBe('mlp_v4');
      }

      const md = exportAarMarkdown(st.aar, { replayFrameCount: st.replay.frameCount, heatmap: st.heatmap });
      expect(md).toContain('BattleLab V4 · Command Room');
      expect(md).toContain('distilled_v3');

      // Tampering checksum or swapping doctrine must fail verification
      const parsed = JSON.parse(json) as Record<string, unknown>;
      expect(verifyAarJson(JSON.stringify({ ...parsed, aiDoctrine: 'scripted' })).ok).toBe(false);
      expect(verifyAarJson(JSON.stringify({ ...parsed, aiDoctrine: 'unknown_ai' })).ok).toBe(false);
      expect(verifyAarJson(JSON.stringify({ ...parsed, seed: 68_000_000 })).ok).toBe(false);
    }
  });

  it('enforces 320px mobile touch targets (>= 44px) and responsive telemetry strip layout', () => {
    const cssPath = path.resolve(process.cwd(), 'apps/web/src/commandRoom/styles.css');
    const css = fs.readFileSync(cssPath, 'utf8');
    expect(css).toContain('min-width: 320px');
    expect(css).toContain('min-height: 44px');
    expect(css).toContain('.cr-toggle-btn');
    expect(css).toContain('.cr-telemetry-strip');
    expect(css).toContain('grid-template-columns: repeat(2, minmax(0, 1fr))');
    expect(css).toContain('grid-template-columns: repeat(5, minmax(0, 1fr))');

    const htmlPath = path.resolve(process.cwd(), 'apps/web/command-room.html');
    const html = fs.readFileSync(htmlPath, 'utf8');
    expect(html).toContain('<title>BattleLab · V4 Command Room</title>');
  });
});
