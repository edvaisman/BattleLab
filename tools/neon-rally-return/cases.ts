import { validateScenario, type ScenarioV1 } from '@battlelab/scenario-schema';
import { boards, newGame, type GameMode } from '../../apps/web/src/battleSetup.js';
import { runCheckpointControl, runRallyAudit } from './audit.js';
import type { CounterexampleRecord, RallyAuditReport, RoutineSuiteReport } from './types.js';

export const ROUTINE_SEED_BASE = 76_000_000;

export function buildBoardSetup(boardId: string, mode: GameMode, seed?: number): ScenarioV1 {
  const board = boards.find((b) => b.id === boardId);
  if (!board) throw new Error(`Unknown board id: ${boardId}`);
  const draft = newGame(board, ['default', 'default'], mode);
  if (seed !== undefined) draft.seed = seed;
  const checked = validateScenario(draft);
  if (!checked.value) {
    throw new Error(`Invalid setup for ${boardId}/${mode}: ${checked.errors.join('; ')}`);
  }
  return checked.value;
}

export function runRoutineSuite(): RoutineSuiteReport {
  const t0 = performance.now();

  const bellstoneSetup = buildBoardSetup('v3_bellstone', 'authored');
  const handsOffBellstone = runRallyAudit(bellstoneSetup, {
    label: 'hands_off_bellstone',
    boardId: 'v3_bellstone',
    mode: 'authored',
  });

  const playerInterventionBellstone = runRallyAudit(bellstoneSetup, {
    label: 'player_intervention_bellstone',
    boardId: 'v3_bellstone',
    mode: 'authored',
    playerIntervention: {
      mode: 'first-rejoin',
      verifyRecoveryRejection: true,
    },
  });

  const saltSetup = buildBoardSetup('neon_salt_plain_standard', 'authored');
  const checkpointControlSaltPlain = runCheckpointControl(saltSetup, {
    label: 'checkpoint_control_salt_plain',
    boardId: 'neon_salt_plain_standard',
    mode: 'authored',
    captureCheckpointAt: 'first-active-recovery',
  });

  const stonebridgeSetup = buildBoardSetup('neon_stonebridge_fair_bridge', 'deathmatch');
  const secondMapStonebridge = runRallyAudit(stonebridgeSetup, {
    label: 'second_map_stonebridge',
    boardId: 'neon_stonebridge_fair_bridge',
    mode: 'deathmatch',
  });

  const seen = new Set<string>();
  const allCounterexamples: CounterexampleRecord[] = [];
  for (const r of [
    handsOffBellstone,
    playerInterventionBellstone,
    checkpointControlSaltPlain.control,
    secondMapStonebridge,
  ]) {
    for (const c of r.counterexamples) {
      if (!seen.has(c.category)) {
        seen.add(c.category);
        allCounterexamples.push(c);
      }
    }
  }
  for (const a of checkpointControlSaltPlain.anomalies) {
    if (!seen.has(a.kind)) {
      seen.add(a.kind);
      allCounterexamples.push({
        category: a.kind,
        rosterId: a.rosterId,
        firstFailedTick: a.tick,
        cycleId: a.cycleId,
        missionRule: checkpointControlSaltPlain.control.missionRule.summary,
        summary: a.detail,
        signals: a.signals,
        smallestRerun: a.smallestRerun,
        trace: [],
      });
    }
  }

  return {
    handsOffBellstone,
    playerInterventionBellstone,
    checkpointControlSaltPlain,
    secondMapStonebridge,
    allCounterexamples,
    totalElapsedMs: Math.round(performance.now() - t0),
  };
}

export interface SweepOptions {
  seedsPerBoard?: number;
  includeLarge?: boolean;
  maxTicks?: number;
}

export interface SweepReport {
  runs: Array<{
    boardId: string;
    mode: GameMode;
    seed: number;
    agents: number;
    tick: number;
    winner: number;
    missionKind: string;
    denominators: RallyAuditReport['denominators'];
    rallyCountsMatchObserved: boolean;
    totalResurrectedIds: number;
    anomaliesCount: number;
    elapsedMs: number;
    smallestRerun: string;
  }>;
  totals: {
    runs: number;
    breakCycles: number;
    returnedCycles: number;
    sustainedContributionCycles: number;
    permanentExitCycles: number;
    secondBreakCycles: number;
    supersededCycles: number;
    noValidDestinationCycles: number;
    deadlineCycles: number;
    returnedWithoutContributionCycles: number;
    anomaliesCount: number;
    resurrectedIds: number;
    rallyCountMismatches: number;
    elapsedMs: number;
  };
  counterexamples: CounterexampleRecord[];
}

export function runLongSweep(opts: SweepOptions = {}): SweepReport {
  const t0 = performance.now();
  const seedsPerBoard = Math.max(1, opts.seedsPerBoard ?? 3);
  const targets: ReadonlyArray<{ boardId: string; mode: GameMode }> = [
    { boardId: 'v3_bellstone', mode: 'authored' },
    { boardId: 'v3_bellstone', mode: 'deathmatch' },
    { boardId: 'neon_salt_plain_standard', mode: 'authored' },
    { boardId: 'neon_long_orchard_wooded', mode: 'authored' },
    { boardId: 'neon_old_courthouse_open', mode: 'authored' },
    { boardId: 'neon_stonebridge_fair_bridge', mode: 'deathmatch' },
    ...(opts.includeLarge
      ? ([
          { boardId: 'v3_contested_ridge', mode: 'authored' },
          { boardId: 'v3_mixed_crossing', mode: 'authored' },
        ] as const)
      : []),
  ];

  const runs: SweepReport['runs'] = [];
  const counterexamples: CounterexampleRecord[] = [];
  const seenCategories = new Set<string>();
  const totals: SweepReport['totals'] = {
    runs: 0,
    breakCycles: 0,
    returnedCycles: 0,
    sustainedContributionCycles: 0,
    permanentExitCycles: 0,
    secondBreakCycles: 0,
    supersededCycles: 0,
    noValidDestinationCycles: 0,
    deadlineCycles: 0,
    returnedWithoutContributionCycles: 0,
    anomaliesCount: 0,
    resurrectedIds: 0,
    rallyCountMismatches: 0,
    elapsedMs: 0,
  };

  for (let ti = 0; ti < targets.length; ti++) {
    const { boardId, mode } = targets[ti];
    for (let si = 0; si < seedsPerBoard; si++) {
      const seed = ROUTINE_SEED_BASE + ti * 1000 + si;
      const setup = buildBoardSetup(boardId, mode, seed);
      const report = runRallyAudit(setup, {
        label: `sweep_${boardId}_${mode}_${seed}`,
        boardId,
        mode,
        maxTicks: opts.maxTicks,
      });
      runs.push({
        boardId,
        mode,
        seed,
        agents: report.agents,
        tick: report.tick,
        winner: report.winner,
        missionKind: report.missionRule.kind,
        denominators: report.denominators,
        rallyCountsMatchObserved: report.rallyCountsMatchObserved,
        totalResurrectedIds: report.totalResurrectedIds,
        anomaliesCount: report.anomalies.length,
        elapsedMs: report.elapsedMs,
        smallestRerun: report.smallestRerun,
      });
      totals.runs++;
      totals.breakCycles += report.denominators.totalBreakCycles;
      totals.returnedCycles += report.denominators.commandEligibleCycles;
      totals.sustainedContributionCycles += report.denominators.sustainedContributionCycles;
      totals.permanentExitCycles += report.denominators.permanentExitCycles;
      totals.secondBreakCycles += report.denominators.secondBreakCycles;
      totals.supersededCycles += report.denominators.supersededCycles;
      totals.noValidDestinationCycles += report.denominators.noValidDestinationCycles;
      totals.deadlineCycles += report.denominators.deadlineCycles;
      totals.returnedWithoutContributionCycles += report.denominators.returnedWithoutContributionCycles;
      totals.anomaliesCount += report.anomalies.length;
      totals.resurrectedIds += report.totalResurrectedIds;
      if (!report.rallyCountsMatchObserved) totals.rallyCountMismatches++;
      for (const c of report.counterexamples) {
        if (!seenCategories.has(c.category)) {
          seenCategories.add(c.category);
          counterexamples.push(c);
        }
      }
    }
  }
  totals.elapsedMs = Math.round(performance.now() - t0);
  return { runs, totals, counterexamples };
}
