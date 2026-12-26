import { describe, expect, it } from 'vitest';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';
import {
  classifySeedPartition,
  isAllowedSeed,
  assertSeedInRange,
} from '../apps/web/src/commandRoom/challenge.js';
import { CommandRoomSession } from '../apps/web/src/commandRoom/engine.js';
import {
  renderCommandRoomMarkup,
  renderSymmetryHud,
} from '../apps/web/src/commandRoom/render.js';
import {
  D169_CROSS_CHECKS_LABEL,
  D169_DECISION,
  D169_EXACT_BINOMIAL_P,
  D169_MATCH_COUNT,
  D169_PRIMARY_CHAMPION,
  D169_PRIMARY_CHAMPION_DIGEST,
  D169_PRIMARY_VERDICT,
  D169_RECORD_WDL,
  D169_REPORT_DIGEST,
  D169_RULES_1500_ELO,
  D169_SCORE_RATE_PCT,
  D169_SEED_COUNT,
  D169_SHADOW_CHALLENGER,
  D169_SHADOW_CHALLENGER_DIGEST,
  D169_TOTAL_SEEDS_DISJOINT,
  D169_V3_PARITY_DIGEST,
  D169_VIOLATIONS,
  D170_ALL_GATES_PASS,
  D170_CHECKPOINTS_LABEL,
  D170_MEAN_TICK_MS,
  D170_P95_TICK_MS,
  D170_REPORT_DIGEST,
  D170_ROUTER_DIGEST,
  D170_ROUTER_ID,
  D170_ROUTER_INFERENCE_MEAN_MS,
  D170_SOLDIERS_PER_MATCH,
  D170_TOTAL_MATCHES,
  D170_TOTAL_TICKS_SIMULATED,
  D170_TOTAL_VIOLATIONS,
  D170_V3_PARITY_DIGEST,
  SEED_D172_DEFAULT,
  SEED_D172_DEV_MAX,
  SEED_D172_MAX,
  SEED_D172_MIN,
  SEED_D172_SEALED_MIN,
} from '../apps/web/src/commandRoom/types.js';

describe('BattleLab D172 — Command Room v3.12 (D169 Final Promotion Dossier + D170 10,000-Soldier Division-Scale Stress Badges)', () => {
  it('enforces the isolated 241M seed namespace with dev/sealed partitions', () => {
    expect(SEED_D172_MIN).toBe(241_000_000);
    expect(SEED_D172_DEV_MAX).toBe(241_849_999);
    expect(SEED_D172_SEALED_MIN).toBe(241_850_000);
    expect(SEED_D172_MAX).toBe(241_999_999);
    expect(SEED_D172_DEFAULT).toBe(241_500_001);

    expect(isAllowedSeed(SEED_D172_DEFAULT)).toBe(true);
    expect(isAllowedSeed(SEED_D172_MIN)).toBe(true);
    expect(isAllowedSeed(SEED_D172_MAX)).toBe(true);
    expect(assertSeedInRange(SEED_D172_DEFAULT)).toBe(SEED_D172_DEFAULT);
    expect(classifySeedPartition(SEED_D172_DEFAULT)).toBe('dev');
    expect(classifySeedPartition(SEED_D172_DEV_MAX)).toBe('dev');
    expect(classifySeedPartition(SEED_D172_SEALED_MIN)).toBe('sealed');
    expect(classifySeedPartition(SEED_D172_MAX)).toBe('sealed');

    expect(isAllowedSeed(SEED_D172_MIN - 1)).toBe(false);
    expect(isAllowedSeed(SEED_D172_MAX + 1)).toBe(false);
    expect(() => assertSeedInRange(SEED_D172_MAX + 1)).toThrow(/D172 \[241000000, 241999999\]/);
  });

  it('locks verified D169 final promotion dossier and D170 division-scale stress constants', () => {
    expect(D169_REPORT_DIGEST).toBe('f5a01365ceef9a44');
    expect(D169_DECISION).toBe('PROMOTE_V4_PRIMARY_V4V3_CHALLENGER');
    expect(D169_PRIMARY_CHAMPION).toBe('theater_meta_router_v4');
    expect(D169_PRIMARY_CHAMPION_DIGEST).toBe('d62f8badd72b860a');
    expect(D169_PRIMARY_VERDICT).toBe('PROMOTE theater_meta_router_v4');
    expect(D169_SHADOW_CHALLENGER).toBe('theater_meta_router_v4_v3');
    expect(D169_SHADOW_CHALLENGER_DIGEST).toBe('4e694aabcb43368f');
    expect(D169_SEED_COUNT).toBe(60);
    expect(D169_MATCH_COUNT).toBe(360);
    expect(D169_RECORD_WDL).toBe('176-68-116');
    expect(D169_SCORE_RATE_PCT).toBe(58.33);
    expect(D169_RULES_1500_ELO).toBe(1558.45);
    expect(D169_EXACT_BINOMIAL_P).toBe('0.000533');
    expect(D169_TOTAL_SEEDS_DISJOINT).toBe('132/132');
    expect(D169_CROSS_CHECKS_LABEL).toBe('37/37');
    expect(D169_VIOLATIONS).toEqual({ conservation: 0, trueDead: 0, fogLeak: 0, nan: 0 });
    expect(D169_V3_PARITY_DIGEST).toBe('261fe2f9743dce02');

    expect(D170_REPORT_DIGEST).toBe('1a77f560d65cf582');
    expect(D170_ROUTER_ID).toBe('theater_meta_router_v4');
    expect(D170_ROUTER_DIGEST).toBe('d62f8badd72b860a');
    expect(D170_SOLDIERS_PER_MATCH).toBe(10_000);
    expect(D170_TOTAL_MATCHES).toBe(6);
    expect(D170_TOTAL_TICKS_SIMULATED).toBe(2_400);
    expect(D170_CHECKPOINTS_LABEL).toBe('6/6');
    expect(D170_TOTAL_VIOLATIONS).toBe(0);
    expect(D170_MEAN_TICK_MS).toBe(8.91);
    expect(D170_P95_TICK_MS).toBe(9.87);
    expect(D170_ROUTER_INFERENCE_MEAN_MS).toBe(0.089);
    expect(D170_ALL_GATES_PASS).toBe(true);
    expect(D170_V3_PARITY_DIGEST).toBe('261fe2f9743dce02');
  });

  it('renders #cr-d169-dossier-badge and #cr-d170-division-badge inside #cr-symmetry-hud while preserving prior badges', () => {
    const s = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D172_DEFAULT,
      symmetricArenaMode: true,
      symmetricArenaId: 'v4_true_symmetric_ridge',
      aiDoctrine: 'theater_meta_router_v4',
    });
    s.stepTicks(10);
    const st = s.getState();

    const hud = renderSymmetryHud(st);
    expect(hud).toContain('id="cr-symmetry-hud"');
    expect(hud).toContain('True-Symmetric Arena &amp; Promotion Telemetry (v3.16)');

    // D169 badge assertions
    expect(hud).toContain('id="cr-d169-dossier-badge"');
    expect(hud).toContain('id="cr-d169-pill"');
    expect(hud).toContain('PROMOTE theater_meta_router_v4');
    expect(hud).toContain('theater_meta_router_v4_v3');
    expect(hud).toContain('4e694aabcb43368f');
    expect(hud).toContain('176-68-116');
    expect(hud).toContain('58.33%');
    expect(hud).toContain('1558.45');
    expect(hud).toContain('p = 0.000533');
    expect(hud).toContain('132/132');
    expect(hud).toContain('37/37');
    expect(hud).toContain('f5a01365ceef9a44');

    // D170 badge assertions
    expect(hud).toContain('id="cr-d170-division-badge"');
    expect(hud).toContain('id="cr-d170-pill"');
    expect(hud).toContain('10,000');
    expect(hud).toContain('6/6');
    expect(hud).toContain('8.91 ms');
    expect(hud).toContain('9.87 ms');
    expect(hud).toContain('0.089 ms');
    expect(hud).toContain('1a77f560d65cf582');

    // Preserved D162 / D158 / D155 / D157 / D151 / D145 elements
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
    expect(markup).toContain('cr-d169-dossier-badge');
    expect(markup).toContain('cr-d170-division-badge');
  });

  it('preserves exact V3 parity (contestedRidge 133000010 tick 200 digest 261fe2f9743dce02)', () => {
    const parity = runD142V3ParityCheck();
    expect(parity.pass).toBe(true);
    expect(parity.digest).toBe('261fe2f9743dce02');
  });
});
