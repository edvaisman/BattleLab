import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  CommandRoomSession,
  D113_ATTENTION_V3_CHECKPOINT,
  D84_ATTENTION_MEMORY_CHECKPOINT,
  D97_ATTENTION_V2_CHECKPOINT,
  SEED_D101_DEFAULT,
  SEED_D104_DEFAULT,
  SEED_D108_DEFAULT,
  SEED_D115_DEFAULT,
  SEED_D115_DEV_MAX,
  SEED_D115_MAX,
  SEED_D115_MIN,
  SEED_D115_SEALED_MIN,
  SEED_D78_DEFAULT,
  SEED_D85_DEFAULT,
  SEED_D87_DEFAULT,
  SEED_D91_DEFAULT,
  SEED_D94_DEFAULT,
  SEED_D98_DEFAULT,
  SEED_DEFAULT,
  classifySeedPartition,
  createNeuralNemesisMemory,
  decideAttentionV3,
  exportAarJson,
  exportAarMarkdown,
  isAllowedSeed,
  renderCommandRoomMarkup,
  renderTelemetryStrip,
  verifyAarJson,
  type AiDoctrine,
  type CommandRoomMode,
} from '../apps/web/src/commandRoom/index.js';
import { runD115FuzzAudit } from '../apps/web/src/commandRoom/d115AuditHarness.js';

const D115_DEV_SEED = SEED_D115_DEFAULT;
const D115_SEALED_SEED = 183_900_007;

function hashD113StringHex(input: string): string {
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

function digestCheckpoint(ckpt: typeof D113_ATTENTION_V3_CHECKPOINT): string {
  const flat = [...ckpt.w1, ...ckpt.b1, ...ckpt.w2, ...ckpt.b2, ...ckpt.wc, ckpt.bc];
  return hashD113StringHex(
    [
      ckpt.inputDim,
      ckpt.hiddenDim,
      ckpt.outputDim,
      ckpt.temperature.toFixed(4),
      ...flat.map((v) => v.toFixed(4)),
    ].join(','),
  );
}

describe('BattleLab D115 — Command Room v3.4 (5-Way AI with attention_memory_v3) + Security Audit', () => {
  it('validates D115 seed partition (183M-183.99M, sealed 183.85M+), preserves D71-D108, and rejects Astra seeds', () => {
    expect(isAllowedSeed(SEED_D115_MIN)).toBe(true);
    expect(isAllowedSeed(SEED_D115_DEV_MAX)).toBe(true);
    expect(isAllowedSeed(SEED_D115_SEALED_MIN)).toBe(true);
    expect(isAllowedSeed(SEED_D115_MAX)).toBe(true);

    expect(classifySeedPartition(SEED_D115_MIN)).toBe('dev');
    expect(classifySeedPartition(SEED_D115_DEV_MAX)).toBe('dev');
    expect(classifySeedPartition(SEED_D115_SEALED_MIN)).toBe('sealed');
    expect(classifySeedPartition(SEED_D115_MAX)).toBe('sealed');

    for (const s of [
      SEED_DEFAULT,
      SEED_D78_DEFAULT,
      SEED_D85_DEFAULT,
      SEED_D87_DEFAULT,
      SEED_D91_DEFAULT,
      SEED_D94_DEFAULT,
      SEED_D98_DEFAULT,
      SEED_D101_DEFAULT,
      SEED_D104_DEFAULT,
      SEED_D108_DEFAULT,
    ]) {
      expect(isAllowedSeed(s)).toBe(true);
    }

    expect(isAllowedSeed(SEED_D115_MIN - 1)).toBe(false);
    expect(isAllowedSeed(SEED_D115_MAX + 1)).toBe(false);
    expect(isAllowedSeed(67_000_000)).toBe(false);
    expect(isAllowedSeed(68_500_000)).toBe(false);
    expect(isAllowedSeed(69_999_999)).toBe(false);
  });

  it('embeds exact frozen D113 attention_memory_v3 checkpoint (495 params, digest 92ebc3f5edb62f6b)', () => {
    const ckpt = D113_ATTENTION_V3_CHECKPOINT;
    const total = ckpt.w1.length + ckpt.b1.length + ckpt.w2.length + ckpt.b2.length + ckpt.wc.length + 1;
    expect(ckpt.id).toBe('attention_memory_v3');
    expect(ckpt.paramCount).toBe(495);
    expect(total).toBe(495);
    expect(ckpt.inputDim).toBe(24);
    expect(ckpt.hiddenDim).toBe(14);
    expect(ckpt.outputDim).toBe(8);
    expect(ckpt.w1.length).toBe(336);
    expect(ckpt.b1.length).toBe(14);
    expect(ckpt.w2.length).toBe(112);
    expect(ckpt.b2.length).toBe(8);
    expect(ckpt.wc.length).toBe(24);
    expect(ckpt.weightDigest).toBe('92ebc3f5edb62f6b');
    expect(digestCheckpoint(ckpt)).toBe('92ebc3f5edb62f6b');
    expect(ckpt.weightDigest).not.toBe(D84_ATTENTION_MEMORY_CHECKPOINT.weightDigest);
    expect(ckpt.weightDigest).not.toBe(D97_ATTENTION_V2_CHECKPOINT.weightDigest);

    const out = decideAttentionV3(
      {
        tick: 120,
        theater: 'contested_ridge',
        theaterPhase: 'mid',
        objectiveDelta: 0.15,
        ownTotalAlive: 480,
        ownCenterAlive: 220,
        ownRouting: 12,
        ownReserveReady: 140,
        ownMorale: 0.85,
        ownSupply: 0.9,
        ownObjectiveControl: 0.55,
        reports: [
          { sector: 'left', estimatedStrength: 160, decayedConfidence: 0.8, ageTicks: 10 },
          { sector: 'center', estimatedStrength: 240, decayedConfidence: 0.9, ageTicks: 5 },
          { sector: 'right', estimatedStrength: 110, decayedConfidence: 0.6, ageTicks: 25 },
        ],
        visibleEnemyCount: 3,
        ghostCount: 1,
        fogSafe: true,
      },
      createNeuralNemesisMemory(),
    );
    expect(out.fogSafe).toBe(true);
    expect(out.rationaleTag).toBe('attention_memory_v3_es');
    expect(out.commitment).toBeGreaterThanOrEqual(0.44);
    expect(out.commitment).toBeLessThanOrEqual(0.92);
  });

  it('cycles all 5 AI doctrines deterministically via #cr-ai-toggle and renders v3.4 UI', () => {
    const session = new CommandRoomSession({ seed: D115_DEV_SEED, mode: 'standard' });
    let st = session.getState();
    let html = renderCommandRoomMarkup(st);
    expect(st.aiDoctrine).toBe('scripted');
    expect(html).toContain('Command Room v3.4');
    expect(html).toContain('AI: Scripted');

    session.toggleAiDoctrine();
    st = session.getState();
    expect(st.aiDoctrine).toBe('neural_nemesis');
    expect(renderCommandRoomMarkup(st)).toContain('AI: Neural Nemesis 495p');

    session.toggleAiDoctrine();
    st = session.getState();
    expect(st.aiDoctrine).toBe('distilled_v3');
    expect(renderCommandRoomMarkup(st)).toContain('AI: Distilled v3 275p');

    session.toggleAiDoctrine();
    st = session.getState();
    expect(st.aiDoctrine).toBe('attention_v2');
    expect(renderCommandRoomMarkup(st)).toContain('AI: Attention v2 495p');

    session.toggleAiDoctrine();
    st = session.getState();
    html = renderCommandRoomMarkup(st);
    expect(st.aiDoctrine).toBe('attention_memory_v3');
    expect(html).toContain('AI: Attention v3 495p');
    expect(html).toContain('Attention v3 Armed · 495p Fog-Safe');
    expect(html).toContain('Attention v3 (495p)');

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

  it('guarantees 100% bit-exact 5-way doctrine fog-isolation under Spectator ON/OFF across all 4 modes on dev & sealed seeds', () => {
    const doctrines: AiDoctrine[] = [
      'scripted',
      'neural_nemesis',
      'distilled_v3',
      'attention_v2',
      'attention_memory_v3',
    ];
    const modes: CommandRoomMode[] = ['standard', 'rescue', 'campaign', 'puzzle'];
    const seeds = [D115_DEV_SEED, D115_SEALED_SEED];

    let checks = 0;
    for (const doctrine of doctrines) {
      for (const mode of modes) {
        for (const seed of seeds) {
          const sOff = new CommandRoomSession({ mode, seed, aiDoctrine: doctrine, spectator: false });
          const sOn = new CommandRoomSession({ mode, seed, aiDoctrine: doctrine, spectator: true });
          sOff.stepTicks(60);
          sOn.stepTicks(60);
          const stOff = sOff.getState();
          const stOn = sOn.getState();

          expect(stOff.aiDoctrine).toBe(doctrine);
          expect(stOn.aiDoctrine).toBe(doctrine);
          expect(stOff.aar.stateHash).toBe(stOn.aar.stateHash);
          expect(stOff.lastNeuralDecision?.action).toBe(stOn.lastNeuralDecision?.action);
          expect(stOff.lastNeuralDecision?.targetSector).toBe(stOn.lastNeuralDecision?.targetSector);
          expect(stOff.lastNeuralDecision?.commitment).toBe(stOn.lastNeuralDecision?.commitment);
          expect(stOff.lastNeuralDecision?.visibleEnemyCount).toBe(stOn.lastNeuralDecision?.visibleEnemyCount);
          if (doctrine !== 'scripted') {
            expect(stOff.lastNeuralDecision?.doctrine).toBe(doctrine);
            expect(stOff.lastNeuralDecision?.fogSafe).toBe(true);
            expect(stOn.lastNeuralDecision?.fogSafe).toBe(true);
          }
          checks += 1;
        }
      }
    }
    expect(checks).toBe(40);
  }, 120_000);

  it('rejects 100% of adversarial fuzz/XSS/bidi/bounds vectors across AAR v3.4, challenge, campaign, replay, and telemetry strip', () => {
    const summary = runD115FuzzAudit(D115_DEV_SEED);
    expect(summary.totalVectors).toBeGreaterThanOrEqual(250);
    expect(summary.failures).toEqual([]);
    expect(summary.unexpectedlyAccepted).toBe(0);
    expect(summary.rejectedVectors).toBe(summary.totalVectors);
  });

  it('round-trips checksummed AAR JSON & Markdown with aiDoctrine=attention_memory_v3 on dev & sealed seeds', () => {
    for (const seed of [D115_DEV_SEED, D115_SEALED_SEED]) {
      const session = new CommandRoomSession({ mode: 'standard', seed, aiDoctrine: 'attention_memory_v3' });
      session.stepTicks(60);
      const st = session.getState();
      const json = exportAarJson(st.aar);
      const verified = verifyAarJson(json);
      expect(verified.ok).toBe(true);
      if (verified.ok) {
        expect(verified.bundle.aiDoctrine).toBe('attention_memory_v3');
        expect(verified.bundle.seed).toBe(seed);
      }
      const md = exportAarMarkdown(st.aar);
      expect(md).toContain('BattleLab V4 · Command Room');
      expect(md).toContain('attention_memory_v3');
    }
  });

  it('sanitizes #cr-telemetry-strip against XSS and non-finite/huge bounds for attention_memory_v3', () => {
    const session = new CommandRoomSession({ mode: 'standard', seed: D115_DEV_SEED, aiDoctrine: 'attention_memory_v3' });
    session.stepTicks(40);
    const base = session.getState();
    const html = renderTelemetryStrip({
      ...base,
      lastAiDecisionLatencyMs: 1e300,
      estimatedSoldiersSaved: 1e200,
    });
    expect(html).toContain('Attention v3 (495p)');
    expect(html).toContain('60000.00 ms');
    expect(html).toContain('100000');
    expect(html).not.toContain('1e+');
  });

  it('contains zero process.env flags (not even in comments) across Command Room sources and enforces >=44px touch targets', () => {
    const dir = join(process.cwd(), 'apps/web/src/commandRoom');
    for (const f of readdirSync(dir)) {
      const text = readFileSync(join(dir, f), 'utf8');
      expect(text).not.toContain('process.env');
    }
    const html = readFileSync(join(process.cwd(), 'apps/web/command-room.html'), 'utf8');
    expect(html).not.toContain('process.env');
    expect(html).toContain('<title>BattleLab · V4 Command Room</title>');

    const css = readFileSync(join(dir, 'styles.css'), 'utf8');
    expect(css).toContain('min-height: 44px');
  });
});
