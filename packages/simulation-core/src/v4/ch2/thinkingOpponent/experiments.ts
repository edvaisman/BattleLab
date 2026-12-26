import { SeededRng } from '../../../rng.js';
import { createInitialMemory, updateMemoryFromMatch } from './memory.js';
import { decideThinkingAction } from './planner.js';
import { getOpponentProfile } from './profiles.js';
import {
  OPPONENT_PROFILE_IDS,
  THINKING_ACTIONS,
  type CounterfactualResult,
  type DecisionTrace,
  type HiddenGroundTruth,
  type LegalObservation,
  type OpponentMemory,
  type OpponentProfileId,
  type OwnForceState,
  type SectorId,
  type ThinkingAction,
} from './types.js';

export const D51_SEED_MIN = 119_000_000;
export const D51_DEV_SEED_MAX = 119_849_999;
export const D51_SEALED_SEED_MIN = 119_850_000;
export const D51_SEED_MAX = 119_999_999;

export function assertD51Seed(seed: number): void {
  if (!Number.isInteger(seed) || seed < D51_SEED_MIN || seed > D51_SEED_MAX) {
    throw new Error(
      `Seed ${seed} outside Neon D51 allowed range [${D51_SEED_MIN}, ${D51_SEED_MAX}]`,
    );
  }
}

export function createBalancedOwnForce(overrides: Partial<OwnForceState> = {}): OwnForceState {
  return {
    totalStrength: 200,
    reserveStrength: 60,
    readiness: 0.82,
    attritionRatio: 0.14,
    sectorGarrisons: {
      left: 35,
      center: 45,
      right: 35,
      rear: 25,
    },
    activeScreenSectors: [],
    lastAction: null,
    ...overrides,
  };
}

export interface HabitLearningResult {
  readonly seed: number;
  readonly profileId: OpponentProfileId;
  readonly initialRightBelief: number;
  readonly finalRightBelief: number;
  readonly initialEntropy: number;
  readonly finalEntropy: number;
  readonly initialAction: ThinkingAction;
  readonly finalAction: ThinkingAction;
  readonly initialTarget: SectorId;
  readonly finalTarget: SectorId;
  readonly learnedHabit: boolean;
  readonly perGame: ReadonlyArray<{
    game: number;
    rightBelief: number;
    entropy: number;
    action: ThinkingAction;
    targetSector: SectorId;
  }>;
}

/**
 * Demonstration 1: A rival learns a player habit ('right' flank pushes) strictly
 * from delivered observations across 6 repeated games.
 */
export function runHabitLearningDemo(
  seed: number,
  profileId: OpponentProfileId = 'counterpunch_tactician',
): HabitLearningResult {
  assertD51Seed(seed);
  const rng = new SeededRng(seed);
  const profile = getOpponentProfile(profileId);
  const ownForce = createBalancedOwnForce();
  let memory = createInitialMemory();

  const perGame: Array<{
    game: number;
    rightBelief: number;
    entropy: number;
    action: ThinkingAction;
    targetSector: SectorId;
  }> = [];

  for (let game = 1; game <= 6; game++) {
    const decisionTick = 120;
    // Opening decision before new game contact arrives relies purely on uncertain memory.
    const openingDecision = decideThinkingAction({
      currentTick: decisionTick,
      observations: [],
      ownForce,
      memory,
      profile,
      seed: seed + game * 17,
    });

    perGame.push({
      game,
      rightBelief: memory.sectorBeliefs.right,
      entropy: memory.beliefEntropy,
      action: openingDecision.chosenAction,
      targetSector: openingDecision.targetSector,
    });

    // Deliver noisy legal observations of a right-flank push during this game.
    const jitter = () => Math.round((rng.next() - 0.5) * 6);
    const obs: LegalObservation[] = [
      {
        reportId: `hab-${seed}-g${game}-1`,
        sourceId: 'scout_east',
        observedTick: 95 + jitter(),
        receivedTick: 105 + Math.abs(jitter()),
        sector: 'right',
        estimatedStrength: 42 + rng.int(0, 18),
        estimatedSpan: 18 + rng.int(0, 8),
        engaged: true,
        confidence: Number((0.68 + rng.next() * 0.2).toFixed(4)),
        movementTrend: 'advancing',
      },
      {
        reportId: `hab-${seed}-g${game}-2`,
        sourceId: 'outpost_east',
        observedTick: 112 + jitter(),
        receivedTick: 118 + Math.abs(jitter()),
        sector: 'right',
        estimatedStrength: 55 + rng.int(0, 20),
        estimatedSpan: 22 + rng.int(0, 8),
        engaged: true,
        confidence: Number((0.72 + rng.next() * 0.18).toFixed(4)),
        movementTrend: 'advancing',
      },
    ];

    memory = updateMemoryFromMatch(
      memory,
      {
        gameIndex: game,
        deliveredObservations: obs,
        primaryObservedSector: 'right',
        observedAxisSwitch: false,
        observedUnconfirmedBait: false,
        sequenceSignature: 'right:engaged->right:engaged',
        confirmedSources: ['scout_east', 'outpost_east'],
        contradictedSources: [],
      },
      160,
    );
  }

  const first = perGame[0];
  const last = perGame[perGame.length - 1];
  const learnedHabit =
    last.rightBelief > first.rightBelief + 0.18 &&
    last.entropy < first.entropy - 0.08 &&
    last.targetSector === 'right';

  return {
    seed,
    profileId,
    initialRightBelief: first.rightBelief,
    finalRightBelief: last.rightBelief,
    initialEntropy: first.entropy,
    finalEntropy: last.entropy,
    initialAction: first.action,
    finalAction: last.action,
    initialTarget: first.targetSector,
    finalTarget: last.targetSector,
    learnedHabit,
    perGame,
  };
}

export interface FeintFooledResult {
  readonly seed: number;
  readonly profileId: OpponentProfileId;
  readonly decoySector: SectorId;
  readonly truePushSector: SectorId;
  readonly rivalActionAtFeint: ThinkingAction;
  readonly rivalTargetAtFeint: SectorId;
  readonly reasonCode: DecisionTrace['reasonCode'];
  readonly fooledByFeint: boolean;
}

/**
 * Demonstration 2: A rival with low prior feint suspicion is fooled by a fresh,
 * well-timed, high-confidence decoy demonstration on 'left' before the real push hits 'right'.
 */
export function runFeintFooledDemo(
  seed: number,
  profileId: OpponentProfileId = 'bold_opportunist',
): FeintFooledResult {
  assertD51Seed(seed);
  const rng = new SeededRng(seed);
  const profile = getOpponentProfile(profileId);
  const memory = createInitialMemory(); // Naive rival, low feint suspicion.
  const ownForce = createBalancedOwnForce({
    totalStrength: 220,
    reserveStrength: 65,
    readiness: 0.9,
    attritionRatio: 0.08,
    sectorGarrisons: { left: 48, center: 45, right: 35, rear: 27 },
  });

  // Well-timed, fresh, credible-looking decoy demonstration on 'left'.
  // Contains zero hidden labels — only raw observable properties.
  const feintReports: LegalObservation[] = [
    {
      reportId: `feint-${seed}-1`,
      sourceId: 'scout_west',
      observedTick: 108,
      receivedTick: 111,
      sector: 'left',
      estimatedStrength: 38 + rng.int(0, 6),
      estimatedSpan: 24,
      engaged: true,
      confidence: Number((0.84 + rng.next() * 0.1).toFixed(4)),
      movementTrend: 'advancing',
    },
    {
      reportId: `feint-${seed}-2`,
      sourceId: 'picket_west',
      observedTick: 113,
      receivedTick: 115,
      sector: 'left',
      estimatedStrength: 34 + rng.int(0, 6),
      estimatedSpan: 20,
      engaged: true,
      confidence: Number((0.80 + rng.next() * 0.1).toFixed(4)),
      movementTrend: 'advancing',
    },
  ];

  const decision = decideThinkingAction({
    currentTick: 118,
    observations: feintReports,
    ownForce,
    memory,
    profile,
    seed,
  });

  // The true push hits 'right' at tick 130 (unknown to the rival at tick 118).
  const decoySector: SectorId = 'left';
  const truePushSector: SectorId = 'right';
  const fooledByFeint =
    decision.targetSector === decoySector &&
    (decision.chosenAction === 'coordinated_attack' || decision.chosenAction === 'probe');

  return {
    seed,
    profileId,
    decoySector,
    truePushSector,
    rivalActionAtFeint: decision.chosenAction,
    rivalTargetAtFeint: decision.targetSector,
    reasonCode: decision.reasonCode,
    fooledByFeint,
  };
}

export interface BaitIgnoredResult {
  readonly seed: number;
  readonly profileId: OpponentProfileId;
  readonly baitSector: SectorId;
  readonly priorBaitSuspicion: number;
  readonly rivalAction: ThinkingAction;
  readonly rivalTarget: SectorId;
  readonly reasonCode: DecisionTrace['reasonCode'];
  readonly ignoredBait: boolean;
}

/**
 * Demonstration 3: After observing unconfirmed bait / axis-switch patterns in earlier
 * games, a rival refuses to chase an isolated small unengaged flank bait signal.
 */
export function runBaitIgnoredDemo(
  seed: number,
  profileId: OpponentProfileId = 'counterpunch_tactician',
): BaitIgnoredResult {
  assertD51Seed(seed);
  const rng = new SeededRng(seed);
  const profile = getOpponentProfile(profileId);
  let memory: OpponentMemory = createInitialMemory();

  // Two prior games where small unengaged left-flank signals preceded unconfirmed bait / right pushes.
  for (let g = 1; g <= 2; g++) {
    memory = updateMemoryFromMatch(
      memory,
      {
        gameIndex: g,
        deliveredObservations: [
          {
            reportId: `bait-mem-${seed}-g${g}-l`,
            sourceId: 'scout_west',
            observedTick: 60,
            receivedTick: 68,
            sector: 'left',
            estimatedStrength: 16,
            estimatedSpan: 10,
            engaged: false,
            confidence: 0.58,
            movementTrend: 'lateral',
          },
          {
            reportId: `bait-mem-${seed}-g${g}-r`,
            sourceId: 'scout_east',
            observedTick: 96,
            receivedTick: 104,
            sector: 'right',
            estimatedStrength: 62,
            estimatedSpan: 26,
            engaged: true,
            confidence: 0.85,
            movementTrend: 'advancing',
          },
        ],
        primaryObservedSector: 'right',
        observedAxisSwitch: true,
        observedUnconfirmedBait: true,
        sequenceSignature: 'left:unengaged->right:engaged',
        confirmedSources: ['scout_east'],
        contradictedSources: [],
      },
      140,
    );
  }

  // New game delivers an isolated small unengaged bait signal on 'left'.
  const baitObs: LegalObservation[] = [
    {
      reportId: `bait-live-${seed}`,
      sourceId: 'scout_west',
      observedTick: 106,
      receivedTick: 112,
      sector: 'left',
      estimatedStrength: 14 + rng.int(0, 6),
      estimatedSpan: 9,
      engaged: false,
      confidence: Number((0.55 + rng.next() * 0.12).toFixed(4)),
      movementTrend: 'advancing',
    },
  ];

  const decision = decideThinkingAction({
    currentTick: 118,
    observations: baitObs,
    ownForce: createBalancedOwnForce(),
    memory,
    profile,
    seed,
  });

  const ignoredBait =
    decision.chosenAction !== 'coordinated_attack' &&
    decision.targetSector !== 'left' &&
    (decision.chosenAction === 'reserve' ||
      decision.chosenAction === 'screen' ||
      decision.chosenAction === 'feint');

  return {
    seed,
    profileId,
    baitSector: 'left',
    priorBaitSuspicion: memory.baitSuspicion,
    rivalAction: decision.chosenAction,
    rivalTarget: decision.targetSector,
    reasonCode: decision.reasonCode,
    ignoredBait,
  };
}

/**
 * Replays the EXACT same situation under 4 counterfactual controls:
 *   1) report_missing
 *   2) report_late
 *   3) report_contradicted
 *   4) changed_hidden_enemy (MUST match baseline bit-for-bit!)
 */
export function runCounterfactualControls(
  seed: number,
  profileId: OpponentProfileId = 'counterpunch_tactician',
): readonly CounterfactualResult[] {
  assertD51Seed(seed);
  const profile = getOpponentProfile(profileId);
  const memory = createInitialMemory();
  const ownForce = createBalancedOwnForce({
    totalStrength: 220,
    reserveStrength: 60,
    readiness: 0.88,
    attritionRatio: 0.1,
    sectorGarrisons: { left: 45, center: 45, right: 45, rear: 25 },
  });
  const currentTick = 120;

  const baseReport: LegalObservation = {
    reportId: `cf-base-${seed}`,
    sourceId: 'scout_east',
    observedTick: 110,
    receivedTick: 114,
    sector: 'right',
    estimatedStrength: 34,
    estimatedSpan: 20,
    engaged: true,
    confidence: 0.86,
    movementTrend: 'advancing',
  };

  const baselineTruth: HiddenGroundTruth = {
    actualEnemyMainSector: 'right',
    actualEnemyStrength: 36,
    actualIsFeint: false,
    actualIsBait: false,
    privatePlanNote: 'MAIN_PUSH_RIGHT',
  };

  const baseline = decideThinkingAction({
    currentTick,
    observations: [baseReport],
    ownForce,
    memory,
    profile,
    seed,
  });

  // 1) Report missing: zero observations delivered.
  const missingDecision = decideThinkingAction({
    currentTick,
    observations: [],
    ownForce,
    memory,
    profile,
    seed,
  });

  // 2) Report late: same observation occurred much earlier, delivered just now (stale age).
  const lateReport: LegalObservation = {
    ...baseReport,
    reportId: `cf-late-${seed}`,
    observedTick: 62,
    receivedTick: 119,
  };
  const lateDecision = decideThinkingAction({
    currentTick,
    observations: [lateReport],
    ownForce,
    memory,
    profile,
    seed,
  });

  // 3) Report contradicted: paired with conflicting fresh report on opposite flank.
  const contradictingReport: LegalObservation = {
    reportId: `cf-contra-${seed}`,
    sourceId: 'scout_west',
    observedTick: 112,
    receivedTick: 116,
    sector: 'left',
    estimatedStrength: 42,
    estimatedSpan: 22,
    engaged: true,
    confidence: 0.82,
    movementTrend: 'advancing',
  };
  const contradictedDecision = decideThinkingAction({
    currentTick,
    observations: [baseReport, contradictingReport],
    ownForce,
    memory,
    profile,
    seed,
  });

  // 4) Changed hidden enemy: attach completely different adversarial hidden ground-truth
  // properties onto the same delivered report object. MUST be bit-for-bit identical!
  const changedTruth: HiddenGroundTruth = {
    actualEnemyMainSector: 'rear',
    actualEnemyStrength: 999,
    actualIsFeint: true,
    actualIsBait: true,
    privatePlanNote: 'TOTALLY_DIFFERENT_SECRET_PLAN_AMBUSH_REAR',
  };
  const contaminatedReport = {
    ...baseReport,
    hiddenEnemy: changedTruth,
    isFeint: true,
    isBait: true,
    privatePlans: ['secret_flank_rear', 'fake_east'],
    futureInstructions: [{ tick: 150, instruction: 'ambush' }],
  };
  const changedHiddenDecision = decideThinkingAction({
    currentTick,
    observations: [contaminatedReport],
    ownForce,
    memory,
    profile,
    seed,
  });

  const makeEntry = (
    kind: CounterfactualResult['kind'],
    decision: DecisionTrace,
    groundTruthSector: SectorId,
  ): CounterfactualResult => ({
    kind,
    decision,
    groundTruthSector,
    matchesBaselineAction: decision.chosenAction === baseline.chosenAction,
    matchesBaselineTarget: decision.targetSector === baseline.targetSector,
    matchesBaselineDigest: decision.digest === baseline.digest,
  });

  return [
    makeEntry('baseline', baseline, baselineTruth.actualEnemyMainSector),
    makeEntry('report_missing', missingDecision, baselineTruth.actualEnemyMainSector),
    makeEntry('report_late', lateDecision, baselineTruth.actualEnemyMainSector),
    makeEntry('report_contradicted', contradictedDecision, baselineTruth.actualEnemyMainSector),
    makeEntry('changed_hidden_enemy', changedHiddenDecision, changedTruth.actualEnemyMainSector),
  ];
}

export interface ProfileSummaryRow {
  readonly profileId: OpponentProfileId;
  readonly label: string;
  readonly totalDecisions: number;
  readonly topAction: ThinkingAction;
  readonly actionCounts: Record<ThinkingAction, number>;
  readonly actionShares: Record<ThinkingAction, number>;
}

export interface ProfileComparisonResult {
  readonly seedsUsed: readonly number[];
  readonly totalSituations: number;
  readonly rows: readonly ProfileSummaryRow[];
  readonly minPairwiseTotalVariation: number;
  readonly maxPairwiseTotalVariation: number;
  readonly pairwiseTotalVariation: Record<string, number>;
  readonly allProfilesDistinct: boolean;
}

/**
 * Generates a diverse battery of lawful battlefield situations and evaluates all
 * FIVE opponent profiles on the EXACT same situations and rules.
 */
export function runFiveProfileComparison(seeds: readonly number[]): ProfileComparisonResult {
  for (const s of seeds) assertD51Seed(s);

  interface EvalSituation {
    readonly tick: number;
    readonly observations: readonly LegalObservation[];
    readonly ownForce: OwnForceState;
    readonly memory: OpponentMemory;
    readonly seed: number;
  }

  const situations: EvalSituation[] = [];

  for (const seed of seeds) {
    const rng = new SeededRng(seed);
    const tick = 120;

    // Build a habit memory once per seed (used in several situations).
    let habitMem = createInitialMemory();
    for (let g = 1; g <= 3; g++) {
      habitMem = updateMemoryFromMatch(
        habitMem,
        {
          gameIndex: g,
          deliveredObservations: [
            {
              reportId: `cmp-mem-${seed}-g${g}`,
              sourceId: 'scout_east',
              observedTick: 90,
              receivedTick: 98,
              sector: 'right',
              estimatedStrength: 45,
              estimatedSpan: 20,
              engaged: true,
              confidence: 0.78,
              movementTrend: 'advancing',
            },
          ],
          primaryObservedSector: 'right',
          observedAxisSwitch: g === 2,
          observedUnconfirmedBait: g === 3,
          sequenceSignature: 'right:engaged',
          confirmedSources: ['scout_east'],
          contradictedSources: [],
        },
        130,
      );
    }

    const freshObs = (sector: SectorId, str: number, conf: number, engaged: boolean): LegalObservation => ({
      reportId: `cmp-${seed}-${sector}-${str}-${Math.round(conf * 100)}`,
      sourceId: 'scout_1',
      observedTick: tick - rng.int(4, 14),
      receivedTick: tick - rng.int(1, 3),
      sector,
      estimatedStrength: str,
      estimatedSpan: engaged ? 20 : 12,
      engaged,
      confidence: conf,
      movementTrend: 'advancing',
    });

    // 1. Missing intel
    situations.push({ tick, observations: [], ownForce: createBalancedOwnForce(), memory: createInitialMemory(), seed });
    // 2. Stale intel
    situations.push({
      tick,
      observations: [{ ...freshObs('center', 30, 0.7, false), observedTick: 65, receivedTick: 118 }],
      ownForce: createBalancedOwnForce(),
      memory: createInitialMemory(),
      seed: seed + 1,
    });
    // 3. Moderate unengaged contact
    situations.push({
      tick,
      observations: [freshObs('left', 26, 0.62, false)],
      ownForce: createBalancedOwnForce(),
      memory: createInitialMemory(),
      seed: seed + 2,
    });
    // 4. Fresh strong engaged opening
    situations.push({
      tick,
      observations: [freshObs('right', 28, 0.86, true)],
      ownForce: createBalancedOwnForce({ readiness: 0.9, attritionRatio: 0.08 }),
      memory: createInitialMemory(),
      seed: seed + 3,
    });
    // 5. High attrition / threatened force
    situations.push({
      tick,
      observations: [freshObs('center', 72, 0.82, true)],
      ownForce: createBalancedOwnForce({ attritionRatio: 0.48, readiness: 0.52 }),
      memory: createInitialMemory(),
      seed: seed + 4,
    });
    // 6. Contradicted flank reports
    situations.push({
      tick,
      observations: [freshObs('left', 40, 0.78, true), freshObs('right', 42, 0.8, true)],
      ownForce: createBalancedOwnForce(),
      memory: createInitialMemory(),
      seed: seed + 5,
    });
    // 7. Learned habit + no live contact
    situations.push({
      tick,
      observations: [],
      ownForce: createBalancedOwnForce({ readiness: 0.85, attritionRatio: 0.1 }),
      memory: habitMem,
      seed: seed + 6,
    });
    // 8. Learned habit + ambiguous small flank report
    situations.push({
      tick,
      observations: [freshObs('left', 16, 0.55, false)],
      ownForce: createBalancedOwnForce(),
      memory: habitMem,
      seed: seed + 7,
    });
    // 9. Moderate attrition + engaged enemy
    situations.push({
      tick,
      observations: [freshObs('center', 48, 0.76, true)],
      ownForce: createBalancedOwnForce({ attritionRatio: 0.34, readiness: 0.65 }),
      memory: createInitialMemory(),
      seed: seed + 8,
    });
    // 10. Clean flank opportunity with habit memory
    situations.push({
      tick,
      observations: [freshObs('left', 22, 0.68, false)],
      ownForce: createBalancedOwnForce({ readiness: 0.88, attritionRatio: 0.08 }),
      memory: habitMem,
      seed: seed + 9,
    });
  }

  const rows: ProfileSummaryRow[] = [];

  for (const profileId of OPPONENT_PROFILE_IDS) {
    const profile = getOpponentProfile(profileId);
    const counts = Object.fromEntries(THINKING_ACTIONS.map((a) => [a, 0])) as Record<ThinkingAction, number>;

    for (const sit of situations) {
      const dec = decideThinkingAction({
        currentTick: sit.tick,
        observations: sit.observations,
        ownForce: sit.ownForce,
        memory: sit.memory,
        profile,
        seed: sit.seed,
      });
      counts[dec.chosenAction]++;
    }

    const total = situations.length;
    const shares = {} as Record<ThinkingAction, number>;
    let topAction: ThinkingAction = 'reserve';
    let topCount = -1;
    for (const a of THINKING_ACTIONS) {
      shares[a] = Number((counts[a] / Math.max(1, total)).toFixed(4));
      if (counts[a] > topCount) {
        topCount = counts[a];
        topAction = a;
      }
    }

    rows.push({
      profileId,
      label: profile.label,
      totalDecisions: total,
      topAction,
      actionCounts: counts,
      actionShares: shares,
    });
  }

  // Pairwise Total Variation distance: 0.5 * sum(|p_i - q_i|)
  const pairwise: Record<string, number> = {};
  let minTv = 1;
  let maxTv = 0;

  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      let l1 = 0;
      for (const a of THINKING_ACTIONS) {
        l1 += Math.abs(rows[i].actionShares[a] - rows[j].actionShares[a]);
      }
      const tv = Number((0.5 * l1).toFixed(4));
      pairwise[`${rows[i].profileId}__vs__${rows[j].profileId}`] = tv;
      if (tv < minTv) minTv = tv;
      if (tv > maxTv) maxTv = tv;
    }
  }

  return {
    seedsUsed: [...seeds],
    totalSituations: situations.length,
    rows,
    minPairwiseTotalVariation: minTv,
    maxPairwiseTotalVariation: maxTv,
    pairwiseTotalVariation: pairwise,
    allProfilesDistinct: minTv >= 0.15,
  };
}
