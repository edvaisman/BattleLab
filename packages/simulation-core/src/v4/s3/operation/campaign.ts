import { digestState } from '../../../digest.js';
import { executeOperationBattle, initNamedGroupsFromScenario } from './engine.js';
import { getOptionSpec, getStageSpec, OPERATION_STAGES } from './stages.js';
import {
  OPERATION_VERSION,
  type OperationCheckpoint,
  type OperationOptionId,
  type OperationOptionSpec,
  type OperationRunOptions,
  type OperationStageId,
  type OperationState,
  type OptionEligibility,
} from './types.js';

function computeOperationDigest(state: Omit<OperationState, 'stateDigest'>): string {
  return digestState(state);
}

function finalizeState(raw: Omit<OperationState, 'stateDigest'>): OperationState {
  return {
    ...raw,
    stateDigest: computeOperationDigest(raw),
  };
}

export function getArmyCarryoverSummary(state: OperationState) {
  const initialTotal = state.groups.reduce((s, g) => s + g.initialCount, 0);
  const aliveTotal = state.groups.reduce((s, g) => s + g.aliveCount, 0);
  const ammoInitialTotal = state.groups.reduce((s, g) => s + g.ammoInitial, 0);
  const ammoRemainingTotal = state.groups.reduce((s, g) => s + g.ammoRemaining, 0);
  const active = state.groups.filter((g) => !g.destroyed);
  const avgFatigue =
    active.length > 0
      ? active.reduce((s, g) => s + g.fatigue * Math.max(1, g.aliveCount), 0) /
        Math.max(1, active.reduce((s, g) => s + Math.max(1, g.aliveCount), 0))
      : 1;

  return {
    initialTotal,
    aliveTotal,
    aliveRatio: initialTotal > 0 ? aliveTotal / initialTotal : 0,
    ammoInitialTotal,
    ammoRemainingTotal,
    ammoRatio: ammoInitialTotal > 0 ? ammoRemainingTotal / ammoInitialTotal : 1,
    avgFatigue,
    destroyedGroupIds: state.groups.filter((g) => g.destroyed).map((g) => g.groupId),
  };
}

/**
 * Evaluate whether a between-battle option is viable given the real carryover state.
 */
export function evaluateOptionEligibility(
  state: OperationState,
  option: OperationOptionSpec,
): OptionEligibility {
  const summary = getArmyCarryoverSummary(state);
  const req = option.requirements;
  const blockedReasons: string[] = [];

  if (req.minAliveRatio !== undefined && summary.aliveRatio < req.minAliveRatio) {
    blockedReasons.push(
      `Insufficient strength: ${(summary.aliveRatio * 100).toFixed(1)}% alive < ${(req.minAliveRatio * 100).toFixed(0)}% required`,
    );
  }
  if (req.minTotalAlive !== undefined && summary.aliveTotal < req.minTotalAlive) {
    blockedReasons.push(
      `Insufficient headcount: ${summary.aliveTotal} alive < ${req.minTotalAlive} required`,
    );
  }
  if (req.minAmmoRatio !== undefined && summary.ammoRatio < req.minAmmoRatio) {
    blockedReasons.push(
      `Insufficient ammunition: ${(summary.ammoRatio * 100).toFixed(1)}% remaining < ${(req.minAmmoRatio * 100).toFixed(0)}% required`,
    );
  }
  if (req.maxFatigue !== undefined && summary.avgFatigue > req.maxFatigue) {
    blockedReasons.push(
      `Excessive fatigue: ${(summary.avgFatigue * 100).toFixed(1)}% > ${(req.maxFatigue * 100).toFixed(0)}% max`,
    );
  }
  if (req.requiresIntactBridge && state.bridgeState !== 'intact') {
    blockedReasons.push(
      `Bridge unavailable: current bridge state is '${state.bridgeState}' (intact span required)`,
    );
  }
  if (req.requiresScoutRoute && !state.discoveredRoutes.includes(req.requiresScoutRoute)) {
    blockedReasons.push(`Missing scout report: route '${req.requiresScoutRoute}' not reconnoitered`);
  }
  if (req.maxReliefEtaMinutes !== undefined && state.reliefEtaMinutes > req.maxReliefEtaMinutes) {
    blockedReasons.push(
      `Relief clock too tight: ETA ${state.reliefEtaMinutes}m > ${req.maxReliefEtaMinutes}m window`,
    );
  }

  return {
    optionId: option.id,
    label: option.label,
    viable: blockedReasons.length === 0,
    blockedReasons,
  };
}

export function listStageOptions(
  state: OperationState,
  stageId: OperationStageId | null = state.currentStageId,
): OptionEligibility[] {
  if (!stageId) return [];
  const stage = getStageSpec(stageId);
  return stage.options.map((opt) => evaluateOptionEligibility(state, opt));
}

export function createOperation(
  baseSeed: number,
  operationId = `op_living_${baseSeed}`,
): OperationState {
  if (!Number.isSafeInteger(baseSeed) || baseSeed < 0) {
    throw new Error(`Invalid operation seed: ${baseSeed}`);
  }
  const groups = initNamedGroupsFromScenario(baseSeed);
  return finalizeState({
    version: OPERATION_VERSION,
    operationId,
    baseSeed,
    currentStageId: OPERATION_STAGES[0].id,
    completed: false,
    outcome: 'in-progress',
    groups,
    totalFriendlyLosses: 0,
    totalEnemyLosses: 0,
    bridgeState: 'unknown',
    reliefEtaMinutes: 0,
    scoutsReports: [],
    discoveredRoutes: [],
    history: [],
  });
}

/**
 * Advance the Living Operation by one real BattleSimulation stage.
 * Enforces eligibility checks (costly wins lock out options that fail thresholds)
 * and never overrides the engine's winnerArmyId.
 */
export function runOperationStage(
  state: OperationState,
  optionId: OperationOptionId,
  runOpts?: OperationRunOptions,
): OperationState {
  if (state.completed || !state.currentStageId) {
    throw new Error('Operation is already completed.');
  }
  const option = getOptionSpec(optionId);
  if (option.stageId !== state.currentStageId) {
    throw new Error(
      `Option '${optionId}' belongs to stage '${option.stageId}', expected '${state.currentStageId}'.`,
    );
  }
  const eligibility = evaluateOptionEligibility(state, option);
  if (!eligibility.viable) {
    throw new Error(
      `Option '${optionId}' is not viable: ${eligibility.blockedReasons.join(' | ')}`,
    );
  }

  const stageIndex = OPERATION_STAGES.findIndex((s) => s.id === state.currentStageId);
  const stride = runOpts?.seedStride ?? 1;
  const stageSeed = state.baseSeed + stageIndex * stride;

  const { record, nextGroups, nextBridge, nextReliefEta, scoutReport } = executeOperationBattle(
    state,
    option,
    stageSeed,
    (nextState) => listStageOptions(nextState, nextState.currentStageId),
    runOpts,
  );

  const discoveredRoutes = scoutReport
    ? Array.from(new Set([...state.discoveredRoutes, scoutReport.routeId]))
    : state.discoveredRoutes;

  const nextStageId = option.nextStageId;
  const allFriendlyDestroyed = nextGroups.every((g) => g.destroyed);
  const completed = nextStageId === null || allFriendlyDestroyed;

  let outcome: OperationState['outcome'] = 'in-progress';
  if (allFriendlyDestroyed) {
    outcome = 'defeat';
  } else if (nextStageId === null) {
    // Ground final campaign outcome strictly in the engine's real finale winner.
    outcome =
      record.winnerArmyId === 0
        ? 'victory'
        : record.winnerArmyId === 1
          ? 'defeat'
          : 'draw';
  }

  return finalizeState({
    version: OPERATION_VERSION,
    operationId: state.operationId,
    baseSeed: state.baseSeed,
    currentStageId: completed ? null : nextStageId,
    completed,
    outcome,
    groups: nextGroups,
    totalFriendlyLosses: state.totalFriendlyLosses + record.friendlyLosses,
    totalEnemyLosses: state.totalEnemyLosses + record.enemyLosses,
    bridgeState: nextBridge,
    reliefEtaMinutes: nextReliefEta,
    scoutsReports: scoutReport ? [...state.scoutsReports, scoutReport] : state.scoutsReports,
    discoveredRoutes,
    history: [...state.history, record],
  });
}

export function saveOperationCheckpoint(state: OperationState): OperationCheckpoint {
  const payloadJson = JSON.stringify(state);
  return {
    version: OPERATION_VERSION,
    savedAtStageId: state.currentStageId,
    battlesCompleted: state.history.length,
    digest: state.stateDigest,
    payloadJson,
  };
}

export function loadOperationCheckpoint(checkpoint: OperationCheckpoint): OperationState {
  if (!checkpoint || checkpoint.version !== OPERATION_VERSION) {
    throw new Error(`Unsupported operation checkpoint version: ${checkpoint?.version}`);
  }
  const parsed = JSON.parse(checkpoint.payloadJson) as OperationState;
  const { stateDigest, ...rest } = parsed;
  const recomputed = computeOperationDigest(rest);
  if (recomputed !== stateDigest || recomputed !== checkpoint.digest) {
    throw new Error(
      `Operation checkpoint integrity mismatch (expected ${checkpoint.digest}, got ${recomputed}).`,
    );
  }
  return parsed;
}

/**
 * Fork a new deterministic branch from a saved between-battle checkpoint without
 * mutating the checkpoint or the original branch.
 */
export function forkOperationFromCheckpoint(
  checkpoint: OperationCheckpoint,
  optionId: OperationOptionId,
  runOpts?: OperationRunOptions,
): OperationState {
  const restored = loadOperationCheckpoint(checkpoint);
  return runOperationStage(restored, optionId, runOpts);
}

/**
 * Run a sequence of chosen options across the 4-battle operation.
 */
export function runFullOperation(
  baseSeed: number,
  choices: readonly OperationOptionId[],
  runOpts?: OperationRunOptions,
  operationId?: string,
): OperationState {
  let state = createOperation(baseSeed, operationId);
  for (const choice of choices) {
    if (state.completed) break;
    state = runOperationStage(state, choice, runOpts);
  }
  return state;
}
