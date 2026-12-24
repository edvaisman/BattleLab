import { checkLineOfSight } from './terrainSight.js';
import type {
  FormationMode,
  MovingArmyConfig,
  MovingArmyUnitState,
  TerrainZone,
  Vec2,
} from './types.js';

function dist(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(bx - ax, bz - az);
}

/**
 * 1. Bridge traffic control:
 * Deterministic strict-total-order priority permit table for constrictions.
 * Prevents mutual yielding and over-capacity piling inside narrow bridges.
 */
export function computeBridgePermits(
  units: readonly MovingArmyUnitState[],
  zones: readonly TerrainZone[],
  tick: number,
  capacity: number,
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
        Math.abs(u.x - c.x) <= approachRadiusX &&
        Math.abs(u.z - c.z) <= approachRadiusZ,
    );
    if (contenders.length === 0) continue;

    // Priority: already inside bridge > scout > main/infantry > wagon, then closer distance, then id.
    contenders.sort((a, b) => {
      const aIn = Math.abs(a.z - c.z) <= c.radiusZ ? 0 : 1;
      const bIn = Math.abs(b.z - c.z) <= c.radiusZ ? 0 : 1;
      if (aIn !== bIn) return aIn - bIn;

      const roleRank = (u: MovingArmyUnitState) =>
        u.role === 'scout' ? 0 : u.role === 'screen' ? 1 : u.role === 'main' ? 2 : 3;
      const rDiff = roleRank(a) - roleRank(b);
      if (rDiff !== 0) return rDiff;

      const dDiff = dist(a.x, a.z, c.x, c.z) - dist(b.x, b.z, c.x, c.z);
      if (Math.abs(dDiff) > 1e-3) return dDiff;

      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });

    const cap = Math.max(1, capacity);
    for (let i = 0; i < Math.min(cap, contenders.length); i++) {
      permitted.add(contenders[i].id);
    }
  }

  // Units not competing for any constriction move freely.
  for (const u of units) {
    const competing = activeConstrictions.some(
      (c) =>
        Math.abs(u.x - c.x) <= Math.max(c.radiusX + 18, (c.width ?? 10) * 1.8) &&
        Math.abs(u.z - c.z) <= c.radiusZ + 28,
    );
    if (!competing) permitted.add(u.id);
  }

  return permitted;
}

/**
 * 2. Staggered routes:
 * Deterministic departure stagger ticks based on unit role/index so columns
 * enter the road and approaches in spaced waves rather than one dense blob.
 */
export function computeStaggeredDeparture(
  unitIndex: number,
  role: MovingArmyUnitState['role'],
  enabled: boolean,
): number {
  if (!enabled) return 0;
  if (role === 'scout') return 0;
  if (role === 'screen') return 12;
  if (role === 'convoy') return 36 + unitIndex * 8;
  return 24 + unitIndex * 18;
}

/**
 * 3. Passing lanes:
 * Computes lateral offset when a faster unit approaches a slower moving or
 * stopped unit ahead along the same corridor, avoiding rear-end stalling.
 */
export function computePassingLaneOffset(
  unit: MovingArmyUnitState,
  units: readonly MovingArmyUnitState[],
  inConstriction: boolean,
  laneOffset: number,
): { offset: number; overtaking: boolean } {
  if (inConstriction) return { offset: 0, overtaking: false };
  const mySpeed = unit.baseSpeed;
  let blockerAhead = false;
  for (const other of units) {
    if (other.id === unit.id || other.arrived) continue;
    const dz = other.z - unit.z;
    const dx = Math.abs(other.x - unit.x);
    if (dz > 1 && dz < 22 && dx < 6.5) {
      const otherSpeed = Math.hypot(other.vx, other.vz);
      if (other.haltedByScenario || otherSpeed < mySpeed * 0.72) {
        blockerAhead = true;
        break;
      }
    }
  }
  if (!blockerAhead) return { offset: 0, overtaking: false };
  // Mounted scouts/cavalry take right lane, infantry take left lane to keep lanes crisp.
  const side = unit.kind === 'scout' || unit.kind === 'cavalry' ? 1 : -1;
  return { offset: side * Math.max(4, laneOffset), overtaking: true };
}

/**
 * 4. Infantry screens:
 * Determines whether a forward infantry screen unit is buffering an active
 * hazard or congestion zone ahead of the main body/convoy.
 */
export function evaluateInfantryScreen(
  screenUnit: MovingArmyUnitState,
  units: readonly MovingArmyUnitState[],
  zones: readonly TerrainZone[],
  tick: number,
): { active: boolean; warnedCount: number } {
  if (screenUnit.role !== 'screen' || screenUnit.arrived || screenUnit.haltedByScenario) {
    return { active: false, warnedCount: 0 };
  }
  let warnedCount = 0;
  const nearHazard = zones.some(
    (z) =>
      (z.activeFromTick ?? 0) <= tick &&
      (z.kind === 'road_cut' || z.kind === 'constriction' || z.kind === 'mud') &&
      dist(screenUnit.x, screenUnit.z, z.x, z.z) <= Math.max(z.radiusX, z.radiusZ) + 26,
  );
  if (nearHazard) {
    for (const u of units) {
      if (u.id !== screenUnit.id && !u.arrived && u.z < screenUnit.z) {
        warnedCount++;
      }
    }
  }
  return { active: nearHazard, warnedCount };
}

/**
 * 5. Mounted scouts:
 * Fast scouts scan ahead using real terrain/sight line-of-sight checks.
 * When they spot a road cut or halted convoy, they broadcast `knownBlockage`
 * to the entire column so rerouting can begin early.
 */
export function runMountedScoutRecon(
  scout: MovingArmyUnitState,
  units: readonly MovingArmyUnitState[],
  zones: readonly TerrainZone[],
  tick: number,
): Vec2 | null {
  if (scout.role !== 'scout' || scout.arrived || scout.haltedByScenario) return null;

  // Check active road cuts within scout LOS.
  for (const z of zones) {
    if (z.kind !== 'road_cut' || z.blocked === false) continue;
    if ((z.activeFromTick ?? 0) > tick) continue;
    const los = checkLineOfSight(scout.x, scout.z, z.x, z.z, scout.baseSightRange, zones, tick);
    if (los.visible) {
      return { x: z.x, z: z.z };
    }
  }

  // Check stopped convoys within scout LOS.
  for (const other of units) {
    if (!other.haltedByScenario || other.arrived) continue;
    const los = checkLineOfSight(scout.x, scout.z, other.x, other.z, scout.baseSightRange, zones, tick);
    if (los.visible) {
      return { x: other.x, z: other.z };
    }
  }

  return null;
}

/**
 * 6. Column-to-line transitions:
 * Uses `column` inside or approaching constrictions/bridges and widens to
 * `line` (or `screen` for screen role) on clear ground.
 */
export function selectFormationMode(
  unit: MovingArmyUnitState,
  inConstriction: boolean,
  nearConstriction: boolean,
  enabled: boolean,
): FormationMode {
  if (!enabled) return 'column';
  if (unit.role === 'screen' && !inConstriction && !nearConstriction) return 'screen';
  if (inConstriction || nearConstriction) return 'column';
  return 'line';
}

/**
 * 7. Regroup points:
 * Holds an early-arriving unit at the regroup point (with a bounded wait cap)
 * so trailing non-halted main units can catch up and reduce stragglers.
 */
export function shouldHoldAtRegroup(
  unit: MovingArmyUnitState,
  units: readonly MovingArmyUnitState[],
  regroupPoint: Vec2 | undefined,
  enabled: boolean,
  maxWaitTicks = 90,
): boolean {
  if (!enabled || !regroupPoint || unit.regroupCompleted || unit.role === 'scout' || unit.haltedByScenario) {
    return false;
  }
  const d = dist(unit.x, unit.z, regroupPoint.x, regroupPoint.z);
  if (d > 14) return false;
  if (unit.bridgeHoldTicks >= maxWaitTicks) return false;

  const stragglersBehind = units.some(
    (other) =>
      other.id !== unit.id &&
      !other.arrived &&
      !other.haltedByScenario &&
      other.role !== 'scout' &&
      other.z < regroupPoint.z - 22,
  );
  return stragglersBehind;
}

/**
 * 8. Rerouting around a stopped convoy / road cut:
 * Switches a unit onto the alternate bypass polyline when it knows about a
 * blockage ahead on its remaining route.
 */
export function tryRerouteAroundBlockage(
  unit: MovingArmyUnitState,
  config: MovingArmyConfig,
  alternatePoints: readonly Vec2[] | null,
): boolean {
  if (!config.primitives.convoy_reroute) return false;
  if (!alternatePoints || alternatePoints.length < 2) return false;
  if (unit.usingAlternateRoute || unit.haltedByScenario || !unit.knownBlockage) return false;

  // Pick nearest forward waypoint on the alternate bypass route so the unit
  // doesn't backtrack unnecessarily.
  let bestIdx = 0;
  let bestScore = Infinity;
  for (let i = 0; i < alternatePoints.length; i++) {
    const p = alternatePoints[i];
    const d = dist(unit.x, unit.z, p.x, p.z);
    // Prefer points ahead of or near the unit.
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
  return true;
}
