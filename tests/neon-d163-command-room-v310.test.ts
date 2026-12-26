import { describe, expect, it } from 'vitest';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';
import {
  CommandRoomSession,
  D158_FRESH_MATCH_COUNT,
  D158_FRESH_REPORT_DIGEST,
  D158_FRESH_SEED_COUNT,
  D158_POOLED_ARENA_SEAT_BIAS,
  D158_POOLED_BOOTSTRAP_METHOD,
  D158_POOLED_HEAD_TO_HEAD,
  D158_POOLED_REPORT_DIGEST,
  D158_POOLED_SEED_COUNT,
  D158_POOLED_SHARED_PAIR_MATCHES,
  D158_POOLED_STANDINGS,
  D158_POOLED_TOTAL_MATCHES,
  D158_POOLED_V3_PARITY_DIGEST,
  D158_POOLED_VERDICT,
  D158_POOLED_VIOLATIONS,
  D158_PROMOTED_COMMANDER,
  D158_PROMOTION_GATES,
  D158_REPORT_DIGEST,
  D158_ROUTER_V4_DIGEST_LITERAL,
  D163_ALL_9_DOCTRINES,
  D163_SOAK_SEEDS,
  SEED_D163_DEFAULT,
  SEED_D163_DEV_MAX,
  SEED_D163_MAX,
  SEED_D163_MIN,
  SEED_D163_SEALED_MIN,
  classifySeedPartition,
  isAllowedSeed,
  renderCommandRoomMarkup,
  renderNeuralControls,
  renderSymmetryHud,
  renderTelemetryStrip,
  runD163NineDoctrineSoakAudit,
} from '../apps/web/src/commandRoom/index.js';

describe('BattleLab D163 — Command Room v3.10 (D158 PROMOTE Champion Badge + 9-Doctrine 232M Soak Audit)', () => {
  it('enforces D163 seed namespace 232M (232,000,000–232,999,999) disjoint from Astra', () => {
    expect(SEED_D163_MIN).toBe(232_000_000);
    expect(SEED_D163_DEV_MAX).toBe(232_849_999);
    expect(SEED_D163_SEALED_MIN).toBe(232_850_000);
    expect(SEED_D163_MAX).toBe(232_999_999);
    expect(SEED_D163_DEFAULT).toBe(232_500_001);
    expect(isAllowedSeed(SEED_D163_DEFAULT)).toBe(true);
    expect(classifySeedPartition(SEED_D163_DEFAULT)).toBe('dev');
    expect(classifySeedPartition(SEED_D163_SEALED_MIN + 101)).toBe('sealed');
    expect(isAllowedSeed(67_500_000)).toBe(false);
    expect(isAllowedSeed(69_999_999)).toBe(false);
    expect(D163_SOAK_SEEDS.length).toBe(9);
    for (const seed of D163_SOAK_SEEDS) {
      expect(isAllowedSeed(seed)).toBe(true);
    }
  });

  it('embeds exact verified D158 24-seed zero-bias PROMOTE scorecard constants', () => {
    expect(D158_REPORT_DIGEST).toBe('f4f6e2ef8d0bc143');
    expect(D158_POOLED_REPORT_DIGEST).toBe('f97f2b01ba19236d');
    expect(D158_FRESH_REPORT_DIGEST).toBe('6aa8141027e6ec05');
    expect(D158_ROUTER_V4_DIGEST_LITERAL).toBe('d62f8badd72b860a');
    expect(D158_POOLED_VERDICT).toBe('PROMOTE');
    expect(D158_PROMOTED_COMMANDER).toBe('theater_meta_router_v4');
    expect(D158_FRESH_SEED_COUNT).toBe(12);
    expect(D158_FRESH_MATCH_COUNT).toBe(432);
    expect(D158_POOLED_SEED_COUNT).toBe(24);
    expect(D158_POOLED_TOTAL_MATCHES).toBe(864);
    expect(D158_POOLED_SHARED_PAIR_MATCHES).toBe(432);
    expect(D158_POOLED_BOOTSTRAP_METHOD).toBe('hybrid_d158_seed_cluster_plus_d155_aggregate_binomial');
    expect(D158_POOLED_V3_PARITY_DIGEST).toBe('261fe2f9743dce02');
    expect(D158_POOLED_VIOLATIONS).toEqual({ conservation: 0, trueDead: 0, fogLeak: 0, nan: 0 });

    const champ = D158_POOLED_STANDINGS[0];
    expect(champ.commander).toBe('theater_meta_router_v4');
    expect(champ.rules1500Elo).toBe(1574.5);
    expect(champ.rules1500Ci).toBe('[1540.21, 1611.26]');
    expect(champ.mean1500Elo).toBe(1584.81);
    expect(champ.winRatePct).toBe(67.19);
    expect(champ.recordWdl).toBe('176-35-77');
    expect(champ.seat0Bias).toBe('+0.0139');
    expect(champ.recordVsRules).toBe('73-27-44');
    expect(champ.exactBinomialP).toBe('0.009341');
    expect(champ.gatesCleared).toBe('3/3');
    expect(champ.verdict).toBe('PROMOTE');

    expect(D158_POOLED_HEAD_TO_HEAD[0].recordWdl).toBe('73-27-44');
    expect(D158_POOLED_HEAD_TO_HEAD[0].exactBinomialP).toBe('0.009341');
    expect(D158_PROMOTION_GATES.every((g) => g.status === 'PASS')).toBe(true);
    expect(D158_POOLED_ARENA_SEAT_BIAS.length).toBe(3);
  });

  it('renders D158 PROMOTE Champion Badge and scorecard in HUD, selector, and telemetry strip', () => {
    const s = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D163_DEFAULT,
      symmetricArenaMode: true,
      symmetricArenaId: 'v4_true_symmetric_ridge',
      aiDoctrine: 'theater_meta_router_v4',
    });
    s.stepTicks(20);
    const st = s.getState();

    const controls = renderNeuralControls(st);
    expect(controls).toContain('data-champion-verdict="PROMOTE"');
    expect(controls).toContain('D158 PROMOTE');
    expect(controls).toContain('1574.50 Elo');
    expect(controls).toContain('cr-verdict-promote');

    const strip = renderTelemetryStrip(st);
    expect(strip).toContain('Meta-Router v4 [D158 PROMOTE ★]');

    const hud = renderSymmetryHud(st);
    expect(hud).toContain('id="cr-d158-champion-badge"');
    expect(hud).toContain('id="cr-d158-verdict"');
    expect(hud).toContain('id="cr-d158-benchmarks"');
    expect(hud).toContain('True-Symmetric Arena &amp; Promotion Telemetry (v3.16)');
    expect(hud).toContain('1574.50');
    expect(hud).toContain('[1540.21, 1611.26]');
    expect(hud).toContain('67.19%');
    expect(hud).toContain('+0.0139');
    expect(hud).toContain('73-27-44');
    expect(hud).toContain('0.009341');
    expect(hud).toContain('3/3 Astra Gates CLEARED');
    expect(hud).toContain('864');
    expect(hud).toContain('f4f6e2ef8d0bc143');
    expect(hud).toContain('f97f2b01ba19236d');

    const markup = renderCommandRoomMarkup(st);
    expect(markup).toContain('Command Room v3.16');
    expect(markup).toContain('cr-d158-champion-badge');
  });

  it('passes deterministic 9-doctrine checkpoint soak & fog-isolation audit in 232M true-symmetric mode', () => {
    const report = runD163NineDoctrineSoakAudit('v4_true_symmetric_ridge');
    expect(report.delivery).toBe('D163');
    expect(report.seedNamespace).toBe('232M');
    expect(report.doctrinesTested).toBe(D163_ALL_9_DOCTRINES.length);
    expect(report.doctrinesPassed).toBe(9);
    expect(report.totalCheckpointsVerified).toBe(45);
    expect(report.totalNanCount).toBe(0);
    expect(report.totalFogLeaks).toBe(0);
    expect(report.allBitExact).toBe(true);
    expect(report.allConserved).toBe(true);
    expect(report.pass).toBe(true);

    for (const r of report.results) {
      expect(r.pass).toBe(true);
      expect(r.stateHashMatch).toBe(true);
      expect(r.routePreserved).toBe(true);
      expect(r.conservationOk).toBe(true);
      expect(r.nanCount).toBe(0);
      expect(r.fogLeakCount).toBe(0);
    }
  });

  it('preserves V3 default parity check digest 261fe2f9743dce02', () => {
    const parity = runD142V3ParityCheck();
    expect(parity.digest).toBe('261fe2f9743dce02');
    expect(parity.pass).toBe(true);
  });
});
