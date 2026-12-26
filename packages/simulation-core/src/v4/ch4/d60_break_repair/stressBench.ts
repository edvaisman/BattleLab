/**
 * Neon #164 Delivery 60 — Honest stress benchmark runner measuring:
 * - launch time (ms)
 * - per-tick/frame times (avg, p50, p95, max)
 * - slowest decision/tick (ms + tick index)
 * - memory (heapBeforeMB, heapAfterMB, heapDeltaMB, rssMB)
 * - conservation, finite bounds, out-of-bounds count, max displacement, digest
 */
import type { ScenarioV1 } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../../BattleSimulation.js';
import { FIXED_DT, LifecycleState } from '../../../types.js';
import { auditConservation } from '../../s3/reliability/redTeam.js';
import type { StressRunMetrics } from './types.js';

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * p)));
  return sorted[idx];
}

function getMemMB(): { heapUsedMB: number; rssMB: number } {
  if (typeof process !== 'undefined' && typeof process.memoryUsage === 'function') {
    const m = process.memoryUsage();
    return {
      heapUsedMB: Number((m.heapUsed / (1024 * 1024)).toFixed(2)),
      rssMB: Number((m.rss / (1024 * 1024)).toFixed(2)),
    };
  }
  return { heapUsedMB: 0, rssMB: 0 };
}

export function runStressScenario(
  label: string,
  scenario: ScenarioV1,
  ticks: number,
): StressRunMetrics {
  const memBefore = getMemMB();
  const tLaunchStart = performance.now();
  const sim = BattleSimulation.forV4(scenario);
  const launchMs = Number((performance.now() - tLaunchStart).toFixed(3));

  const prevX = new Float32Array(sim.agentCount);
  const prevZ = new Float32Array(sim.agentCount);
  for (let i = 0; i < sim.agentCount; i++) {
    prevX[i] = sim.kinematicsA[i * 4];
    prevZ[i] = sim.kinematicsA[i * 4 + 1];
  }

  const frameTimes: number[] = [];
  let slowestTick = 0;
  let slowestDecisionMs = 0;
  let maxStepDisplacement = 0;

  const tSimStart = performance.now();
  for (let t = 0; t < ticks; t++) {
    const tf0 = performance.now();
    sim.step(FIXED_DT, false);
    const dtMs = performance.now() - tf0;
    frameTimes.push(dtMs);
    if (dtMs > slowestDecisionMs) {
      slowestDecisionMs = dtMs;
      slowestTick = t + 1;
    }

    for (let i = 0; i < sim.agentCount; i++) {
      const x = sim.kinematicsA[i * 4];
      const z = sim.kinematicsA[i * 4 + 1];
      if (Number.isFinite(x) && Number.isFinite(z)) {
        const d = Math.hypot(x - prevX[i], z - prevZ[i]);
        if (d > maxStepDisplacement) maxStepDisplacement = d;
        prevX[i] = x;
        prevZ[i] = z;
      }
    }
  }
  const totalSimMs = Number((performance.now() - tSimStart).toFixed(3));
  const memAfter = getMemMB();

  const sorted = [...frameTimes].sort((a, b) => a - b);
  const avgFrameMs =
    frameTimes.length > 0
      ? Number((frameTimes.reduce((s, v) => s + v, 0) / frameTimes.length).toFixed(3))
      : 0;

  const cons = auditConservation(sim);
  let outOfBoundsAgents = 0;
  let allFinite = cons.nonFiniteHpCount === 0;
  const boundX = sim.terrain.halfW + 20;
  const boundZ = sim.terrain.halfD + 20;

  for (let i = 0; i < sim.agentCount; i++) {
    const x = sim.kinematicsA[i * 4];
    const z = sim.kinematicsA[i * 4 + 1];
    if (!Number.isFinite(x) || !Number.isFinite(z)) {
      allFinite = false;
      continue;
    }
    const lc = sim.identityPacked[i] & 0xff;
    if (lc === LifecycleState.ALIVE && (Math.abs(x) > boundX || Math.abs(z) > boundZ)) {
      outOfBoundsAgents++;
    }
  }

  const failures: string[] = [];
  if (!allFinite) failures.push('non_finite_state_detected');
  if (!cons.ok) failures.push(...cons.violations);
  if (outOfBoundsAgents > 0) failures.push(`out_of_bounds_agents=${outOfBoundsAgents}`);

  return {
    label,
    seed: scenario.seed,
    agentCount: sim.agentCount,
    ticks,
    launchMs,
    totalSimMs,
    avgFrameMs,
    p50FrameMs: Number(percentile(sorted, 0.5).toFixed(3)),
    p95FrameMs: Number(percentile(sorted, 0.95).toFixed(3)),
    maxFrameMs: Number((sorted[sorted.length - 1] ?? 0).toFixed(3)),
    slowestTick,
    slowestDecisionMs: Number(slowestDecisionMs.toFixed(3)),
    heapBeforeMB: memBefore.heapUsedMB,
    heapAfterMB: memAfter.heapUsedMB,
    heapDeltaMB: Number((memAfter.heapUsedMB - memBefore.heapUsedMB).toFixed(2)),
    rssMB: memAfter.rssMB,
    allFinite,
    conservationOk: cons.ok,
    outOfBoundsAgents,
    maxStepDisplacement: Number(maxStepDisplacement.toFixed(4)),
    digest: sim.getStateDigest(),
    stateHash: sim.getStateHash(),
    failures,
  };
}
