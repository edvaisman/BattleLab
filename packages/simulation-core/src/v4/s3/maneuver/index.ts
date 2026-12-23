import type { BattleSimulation } from '../../../BattleSimulation.js';
import {
  closeCrossing,
  getCrossingCapacity,
  grantCrossingPermit,
  guardAgentCrossingStep,
  hasActivePermit,
  isInsideCrossingMouth,
  openCrossing,
  permitKey,
  refreshCrossingGuardState,
  revokeCrossingPermit,
  setCrossingCapacity,
} from './crossingGuard.js';
import {
  applyPermanentClearedRoutes,
  assignEngineerGroup,
  registerBlockedRoute,
  stepEngineers,
} from './engineers.js';
import {
  assessMountedDisengagementRoom,
  buildCrossingGeometry,
  checkTrafficClearance,
  computeColumnToLineOffsets,
  planAlternatingBounds,
  planCountermarch,
  planSafeRelief,
  type AlternatingBoundStep,
  type CountermarchStep,
  type CrossingGeometryPlan,
  type MountedDisengagementAssessment,
  type Point2D,
  type SafeReliefPlan,
} from './geometry.js';
import { updatePersonLevelMetrics } from './metrics.js';
import {
  cloneV4ManeuverState,
  createPersonLevelMetrics,
  createV4ManeuverState,
  DEFAULT_V4_MANEUVER_CONFIG,
  type CrossingPermit,
  type EngineerEvent,
  type GuardEvent,
  type ObstacleWorkState,
  type ObstacleWorkStatus,
  type PersonLevelMetrics,
  type V4ManeuverConfig,
  type V4ManeuverSnapshot,
  type V4ManeuverState,
} from './types.js';

export {
  cloneV4ManeuverState,
  createPersonLevelMetrics,
  createV4ManeuverState,
  DEFAULT_V4_MANEUVER_CONFIG,
  type CrossingPermit,
  type EngineerEvent,
  type GuardEvent,
  type ObstacleWorkState,
  type ObstacleWorkStatus,
  type PersonLevelMetrics,
  type V4ManeuverConfig,
  type V4ManeuverSnapshot,
  type V4ManeuverState,
};

export {
  closeCrossing,
  getCrossingCapacity,
  grantCrossingPermit,
  guardAgentCrossingStep,
  hasActivePermit,
  isInsideCrossingMouth,
  openCrossing,
  permitKey,
  refreshCrossingGuardState,
  revokeCrossingPermit,
  setCrossingCapacity,
};

export {
  applyPermanentClearedRoutes,
  assignEngineerGroup,
  registerBlockedRoute,
  stepEngineers,
};

export {
  assessMountedDisengagementRoom,
  buildCrossingGeometry,
  checkTrafficClearance,
  computeColumnToLineOffsets,
  planAlternatingBounds,
  planCountermarch,
  planSafeRelief,
  type AlternatingBoundStep,
  type CountermarchStep,
  type CrossingGeometryPlan,
  type MountedDisengagementAssessment,
  type Point2D,
  type SafeReliefPlan,
};

export { updatePersonLevelMetrics };

/** Explicitly opt a BattleSimulation instance into V4 S3 Team 2 Maneuver Control. */
export function enableV4Maneuver(
  sim: BattleSimulation,
  partial?: Partial<V4ManeuverConfig>,
): V4ManeuverState {
  const state = createV4ManeuverState({ ...partial, enabled: true });
  sim.v4Maneuver = state;
  return state;
}

export function disableV4Maneuver(sim: BattleSimulation): void {
  sim.v4Maneuver = undefined;
}

export function isV4ManeuverEnabled(sim: BattleSimulation): boolean {
  return sim.v4Maneuver?.config.enabled === true;
}

export function getV4ManeuverState(sim: BattleSimulation): V4ManeuverState | undefined {
  return sim.v4Maneuver;
}

/**
 * Per-tick maneuver & physical control step called inside BattleSimulation.step()
 * ONLY when sim.v4Maneuver?.config.enabled is true.
 */
export function stepV4Maneuver(sim: BattleSimulation, state: V4ManeuverState): void {
  if (!state.config.enabled) return;
  if (state.lastStepTick === sim.tick) return;
  state.lastStepTick = sim.tick;

  applyPermanentClearedRoutes(sim, state);
  stepEngineers(sim, state);
  refreshCrossingGuardState(sim, state);
  updatePersonLevelMetrics(sim, state);
}
