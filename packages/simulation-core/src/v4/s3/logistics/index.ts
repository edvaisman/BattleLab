/**
 * V4 Build III · Team 5: One Logistics Economy & Distinct Troops
 * Public entry point and BattleSimulation opt-in wiring.
 *
 * CRITICAL V4 RULE: NO ambient process.env flags. Opt in explicitly via enableV4Logistics(sim, config).
 */

import type { BattleSimulation } from '../../../BattleSimulation.js';
import {
  abortResupplyTransfer,
  computeEconomyPhantomDelta,
  getCrossingOccupancy,
  nearestEnemyDistance,
  registerSupplyDepot,
  requestResupplyTransfer,
  stepResupplyEconomy,
  sumAllAgentAmmo,
  sumDepotAmmo,
  sumFormationCarriedAmmo,
  sumStagedAmmo,
  trackAmmoExpenditure,
} from './economy.js';
import {
  cancelReload,
  evaluateLineOfFire,
  evaluateModernAsymmetry,
  selectModernTarget,
  startReload,
  stepReloads,
  updateCasualtyEvacuation,
} from './modernAsymmetries.js';
import { captureBoundaryPreState, reconcileMissionBoundary } from './reconciliation.js';
import {
  assignSpearCoverForRelief,
  evaluateCavalryExitCheck,
  evaluateFootArcherRelief,
  evaluateMountedArcherDelay,
  isFootArcherFormation,
  isHeavyCavalryFormation,
  isMountedArcherFormation,
  isSpearFormation,
} from './troopBehaviors.js';
import {
  cloneV4LogisticsState,
  createV4LogisticsMetrics,
  createV4LogisticsState,
  DEFAULT_V4_LOGISTICS_CONFIG,
  type BlockedShotCode,
  type BlockedShotReport,
  type BoundaryPreState,
  type CavalryExitCheck,
  type EvacuationRecord,
  type FormationBoundaryEntry,
  type MissionBoundaryLedger,
  type ModernAsymmetrySnapshot,
  type ModernTargetScore,
  type MountedDelayDecision,
  type ReliefRequest,
  type ReloadState,
  type ResupplyTransfer,
  type SpearCoverAssignment,
  type SupplyDepot,
  type TransferStatus,
  type V4LogisticsConfig,
  type V4LogisticsEvent,
  type V4LogisticsEventKind,
  type V4LogisticsMetrics,
  type V4LogisticsSnapshot,
  type V4LogisticsState,
} from './types.js';

export {
  cloneV4LogisticsState,
  createV4LogisticsMetrics,
  createV4LogisticsState,
  DEFAULT_V4_LOGISTICS_CONFIG,
  type BlockedShotCode,
  type BlockedShotReport,
  type BoundaryPreState,
  type CavalryExitCheck,
  type EvacuationRecord,
  type FormationBoundaryEntry,
  type MissionBoundaryLedger,
  type ModernAsymmetrySnapshot,
  type ModernTargetScore,
  type MountedDelayDecision,
  type ReliefRequest,
  type ReloadState,
  type ResupplyTransfer,
  type SpearCoverAssignment,
  type SupplyDepot,
  type TransferStatus,
  type V4LogisticsConfig,
  type V4LogisticsEvent,
  type V4LogisticsEventKind,
  type V4LogisticsMetrics,
  type V4LogisticsSnapshot,
  type V4LogisticsState,
};

export {
  abortResupplyTransfer,
  computeEconomyPhantomDelta,
  getCrossingOccupancy,
  nearestEnemyDistance,
  registerSupplyDepot,
  requestResupplyTransfer,
  stepResupplyEconomy,
  sumAllAgentAmmo,
  sumDepotAmmo,
  sumFormationCarriedAmmo,
  sumStagedAmmo,
  trackAmmoExpenditure,
};

export {
  assignSpearCoverForRelief,
  evaluateCavalryExitCheck,
  evaluateFootArcherRelief,
  evaluateMountedArcherDelay,
  isFootArcherFormation,
  isHeavyCavalryFormation,
  isMountedArcherFormation,
  isSpearFormation,
};

export {
  cancelReload,
  evaluateLineOfFire,
  evaluateModernAsymmetry,
  selectModernTarget,
  startReload,
  stepReloads,
  updateCasualtyEvacuation,
};

export { captureBoundaryPreState, reconcileMissionBoundary };

/** Explicitly opt a BattleSimulation instance into V4 S3 Team 5 Logistics & Distinct Troops. */
export function enableV4Logistics(
  sim: BattleSimulation,
  partial?: Partial<V4LogisticsConfig>,
): V4LogisticsState {
  const state = createV4LogisticsState({ ...partial, enabled: true });
  state.tick = sim.tick;
  state.initialFormationAmmo = sim.formations.map((_f, i) => sumFormationCarriedAmmo(sim, i, true).total);
  state.initialFormationCount = sim.formations.map((f) => f.initialCount);
  state.lastObservedAgentAmmo = sumAllAgentAmmo(sim);
  sim.v4Logistics = state;
  return state;
}

export function isV4LogisticsEnabled(sim: BattleSimulation): boolean {
  return sim.v4Logistics?.config.enabled === true;
}

export function getV4LogisticsState(sim: BattleSimulation): V4LogisticsState | undefined {
  return sim.v4Logistics;
}

/** Deterministic per-tick step invoked from BattleSimulation.step() ONLY when enabled. */
export function stepV4Logistics(sim: BattleSimulation, state: V4LogisticsState): void {
  state.tick = sim.tick;
  stepResupplyEconomy(sim, state);
  stepReloads(sim, state);

  const interval = Math.max(1, state.config.evalIntervalTicks);
  if (sim.tick % interval !== 0) return;

  evaluateFootArcherRelief(sim, state);
  assignSpearCoverForRelief(sim, state);
  evaluateMountedArcherDelay(sim, state);
  updateCasualtyEvacuation(sim, state);
}
