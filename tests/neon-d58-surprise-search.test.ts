import { describe, expect, it } from 'vitest';
import {
  D58_DEV_CANDIDATES,
  D58_DEV_SEED_MAX,
  D58_DEV_SEED_MIN,
  D58_SEALED_SEED_MAX,
  D58_SEALED_SEED_MIN,
  D58_SEED_MAX,
  D58_SEED_MIN,
  EXCLUDED_MECHANICS,
  LEAGUE_OPPONENTS,
  LEAGUE_SCENARIOS,
  assertD58Seed,
  buildPausedPuzzle,
  classifyD58Seed,
  evaluateSurpriseCandidate,
  remapOrdersForSeatSwap,
  revealPuzzleContinuation,
  type SurpriseCandidate,
} from '../packages/simulation-core/src/v4/ch4/d58_surprise_search/index.js';

describe('Neon #164 Delivery 58 — Search for a surprise', () => {
  it('enforces the D58 seed partition and rejects Astra 67M-69.99M seeds', () => {
    expect(D58_SEED_MIN).toBe(126_000_000);
    expect(D58_SEED_MAX).toBe(126_999_999);
    expect(D58_DEV_SEED_MIN).toBe(126_000_000);
    expect(D58_DEV_SEED_MAX).toBe(126_849_999);
    expect(D58_SEALED_SEED_MIN).toBe(126_850_000);
    expect(D58_SEALED_SEED_MAX).toBe(126_999_999);

    expect(classifyD58Seed(126_000_011)).toBe('dev');
    expect(classifyD58Seed(126_849_999)).toBe('dev');
    expect(classifyD58Seed(126_850_000)).toBe('sealed');
    expect(classifyD58Seed(126_999_999)).toBe('sealed');

    expect(() => assertD58Seed(67_500_000)).toThrow(RangeError);
    expect(() => assertD58Seed(69_999_999)).toThrow(RangeError);
    expect(() => assertD58Seed(125_999_999)).toThrow(RangeError);
    expect(() => assertD58Seed(127_000_000)).toThrow(RangeError);
    expect(() => assertD58Seed(126_850_000, 'dev')).toThrow(RangeError);
    expect(() => assertD58Seed(126_000_001, 'sealed')).toThrow(RangeError);
  });

  it('builds a league covering current, retired, and unorthodox opponents plus explicit exclusions', () => {
    const categories = new Set(LEAGUE_OPPONENTS.map((o) => o.category));
    expect(categories.has('current')).toBe(true);
    expect(categories.has('retired')).toBe(true);
    expect(categories.has('unorthodox')).toBe(true);
    expect(LEAGUE_SCENARIOS.some((s) => s.unusual)).toBe(true);
    expect(LEAGUE_SCENARIOS.length).toBeGreaterThanOrEqual(4);

    const excluded = new Set(EXCLUDED_MECHANICS.map((e) => e.kind));
    expect(excluded.has('scoring_exploit')).toBe(true);
    expect(excluded.has('hidden_knowledge')).toBe(true);
    expect(excluded.has('scripted_moves')).toBe(true);
  });

  it('remaps formations and north/south supply directives cleanly on seat reversal', () => {
    const remapped = remapOrdersForSeatSwap(
      [
        { tick: 500, formationId: 'side0_2', order: 'supply-south', note: 'pullback' },
        { tick: 500, formationId: 'side0_6', order: 'supply-east', note: 'diversion' },
      ],
      0,
      1,
    );
    expect(remapped[0].formationId).toBe('side1_2');
    expect(remapped[0].order).toBe('supply-north');
    expect(remapped[1].formationId).toBe('side1_6');
    expect(remapped[1].order).toBe('supply-east');
  });

  it('creates three playable puzzles that pause before revealing continuation', () => {
    const specs: Array<{ idx: number; id: string; diff: 'tactical' | 'operational' | 'contrarian'; slotA: boolean }> = [
      { idx: 0, id: 'd58-puzzle-1', diff: 'tactical', slotA: true },
      { idx: 1, id: 'd58-puzzle-2', diff: 'operational', slotA: false },
      { idx: 2, id: 'd58-puzzle-3', diff: 'contrarian', slotA: true },
    ];

    for (const spec of specs) {
      const candidate = D58_DEV_CANDIDATES[spec.idx];
      expect(candidate.seed).toBeGreaterThanOrEqual(D58_DEV_SEED_MIN);
      expect(candidate.seed).toBeLessThanOrEqual(D58_DEV_SEED_MAX);

      const puzzle = buildPausedPuzzle(candidate, spec.id, spec.diff, spec.slotA);
      expect(puzzle.continuationRevealed).toBe(false);
      expect(puzzle.surpriseVerdictPreview).toBe('pending_reveal');
      expect(puzzle.pauseTick).toBe(candidate.decisionTick);
      expect(puzzle.pausedStateDigest.length).toBeGreaterThan(0);
      expect(puzzle.legalOptions.map((o) => o.optionId)).toEqual(['A', 'B']);
      expect(puzzle.fogSummary.ownAlive).toBeGreaterThan(0);
    }
  });

  it('evaluates all five robustness checks and anti-exploit audit on a live BattleSimulation slice', () => {
    const base = D58_DEV_CANDIDATES[0];
    const quickCandidate: SurpriseCandidate = {
      ...base,
      decisionTick: 120,
      shortTermCheckTick: 180,
      horizonTicks: 240,
      candidateOrders: [{ tick: 120, formationId: 'side0_6', order: 'supply-east', note: 'probe' }],
      obviousAlternative: {
        label: 'direct center',
        orders: [{ tick: 120, formationId: 'side0_6', order: 'supply-center', note: 'center' }],
      },
    };

    const evaluation = evaluateSurpriseCandidate(quickCandidate, {
      enforceSplit: 'dev',
      nearbyOffsets: [1],
    });

    expect(evaluation.split).toBe('dev');
    expect(evaluation.checks).toHaveLength(5);
    expect(evaluation.checks.map((c) => c.checkName)).toEqual([
      'obvious_alternative_same_state',
      'remove_decisive_report',
      'reverse_seats',
      'perturb_terrain',
      'nearby_starts',
    ]);
    expect(evaluation.antiExploitAudit.preDecisionDigestMatched).toBe(true);
    expect(evaluation.antiExploitAudit.allOrdersLegalDirectives).toBe(true);
    expect(evaluation.antiExploitAudit.ownSideOnlyTargets).toBe(true);
    expect(evaluation.antiExploitAudit.fogViewVerified).toBe(true);
    expect(evaluation.antiExploitAudit.noHiddenKnowledge).toBe(true);
    expect(evaluation.antiExploitAudit.noScriptedMoves).toBe(true);

    const puzzle = buildPausedPuzzle(quickCandidate, 'd58-smoke-puzzle', 'tactical', true);
    const revealed = revealPuzzleContinuation(puzzle, evaluation, true);
    expect(puzzle.continuationRevealed).toBe(false);
    expect(revealed.continuationRevealed).toBe(true);
    expect(revealed.checks).toHaveLength(5);
    expect(revealed.verdict).toBe(evaluation.verdict);
  });
});
