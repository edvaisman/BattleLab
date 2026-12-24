import { describe, expect, it } from 'vitest';
import {
  D51_DEV_SEED_MAX,
  D51_SEALED_SEED_MIN,
  D51_SEED_MAX,
  D51_SEED_MIN,
  OPPONENT_PROFILE_IDS,
  THINKING_ACTIONS,
  assertD51Seed,
  createBalancedOwnForce,
  createInitialMemory,
  decideThinkingAction,
  getOpponentProfile,
  restoreMemory,
  runBaitIgnoredDemo,
  runCounterfactualControls,
  runFeintFooledDemo,
  runFiveProfileComparison,
  runHabitLearningDemo,
  sanitizeLegalObservations,
  serializeMemory,
  updateMemoryFromMatch,
  type LegalObservation,
  type ThinkingAction,
} from '../packages/simulation-core/src/v4/ch2/thinkingOpponent/index.js';

const DEV_SEEDS = [119_000_101, 119_000_202, 119_000_303, 119_000_404, 119_000_505] as const;
const SEALED_SEEDS = [119_850_011, 119_850_022, 119_850_033] as const;

describe('Neon #164 Delivery 51 — Thinking Opponent', () => {
  it('enforces the D51 seed range [119M, 119.999M] and separates dev vs sealed ranges', () => {
    expect(D51_SEED_MIN).toBe(119_000_000);
    expect(D51_DEV_SEED_MAX).toBe(119_849_999);
    expect(D51_SEALED_SEED_MIN).toBe(119_850_000);
    expect(D51_SEED_MAX).toBe(119_999_999);
    expect(() => assertD51Seed(119_000_101)).not.toThrow();
    expect(() => assertD51Seed(119_850_011)).not.toThrow();
    expect(() => assertD51Seed(67_500_000)).toThrow();
    expect(() => assertD51Seed(120_000_000)).toThrow();
  });

  it('sanitizes observations: strips hidden fields, rejects future reports, deduplicates IDs', () => {
    const raw = [
      {
        reportId: 'r-1',
        sourceId: 'scout_a',
        observedTick: 100,
        receivedTick: 108,
        sector: 'right',
        estimatedStrength: 35,
        estimatedSpan: 18,
        engaged: true,
        confidence: 0.78,
        movementTrend: 'advancing',
        // Adversarial private fields that MUST be stripped:
        hiddenEnemy: { id: 'secret', x: 999, z: -999 },
        isFeint: true,
        isBait: true,
        privatePlan: 'AMBUSH_REAR',
      },
      {
        reportId: 'r-1', // duplicate
        sourceId: 'scout_a',
        observedTick: 100,
        receivedTick: 108,
        sector: 'left',
        estimatedStrength: 999,
        estimatedSpan: 99,
        engaged: false,
        confidence: 0.1,
        movementTrend: 'retreating',
      },
      {
        reportId: 'r-future',
        sourceId: 'scout_b',
        observedTick: 110,
        receivedTick: 125, // > currentTick (120)
        sector: 'rear',
        estimatedStrength: 90,
        estimatedSpan: 30,
        engaged: true,
        confidence: 0.99,
        movementTrend: 'advancing',
      },
    ];

    const res = sanitizeLegalObservations(raw, 120);
    expect(res.accepted).toHaveLength(1);
    expect(res.droppedFutureCount).toBe(1);
    expect(res.accepted[0].sector).toBe('right');
    expect('hiddenEnemy' in (res.accepted[0] as unknown as Record<string, unknown>)).toBe(false);
    expect('isFeint' in (res.accepted[0] as unknown as Record<string, unknown>)).toBe(false);
    expect('isBait' in (res.accepted[0] as unknown as Record<string, unknown>)).toBe(false);
    expect('privatePlan' in (res.accepted[0] as unknown as Record<string, unknown>)).toBe(false);
  });

  it('exercises all 7 tactical actions (scout, feint, probe, screen, reserve, coordinated_attack, withdraw)', () => {
    const seen = new Set<ThinkingAction>();
    const baseMem = createInitialMemory();

    // Build a habit memory for feint / screen / reserve scenarios
    let habitMem = baseMem;
    for (let g = 1; g <= 3; g++) {
      habitMem = updateMemoryFromMatch(
        habitMem,
        {
          gameIndex: g,
          deliveredObservations: [
            {
              reportId: `act-mem-${g}`,
              sourceId: 's1',
              observedTick: 90,
              receivedTick: 96,
              sector: 'right',
              estimatedStrength: 45,
              estimatedSpan: 20,
              engaged: true,
              confidence: 0.82,
              movementTrend: 'advancing',
            },
          ],
          primaryObservedSector: 'right',
          observedAxisSwitch: g === 2,
          observedUnconfirmedBait: g === 3,
          sequenceSignature: 'right:engaged',
          confirmedSources: ['s1'],
          contradictedSources: [],
        },
        130,
      );
    }

    const freshObs = (sector: LegalObservation['sector'], str: number, conf: number, engaged: boolean): LegalObservation => ({
      reportId: `act-${sector}-${str}-${engaged}`,
      sourceId: 's1',
      observedTick: 112,
      receivedTick: 115,
      sector,
      estimatedStrength: str,
      estimatedSpan: engaged ? 22 : 10,
      engaged,
      confidence: conf,
      movementTrend: 'advancing',
    });

    // scout
    seen.add(decideThinkingAction({ currentTick: 120, observations: [], ownForce: createBalancedOwnForce(), memory: baseMem, profile: getOpponentProfile('methodical_scout') }).chosenAction);
    // coordinated_attack
    seen.add(decideThinkingAction({ currentTick: 120, observations: [freshObs('right', 28, 0.88, true)], ownForce: createBalancedOwnForce({ readiness: 0.9, attritionRatio: 0.08 }), memory: baseMem, profile: getOpponentProfile('bold_opportunist') }).chosenAction);
    // withdraw
    seen.add(decideThinkingAction({ currentTick: 120, observations: [freshObs('center', 75, 0.85, true)], ownForce: createBalancedOwnForce({ attritionRatio: 0.52, readiness: 0.48 }), memory: baseMem, profile: getOpponentProfile('cautious_warden') }).chosenAction);
    // feint
    seen.add(decideThinkingAction({ currentTick: 120, observations: [freshObs('left', 24, 0.65, false)], ownForce: createBalancedOwnForce({ readiness: 0.88, attritionRatio: 0.08 }), memory: habitMem, profile: getOpponentProfile('fox_deceiver') }).chosenAction);
    // probe
    seen.add(decideThinkingAction({ currentTick: 120, observations: [freshObs('center', 24, 0.35, false)], ownForce: createBalancedOwnForce({ readiness: 0.82, attritionRatio: 0.1 }), memory: baseMem, profile: getOpponentProfile('bold_opportunist') }).chosenAction);
    // screen
    seen.add(decideThinkingAction({ currentTick: 120, observations: [freshObs('left', 14, 0.55, false)], ownForce: createBalancedOwnForce(), memory: habitMem, profile: getOpponentProfile('cautious_warden') }).chosenAction);
    // reserve
    seen.add(decideThinkingAction({ currentTick: 120, observations: [], ownForce: createBalancedOwnForce(), memory: habitMem, profile: getOpponentProfile('counterpunch_tactician') }).chosenAction);

    const missing = THINKING_ACTIONS.filter((a) => !seen.has(a));
    expect(missing).toEqual([]);
  });

  it('maintains uncertain memory that serializes cleanly and stays bounded inside (0,1)', () => {
    let mem = createInitialMemory();
    expect(mem.beliefEntropy).toBe(1);
    for (let g = 1; g <= 4; g++) {
      mem = updateMemoryFromMatch(
        mem,
        {
          gameIndex: g,
          deliveredObservations: [
            {
              reportId: `mem-${g}`,
              sourceId: 'east',
              observedTick: 80,
              receivedTick: 85,
              sector: 'right',
              estimatedStrength: 50,
              estimatedSpan: 22,
              engaged: true,
              confidence: 0.8,
              movementTrend: 'advancing',
            },
          ],
          primaryObservedSector: 'right',
          observedAxisSwitch: false,
          observedUnconfirmedBait: false,
          sequenceSignature: 'right:engaged',
          confirmedSources: ['east'],
          contradictedSources: [],
        },
        120,
      );
    }
    expect(mem.sectorBeliefs.right).toBeGreaterThan(0.5);
    expect(mem.sectorBeliefs.right).toBeLessThan(1.0);
    expect(mem.beliefEntropy).toBeGreaterThan(0);
    expect(mem.beliefEntropy).toBeLessThan(0.95);

    const roundTrip = restoreMemory(serializeMemory(mem));
    expect(roundTrip).toEqual(mem);
  });

  it('demonstrates (a) habit learning, (b) fooled by feint, and (c) ignoring bait across dev & sealed seeds', () => {
    for (const seed of [...DEV_SEEDS, ...SEALED_SEEDS]) {
      const habit = runHabitLearningDemo(seed, 'counterpunch_tactician');
      expect(habit.learnedHabit).toBe(true);
      expect(habit.finalRightBelief).toBeGreaterThan(habit.initialRightBelief + 0.18);
      expect(habit.finalEntropy).toBeLessThan(habit.initialEntropy - 0.08);

      const feint = runFeintFooledDemo(seed, 'bold_opportunist');
      expect(feint.fooledByFeint).toBe(true);
      expect(feint.rivalTargetAtFeint).toBe(feint.decoySector);

      const bait = runBaitIgnoredDemo(seed, 'counterpunch_tactician');
      expect(bait.ignoredBait).toBe(true);
      expect(bait.rivalTarget).not.toBe(bait.baitSector);
    }
  });

  it('replays the same situation under 4 counterfactual controls with strict hidden-enemy invariance', () => {
    for (const seed of [DEV_SEEDS[0], SEALED_SEEDS[0]]) {
      const results = runCounterfactualControls(seed, 'counterpunch_tactician');
      const byKind = new Map(results.map((r) => [r.kind, r]));

      const base = byKind.get('baseline')!;
      const missing = byKind.get('report_missing')!;
      const late = byKind.get('report_late')!;
      const contradicted = byKind.get('report_contradicted')!;
      const changedHidden = byKind.get('changed_hidden_enemy')!;

      // Lawful changes MUST affect the decision / trace.
      expect(missing.matchesBaselineDigest).toBe(false);
      expect(late.matchesBaselineDigest).toBe(false);
      expect(contradicted.matchesBaselineDigest).toBe(false);
      expect(contradicted.decision.contradictionDetected).toBe(true);
      expect(late.decision.latestAgeTicks).toBeGreaterThan(base.decision.latestAgeTicks ?? 0);

      // Changed hidden enemy MUST be bit-for-bit identical!
      expect(changedHidden.matchesBaselineAction).toBe(true);
      expect(changedHidden.matchesBaselineTarget).toBe(true);
      expect(changedHidden.matchesBaselineDigest).toBe(true);
      expect(changedHidden.decision.scores).toEqual(base.decision.scores);
    }
  });

  it('distinguishes all five opponent profiles by measured choice distributions under identical rules', () => {
    const cmp = runFiveProfileComparison(DEV_SEEDS);
    expect(cmp.rows).toHaveLength(OPPONENT_PROFILE_IDS.length);
    expect(cmp.allProfilesDistinct).toBe(true);
    expect(cmp.minPairwiseTotalVariation).toBeGreaterThanOrEqual(0.15);

    const sealedCmp = runFiveProfileComparison(SEALED_SEEDS);
    expect(sealedCmp.allProfilesDistinct).toBe(true);
  });

  it('is strictly deterministic across repeated runs with the same seed and inputs', () => {
    const a = runFiveProfileComparison(DEV_SEEDS);
    const b = runFiveProfileComparison(DEV_SEEDS);
    expect(a).toEqual(b);

    const cf1 = runCounterfactualControls(DEV_SEEDS[0], 'counterpunch_tactician');
    const cf2 = runCounterfactualControls(DEV_SEEDS[0], 'counterpunch_tactician');
    expect(cf1).toEqual(cf2);
  });
});
