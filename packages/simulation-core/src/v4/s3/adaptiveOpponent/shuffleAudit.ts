import type { ArmyId } from '@battlelab/scenario-schema';
import { digestState } from '../../../digest.js';
import { SeededRng } from '../../../rng.js';
import {
  chooseAdaptiveAction,
  createInitialBeliefState,
  finalizeMatchIntoRematchMemory,
  updateBeliefFromReport,
} from './beliefEngine.js';
import { sanitizeDeliveredReports } from './reportExtractor.js';
import {
  DEFAULT_ADAPTIVE_OPPONENT_CONFIG,
  type AdaptiveOpponentConfig,
  type DecisionRecord,
  type DeliveredReport,
  type PrivateContaminationPayload,
  type RematchBeliefState,
} from './types.js';

function shuffleCopy<T>(items: ReadonlyArray<T>, rng: SeededRng): T[] {
  const copy = items.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = rng.int(0, i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

export interface ShuffleAuditResult {
  readonly passed: boolean;
  readonly permutations: number;
  readonly baseDigest: string;
  readonly diffsFound: number;
  readonly shuffledDimensions: readonly string[];
  readonly seedStart: number;
}

export function buildCanonicalDecisionPayload(decision: DecisionRecord, belief: RematchBeliefState) {
  return {
    side: belief.side,
    matchIndex: belief.matchIndex,
    matchesCompleted: belief.matchesCompleted,
    sectorPriors: belief.sectorPriors,
    diversionSuspicion: belief.diversionSuspicion,
    falseAlarmRate: belief.falseAlarmRate,
    action: decision.action,
    targetSector: decision.targetSector,
    explanation: decision.explanation,
    cheapRuleAction: decision.cheapRuleAction,
  };
}

/**
 * Mandatory #162 Shuffle-Invariance Audit across all 5 forbidden dimensions:
 *   1. hiddenEnemies
 *   2. privatePlans
 *   3. unseenRoutes
 *   4. unusedAlternativeScores
 *   5. futureInstructions
 * Plus legacy #161 5b leak fields (labelledPlayName, privateGame1Logs, unplayedOutcomeScores).
 *
 * Proves beliefs, choices, and visible explanations are 100% bit-exact identical
 * (0 diff) across every permutation until a new legal delivered report arrives.
 */
export function runShuffleInvarianceAudit(params: {
  side: ArmyId;
  game1Reports: ReadonlyArray<DeliveredReport>;
  game2Reports: ReadonlyArray<DeliveredReport>;
  decisionTick: number;
  contamination: PrivateContaminationPayload;
  seedStart: number;
  permutations?: number;
  config?: AdaptiveOpponentConfig;
}): ShuffleAuditResult {
  const {
    side,
    game1Reports,
    game2Reports,
    decisionTick,
    contamination,
    seedStart,
    permutations = 20,
    config = DEFAULT_ADAPTIVE_OPPONENT_CONFIG,
  } = params;

  const evaluateWithContaminatedInput = (
    rawGame1: ReadonlyArray<unknown>,
    rawGame2: ReadonlyArray<unknown>,
  ): string => {
    let belief = createInitialBeliefState(side);
    for (const r of sanitizeDeliveredReports(rawGame1)) {
      belief = updateBeliefFromReport(belief, r, Math.max(r.receivedTick, decisionTick - 1), config);
    }
    belief = finalizeMatchIntoRematchMemory(belief, config);
    for (const r of sanitizeDeliveredReports(rawGame2)) {
      belief = updateBeliefFromReport(belief, r, Math.max(r.receivedTick, decisionTick), config);
    }
    const decision = chooseAdaptiveAction(belief, decisionTick, config);
    return digestState(buildCanonicalDecisionPayload(decision, belief));
  };

  const baseDigest = evaluateWithContaminatedInput(game1Reports, game2Reports);
  let diffsFound = 0;

  for (let p = 0; p < permutations; p++) {
    const rng = new SeededRng(seedStart + p);
    const shuffledContamination: PrivateContaminationPayload = {
      hiddenEnemies: shuffleCopy(contamination.hiddenEnemies, rng),
      privatePlans: shuffleCopy(contamination.privatePlans, rng),
      unseenRoutes: shuffleCopy(contamination.unseenRoutes, rng),
      unusedAlternativeScores: shuffleCopy(contamination.unusedAlternativeScores, rng),
      futureInstructions: shuffleCopy(contamination.futureInstructions, rng),
      labelledPlayName: `play_${rng.int(1000, 9999)}`,
      privateGame1Logs: shuffleCopy(contamination.privateGame1Logs ?? ['log-a', 'log-b'], rng),
      unplayedOutcomeScores: Object.fromEntries(
        shuffleCopy(Object.entries(contamination.unplayedOutcomeScores ?? { alt_a: 0.1, alt_b: 0.9 }), rng),
      ),
    };

    // Inject every forbidden private field directly onto copies of the report objects
    // to prove the sanitizer + belief engine strictly drop/ignore them.
    const poisonedG1 = game1Reports.map((r) => ({ ...r, ...shuffledContamination }));
    const poisonedG2 = game2Reports.map((r) => ({ ...r, ...shuffledContamination }));
    const digest = evaluateWithContaminatedInput(poisonedG1, poisonedG2);
    if (digest !== baseDigest) diffsFound++;
  }

  return {
    passed: diffsFound === 0,
    permutations,
    baseDigest,
    diffsFound,
    shuffledDimensions: [
      'hiddenEnemies',
      'privatePlans',
      'unseenRoutes',
      'unusedAlternativeScores',
      'futureInstructions',
    ],
    seedStart,
  };
}
