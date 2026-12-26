import { profileGame } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../../BattleSimulation.js';
import type {
  PlayablePuzzle,
  RevealedPuzzleContinuation,
  SurpriseCandidate,
  SurpriseEvaluation,
} from './types.js';

/**
 * Builds a playable puzzle that strictly PAUSES at `candidate.decisionTick`
 * BEFORE revealing the continuation, outcome delta, or robustness verdict.
 */
export function buildPausedPuzzle(
  candidate: SurpriseCandidate,
  puzzleId: string,
  difficulty: PlayablePuzzle['difficulty'],
  surpriseOnSlotA: boolean,
): PlayablePuzzle {
  const setup = profileGame(candidate.scenarioId, candidate.seed);
  if (!setup || !setup.mission) {
    throw new Error(`Unable to build puzzle scenario '${candidate.scenarioId}' for seed ${candidate.seed}`);
  }
  setup.mission.generals = [candidate.generals[0], candidate.generals[1]];

  const sim = BattleSimulation.forV4(setup, false);
  while (sim.winnerArmyId < 0 && sim.tick < candidate.decisionTick) {
    sim.step();
  }

  const ownAlive = sim.formations.reduce(
    (s, f) => s + (f.armyId === candidate.side ? f.aliveCount : 0),
    0,
  );
  const ownFormations = sim.formations.filter(
    (f) => f.armyId === candidate.side && f.aliveCount > 0,
  ).length;
  const controlTicks = sim.mission?.current.score?.controlTicks
    ? ([sim.mission.current.score.controlTicks[0], sim.mission.current.score.controlTicks[1]] as const)
    : ([0, 0] as const);

  const report = sim.mission?.current.reports?.[candidate.side] ?? null;
  const hasDeliveredReport = report !== null;
  const reportSummary = report
    ? `Delivered report from group ${report.source} at tick ${report.tick} (received ${report.received}), approx front span ${Math.round(report.front?.span ?? 0)}.`
    : 'No delivered enemy contact report at this pause tick.';

  const optA = surpriseOnSlotA
    ? {
        optionId: 'A' as const,
        label: candidate.label,
        orders: candidate.candidateOrders,
      }
    : {
        optionId: 'A' as const,
        label: candidate.obviousAlternative.label,
        orders: candidate.obviousAlternative.orders,
      };
  const optB = surpriseOnSlotA
    ? {
        optionId: 'B' as const,
        label: candidate.obviousAlternative.label,
        orders: candidate.obviousAlternative.orders,
      }
    : {
        optionId: 'B' as const,
        label: candidate.label,
        orders: candidate.candidateOrders,
      };

  return {
    id: puzzleId,
    title: `Puzzle: ${candidate.label}`,
    difficulty,
    category: candidate.category,
    scenarioId: candidate.scenarioId,
    seed: candidate.seed,
    split: candidate.seed <= 126_849_999 ? 'dev' : 'sealed',
    side: candidate.side,
    generals: candidate.generals,
    pauseTick: sim.tick,
    pausedStateDigest: sim.getStateDigest(),
    playerBriefing:
      `Simulation paused at tick ${sim.tick} in ${candidate.scenarioId} (side ${candidate.side}, ` +
      `opponent ${candidate.generals[1 - candidate.side]}). Choose option A or B before advancing. ` +
      `Continuation is intentionally withheld until you reveal it.`,
    fogSummary: {
      ownAlive,
      ownFormations,
      hasDeliveredReport,
      reportSummary,
      controlTicksAtPause: controlTicks,
    },
    legalOptions: [optA, optB],
    continuationRevealed: false,
    surpriseVerdictPreview: 'pending_reveal',
  };
}

/**
 * Reveals the actual continuation, short-term vs terminal payoff deltas,
 * and full 5-check robustness verdict for a paused puzzle.
 */
export function revealPuzzleContinuation(
  puzzle: PlayablePuzzle,
  evaluation: SurpriseEvaluation,
  surpriseOnSlotA: boolean,
): RevealedPuzzleContinuation {
  return {
    puzzleId: puzzle.id,
    continuationRevealed: true,
    surpriseOptionId: surpriseOnSlotA ? 'A' : 'B',
    obviousOptionId: surpriseOnSlotA ? 'B' : 'A',
    shortTermDelta: evaluation.shortTermDelta,
    terminalDelta: evaluation.terminalDelta,
    verdict: evaluation.verdict,
    checksPassed: evaluation.checksPassed,
    checksTotal: evaluation.checksTotal,
    checks: evaluation.checks,
    honestAssessment: evaluation.honestAssessment,
  };
}
