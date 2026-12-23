import type { BattleSimulation } from '../../../BattleSimulation.js';
import { LifecycleState, unpackFormationIdx, unpackLifecycle } from '../../../types.js';
import { assessMountedDisengagementRoom } from './geometry.js';
import type { V4ManeuverState } from './types.js';

/**
 * Compute O(N) individual person-level metrics directly from live agent buffers:
 *  - stragglers (living non-routing agents > stragglerDistance from centroid)
 *  - crushOverlaps (unique pairs closer than crushDistanceThreshold)
 *  - abandonments (living agents isolated beyond abandonmentDistance from centroid & nearest ally)
 *  - cohesionMeanSlotErr (mean formation slot error)
 *  - mountedClearanceViolations (mounted formations lacking rear disengagement room)
 */
export function updatePersonLevelMetrics(sim: BattleSimulation, state: V4ManeuverState): void {
  const { stragglerDistance, crushDistanceThreshold, abandonmentDistance } = state.config;
  const stragglerD2 = stragglerDistance * stragglerDistance;
  const crushD2 = crushDistanceThreshold * crushDistanceThreshold;
  const abandonD2 = abandonmentDistance * abandonmentDistance;

  const kinA = sim.kinematicsA;
  const idPack = sim.identityPacked;

  let stragglers = 0;
  let crushPairs = 0;
  let abandonments = 0;

  for (let i = 0; i < sim.agentCount; i++) {
    const packed = idPack[i];
    const life = unpackLifecycle(packed);
    if (life > LifecycleState.ROUTING) continue;
    const fIdx = unpackFormationIdx(packed);
    const f = sim.formations[fIdx];
    if (!f || !f.aliveCount) continue;

    const x = kinA[i * 4];
    const z = kinA[i * 4 + 1];

    // 1. Straggler check (non-routing alive agents far from formation centroid).
    const dx = x - f.centroidX;
    const dz = z - f.centroidZ;
    const dCentroid2 = dx * dx + dz * dz;
    if (life === LifecycleState.ALIVE && dCentroid2 > stragglerD2) {
      stragglers++;
    }

    // 2. Crush / overlap check using the spatial grid (unique pairs j > i).
    sim.grid.forEachInRadius(x, z, crushDistanceThreshold, 0x3, 16, (j) => {
      if (j <= i) return;
      const jl = unpackLifecycle(idPack[j]);
      if (jl > LifecycleState.ROUTING) return;
      const jx = kinA[j * 4];
      const jz = kinA[j * 4 + 1];
      const pdx = jx - x;
      const pdz = jz - z;
      if (pdx * pdx + pdz * pdz < crushD2) {
        crushPairs++;
      }
    });

    // 3. Abandonment check: far from centroid AND no same-formation ally within abandonmentDistance.
    if (dCentroid2 > abandonD2) {
      let hasNearAlly = false;
      sim.grid.forEachInRadius(x, z, abandonmentDistance, 1 << f.armyId, 24, (j) => {
        if (hasNearAlly || j === i) return;
        const jPacked = idPack[j];
        if (unpackLifecycle(jPacked) > LifecycleState.ROUTING) return;
        if (unpackFormationIdx(jPacked) !== fIdx) return;
        const jx = kinA[j * 4];
        const jz = kinA[j * 4 + 1];
        const adx = jx - x;
        const adz = jz - z;
        if (adx * adx + adz * adz <= abandonD2) {
          hasNearAlly = true;
        }
      });
      if (!hasNearAlly) abandonments++;
    }
  }

  // 4. Cohesion mean slot error across active formations.
  let slotErrSum = 0;
  let activeForms = 0;
  let mountedViolations = 0;
  for (const f of sim.formations) {
    if (!f.aliveCount) continue;
    activeForms++;
    slotErrSum += 1 - f.cohesion;
    if (f.unitType === 'cavalry') {
      const assess = assessMountedDisengagementRoom(sim.terrain, f, sim.formations, state.config);
      if (!assess.hasClearance) mountedViolations++;
    }
  }

  const m = state.metrics;
  m.stragglers = stragglers;
  if (stragglers > m.peakStragglers) m.peakStragglers = stragglers;
  m.crushOverlaps = crushPairs;
  if (crushPairs > m.peakCrushOverlaps) m.peakCrushOverlaps = crushPairs;
  m.abandonments = abandonments;
  if (abandonments > m.peakAbandonments) m.peakAbandonments = abandonments;
  m.cohesionMeanSlotErr = activeForms > 0 ? slotErrSum / activeForms : 0;
  m.mountedClearanceViolations = mountedViolations;
  if (mountedViolations > m.peakMountedClearanceViolations) {
    m.peakMountedClearanceViolations = mountedViolations;
  }
}
