import type { BattleSimulation } from '../../BattleSimulation.js';
import {
  cloneV4MovementState,
  createV4MovementMetrics,
  createV4MovementState,
  DEFAULT_V4_MOVEMENT_CONFIG,
  type BridgeYieldLease,
  type CrossingChoice,
  type CrossingDecision,
  type FormationCrossingState,
  type FormationStallState,
  type V4MovementConfig,
  type V4MovementMetrics,
  type V4MovementSnapshot,
  type V4MovementState,
} from './types.js';

export {
  cloneV4MovementState,
  createV4MovementMetrics,
  createV4MovementState,
  DEFAULT_V4_MOVEMENT_CONFIG,
  type BridgeYieldLease,
  type CrossingChoice,
  type CrossingDecision,
  type FormationCrossingState,
  type FormationStallState,
  type V4MovementConfig,
  type V4MovementMetrics,
  type V4MovementSnapshot,
  type V4MovementState,
};

export { evaluateCrossingOptions, selectV4Crossing, setCrossingDamaged } from './routePlanner.js';

export { getActiveYield, stepBridgeTraffic } from './bridgeTraffic.js';

export {
  detectSilentStall,
  evaluate18ArcRetreat,
  type SafeRetreatPick,
  type SilentStallResult,
} from './safeRetreat.js';

/** Explicitly opt a BattleSimulation instance into V4 Movement Physics. */
export function enableV4Movement(
  sim: BattleSimulation,
  partial?: Partial<V4MovementConfig>,
): V4MovementState {
  const state = createV4MovementState({ ...partial, enabled: true });
  sim.v4Movement = state;
  return state;
}

export function isV4MovementEnabled(sim: BattleSimulation): boolean {
  return sim.v4Movement?.config.enabled === true;
}

export function getV4MovementState(sim: BattleSimulation): V4MovementState | undefined {
  return sim.v4Movement;
}
