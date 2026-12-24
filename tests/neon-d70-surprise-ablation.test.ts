import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  assertD70Seed,
  D70_BASE_DEV_SEED,
  D70_BASE_SEALED_SEED,
  D70_DEV_MAX,
  D70_SEALED_MIN,
  D70_SEED_MAX,
  D70_SEED_MIN,
  runD70SurpriseAblation,
} from '../packages/simulation-core/src/v4/ch5/d70_surprise_ablation/index.js';

describe('Neon D70: Delayed-Payoff 5/5 Surprise Ablation & Sealed Puzzle Verification', () => {
  it('enforces strict 138M dev/sealed seed partitions', () => {
    expect(() => assertD70Seed(D70_BASE_DEV_SEED, 'dev')).not.toThrow();
    expect(() => assertD70Seed(D70_BASE_SEALED_SEED, 'sealed')).not.toThrow();
    expect(() => assertD70Seed(D70_SEED_MIN - 1, 'dev')).toThrow();
    expect(() => assertD70Seed(D70_SEED_MAX + 1, 'sealed')).toThrow();
    expect(() => assertD70Seed(D70_SEALED_MIN, 'dev')).toThrow();
    expect(() => assertD70Seed(D70_DEV_MAX, 'sealed')).toThrow();
  });

  it('runs full leave-one-out ablation, dev 5/5 robustness checks, and sealed pausing puzzles', () => {
    const report = runD70SurpriseAblation();
    writeFileSync('/tmp/d70_RESULTS.json', JSON.stringify(report, null, 2));

    expect(report.exactDevSeedsUsed.every((s) => s >= D70_SEED_MIN && s <= D70_DEV_MAX)).toBe(true);
    expect(report.exactSealedSeedsUsed.every((s) => s >= D70_SEALED_MIN && s <= D70_SEED_MAX)).toBe(true);
    expect(report.leaveOneOutBaseline).toHaveLength(4);
    expect(report.devEvaluations).toHaveLength(8);
    expect(report.sealedEvaluations).toHaveLength(2);
    expect(report.puzzles).toHaveLength(2);

    for (const ev of [...report.devEvaluations, ...report.sealedEvaluations]) {
      expect(ev.checks).toHaveLength(5);
      expect(ev.antiExploitAudit.noScoringExploit).toBe(true);
      expect(ev.antiExploitAudit.noHiddenKnowledge).toBe(true);
      expect(ev.antiExploitAudit.noScriptedMoves).toBe(true);
      expect(ev.antiExploitAudit.preDecisionDigestMatched).toBe(true);
      expect(ev.antiExploitAudit.allOrdersLegalDirectives).toBe(true);
      expect(ev.antiExploitAudit.ownSideOnlyTargets).toBe(true);
      expect(ev.antiExploitAudit.fogViewVerified).toBe(true);
      expect(ev.antiExploitAudit.flags).toEqual([]);
    }

    for (const p of report.puzzles) {
      expect(p.continuationRevealed).toBe(false);
      expect(p.fogViewOk).toBe(true);
      expect(p.seed).toBeGreaterThanOrEqual(D70_SEALED_MIN);
      expect(p.seed).toBeLessThanOrEqual(D70_SEED_MAX);
      expect(p.pausedStateDigest.length).toBeGreaterThan(0);
    }
  }, 600_000);
});
