import { SurfaceType, type BattlefieldTerrain } from '@battlelab/terrain';
import { buildRot180D49Map, createD49Terrain } from './maps.js';
import type {
  D49MapSpec,
  D49MapValidationMetrics,
  D49MapValidationResult,
  D49ValidationIssue,
  Point2D,
} from './types.js';

export interface D49ValidatorThresholds {
  edgeMargin: number;
  minSpawnClearance: number;
  maxRouteRatioDelta: number;
  maxElevationDelta: number;
  routeSearchLimit: number;
}

export const DEFAULT_D49_VALIDATOR_THRESHOLDS: D49ValidatorThresholds = {
  edgeMargin: 12,
  minSpawnClearance: 1.5,
  maxRouteRatioDelta: 0.15,
  maxElevationDelta: 2.5,
  routeSearchLimit: 120_000,
};

function cellOf(terrain: BattlefieldTerrain, x: number, z: number): number {
  const col = Math.max(0, Math.min(terrain.cols - 1, Math.round((x + terrain.halfW) / terrain.cellSize)));
  const row = Math.max(0, Math.min(terrain.rows - 1, Math.round((z + terrain.halfD) / terrain.cellSize)));
  return col + row * terrain.cols;
}

function inBounds(p: Point2D, halfW: number, halfD: number, margin: number): boolean {
  return (
    Number.isFinite(p.x) &&
    Number.isFinite(p.z) &&
    Math.abs(p.x) <= halfW - margin &&
    Math.abs(p.z) <= halfD - margin
  );
}

function checkWalkable(
  terrain: BattlefieldTerrain,
  p: Point2D,
  minClearance: number,
): { ok: boolean; reason: string; clearance: number } {
  const surface = terrain.getSurfaceAt(p.x, p.z);
  if (surface === SurfaceType.DEEP_WATER) {
    return { ok: false, reason: 'DEEP_WATER', clearance: 0 };
  }
  const hitWall = terrain.fortifications.find(
    (f) =>
      !f.breached &&
      !f.isGate &&
      Math.abs(p.x - f.centerX) <= f.length * 0.5 + 1.0 &&
      Math.abs(p.z - f.centerZ) <= f.thickness * 0.5 + 1.0,
  );
  if (hitWall) {
    return { ok: false, reason: `FORT_WALL_${hitWall.face}_${hitWall.id}`, clearance: 0 };
  }
  const cell = cellOf(terrain, p.x, p.z);
  const clearance = terrain.routeClearance(cell);
  if (clearance < minClearance) {
    return { ok: false, reason: `LOW_CLEARANCE_${clearance.toFixed(2)}m`, clearance };
  }
  return { ok: true, reason: 'OK', clearance };
}

function surfaceName(s: SurfaceType): string {
  switch (s) {
    case SurfaceType.GRASS:
      return 'grass';
    case SurfaceType.DIRT:
      return 'dirt';
    case SurfaceType.ROCK:
      return 'rock';
    case SurfaceType.SHALLOW_WATER:
      return 'shallow_water';
    case SurfaceType.DEEP_WATER:
      return 'deep_water';
    case SurfaceType.BRIDGE:
      return 'bridge';
    case SurfaceType.ROAD:
      return 'road';
    case SurfaceType.FOREST_FLOOR:
      return 'forest_floor';
    default:
      return 'other';
  }
}

function sampleSurfaceHistogram(terrain: BattlefieldTerrain): Record<string, number> {
  const counts: Record<string, number> = {};
  const step = 4;
  let total = 0;
  for (let r = 0; r < terrain.rows; r += step) {
    for (let c = 0; c < terrain.cols; c += step) {
      const x = c * terrain.cellSize - terrain.halfW;
      const z = r * terrain.cellSize - terrain.halfD;
      const name = surfaceName(terrain.getSurfaceAt(x, z));
      counts[name] = (counts[name] ?? 0) + 1;
      total++;
    }
  }
  const hist: Record<string, number> = {};
  for (const [k, v] of Object.entries(counts)) {
    hist[k] = Number((v / Math.max(1, total)).toFixed(4));
  }
  return hist;
}

function cellPathLength(terrain: BattlefieldTerrain, cells: number[]): number {
  let len = 0;
  for (let i = 1; i < cells.length; i++) {
    const c0 = cells[i - 1] % terrain.cols;
    const r0 = Math.floor(cells[i - 1] / terrain.cols);
    const c1 = cells[i] % terrain.cols;
    const r1 = Math.floor(cells[i] / terrain.cols);
    len += Math.hypot(c1 - c0, r1 - r0) * terrain.cellSize;
  }
  return len;
}

export function validateD49Map(
  map: D49MapSpec,
  providedTerrain?: BattlefieldTerrain,
  thresholds: D49ValidatorThresholds = DEFAULT_D49_VALIDATOR_THRESHOLDS,
): D49MapValidationResult {
  const terrain = providedTerrain ?? createD49Terrain(map);
  const issues: D49ValidationIssue[] = [];
  const halfW = terrain.halfW;
  const halfD = terrain.halfD;

  // 1. Victory paths completeness (must have 2 distinct paths)
  if (
    !map.victoryPaths ||
    map.victoryPaths.length !== 2 ||
    map.victoryPaths[0].id === map.victoryPaths[1].id ||
    map.victoryPaths[0].objectiveType === map.victoryPaths[1].objectiveType
  ) {
    issues.push({
      code: 'MISSING_VICTORY_PATHS',
      severity: 'error',
      message: 'Map must define two distinct victory paths with different objective types.',
    });
  }

  // 2. Squad counts & spawns
  let side0Initial = 0;
  let side1Initial = 0;
  let minSpawnClearance = Infinity;
  let s0ElevSum = 0;
  let s1ElevSum = 0;

  for (const sq of map.side0Squads) {
    if (sq.count <= 0 || !Number.isInteger(sq.count)) {
      issues.push({ code: 'INVALID_COUNT', severity: 'error', targetId: sq.id, message: `Invalid count ${sq.count}` });
    }
    side0Initial += sq.count;
    s0ElevSum += terrain.getHeight(sq.x, sq.z);
    if (!inBounds(sq, halfW, halfD, thresholds.edgeMargin)) {
      issues.push({ code: 'OUT_OF_BOUNDS', severity: 'error', targetId: sq.id, message: `Squad ${sq.id} out of bounds` });
    }
    const w = checkWalkable(terrain, sq, thresholds.minSpawnClearance);
    minSpawnClearance = Math.min(minSpawnClearance, w.clearance);
    if (!w.ok) {
      issues.push({
        code: 'BLOCKED_SPAWN',
        severity: 'error',
        targetId: sq.id,
        message: `Side 0 squad ${sq.id} at (${sq.x}, ${sq.z}) blocked: ${w.reason}`,
      });
    }
  }

  for (const sq of map.side1Squads) {
    if (sq.count <= 0 || !Number.isInteger(sq.count)) {
      issues.push({ code: 'INVALID_COUNT', severity: 'error', targetId: sq.id, message: `Invalid count ${sq.count}` });
    }
    side1Initial += sq.count;
    s1ElevSum += terrain.getHeight(sq.x, sq.z);
    if (!inBounds(sq, halfW, halfD, thresholds.edgeMargin)) {
      issues.push({ code: 'OUT_OF_BOUNDS', severity: 'error', targetId: sq.id, message: `Squad ${sq.id} out of bounds` });
    }
    const w = checkWalkable(terrain, sq, thresholds.minSpawnClearance);
    minSpawnClearance = Math.min(minSpawnClearance, w.clearance);
    if (!w.ok) {
      issues.push({
        code: 'BLOCKED_SPAWN',
        severity: 'error',
        targetId: sq.id,
        message: `Side 1 squad ${sq.id} at (${sq.x}, ${sq.z}) blocked: ${w.reason}`,
      });
    }
  }

  const side0MeanElevation = map.side0Squads.length ? s0ElevSum / map.side0Squads.length : 0;
  const side1MeanElevation = map.side1Squads.length ? s1ElevSum / map.side1Squads.length : 0;
  const elevationDelta = Math.abs(side0MeanElevation - side1MeanElevation);

  // 3. Zones check
  for (const z of map.zones) {
    if (!inBounds(z, halfW, halfD, thresholds.edgeMargin * 0.5)) {
      issues.push({ code: 'OUT_OF_BOUNDS', severity: 'error', targetId: z.id, message: `Zone ${z.id} out of bounds` });
    }
    const w = checkWalkable(terrain, z, 0.5);
    if (!w.ok) {
      issues.push({
        code: 'BLOCKED_ZONE',
        severity: 'error',
        targetId: z.id,
        message: `Zone ${z.id} at (${z.x}, ${z.z}) blocked: ${w.reason}`,
      });
    }
  }

  // 4. Objective reachability from both sides
  const primaryZone = map.zones.find((z) => z.kind === 'primary');
  const objectiveZones = map.zones.filter((z) => z.kind !== 'withdrawal_s0' && z.kind !== 'withdrawal_s1');
  let reachableObjectives = 0;
  let totalObjectivesChecked = 0;

  const s0RouteLengths: number[] = [];
  const s1RouteLengths: number[] = [];

  const budget = () => ({ limit: thresholds.routeSearchLimit, expanded: 0, exhausted: false });

  if (primaryZone) {
    for (const sq of map.side0Squads) {
      totalObjectivesChecked++;
      const trace = terrain.traceRoute(sq.x, sq.z, primaryZone.x, primaryZone.z, budget());
      if (trace && trace.length >= 2) {
        reachableObjectives++;
        s0RouteLengths.push(cellPathLength(terrain, trace));
      } else {
        issues.push({
          code: 'UNREACHABLE_OBJECTIVE',
          severity: 'error',
          targetId: sq.id,
          message: `Side 0 squad ${sq.id} cannot reach primary zone ${primaryZone.id}`,
        });
      }
    }
    for (const sq of map.side1Squads) {
      totalObjectivesChecked++;
      const trace = terrain.traceRoute(sq.x, sq.z, primaryZone.x, primaryZone.z, budget());
      if (trace && trace.length >= 2) {
        reachableObjectives++;
        s1RouteLengths.push(cellPathLength(terrain, trace));
      } else {
        issues.push({
          code: 'UNREACHABLE_OBJECTIVE',
          severity: 'error',
          targetId: sq.id,
          message: `Side 1 squad ${sq.id} cannot reach primary zone ${primaryZone.id}`,
        });
      }
    }
  }

  // Check secondary/extraction/supply zones are reachable from side 0 lead squad
  const s0Lead = map.side0Squads[0];
  if (s0Lead) {
    for (const z of objectiveZones) {
      if (z.kind === 'primary') continue;
      totalObjectivesChecked++;
      const trace = terrain.traceRoute(s0Lead.x, s0Lead.z, z.x, z.z, budget());
      if (trace && trace.length >= 2) {
        reachableObjectives++;
      } else {
        issues.push({
          code: 'UNREACHABLE_OBJECTIVE',
          severity: 'error',
          targetId: z.id,
          message: `Zone ${z.id} unreachable from side 0 lead ${s0Lead.id}`,
        });
      }
    }
  }

  // 5. Withdrawal zone reachability
  const w0 = map.zones.find((z) => z.id === map.withdrawal.side0ZoneId);
  const w1 = map.zones.find((z) => z.id === map.withdrawal.side1ZoneId);
  let reachableWithdrawals = 0;
  let totalWithdrawalsChecked = 0;

  if (w0 && s0Lead) {
    totalWithdrawalsChecked++;
    const tr = terrain.traceRoute(s0Lead.x, s0Lead.z, w0.x, w0.z, budget());
    if (tr && tr.length >= 2) reachableWithdrawals++;
    else issues.push({ code: 'UNREACHABLE_WITHDRAWAL', severity: 'error', targetId: w0.id, message: `Side 0 withdrawal ${w0.id} unreachable` });
  }
  const s1Lead = map.side1Squads[0];
  if (w1 && s1Lead) {
    totalWithdrawalsChecked++;
    const tr = terrain.traceRoute(s1Lead.x, s1Lead.z, w1.x, w1.z, budget());
    if (tr && tr.length >= 2) reachableWithdrawals++;
    else issues.push({ code: 'UNREACHABLE_WITHDRAWAL', severity: 'error', targetId: w1.id, message: `Side 1 withdrawal ${w1.id} unreachable` });
  }

  const side0MeanRouteLength = s0RouteLengths.length
    ? s0RouteLengths.reduce((a, b) => a + b, 0) / s0RouteLengths.length
    : 0;
  const side1MeanRouteLength = s1RouteLengths.length
    ? s1RouteLengths.reduce((a, b) => a + b, 0) / s1RouteLengths.length
    : 0;
  const maxRoute = Math.max(side0MeanRouteLength, side1MeanRouteLength, 1);
  const routeLengthRatioDelta = Math.abs(side0MeanRouteLength - side1MeanRouteLength) / maxRoute;

  // 6. Reflected seat fairness checks for fair_rot180 maps
  if (map.symmetry === 'fair_rot180') {
    if (routeLengthRatioDelta > thresholds.maxRouteRatioDelta) {
      issues.push({
        code: 'SYMMETRY_ROUTE_DELTA',
        severity: 'error',
        message: `Reflected route ratio delta ${routeLengthRatioDelta.toFixed(3)} exceeds ${thresholds.maxRouteRatioDelta}`,
        detail: { side0MeanRouteLength, side1MeanRouteLength, routeLengthRatioDelta },
      });
    }
    if (elevationDelta > thresholds.maxElevationDelta) {
      issues.push({
        code: 'SYMMETRY_ELEVATION_DELTA',
        severity: 'error',
        message: `Reflected spawn elevation delta ${elevationDelta.toFixed(2)}m exceeds ${thresholds.maxElevationDelta}m`,
        detail: { side0MeanElevation, side1MeanElevation, elevationDelta },
      });
    }
  }

  const metrics: D49MapValidationMetrics = {
    halfW,
    halfD,
    totalRepresented: side0Initial + side1Initial,
    side0Initial,
    side1Initial,
    side0MeanElevation: Number(side0MeanElevation.toFixed(3)),
    side1MeanElevation: Number(side1MeanElevation.toFixed(3)),
    elevationDelta: Number(elevationDelta.toFixed(3)),
    side0MeanRouteLength: Number(side0MeanRouteLength.toFixed(2)),
    side1MeanRouteLength: Number(side1MeanRouteLength.toFixed(2)),
    routeLengthRatioDelta: Number(routeLengthRatioDelta.toFixed(4)),
    minSpawnClearance: Number.isFinite(minSpawnClearance) ? Number(minSpawnClearance.toFixed(2)) : 0,
    reachableObjectives,
    totalObjectivesChecked,
    reachableWithdrawals,
    totalWithdrawalsChecked,
    surfaceHistogram: sampleSurfaceHistogram(terrain),
  };

  return {
    mapId: map.id,
    archetype: map.archetype,
    symmetry: map.symmetry,
    valid: issues.every((i) => i.severity !== 'error'),
    issues,
    metrics,
  };
}

/**
 * Validates reflected-seat fairness by constructing the rot180 twin and checking
 * that both seats produce symmetric metrics on the exact same terrain.
 */
export function validateReflectedSeatFairness(map: D49MapSpec): {
  mapId: string;
  base: D49MapValidationResult;
  reflected: D49MapValidationResult;
  routeDelta: number;
  elevationDelta: number;
  fair: boolean;
} {
  const terrain = createD49Terrain(map);
  const base = validateD49Map(map, terrain);
  const rotated = buildRot180D49Map(map);
  const reflected = validateD49Map(rotated, terrain);

  const routeDelta = Math.abs(
    base.metrics.side0MeanRouteLength - reflected.metrics.side0MeanRouteLength,
  );
  const elevationDelta = Math.abs(
    base.metrics.side0MeanElevation - reflected.metrics.side0MeanElevation,
  );

  const fair =
    base.valid &&
    reflected.valid &&
    base.metrics.routeLengthRatioDelta <= DEFAULT_D49_VALIDATOR_THRESHOLDS.maxRouteRatioDelta &&
    base.metrics.elevationDelta <= DEFAULT_D49_VALIDATOR_THRESHOLDS.maxElevationDelta;

  return {
    mapId: map.id,
    base,
    reflected,
    routeDelta: Number(routeDelta.toFixed(2)),
    elevationDelta: Number(elevationDelta.toFixed(3)),
    fair,
  };
}
