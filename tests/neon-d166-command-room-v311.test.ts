import { describe, expect, it } from 'vitest';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';
import {
  CommandRoomSession,
  D162_ARENA_BREAKDOWN,
  D162_BOOTSTRAP_METHOD,
  D162_BOOTSTRAP_REPLICATES,
  D162_BOOTSTRAP_RNG_SEED,
  D162_CLUSTER_BOOTSTRAP_WR_CI95,
  D162_DECISIVE_WIN_RATE_PCT,
  D162_ELO_DIFF_CI95,
  D162_ELO_DIFF_VS_RULES,
  D162_EXACT_BINOMIAL_P,
  D162_GATES_CLEARED,
  D162_GRAND_POOLED_48_SEED,
  D162_HYBRID_APPROXIMATION_USED,
  D162_MATCH_COUNT,
  D162_OVERALL_VERDICT,
  D162_PROMOTED_COMMANDER,
  D162_PROMOTION_GATES,
  D162_RECORD_WDL,
  D162_REPORT_DIGEST,
  D162_ROUTER_V4_DIGEST_LITERAL,
  D162_RULES_1500_CI95,
  D162_RULES_1500_ELO,
  D162_SCORE_RATE_PCT,
  D162_SEAT0_BIAS,
  D162_SEAT0_BIAS_CI95,
  D162_SEED_COUNT,
  D162_SEED_NAMESPACE,
  D162_V3_PARITY_DIGEST,
  D162_VIOLATIONS,
  D162_WILSON_WR_CI95,
  D166_ALL_3_ARENAS,
  D166_ALL_9_DOCTRINES,
  D166_SOAK_SEEDS,
  SEED_D166_DEFAULT,
  SEED_D166_DEV_MAX,
  SEED_D166_MAX,
  SEED_D166_MIN,
  SEED_D166_SEALED_MIN,
  classifySeedPartition,
  isAllowedSeed,
  renderCommandRoomMarkup,
  renderSymmetryHud,
  runD166ThreeArenaNineDoctrineSoakAudit,
} from '../apps/web/src/commandRoom/index.js';

describe('BattleLab D166 — Command Room v3.11 (D162 Pure 24-Seed + 48-Seed Pooled HUD + 3-Arena 9-Doctrine 235M Soak Audit)', () => {
  it('enforces D166 seed namespace 235M (235,000,000–235,999,999) disjoint from Astra', () => {
    expect(SEED_D166_MIN).toBe(235_000_000);
    expect(SEED_D166_DEV_MAX).toBe(235_849_999);
    expect(SEED_D166_SEALED_MIN).toBe(235_850_000);
    expect(SEED_D166_MAX).toBe(235_999_999);
    expect(SEED_D166_DEFAULT).toBe(235_500_001);
    expect(isAllowedSeed(SEED_D166_DEFAULT)).toBe(true);
    expect(classifySeedPartition(SEED_D166_DEFAULT)).toBe('dev');
    expect(classifySeedPartition(SEED_D166_SEALED_MIN + 101)).toBe('sealed');
    expect(isAllowedSeed(67_500_000)).toBe(false);
    expect(isAllowedSeed(69_999_999)).toBe(false);
    expect(D166_SOAK_SEEDS).toEqual([
      235_500_001,
      235_500_002,
      235_500_003,
      235_500_004,
      235_500_005,
      235_500_006,
      235_500_007,
      235_500_008,
      235_500_009,
    ]);
    for (const seed of D166_SOAK_SEEDS) {
      expect(isAllowedSeed(seed)).toBe(true);
    }
  });

  it('embeds exact verified D162 pure 24-seed cluster-bootstrap and 48-seed grand-pooled constants', () => {
    expect(D162_REPORT_DIGEST).toBe('c9df3e9d52c84869');
    expect(D162_ROUTER_V4_DIGEST_LITERAL).toBe('d62f8badd72b860a');
    expect(D162_SEED_NAMESPACE).toBe('231000000-231999999');
    expect(D162_SEED_COUNT).toBe(24);
    expect(D162_MATCH_COUNT).toBe(144);
    expect(D162_BOOTSTRAP_METHOD).toBe('pure_24_seed_cluster_bootstrap');
    expect(D162_BOOTSTRAP_REPLICATES).toBe(10_000);
    expect(D162_BOOTSTRAP_RNG_SEED).toBe(231_999_001);
    expect(D162_HYBRID_APPROXIMATION_USED).toBe(false);
    expect(D162_OVERALL_VERDICT).toBe('PROMOTE');
    expect(D162_PROMOTED_COMMANDER).toBe('theater_meta_router_v4');
    expect(D162_GATES_CLEARED).toBe('3/3');
    expect(D162_RECORD_WDL).toBe('74-22-48');
    expect(D162_SCORE_RATE_PCT).toBe(59.03);
    expect(D162_CLUSTER_BOOTSTRAP_WR_CI95).toBe('[54.86%, 62.85%]');
    expect(D162_WILSON_WR_CI95).toBe('[50.86%, 66.72%]');
    expect(D162_DECISIVE_WIN_RATE_PCT).toBe(60.66);
    expect(D162_EXACT_BINOMIAL_P).toBe('0.023216');
    expect(D162_ELO_DIFF_VS_RULES).toBe(63.43);
    expect(D162_ELO_DIFF_CI95).toBe('[+33.89, +91.32]');
    expect(D162_RULES_1500_ELO).toBe(1563.43);
    expect(D162_RULES_1500_CI95).toBe('[1533.89, 1591.32]');
    expect(D162_SEAT0_BIAS).toBe('+0.0972');
    expect(D162_SEAT0_BIAS_CI95).toBe('[-0.0903, +0.2708]');
    expect(D162_V3_PARITY_DIGEST).toBe('261fe2f9743dce02');
    expect(D162_VIOLATIONS).toEqual({ conservation: 0, trueDead: 0, fogLeak: 0, nan: 0 });

    expect(D162_ARENA_BREAKDOWN.length).toBe(3);
    expect(D162_ARENA_BREAKDOWN[0].recordWdl).toBe('15-18-15');
    expect(D162_ARENA_BREAKDOWN[1].recordWdl).toBe('35-4-9');
    expect(D162_ARENA_BREAKDOWN[1].scoreRatePct).toBe('77.08%');
    expect(D162_ARENA_BREAKDOWN[1].exactBinomialP).toBe('0.000106');
    expect(D162_ARENA_BREAKDOWN[2].recordWdl).toBe('24-0-24');
    expect(D162_PROMOTION_GATES.every((g) => g.status === 'PASS')).toBe(true);

    expect(D162_GRAND_POOLED_48_SEED.totalSeeds).toBe(48);
    expect(D162_GRAND_POOLED_48_SEED.totalH2HMatches).toBe(288);
    expect(D162_GRAND_POOLED_48_SEED.recordWdl).toBe('147-49-92');
    expect(D162_GRAND_POOLED_48_SEED.scoreRatePct).toBe(59.55);
    expect(D162_GRAND_POOLED_48_SEED.eloRulesAnchored).toBe(1567.18);
    expect(D162_GRAND_POOLED_48_SEED.eloDiffVsRules).toBe(67.18);
    expect(D162_GRAND_POOLED_48_SEED.exactBinomialP).toBe('0.000453');
  });

  it('renders D162 pure 24-seed scorecard and 48-seed grand-pooled reference in Command Room v3.11 HUD', () => {
    const s = new CommandRoomSession({
      mode: 'standard',
      seed: SEED_D166_DEFAULT,
      symmetricArenaMode: true,
      symmetricArenaId: 'v4_true_symmetric_ridge',
      aiDoctrine: 'theater_meta_router_v4',
    });
    s.stepTicks(20);
    const st = s.getState();

    const hud = renderSymmetryHud(st);
    expect(hud).toContain('True-Symmetric Arena &amp; Promotion Telemetry (v3.16)');
    expect(hud).toContain('id="cr-d162-scorecard"');
    expect(hud).toContain('id="cr-d162-pooled-48"');
    expect(hud).toContain('id="cr-d162-verdict"');
    expect(hud).toContain('id="cr-d162-benchmarks"');
    expect(hud).toContain('id="cr-d162-arena-breakdown"');
    expect(hud).toContain('74-22-48');
    expect(hud).toContain('59.03%');
    expect(hud).toContain('1563.43');
    expect(hud).toContain('[1533.89, 1591.32]');
    expect(hud).toContain('0.023216');
    expect(hud).toContain('hybridApproximationUsed: false');
    expect(hud).toContain('c9df3e9d52c84869');
    expect(hud).toContain('147-49-92');
    expect(hud).toContain('59.55%');
    expect(hud).toContain('1567.18');
    expect(hud).toContain('0.000453');
    expect(hud).toContain('n = 288');

    const markup = renderCommandRoomMarkup(st);
    expect(markup).toContain('Command Room v3.16');
    expect(markup).toContain('cr-d162-scorecard');
    expect(markup).toContain('cr-d162-pooled-48');
  });

  for (const arenaId of D166_ALL_3_ARENAS) {
    it(`passes deterministic 9-doctrine checkpoint soak & fog-isolation audit on ${arenaId} in 235M (9/9 pairs, 45/45 checkpoints)`, () => {
      const report = runD166ThreeArenaNineDoctrineSoakAudit([arenaId]);
      expect(report.delivery).toBe('D166');
      expect(report.seedNamespace).toBe('235M');
      expect(report.arenasTested).toBe(1);
      expect(report.doctrinesPerArena).toBe(D166_ALL_9_DOCTRINES.length);
      expect(report.totalPairsTested).toBe(9);
      expect(report.totalPairsPassed).toBe(9);
      expect(report.totalCheckpointsVerified).toBe(45);
      expect(report.totalNanCount).toBe(0);
      expect(report.totalFogLeaks).toBe(0);
      expect(report.allBitExact).toBe(true);
      expect(report.allConserved).toBe(true);
      expect(report.pass).toBe(true);

      const arena = report.byArena[0];
      expect(arena.arenaId).toBe(arenaId);
      expect(arena.doctrinesTested).toBe(9);
      expect(arena.doctrinesPassed).toBe(9);
      expect(arena.checkpointsVerified).toBe(45);
      expect(arena.nanCount).toBe(0);
      expect(arena.fogLeaks).toBe(0);
      expect(arena.allBitExact).toBe(true);
      expect(arena.allConserved).toBe(true);
      expect(arena.pass).toBe(true);

      for (const r of report.results) {
        expect(r.pass).toBe(true);
        expect(r.stateHashMatch).toBe(true);
        expect(r.routePreserved).toBe(true);
        expect(r.conservationOk).toBe(true);
        expect(r.nanCount).toBe(0);
        expect(r.fogLeakCount).toBe(0);
      }
    });
  }

  it('preserves V3 default parity check digest 261fe2f9743dce02', () => {
    const parity = runD142V3ParityCheck();
    expect(parity.digest).toBe('261fe2f9743dce02');
    expect(parity.pass).toBe(true);
  });
});
