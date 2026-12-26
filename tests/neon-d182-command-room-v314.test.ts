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
  D176_TOTAL_CASUALTIES,
  D180_ALL_GATES_PASS,
  D180_ARENAS,
  D180_CHAMPION_ROUTER_DIGEST,
  D180_CHAMPION_ROUTER_ID,
  D180_CHECKPOINTS_LABEL,
  D180_CHECKPOINT_TICK,
  D180_CROSSING_CASUALTIES_PER_MATCH,
  D180_CROSSING_SEAT_SWAP_DIGEST,
  D180_CROSSING_SEED,
  D180_MEAN_CASUALTIES_PER_MATCH,
  D180_MEAN_TICK_MS,
  D180_MEAN_TICK_MS_EXACT,
  D180_P95_TICK_MS,
  D180_P95_TICK_MS_EXACT,
  D180_REPORT_DIGEST,
  D180_ROUTER_V4_INFERENCE_MEAN_MS,
  D180_RULES_INFERENCE_MEAN_MS,
  D180_SEAT_SWAP_SYMMETRY_LABEL,
  D180_SOLDIERS_PER_MATCH,
  D180_SUPPLY_CASUALTIES_PER_MATCH,
  D180_SUPPLY_SEAT_SWAP_DIGEST,
  D180_SUPPLY_SEED,
  D180_TICKS_PER_MATCH,
  D180_TOTAL_ALL_TICKS_SIMULATED,
  D180_TOTAL_CASUALTIES,
  D180_TOTAL_MATCHES,
  D180_TOTAL_RESUMED_TICKS_SIMULATED,
  D180_TOTAL_TICKS_SIMULATED,
  D180_TOTAL_VIOLATIONS,
  D180_TRIAD_ARENAS_COUNT,
  D180_TRIAD_TOTAL_CASUALTIES,
  D180_V3_PARITY_DIGEST,
  D180_VIOLATIONS,
  SEED_D182_DEFAULT,
  SEED_D182_DEV_MAX,
  SEED_D182_MAX,
  SEED_D182_MIN,
  SEED_D182_SEALED_MIN,
} from '../apps/web/src/commandRoom/types.js';

describe('BattleLab D182 — Command Room v3.14 (D180 Crossing & Supply 2,400-Tick Triad Combat Soak Badge)', () => {
  it('enforces the isolated 251M seed namespace with dev/sealed partitions', () => {
    expect(SEED_D182_MIN).toBe(251_000_000);
    expect(SEED_D182_DEV_MAX).toBe(251_849_999);
    expect(SEED_D182_SEALED_MIN).toBe(251_850_000);
    expect(SEED_D182_MAX).toBe(251_999_999);
    expect(SEED_D182_DEFAULT).toBe(251_500_001);

    expect(isAllowedSeed(SEED_D182_DEFAULT)).toBe(true);
    expect(isAllowedSeed(SEED_D182_MIN)).toBe(true);
    expect(isAllowedSeed(SEED_D182_MAX)).toBe(true);
    expect(assertSeedInRange(SEED_D182_DEFAULT)).toBe(SEED_D182_DEFAULT);
    expect(classifySeedPartition(SEED_D182_DEFAULT)).toBe('dev');
    expect(classifySeedPartition(SEED_D182_DEV_MAX)).toBe('dev');
    expect(classifySeedPartition(SEED_D182_SEALED_MIN)).toBe('sealed');
    expect(classifySeedPartition(SEED_D182_MAX)).toBe('sealed');

    expect(isAllowedSeed(SEED_D182_MIN - 1)).toBe(false);
    expect(isAllowedSeed(SEED_D182_MAX + 1)).toBe(false);
    expect(() => assertSeedInRange(SEED_D182_MAX + 1)).toThrow(/D182 \[251000000, 251999999\]/);
  });

  it('locks verified D180 Crossing & Supply combat soak constants and 3-arena triad sum with D176', () => {
    expect(D180_REPORT_DIGEST).toBe('58137679c4d61ce9');
    expect(D180_ARENAS).toEqual(['v4_true_symmetric_crossing', 'v4_true_symmetric_supply']);
    expect(D180_CROSSING_SEED).toBe(249_500_001);
    expect(D180_SUPPLY_SEED).toBe(249_500_002);
    expect(D180_CHAMPION_ROUTER_ID).toBe('theater_meta_router_v4');
    expect(D180_CHAMPION_ROUTER_DIGEST).toBe('d62f8badd72b860a');
    expect(D180_V3_PARITY_DIGEST).toBe('261fe2f9743dce02');
    expect(D180_SOLDIERS_PER_MATCH).toBe(10_000);
    expect(D180_TOTAL_MATCHES).toBe(4);
    expect(D180_TICKS_PER_MATCH).toBe(2_400);
    expect(D180_CHECKPOINT_TICK).toBe(1_200);
    expect(D180_TOTAL_TICKS_SIMULATED).toBe(9_600);
    expect(D180_TOTAL_RESUMED_TICKS_SIMULATED).toBe(4_800);
    expect(D180_TOTAL_ALL_TICKS_SIMULATED).toBe(14_400);
    expect(D180_TOTAL_CASUALTIES).toBe(8_252);
    expect(D180_MEAN_CASUALTIES_PER_MATCH).toBe(2_063);
    expect(D180_CROSSING_CASUALTIES_PER_MATCH).toBe(1_821);
    expect(D180_SUPPLY_CASUALTIES_PER_MATCH).toBe(2_305);
    expect(D180_TRIAD_TOTAL_CASUALTIES).toBe(15_526);
    expect(D180_TRIAD_TOTAL_CASUALTIES).toBe(D176_TOTAL_CASUALTIES + D180_TOTAL_CASUALTIES);
    expect(D180_TRIAD_ARENAS_COUNT).toBe(3);
    expect(D180_CROSSING_SEAT_SWAP_DIGEST).toBe('28b0f308b977a3d4');
    expect(D180_SUPPLY_SEAT_SWAP_DIGEST).toBe('e444ce1acd3c2709');
    expect(D180_SEAT_SWAP_SYMMETRY_LABEL).toBe('2/2');
    expect(D180_CHECKPOINTS_LABEL).toBe('4/4');
    expect(D180_TOTAL_VIOLATIONS).toBe(0);
    expect(D180_VIOLATIONS).toEqual({ conservation: 0, trueDead: 0, fogLeak: 0, nanInfinity: 0 });
    expect(D180_MEAN_TICK_MS).toBe(11.93);
    expect(D180_MEAN_TICK_MS_EXACT).toBe(11.931);
    expect(D180_P95_TICK_MS).toBe(18.98);
    expect(D180_P95_TICK_MS_EXACT).toBe(18.9753);
    expect(D180_ROUTER_V4_INFERENCE_MEAN_MS).toBe(0.0409);
    expect(D180_RULES_INFERENCE_MEAN_MS).toBe(0.0128);
    expect(D180_ALL_GATES_PASS).toBe(true);
  });

  it('renders #cr-d180-triad-soak-badge inside #cr-symmetry-hud while preserving ALL prior HUD elements', () => {
    const s = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D182_DEFAULT,
      symmetricArenaMode: true,
      symmetricArenaId: 'v4_true_symmetric_crossing',
      aiDoctrine: 'theater_meta_router_v4',
    });
    s.stepTicks(10);
    const st = s.getState();

    const hud = renderSymmetryHud(st);
    expect(hud).toContain('id="cr-symmetry-hud"');
    expect(hud).toContain('True-Symmetric Arena &amp; Promotion Telemetry (v3.16)');

    // D180 badge assertions
    expect(hud).toContain('id="cr-d180-triad-soak-badge"');
    expect(hud).toContain('id="cr-d180-pill"');
    expect(hud).toContain('8,252');
    expect(hud).toContain('15,526');
    expect(hud).toContain('2/2');
    expect(hud).toContain('28b0f308b977a3d4');
    expect(hud).toContain('e444ce1acd3c2709');
    expect(hud).toContain('4/4');
    expect(hud).toContain('11.93 ms');
    expect(hud).toContain('18.98 ms');
    expect(hud).toContain('58137679c4d61ce9');

    // Preserved D176 / D174 / D170 / D169 / D162 / D158 / D155 / D157 / D151 / D145 elements
    expect(hud).toContain('id="cr-d176-combat-soak-badge"');
    expect(hud).toContain('id="cr-d174-challenger-soak-badge"');
    expect(hud).toContain('id="cr-d170-division-badge"');
    expect(hud).toContain('id="cr-d169-dossier-badge"');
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
    expect(markup).toContain('cr-d180-triad-soak-badge');
    expect(markup).toContain('cr-d176-combat-soak-badge');
    expect(markup).toContain('cr-d174-challenger-soak-badge');
  });

  it('preserves exact V3 parity (contestedRidge 133000010 tick 200 digest 261fe2f9743dce02)', () => {
    const parity = runD142V3ParityCheck();
    expect(parity.pass).toBe(true);
    expect(parity.digest).toBe('261fe2f9743dce02');
  });
});
