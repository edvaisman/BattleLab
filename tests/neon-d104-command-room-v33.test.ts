import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  exportAarJson,
  exportAarMarkdown,
  verifyAarJson,
} from '../apps/web/src/commandRoom/aarExport.js';
import {
  classifySeedPartition,
  isAllowedSeed,
} from '../apps/web/src/commandRoom/challenge.js';
import { CommandRoomSession } from '../apps/web/src/commandRoom/engine.js';
import {
  D84_ATTENTION_MEMORY_CHECKPOINT,
  D97_ATTENTION_V2_CHECKPOINT,
  createNeuralNemesisMemory,
  decideAttentionV2,
} from '../apps/web/src/commandRoom/neuralModels.js';
import {
  renderCommandRoomMarkup,
  renderTelemetryStrip,
} from '../apps/web/src/commandRoom/render.js';
import {
  SEED_D101_DEFAULT,
  SEED_D104_DEFAULT,
  SEED_D104_DEV_MAX,
  SEED_D104_MAX,
  SEED_D104_MIN,
  SEED_D104_SEALED_MIN,
  SEED_D78_DEFAULT,
  SEED_D85_DEFAULT,
  SEED_D87_DEFAULT,
  SEED_D91_DEFAULT,
  SEED_D94_DEFAULT,
  SEED_D98_DEFAULT,
  SEED_DEFAULT,
  type AiDoctrine,
  type CommandRoomMode,
} from '../apps/web/src/commandRoom/types.js';

const D104_DEV_SEED = SEED_D104_DEFAULT;
const D104_SEALED_SEED = 172_900_007;

function hashD97StringHex(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const hi = (h2 >>> 0).toString(16).padStart(8, '0');
  const lo = (h1 >>> 0).toString(16).padStart(8, '0');
  return `${hi}${lo}`;
}

function digestD97Checkpoint(ckpt: typeof D97_ATTENTION_V2_CHECKPOINT): string {
  const flat = [...ckpt.w1, ...ckpt.b1, ...ckpt.w2, ...ckpt.b2, ...ckpt.wc, ckpt.bc];
  return hashD97StringHex(
    [
      ckpt.inputDim,
      ckpt.hiddenDim,
      ckpt.outputDim,
      ckpt.temperature.toFixed(4),
      ...flat.map((v) => v.toFixed(4)),
    ].join(','),
  );
}

describe('BattleLab D104 — Command Room v3.3 (4-Way AI with D97 attention_memory_v2)', () => {
  it('validates D104 seed partition (172M-172.99M, sealed 172.85M+), preserves D71-D101, and rejects Astra seeds', () => {
    expect(isAllowedSeed(SEED_D104_MIN)).toBe(true);
    expect(isAllowedSeed(SEED_D104_DEV_MAX)).toBe(true);
    expect(isAllowedSeed(SEED_D104_SEALED_MIN)).toBe(true);
    expect(isAllowedSeed(SEED_D104_MAX)).toBe(true);

    expect(classifySeedPartition(SEED_D104_MIN)).toBe('dev');
    expect(classifySeedPartition(SEED_D104_DEV_MAX)).toBe('dev');
    expect(classifySeedPartition(SEED_D104_SEALED_MIN)).toBe('sealed');
    expect(classifySeedPartition(SEED_D104_MAX)).toBe('sealed');

    // Preserved prior partitions
    for (const s of [
      SEED_DEFAULT,
      SEED_D78_DEFAULT,
      SEED_D85_DEFAULT,
      SEED_D87_DEFAULT,
      SEED_D91_DEFAULT,
      SEED_D94_DEFAULT,
      SEED_D98_DEFAULT,
      SEED_D101_DEFAULT,
    ]) {
      expect(isAllowedSeed(s)).toBe(true);
    }

    // Out-of-range and Astra seeds rejected
    expect(isAllowedSeed(SEED_D104_MIN - 1)).toBe(false);
    expect(isAllowedSeed(SEED_D104_MAX + 1)).toBe(false);
    expect(isAllowedSeed(67_000_000)).toBe(false);
    expect(isAllowedSeed(68_500_000)).toBe(false);
    expect(isAllowedSeed(69_999_999)).toBe(false);
  });

  it('embeds the exact frozen D97 attention_memory_v2 checkpoint (495 params, digest 03471acd56ab9389)', () => {
    const ckpt = D97_ATTENTION_V2_CHECKPOINT;
    const paramCount =
      ckpt.w1.length + ckpt.b1.length + ckpt.w2.length + ckpt.b2.length + ckpt.wc.length + 1;
    expect(ckpt.id).toBe('attention_memory_v2');
    expect(ckpt.paramCount).toBe(495);
    expect(paramCount).toBe(495);
    expect(ckpt.inputDim).toBe(24);
    expect(ckpt.hiddenDim).toBe(14);
    expect(ckpt.outputDim).toBe(8);
    expect(ckpt.w1.length).toBe(336);
    expect(ckpt.b1.length).toBe(14);
    expect(ckpt.w2.length).toBe(112);
    expect(ckpt.b2.length).toBe(8);
    expect(ckpt.wc.length).toBe(24);
    expect(ckpt.weightDigest).toBe('03471acd56ab9389');
    expect(digestD97Checkpoint(ckpt)).toBe('03471acd56ab9389');
    expect(ckpt.weightDigest).not.toBe(D84_ATTENTION_MEMORY_CHECKPOINT.weightDigest);

    const out = decideAttentionV2(
      {
        tick: 20,
        theater: 'contested_ridge',
        theaterPhase: 'opening',
        objectiveDelta: 0.1,
        ownTotalAlive: 1200,
        ownCenterAlive: 600,
        ownRouting: 0,
        ownReserveReady: 400,
        ownMorale: 0.9,
        ownSupply: 0.95,
        ownObjectiveControl: 0.5,
        reports: [
          { sector: 'left', estimatedStrength: 200, decayedConfidence: 0.9, ageTicks: 0 },
          { sector: 'center', estimatedStrength: 400, decayedConfidence: 0.9, ageTicks: 0 },
          { sector: 'right', estimatedStrength: 150, decayedConfidence: 0.2, ageTicks: 80 },
        ],
        visibleEnemyCount: 2,
        ghostCount: 0,
        fogSafe: true,
      },
      createNeuralNemesisMemory(),
    );
    expect(out.fogSafe).toBe(true);
    expect(out.rationaleTag).toBe('attention_memory_v2_es');
    expect(out.commitment).toBeGreaterThanOrEqual(0.44);
    expect(out.commitment).toBeLessThanOrEqual(0.92);
  });

  it('cycles #cr-ai-toggle across all 4 doctrines (Scripted -> Neural Nemesis 495p -> Distilled v3 275p -> Attention v2 495p)', () => {
    const session = new CommandRoomSession({ mode: 'standard', seed: D104_DEV_SEED });

    let st = session.getState();
    let html = renderCommandRoomMarkup(st);
    expect(st.aiDoctrine).toBe('scripted');
    expect(html).toContain('id="cr-ai-toggle"');
    expect(html).toContain('AI: Scripted');
    expect(html).toContain('Command Room v3.3');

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

    session.toggleAiDoctrine();
    st = session.getState();
    html = renderCommandRoomMarkup(st);
    expect(st.aiDoctrine).toBe('attention_v2');
    expect(html).toContain('AI: Attention v2 495p');
    expect(html).toContain('Attention v2 Armed · 495p Fog-Safe');
    expect(html).toContain('Attention v2 (495p)');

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

  it('guarantees attention_v2 fog-isolation even under Spectator ON across all 4 modes on dev & sealed seeds', () => {
    const modes: CommandRoomMode[] = ['standard', 'rescue', 'campaign', 'puzzle'];
    const seeds = [D104_DEV_SEED, D104_SEALED_SEED];

    for (const mode of modes) {
      for (const seed of seeds) {
        const sOff = new CommandRoomSession({
          mode,
          seed,
          aiDoctrine: 'attention_v2',
          spectator: false,
        });
        const sOn = new CommandRoomSession({
          mode,
          seed,
          aiDoctrine: 'attention_v2',
          spectator: true,
        });

        sOff.stepTicks(40);
        sOn.stepTicks(40);

        const stOff = sOff.getState();
        const stOn = sOn.getState();
        expect(stOff.aiDoctrine).toBe('attention_v2');
        expect(stOn.aiDoctrine).toBe('attention_v2');
        expect(stOff.lastNeuralDecision?.doctrine).toBe('attention_v2');
        expect(stOff.lastNeuralDecision?.paramCount).toBe(495);
        expect(stOff.lastNeuralDecision?.fogSafe).toBe(true);
        expect(stOn.lastNeuralDecision?.fogSafe).toBe(true);
        expect(stOn.lastNeuralDecision).toEqual(stOff.lastNeuralDecision);
      }
    }
  });

  it('renders #cr-telemetry-strip safely for attention_v2 and escapes hostile XSS payloads', () => {
    const session = new CommandRoomSession({
      mode: 'standard',
      seed: D104_DEV_SEED,
      aiDoctrine: 'attention_v2',
      refusalGateMode: 'mlp_v4',
    });
    session.stepTicks(20);
    const baseState = session.getState();
    const strip = renderTelemetryStrip(baseState);
    expect(strip).toContain('id="cr-telemetry-strip"');
    expect(strip).toContain('Attention v2 (495p)');
    expect(strip).toContain('MLP v4');
    expect(strip).toContain('ms');

    const hostile = `<img src=x onerror="alert(1)"><script>evil()</script>`;
    const taintedState = {
      ...baseState,
      aiDoctrine: hostile as unknown as AiDoctrine,
      lastNeuralDecision: {
        ...baseState.lastNeuralDecision!,
        action: hostile,
      },
      lastAiDecisionLatencyMs: Number.NaN,
      estimatedSoldiersSaved: Number.POSITIVE_INFINITY,
    };
    const safeHtml = renderCommandRoomMarkup(taintedState);
    expect(safeHtml).not.toContain('<script>evil()</script>');
    expect(safeHtml).not.toContain('<img src=x onerror="alert(1)">');
    expect(safeHtml).toContain('— ms');
  });

  it('round-trips AAR JSON and Markdown with aiDoctrine=attention_v2 on D104 dev & sealed seeds', () => {
    for (const seed of [D104_DEV_SEED, D104_SEALED_SEED]) {
      const session = new CommandRoomSession({
        mode: 'standard',
        seed,
        aiDoctrine: 'attention_v2',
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
        expect(verified.bundle.aiDoctrine).toBe('attention_v2');
        expect(verified.bundle.refusalGateMode).toBe('mlp_v4');
      }

      const md = exportAarMarkdown(st.aar, { replayFrameCount: st.replay.frameCount, heatmap: st.heatmap });
      expect(md).toContain('BattleLab V4 · Command Room');
      expect(md).toContain('attention_v2');

      const parsed = JSON.parse(json) as Record<string, unknown>;
      expect(verifyAarJson(JSON.stringify({ ...parsed, aiDoctrine: 'distilled_v3' })).ok).toBe(false);
      expect(verifyAarJson(JSON.stringify({ ...parsed, aiDoctrine: 'unknown_ai' })).ok).toBe(false);
      expect(verifyAarJson(JSON.stringify({ ...parsed, seed: 68_000_000 })).ok).toBe(false);
    }
  });

  it('enforces 320px mobile touch targets (>= 44px), v3.3 HTML, and zero environment flag references', () => {
    const cssPath = path.resolve(process.cwd(), 'apps/web/src/commandRoom/styles.css');
    const css = fs.readFileSync(cssPath, 'utf8');
    expect(css).toContain('min-width: 320px');
    expect(css).toContain('min-height: 44px');
    expect(css).toContain('.cr-toggle-btn');
    expect(css).toContain('.cr-telemetry-strip');

    const htmlPath = path.resolve(process.cwd(), 'apps/web/command-room.html');
    const html = fs.readFileSync(htmlPath, 'utf8');
    expect(html).toContain('<title>BattleLab · V4 Command Room</title>');

    const crDir = path.resolve(process.cwd(), 'apps/web/src/commandRoom');
    for (const file of fs.readdirSync(crDir)) {
      if (!file.endsWith('.ts')) continue;
      const content = fs.readFileSync(path.join(crDir, file), 'utf8');
      expect(content).not.toContain(['process', 'env'].join('.'));
    }
  });
});
