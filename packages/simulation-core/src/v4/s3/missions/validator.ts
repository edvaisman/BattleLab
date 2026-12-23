import { SurfaceType, type BattlefieldTerrain } from '@battlelab/terrain';
import { createMissionTerrain } from './layouts.js';
import type {
  LayoutValidationMetrics,
  MissionLayoutSpec,
  MissionValidationIssue,
  MissionValidationResult,
  Point2D,
} from './types.js';

export interface ValidatorThresholds {
  /** Margin from battlefield edges in meters. */
  edgeMargin: number;
  /** Minimum clearance from nearest blocked cell in meters. */
  minSpawnClearance: number;
  /** Max allowed ratio delta |att - def| / max(att, def) for fair_rot180 layouts. */
  maxRouteRatioDelta: number;
  /** Max allowed mean spawn elevation delta (meters) for fair_rot180 layouts. */
  maxElevationDelta: number;
  /** Max expanded nodes per traceRoute check. */
  routeSearchLimit: number;
}

export const DEFAULT_VALIDATOR_THRESHOLDS: ValidatorThresholds = {
  edgeMargin: 14,
  minSpawnClearance: 2.0,
  maxRouteRatioDelta: 0.15,
  maxElevationDelta: 2.5,
  routeSearchLimit: 120_000,
};

function cellOf(terrain: BattlefieldTerrain, x: number, z: number): number {
  const col = Math.max(0, Math.min(terrain.cols - 1, Math.round((x + terrain.halfW) / terrain.cellSize)));
  const row = Math.max(0, Math.min(terrain.rows - 1, Math.round((z + terrain.halfD) / terrain.cellSize)));
  return col + row * terrain.cols;
}

function inPlayableBounds(p: Point2D, halfW: number, halfD: number, margin: number): boolean {
  return (
    Number.isFinite(p.x) &&
    Number.isFinite(p.z) &&
    Math.abs(p.x) <= halfW - margin &&
    Math.abs(p.z) <= halfD - margin
  );
}

function isBlockedSurface(terrain: BattlefieldTerrain, p: Point2D): { blocked: boolean; reason: string } {
  const surface = terrain.getSurfaceAt(p.x, p.z);
  if (surface === SurfaceType.DEEP_WATER) {
    return { blocked: true, reason: 'DEEP_WATER' };
  }
  const hitWall = terrain.fortifications.find(
    (f) => !f.breached && !f.isGate && Math.abs(p.x - f.centerX) <= f.length * 0.5 + 1.5 && Math.abs(p.z - f.centerZ) <= f.thickness * 0.5 + 1.5,
  );
  if (hitWall) {
    return { blocked: true, reason: `FORT_WALL_${hitWall.face}_${hitWall.id}` };
  }
  const cell = cellOf(terrain, p.x, p.z);
  const clearance = terrain.routeClearance(cell);
  if (clearance < DEFAULT_VALIDATOR_THRESHOLDS.minSpawnClearance) {
    return { blocked: true, reason: `LOW_CLEARANCE_${clearance.toFixed(2)}m` };
  }
  return { blocked: false, reason: 'OK' };
}

export function validateMissionLayout(
  layout: MissionLayoutSpec,
  providedTerrain?: BattlefieldTerrain,
  thresholds: ValidatorThresholds = DEFAULT_VALIDATOR_THRESHOLDS,
): MissionValidationResult {
  const terrain = providedTerrain ?? createMissionTerrain(layout);
  const issues: MissionValidationIssue[] = [];
  const halfW = terrain.halfW;
  const halfD = terrain.halfD;

  // 0. Objective spec completeness
  if (!layout.zones.length) {
    issues.push({
      code: 'MISSING_OBJECTIVE_SPEC',
      severity: 'error',
      message: `Layout ${layout.id} has no objective zones.`,
    });
  }
  if (layout.objective === 'denial_of_moving_supplies' && (!layout.convoyRoute || layout.convoyRoute.length < 2)) {
    issues.push({
      code: 'MISSING_OBJECTIVE_SPEC',
      severity: 'error',
      message: `Supply denial layout ${layout.id} requires convoyRoute with at least 2 waypoints.`,
    });
  }
  if (
    (layout.objective === 'night_reconnaissance' || layout.objective === 'recovery_under_pursuit') &&
    !layout.extractionZone
  ) {
    issues.push({
      code: 'MISSING_OBJECTIVE_SPEC',
      severity: 'error',
      message: `Objective ${layout.objective} layout ${layout.id} requires extractionZone.`,
    });
  }
  if (layout.objective === 'hold_the_crossing_delay' && layout.crossingLineZ === undefined) {
    issues.push({
      code: 'MISSING_OBJECTIVE_SPEC',
      severity: 'error',
      message: `Delay layout ${layout.id} requires crossingLineZ.`,
    });
  }

  // 1. Out-of-bounds checks (spawns, zones, extraction, convoy waypoints)
  const checkBounds = (label: string, targetId: string, p: Point2D) => {
    if (!inPlayableBounds(p, halfW, halfD, thresholds.edgeMargin)) {
      issues.push({
        code: 'OUT_OF_BOUNDS',
        severity: 'error',
        targetId,
        message: `${label} (${targetId}) at (${p.x}, ${p.z}) exceeds playable bounds ±(${halfW - thresholds.edgeMargin}, ${halfD - thresholds.edgeMargin}).`,
        detail: { x: p.x, z: p.z, maxHalfW: halfW - thresholds.edgeMargin, maxHalfD: halfD - thresholds.edgeMargin },
      });
    }
  };

  for (const s of layout.attackerSquads) checkBounds('Attacker spawn', s.id, s);
  for (const s of layout.defenderSquads) checkBounds('Defender spawn', s.id, s);
  for (const z of layout.zones) checkBounds('Objective zone', z.id, z);
  if (layout.extractionZone) checkBounds('Extraction zone', layout.extractionZone.id, layout.extractionZone);
  if (layout.convoyRoute) {
    layout.convoyRoute.forEach((pt, idx) => checkBounds('Convoy waypoint', `wp_${idx}`, pt));
  }

  // 2. Blocked spawn checks
  let minSpawnClearance = Infinity;
  const allSpawns = [
    ...layout.attackerSquads.map((s) => ({ ...s, side: 0 as const })),
    ...layout.defenderSquads.map((s) => ({ ...s, side: 1 as const })),
  ];
  for (const s of allSpawns) {
    if (!inPlayableBounds(s, halfW, halfD, 0)) continue;
    const cell = cellOf(terrain, s.x, s.z);
    const clearance = terrain.routeClearance(cell);
    if (clearance < minSpawnClearance) minSpawnClearance = clearance;
    const check = isBlockedSurface(terrain, s);
    if (check.blocked) {
      issues.push({
        code: 'BLOCKED_SPAWN',
        severity: 'error',
        targetId: s.id,
        message: `Spawn ${s.id} (side ${s.side}) at (${s.x}, ${s.z}) is blocked (${check.reason}).`,
        detail: { x: s.x, z: s.z, clearance, reason: check.reason },
      });
    }
  }

  // 3. Reachability checks via real BattlefieldTerrain.traceRoute
  const measureRoute = (from: Point2D, to: Point2D): number | null => {
    if (!inPlayableBounds(from, halfW, halfD, 0) || !inPlayableBounds(to, halfW, halfD, 0)) {
      return null;
    }
    const budget = { limit: thresholds.routeSearchLimit, expanded: 0, exhausted: false };
    const path = terrain.traceRoute(from.x, from.z, to.x, to.z, budget);
    if (!path || path.length === 0) return null;
    return path.length * terrain.cellSize;
  };

  let checkedPairs = 0;
  const goalPoints: Array<{ id: string; x: number; z: number }> = [
    ...layout.zones.map((z) => ({ id: z.id, x: z.x, z: z.z })),
    ...(layout.extractionZone
      ? [{ id: layout.extractionZone.id, x: layout.extractionZone.x, z: layout.extractionZone.z }]
      : []),
  ];

  let attRouteSum = 0;
  let attRouteCount = 0;
  let defRouteSum = 0;
  let defRouteCount = 0;

  for (const s of layout.attackerSquads) {
    if (!inPlayableBounds(s, halfW, halfD, 0)) continue;
    for (const g of goalPoints) {
      if (!inPlayableBounds(g, halfW, halfD, 0)) continue;
      checkedPairs++;
      const dist = measureRoute(s, g);
      if (dist === null) {
        issues.push({
          code: 'UNREACHABLE_GOAL',
          severity: 'error',
          targetId: `${s.id}->${g.id}`,
          message: `Attacker spawn ${s.id} cannot reach goal ${g.id} on real terrain.`,
          detail: { fromX: s.x, fromZ: s.z, toX: g.x, toZ: g.z },
        });
      } else {
        attRouteSum += dist;
        attRouteCount++;
      }
    }
  }

  for (const s of layout.defenderSquads) {
    if (!inPlayableBounds(s, halfW, halfD, 0)) continue;
    for (const g of goalPoints) {
      if (!inPlayableBounds(g, halfW, halfD, 0)) continue;
      checkedPairs++;
      const dist = measureRoute(s, g);
      if (dist === null) {
        issues.push({
          code: 'UNREACHABLE_GOAL',
          severity: 'error',
          targetId: `${s.id}->${g.id}`,
          message: `Defender spawn ${s.id} cannot reach goal ${g.id} on real terrain.`,
          detail: { fromX: s.x, fromZ: s.z, toX: g.x, toZ: g.z },
        });
      } else {
        defRouteSum += dist;
        defRouteCount++;
      }
    }
  }

  // Check convoy route segment connectivity
  if (layout.convoyRoute && layout.convoyRoute.length >= 2) {
    for (let i = 0; i < layout.convoyRoute.length - 1; i++) {
      const a = layout.convoyRoute[i];
      const b = layout.convoyRoute[i + 1];
      if (!inPlayableBounds(a, halfW, halfD, 0) || !inPlayableBounds(b, halfW, halfD, 0)) continue;
      checkedPairs++;
      const dist = measureRoute(a, b);
      if (dist === null) {
        issues.push({
          code: 'UNREACHABLE_GOAL',
          severity: 'error',
          targetId: `convoy_wp_${i}->${i + 1}`,
          message: `Convoy segment wp_${i} -> wp_${i + 1} is unreachable on real terrain.`,
        });
      }
    }
  }

  // 4. Fairness / symmetry checks for fair_rot180 layouts
  const attackerMeanRouteLength = attRouteCount > 0 ? attRouteSum / attRouteCount : 0;
  const defenderMeanRouteLength = defRouteCount > 0 ? defRouteSum / defRouteCount : 0;
  const maxRoute = Math.max(attackerMeanRouteLength, defenderMeanRouteLength, 1);
  const routeLengthRatioDelta = Math.abs(attackerMeanRouteLength - defenderMeanRouteLength) / maxRoute;

  const meanElev = (squads: ReadonlyArray<Point2D>): number => {
    if (!squads.length) return 0;
    return squads.reduce((sum, s) => sum + terrain.getHeight(s.x, s.z), 0) / squads.length;
  };
  const attackerMeanElevation = meanElev(layout.attackerSquads);
  const defenderMeanElevation = meanElev(layout.defenderSquads);
  const elevationDelta = Math.abs(attackerMeanElevation - defenderMeanElevation);

  if (layout.symmetry === 'fair_rot180') {
    if (routeLengthRatioDelta > thresholds.maxRouteRatioDelta) {
      issues.push({
        code: 'UNFAIR_ASYMMETRY',
        severity: 'error',
        message: `Fair layout ${layout.id} route length asymmetry ${routeLengthRatioDelta.toFixed(4)} exceeds threshold ${thresholds.maxRouteRatioDelta}.`,
        detail: {
          attackerMeanRouteLength,
          defenderMeanRouteLength,
          routeLengthRatioDelta,
        },
      });
    }
    if (elevationDelta > thresholds.maxElevationDelta) {
      issues.push({
        code: 'UNFAIR_ASYMMETRY',
        severity: 'error',
        message: `Fair layout ${layout.id} spawn elevation delta ${elevationDelta.toFixed(3)}m exceeds threshold ${thresholds.maxElevationDelta}m.`,
        detail: {
          attackerMeanElevation,
          defenderMeanElevation,
          elevationDelta,
        },
      });
    }
  }

  const metrics: LayoutValidationMetrics = {
    halfW,
    halfD,
    attackerMeanRouteLength: Number(attackerMeanRouteLength.toFixed(3)),
    defenderMeanRouteLength: Number(defenderMeanRouteLength.toFixed(3)),
    routeLengthRatioDelta: Number(routeLengthRatioDelta.toFixed(5)),
    attackerMeanElevation: Number(attackerMeanElevation.toFixed(3)),
    defenderMeanElevation: Number(defenderMeanElevation.toFixed(3)),
    elevationDelta: Number(elevationDelta.toFixed(3)),
    minSpawnClearance: Number((minSpawnClearance === Infinity ? 0 : minSpawnClearance).toFixed(3)),
    checkedPairs,
  };

  return {
    layoutId: layout.id,
    valid: issues.every((i) => i.severity !== 'error'),
    issues,
    metrics,
  };
}
