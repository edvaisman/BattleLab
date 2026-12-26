import { describe, expect, it } from 'vitest';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';
import {
  assertSeedInRange,
  classifySeedPartition,
  isAllowedSeed,
} from '../apps/web/src/commandRoom/challenge.js';
import { CommandRoomSession } from '../apps/web/src/commandRoom/engine.js';
import {
  renderCommandRoomMarkup,
  renderSymmetryHud,
} from '../apps/web/src/commandRoom/render.js';
import {
  D174_ALL_GATES_PASS,
  D174_CHALLENGER_INFERENCE_MEAN_MS,
  D174_CHALLENGER_INFERENCE_MEAN_MS_EXACT,
  D174_CHALLENGER_ROUTER_DIGEST,
  D174_CHALLENGER_ROUTER_ID,
  D174_CHAMPION_ROUTER_DIGEST,
  D174_CHAMPION_ROUTER_ID,
  D174_CHECKPOINTS_LABEL,
  D174_MEAN_TICK_MS,
  D174_MEAN_TICK_MS_EXACT,
  D174_P95_TICK_MS,
  D174_P95_TICK_MS_EXACT,
  D174_REPORT_DIGEST,
  D174_SEAT_SWAP_SYMMETRY_LABEL,
  D174_SOLDIERS_PER_MATCH,
  D174_TOTAL_MATCHES,
  D174_TOTAL_TICKS_SIMULATED,
  D174_TOTAL_VIOLATIONS,
  D174_V3_PARITY_DIGEST,
  D174_VIOLATIONS,
  D176_ALL_GATES_PASS,
  D176_ARENA_ID,
  D176_CHALLENGER_ROUTER_DIGEST,
  D176_CHAMPION_ROUTER_DIGEST,
  D176_CHECKPOINTS_LABEL,
  D176_CHECKPOINT_TICK,
  D176_MEAN_CASUALTIES_PER_MATCH,
  D176_MEAN_TICK_MS,
  D176_MEAN_TICK_MS_EXACT,
  D176_P95_TICK_MS,
  D176_P95_TICK_MS_EXACT,
  D176_REPORT_DIGEST,
  D176_SOLDIERS_PER_MATCH,
  D176_TICKS_PER_MATCH,
  D176_TOTAL_CASUALTIES,
  D176_TOTAL_MATCHES,
  D176_TOTAL_TICKS_SIMULATED,
  D176_TOTAL_VIOLATIONS,
  D176_V3_PARITY_DIGEST,
  D176_VIOLATIONS,
  SEED_D178_DEFAULT,
  SEED_D178_DEV_MAX,
  SEED_D178_MAX,
  SEED_D178_MIN,
  SEED_D178_SEALED_MIN,
} from '../apps/web/src/commandRoom/types.js';

describe('BattleLab D178 — Command Room v3.13 (D174 Shadow Challenger Soak + D176 2,400-Tick Combat Soak Badges)', () => {
  it('enforces the isolated 247M seed namespace with dev/sealed partitions', () => {
    expect(SEED_D178_MIN).toBe(247_000_000);
    expect(SEED_D178_DEV_MAX).toBe(247_849_999);
    expect(SEED_D178_SEALED_MIN).toBe(247_850_000);
    expect(SEED_D178_MAX).toBe(247_999_999);
    expect(SEED_D178_DEFAULT).toBe(247_500_001);

    expect(isAllowedSeed(SEED_D178_DEFAULT)).toBe(true);
    expect(isAllowedSeed(SEED_D178_MIN)).toBe(true);
    expect(isAllowedSeed(SEED_D178_MAX)).toBe(true);
    expect(assertSeedInRange(SEED_D178_DEFAULT)).toBe(SEED_D178_DEFAULT);
    expect(classifySeedPartition(SEED_D178_DEFAULT)).toBe('dev');
    expect(classifySeedPartition(SEED_D178_DEV_MAX)).toBe('dev');
    expect(classifySeedPartition(SEED_D178_SEALED_MIN)).toBe('sealed');
    expect(classifySeedPartition(SEED_D178_MAX)).toBe('sealed');

    expect(isAllowedSeed(SEED_D178_MIN - 1)).toBe(false);
    expect(isAllowedSeed(SEED_D178_MAX + 1)).toBe(false);
    expect(() => assertSeedInRange(SEED_D178_MAX + 1)).toThrow(/D178 \[247000000, 247999999\]/);
  });

  it('locks verified D174 shadow challenger soak and D176 combat soak constants', () => {
    expect(D174_REPORT_DIGEST).toBe('1aa697bf56fd3789');
    expect(D174_CHALLENGER_ROUTER_ID).toBe('theater_meta_router_v4_v3');
    expect(D174_CHALLENGER_ROUTER_DIGEST).toBe('4e694aabcb43368f');
    expect(D174_CHAMPION_ROUTER_ID).toBe('theater_meta_router_v4');
    expect(D174_CHAMPION_ROUTER_DIGEST).toBe('d62f8badd72b860a');
    expect(D174_SOLDIERS_PER_MATCH).toBe(10_000);
    expect(D174_TOTAL_MATCHES).toBe(8);
    expect(D174_TOTAL_TICKS_SIMULATED).toBe(3_200);
    expect(D174_CHECKPOINTS_LABEL).toBe('8/8');
    expect(D174_SEAT_SWAP_SYMMETRY_LABEL).toBe('2/2');
    expect(D174_TOTAL_VIOLATIONS).toBe(0);
    expect(D174_VIOLATIONS).toEqual({ conservation: 0, trueDead: 0, fogLeak: 0, nanInfinity: 0 });
    expect(D174_MEAN_TICK_MS).toBe(9.34);
    expect(D174_MEAN_TICK_MS_EXACT).toBe(9.3395);
    expect(D174_P95_TICK_MS).toBe(16.08);
    expect(D174_P95_TICK_MS_EXACT).toBe(16.0825);
    expect(D174_CHALLENGER_INFERENCE_MEAN_MS).toBe(0.191);
    expect(D174_CHALLENGER_INFERENCE_MEAN_MS_EXACT).toBe(0.1906);
    expect(D174_ALL_GATES_PASS).toBe(true);
    expect(D174_V3_PARITY_DIGEST).toBe('261fe2f9743dce02');

    expect(D176_REPORT_DIGEST).toBe('c52d272c5bd52c9c');
    expect(D176_ARENA_ID).toBe('v4_true_symmetric_ridge');
    expect(D176_CHAMPION_ROUTER_DIGEST).toBe('d62f8badd72b860a');
    expect(D176_CHALLENGER_ROUTER_DIGEST).toBe('4e694aabcb43368f');
    expect(D176_SOLDIERS_PER_MATCH).toBe(10_000);
    expect(D176_TOTAL_MATCHES).toBe(4);
    expect(D176_TICKS_PER_MATCH).toBe(2_400);
    expect(D176_CHECKPOINT_TICK).toBe(1_200);
    expect(D176_TOTAL_TICKS_SIMULATED).toBe(9_600);
    expect(D176_TOTAL_CASUALTIES).toBe(7_274);
    expect(D176_MEAN_CASUALTIES_PER_MATCH).toBe(1_818.5);
    expect(D176_CHECKPOINTS_LABEL).toBe('4/4');
    expect(D176_TOTAL_VIOLATIONS).toBe(0);
    expect(D176_VIOLATIONS).toEqual({ conservation: 0, trueDead: 0, fogLeak: 0, nanInfinity: 0 });
    expect(D176_MEAN_TICK_MS).toBe(10.51);
    expect(D176_MEAN_TICK_MS_EXACT).toBe(10.5149);
    expect(D176_P95_TICK_MS).toBe(15.33);
    expect(D176_P95_TICK_MS_EXACT).toBe(15.3263);
    expect(D176_ALL_GATES_PASS).toBe(true);
    expect(D176_V3_PARITY_DIGEST).toBe('261fe2f9743dce02');
  });

  it('renders #cr-d174-challenger-soak-badge and #cr-d176-combat-soak-badge inside #cr-symmetry-hud while preserving all prior badges', () => {
    const s = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D178_DEFAULT,
      symmetricArenaMode: true,
      symmetricArenaId: 'v4_true_symmetric_ridge',
      aiDoctrine: 'theater_meta_router_v4',
    });
    s.stepTicks(10);
    const st = s.getState();

    const hud = renderSymmetryHud(st);
    expect(hud).toContain('id="cr-symmetry-hud"');
    expect(hud).toContain('True-Symmetric Arena &amp; Promotion Telemetry (v3.16)');

    // D174 badge assertions
    expect(hud).toContain('id="cr-d174-challenger-soak-badge"');
    expect(hud).toContain('id="cr-d174-pill"');
    expect(hud).toContain('8/8');
    expect(hud).toContain('9.34 ms');
    expect(hud).toContain('16.08 ms');
    expect(hud).toContain('0.191 ms');
    expect(hud).toContain('4e694aabcb43368f');
    expect(hud).toContain('2/2');
    expect(hud).toContain('1aa697bf56fd3789');

    // D176 badge assertions
    expect(hud).toContain('id="cr-d176-combat-soak-badge"');
    expect(hud).toContain('id="cr-d176-pill"');
    expect(hud).toContain('7,274');
    expect(hud).toContain('4/4');
    expect(hud).toContain('1,200');
    expect(hud).toContain('2,400');
    expect(hud).toContain('10.51 ms');
    expect(hud).toContain('15.33 ms');
    expect(hud).toContain('c52d272c5bd52c9c');

    // Preserved D169 / D170 / D162 / D158 / D155 / D157 / D151 / D145 elements
    expect(hud).toContain('id="cr-d169-dossier-badge"');
    expect(hud).toContain('id="cr-d170-division-badge"');
    expect(hud).toContain('id="cr-d162-scorecard"');
    expect(hud).toContain('id="cr-d162-pooled-48"');
    expect(hud).toContain('id="cr-d162-verdict"');
    expect(hud).toContain('id="cr-d158-champion-badge"');
    expect(hud).toContain('id="cr-d158-verdict"');
    expect(hud).toContain('id="cr-d155-verdict"');
    expect(hud).toContain('id="cr-d157-verdict"');
    expect(hud).toContain('id="cr-d151-verdict"');
    expect(hud).toContain('id="cr-d145-verdict"');

    const markup = renderCommandRoomMarkup(st);
    expect(markup).toContain('Command Room v3.16');
    expect(markup).toContain('cr-d174-challenger-soak-badge');
    expect(markup).toContain('cr-d176-combat-soak-badge');
  });

  it('preserves exact V3 parity (contestedRidge 133000010 tick 200 digest 261fe2f9743dce02)', () => {
    const parity = runD142V3ParityCheck();
    expect(parity.pass).toBe(true);
    expect(parity.digest).toBe('261fe2f9743dce02');
  });
});
