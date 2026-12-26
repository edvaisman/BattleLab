import type {
  D63RecoveryConfig,
  D63UnitState,
  EngineerRecoveryEvent,
  EngineerRecoveryJob,
  TerrainZone,
  Vec2,
} from './types.js';

const MAX_ENGINEER_EVENTS = 128;

function dist(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(bx - ax, bz - az);
}

function recordEngEvent(job: EngineerRecoveryJob, evt: EngineerRecoveryEvent): void {
  if (job.events.length < MAX_ENGINEER_EVENTS) {
    job.events.push(evt);
  }
}

/**
 * D63 Fix 1A — Multi-file priority convoy scheduling for constrictions.
 *
 * Improvements over D48 rigid `bridgeCapacity: 1` lock:
 *  - Permits same-direction headway-spaced crossing waves up to `multiFileMaxWave`
 *    (even when physical `bridgeCapacity === 1`), preventing artificial queue collapse.
 *  - Applies anti-starvation priority boost when a unit has waited >= `starvationBoostTicks`.
 *  - Keeps units already inside the bridge moving so they never stall mid-span.
 */
export function computeMultiFileConvoyPermits(
  units: readonly D63UnitState[],
  zones: readonly TerrainZone[],
  tick: number,
  capacity: number,
  recovery: D63RecoveryConfig,
): Set<string> {
  const permitted = new Set<string>();
  const activeConstrictions = zones.filter(
    (z) => z.kind === 'constriction' && (z.activeFromTick ?? 0) <= tick,
  );
  if (activeConstrictions.length === 0) {
    for (const u of units) permitted.add(u.id);
    return permitted;
  }

  for (const c of activeConstrictions) {
    const approachRadiusZ = c.radiusZ + 28;
    const approachRadiusX = Math.max(c.radiusX + 18, (c.width ?? 10) * 1.8);
    const contenders = units.filter(
      (u) =>
        !u.arrived &&
        !u.haltedByScenario &&
        !u.dispatchedToFord &&
        Math.abs(u.x - c.x) <= approachRadiusX &&
        Math.abs(u.z - c.z) <= approachRadiusZ,
    );
    if (contenders.length === 0) continue;

    // Sort: already inside bridge > starvation-boosted waiters > role priority > closer distance > id.
    contenders.sort((a, b) => {
      const aIn = Math.abs(a.z - c.z) <= c.radiusZ ? 0 : 1;
      const bIn = Math.abs(b.z - c.z) <= c.radiusZ ? 0 : 1;
      if (aIn !== bIn) return aIn - bIn;

      const aStarved = a.consecutiveBridgeHoldTicks >= recovery.starvationBoostTicks ? 0 : 1;
      const bStarved = b.consecutiveBridgeHoldTicks >= recovery.starvationBoostTicks ? 0 : 1;
      if (aStarved !== bStarved) return aStarved - bStarved;
      if (aStarved === 0 && bStarved === 0 && a.consecutiveBridgeHoldTicks !== b.consecutiveBridgeHoldTicks) {
        return b.consecutiveBridgeHoldTicks - a.consecutiveBridgeHoldTicks;
      }

      const roleRank = (u: D63UnitState) =>
        u.role === 'scout' ? 0 : u.role === 'screen' ? 1 : u.role === 'main' ? 2 : 3;
      const rDiff = roleRank(a) - roleRank(b);
      if (rDiff !== 0) return rDiff;

      const dDiff = dist(a.x, a.z, c.x, c.z) - dist(b.x, b.z, c.x, c.z);
      if (Math.abs(dDiff) > 1e-3) return dDiff;

      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

    const maxSlots = Math.max(Math.max(1, capacity), recovery.multiFileMaxWave);
    const admitted: D63UnitState[] = [];

    for (const cand of contenders) {
      if (admitted.length >= maxSlots) break;

      // Always admit units already inside the bridge span so they clear immediately.
      const candInside = Math.abs(cand.z - c.z) <= c.radiusZ;
      if (candInside) {
        permitted.add(cand.id);
        admitted.push(cand);
        continue;
      }

      // First waiting unit is always admitted.
      if (admitted.length === 0) {
        permitted.add(cand.id);
        admitted.push(cand);
        continue;
      }

      // Multi-file follow: admit additional same-direction unit if minimum headway is respected.
      const hasHeadway = admitted.every(
        (other) => Math.abs(other.z - cand.z) >= recovery.multiFileHeadwayMeters,
      );
      if (hasHeadway) {
        permitted.add(cand.id);
        admitted.push(cand);
      }
    }
  }

  // Units not competing for any constriction move freely.
  for (const u of units) {
    if (permitted.has(u.id)) continue;
    const competing = activeConstrictions.some(
      (c) =>
        !u.dispatchedToFord &&
        Math.abs(u.x - c.x) <= Math.max(c.radiusX + 18, (c.width ?? 10) * 1.8) &&
        Math.abs(u.z - c.z) <= c.radiusZ + 28,
    );
    if (!competing) permitted.add(u.id);
  }

  return permitted;
}

/**
 * D63 Fix 1B — Dynamic alternate-ford / parallel-crossing dispatch.
 *
 * When a unit waits at a constriction queue beyond `fordDispatchWaitThreshold`
 * (or when congestion ahead is saturated), dispatch it cleanly onto the parallel
 * alternate ford/bypass polyline so bridge throughput doubles without piling up.
 */
export function tryDispatchToAlternateFord(
  unit: D63UnitState,
  alternatePoints: readonly Vec2[] | null,
  zones: readonly TerrainZone[],
  tick: number,
  recovery: D63RecoveryConfig,
): boolean {
  if (!alternatePoints || alternatePoints.length < 2) return false;
  if (unit.arrived || unit.haltedByScenario || unit.usingAlternateRoute || unit.dispatchedToFord) {
    return false;
  }

  const nearConstriction = zones.some(
    (z) =>
      z.kind === 'constriction' &&
      (z.activeFromTick ?? 0) <= tick &&
      Math.abs(unit.x - z.x) <= Math.max(z.radiusX + 18, (z.width ?? 10) * 1.8) &&
      Math.abs(unit.z - z.z) <= z.radiusZ + 32,
  );
  if (!nearConstriction) return false;

  if (unit.consecutiveBridgeHoldTicks < recovery.fordDispatchWaitThreshold) {
    return false;
  }

  // Select nearest forward waypoint on the parallel ford route.
  let bestIdx = 0;
  let bestScore = Infinity;
  for (let i = 0; i < alternatePoints.length; i++) {
    const p = alternatePoints[i];
    const d = dist(unit.x, unit.z, p.x, p.z);
    const backtrackPenalty = p.z < unit.z - 6 ? 250 : 0;
    const score = d + backtrackPenalty;
    if (score < bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }

  unit.routePoints = alternatePoints.map((p) => ({ x: p.x, z: p.z }));
  unit.waypointIndex = bestIdx;
  unit.usingAlternateRoute = true;
  unit.dispatchedToFord = true;
  unit.consecutiveBridgeHoldTicks = 0;
  return true;
}

/**
 * Create or retrieve the engineer recovery job for a halted convoy unit.
 */
export function getOrCreateEngineerJob(
  jobs: Map<string, EngineerRecoveryJob>,
  unit: D63UnitState,
  tick: number,
  recovery: D63RecoveryConfig,
): EngineerRecoveryJob {
  const existing = jobs.get(unit.id);
  if (existing) return existing;

  const job: EngineerRecoveryJob = {
    unitId: unit.id,
    status: 'dispatched',
    progress: 0,
    requiredWork: Math.max(1, recovery.engineerRequiredWork),
    workTicks: 0,
    threatTicks: 0,
    interruptCount: 0,
    dispatchedAtTick: tick,
    clearedAtTick: null,
    permanentlyCleared: false,
    lastInterruptReason: null,
    events: [],
  };
  recordEngEvent(job, {
    tick,
    unitId: unit.id,
    event: 'dispatched',
    progress: 0,
    requiredWork: job.requiredWork,
    detail: `Engineers dispatched to clear/recover halted unit ${unit.id}.`,
  });
  jobs.set(unit.id, job);
  return job;
}

/**
 * D63 Fix 2 — Interruptible engineer recovery of a halted convoy.
 *
 * Semantics aligned with `v4/s3/maneuver/engineers.ts`:
 *  - Advances real repair ticks (`workTicks++`, `progress += rate`).
 *  - Distant threat slows work by `engineerThreatMultiplier` and increments `threatTicks`.
 *  - Direct interruption pauses work with `status = 'interrupted'`, `interruptCount++`,
 *    preserving partial `progress` rather than resetting.
 *  - Once threat clears, work resumes from the exact preserved `progress`.
 *  - When `progress >= requiredWork`, marks `permanentlyCleared = true`, clears
 *    `unit.haltedByScenario = false`, and switches onto the active bypass route
 *    if a blocked `road_cut` lies ahead so the convoy resumes to destination.
 */
export function stepEngineerConvoyRecovery(
  units: readonly D63UnitState[],
  jobs: Map<string, EngineerRecoveryJob>,
  zones: readonly TerrainZone[],
  alternatePoints: readonly Vec2[] | null,
  tick: number,
  recovery: D63RecoveryConfig,
): { clearedThisTick: D63UnitState[]; workTicksDelta: number; threatTicksDelta: number; interruptDelta: number } {
  const clearedThisTick: D63UnitState[] = [];
  let workTicksDelta = 0;
  let threatTicksDelta = 0;
  let interruptDelta = 0;

  for (const unit of units) {
    if (!unit.haltedByScenario || unit.arrived || unit.permanentlyRecovered) continue;

    const job = getOrCreateEngineerJob(jobs, unit, tick, recovery);
    if (job.permanentlyCleared || job.status === 'cleared') {
      unit.haltedByScenario = false;
      unit.permanentlyRecovered = true;
      continue;
    }

    // Check deterministic direct-interrupt window (preserves partial progress).
    const iw = recovery.interruptWindow;
    if (iw && tick >= iw.startTick && tick <= iw.endTick) {
      if (job.status !== 'interrupted') {
        job.status = 'interrupted';
        job.interruptCount++;
        job.lastInterruptReason = iw.reason;
        interruptDelta++;
        recordEngEvent(job, {
          tick,
          unitId: unit.id,
          event: 'interrupted',
          progress: Number(job.progress.toFixed(2)),
          requiredWork: job.requiredWork,
          detail: `Recovery interrupted (${iw.reason}); partial progress ${job.progress.toFixed(1)}/${job.requiredWork} preserved.`,
        });
      }
      continue;
    }

    // Resuming from interruption preserves partial progress.
    if (job.status === 'interrupted') {
      job.status = 'clearing';
      recordEngEvent(job, {
        tick,
        unitId: unit.id,
        event: 'resumed',
        progress: Number(job.progress.toFixed(2)),
        requiredWork: job.requiredWork,
        detail: `Threat cleared; resuming recovery from ${job.progress.toFixed(1)}/${job.requiredWork}.`,
      });
    } else if (job.status === 'dispatched') {
      job.status = 'clearing';
      recordEngEvent(job, {
        tick,
        unitId: unit.id,
        event: 'clearing',
        progress: Number(job.progress.toFixed(2)),
        requiredWork: job.requiredWork,
        detail: `Engineers actively clearing/repairing ${unit.id}.`,
      });
    }

    // Check distant threat slowdown window.
    const tw = recovery.threatWindow;
    const underThreat = tw ? tick >= tw.startTick && tick <= tw.endTick : false;
    const rate = recovery.engineerWorkRate * (underThreat ? recovery.engineerThreatMultiplier : 1.0);

    job.workTicks++;
    workTicksDelta++;
    if (underThreat) {
      job.threatTicks++;
      threatTicksDelta++;
      if (job.threatTicks === 1) {
        recordEngEvent(job, {
          tick,
          unitId: unit.id,
          event: 'threat_slowdown',
          progress: Number(job.progress.toFixed(2)),
          requiredWork: job.requiredWork,
          detail: `Work slowed to ${recovery.engineerThreatMultiplier}x (${tw?.reason ?? 'distant threat'}).`,
        });
      }
    }

    job.progress = Math.min(job.requiredWork, job.progress + rate);

    if (job.progress >= job.requiredWork) {
      job.status = 'cleared';
      job.clearedAtTick = tick;
      job.permanentlyCleared = true;
      unit.haltedByScenario = false;
      unit.permanentlyRecovered = true;

      // Check if an active road cut blocks the convoy ahead; if so, switch to alternate bypass.
      const roadCutAhead = zones.some(
        (z) =>
          z.kind === 'road_cut' &&
          z.blocked !== false &&
          (z.activeFromTick ?? 0) <= tick &&
          z.z >= unit.z - 8,
      );
      if (roadCutAhead && alternatePoints && alternatePoints.length >= 2 && !unit.usingAlternateRoute) {
        let bestIdx = 0;
        let bestScore = Infinity;
        for (let i = 0; i < alternatePoints.length; i++) {
          const p = alternatePoints[i];
          const d = dist(unit.x, unit.z, p.x, p.z);
          const penalty = p.z < unit.z - 8 ? 250 : 0;
          const score = d + penalty;
          if (score < bestScore) {
            bestScore = score;
            bestIdx = i;
          }
        }
        unit.routePoints = alternatePoints.map((p) => ({ x: p.x, z: p.z }));
        unit.waypointIndex = bestIdx;
        unit.usingAlternateRoute = true;
      }

      recordEngEvent(job, {
        tick,
        unitId: unit.id,
        event: 'cleared',
        progress: job.requiredWork,
        requiredWork: job.requiredWork,
        detail: `Permanent clearance complete; ${unit.id} resuming to destination${unit.usingAlternateRoute ? ' via bypass' : ''}.`,
      });
      clearedThisTick.push(unit);
    }
  }

  return { clearedThisTick, workTicksDelta, threatTicksDelta, interruptDelta };
}
