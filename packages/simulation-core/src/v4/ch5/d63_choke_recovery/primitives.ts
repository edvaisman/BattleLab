import { checkLineOfSight } from './terrainSight.js';
import type {
  D63Config,
  D63UnitState,
  FormationMode,
  TerrainZone,
  Vec2,
} from './types.js';

function dist(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(bx - ax, bz - az);
}

/**
 * 1. Bridge traffic control (D48 baseline semantics):
 * Strict-total-order priority permit table for constrictions.
 */
export function computeBridgePermits(
  units: readonly D63UnitState[],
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

    contenders.sort((a, b) => {
      const aIn = Math.abs(a.z - c.z) <= c.radiusZ ? 0 : 1;
      const bIn = Math.abs(b.z - c.z) <= c.radiusZ ? 0 : 1;
      if (aIn !== bIn) return aIn - bIn;

      const roleRank = (u: D63UnitState) =>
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

/** 2. Staggered routes */
export function computeStaggeredDeparture(
  unitIndex: number,
  role: D63UnitState['role'],
  enabled: boolean,
): number {
  if (!enabled) return 0;
  if (role === 'scout') return 0;
  if (role === 'screen') return 12;
  if (role === 'convoy') return 36 + unitIndex * 8;
  return 24 + unitIndex * 18;
}

/** 3. Passing lanes */
export function computePassingLaneOffset(
  unit: D63UnitState,
  units: readonly D63UnitState[],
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
  const side = unit.kind === 'scout' || unit.kind === 'cavalry' ? 1 : -1;
  return { offset: side * Math.max(4, laneOffset), overtaking: true };
}

/** 4. Infantry screens */
export function evaluateInfantryScreen(
  screenUnit: D63UnitState,
  units: readonly D63UnitState[],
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

/** 5. Mounted scouts */
export function runMountedScoutRecon(
  scout: D63UnitState,
  units: readonly D63UnitState[],
  zones: readonly TerrainZone[],
  tick: number,
): Vec2 | null {
  if (scout.role !== 'scout' || scout.arrived || scout.haltedByScenario) return null;

  for (const z of zones) {
    if (z.kind !== 'road_cut' || z.blocked === false) continue;
    if ((z.activeFromTick ?? 0) > tick) continue;
    const los = checkLineOfSight(scout.x, scout.z, z.x, z.z, scout.baseSightRange, zones, tick);
    if (los.visible) {
      return { x: z.x, z: z.z };
    }
  }

  for (const other of units) {
    if (!other.haltedByScenario || other.arrived) continue;
    const los = checkLineOfSight(scout.x, scout.z, other.x, other.z, scout.baseSightRange, zones, tick);
    if (los.visible) {
      return { x: other.x, z: other.z };
    }
  }

  return null;
}

/** 6. Column-to-line transition */
export function selectFormationMode(
  unit: D63UnitState,
  inConstriction: boolean,
  nearConstriction: boolean,
  enabled: boolean,
): FormationMode {
  if (!enabled) return 'column';
  if (unit.role === 'screen' && !inConstriction && !nearConstriction) return 'screen';
  if (inConstriction || nearConstriction) return 'column';
  return 'line';
}

/** 7. Regroup point hold */
export function shouldHoldAtRegroup(
  unit: D63UnitState,
  units: readonly D63UnitState[],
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

/** 8. Rerouting around a stopped convoy / road cut */
export function tryRerouteAroundBlockage(
  unit: D63UnitState,
  config: D63Config,
  alternatePoints: readonly Vec2[] | null,
): boolean {
  if (!config.primitives.convoy_reroute) return false;
  if (!alternatePoints || alternatePoints.length < 2) return false;
  if (unit.usingAlternateRoute || unit.haltedByScenario || !unit.knownBlockage) return false;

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
  return true;
}
