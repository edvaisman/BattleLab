import type { BattlefieldTerrain } from '@battlelab/terrain';
import type { PlannedOrder, Point2D, PublicMissionBrief, PublicUnitObservation } from './types.js';

function dist(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

function guideWaypoint(
  terrain: BattlefieldTerrain,
  from: Point2D,
  to: Point2D,
): Point2D {
  const wp = terrain.computeRouteWaypoint(from.x, from.z, to.x, to.z);
  return { x: wp.x, z: wp.z };
}

function nearestEnemy(unit: PublicUnitObservation, enemies: ReadonlyArray<PublicUnitObservation>): PublicUnitObservation | null {
  let best: PublicUnitObservation | null = null;
  let bestD = Infinity;
  for (const e of enemies) {
    if (e.alive <= 0) continue;
    const d = dist(unit.x, unit.z, e.x, e.z);
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

/**
 * Baseline control planner: marches every mobile non-wagon unit blindly toward
 * the center circle (0, 0) regardless of mission objective.
 */
export function planCenterCircleRush(brief: PublicMissionBrief): PlannedOrder[] {
  const orders: PlannedOrder[] = [];
  for (const u of brief.ownUnits) {
    if (u.alive <= 0 || u.role === 'wagon') continue;
    orders.push({
      squadId: u.id,
      targetX: 0,
      targetZ: 0,
      intent: 'center_rush',
    });
  }
  return orders;
}

/**
 * Objective-aware planner: consumes ONLY the public mission brief and real
 * BattlefieldTerrain routing to select mission-appropriate targets.
 */
export function planObjectiveAware(
  brief: PublicMissionBrief,
  terrain: BattlefieldTerrain,
): PlannedOrder[] {
  const orders: PlannedOrder[] = [];
  const aliveOwn = brief.ownUnits.filter((u) => u.alive > 0 && u.role !== 'wagon');

  for (let idx = 0; idx < aliveOwn.length; idx++) {
    const u = aliveOwn[idx];
    let goal: Point2D = { x: u.x, z: u.z };
    let intent = 'hold';

    if (brief.side === 0) {
      // Attacker / objective-pursuing side
      switch (brief.objective) {
        case 'night_reconnaissance': {
          const incomplete = brief.zones.filter((z) => !z.completed);
          if (incomplete.length === 0 && brief.extractionZone) {
            goal = { x: brief.extractionZone.x, z: brief.extractionZone.z };
            intent = 'recon_extract';
          } else if (incomplete.length > 0) {
            // Split squads across distinct incomplete beacons; pick nearest unmatched beacon
            const targetZone =
              incomplete[idx < incomplete.length ? idx : 0];
            goal = { x: targetZone.x, z: targetZone.z };
            intent = `recon_scan:${targetZone.id}`;
          }
          break;
        }
        case 'breakout': {
          // Pick exit gate farthest from nearest spotted enemy, else closest to squad
          let bestZone = brief.zones[0];
          let bestScore = -Infinity;
          for (const z of brief.zones) {
            const dSelf = dist(u.x, u.z, z.x, z.z);
            let minEnemyDist = 300;
            for (const e of brief.spottedEnemies) {
              if (e.alive <= 0) continue;
              minEnemyDist = Math.min(minEnemyDist, dist(e.x, e.z, z.x, z.z));
            }
            const score = minEnemyDist * 0.8 - dSelf * 0.5;
            if (score > bestScore) {
              bestScore = score;
              bestZone = z;
            }
          }
          goal = { x: bestZone.x, z: bestZone.z };
          intent = `breakout_exit:${bestZone.id}`;
          break;
        }
        case 'recovery_under_pursuit': {
          if (u.carryingAsset && brief.extractionZone) {
            goal = { x: brief.extractionZone.x, z: brief.extractionZone.z };
            intent = 'recovery_extract';
          } else if (brief.assetCarrierId && brief.extractionZone) {
            // Screen/escort between carrier and spotted pursuers or extraction
            const threat = nearestEnemy(u, brief.spottedEnemies);
            if (threat && dist(u.x, u.z, threat.x, threat.z) < 120) {
              goal = { x: threat.x, z: threat.z };
              intent = 'recovery_screen';
            } else {
              goal = { x: brief.extractionZone.x, z: brief.extractionZone.z };
              intent = 'recovery_escort';
            }
          } else if (brief.assetPos) {
            goal = { x: brief.assetPos.x, z: brief.assetPos.z };
            intent = 'recovery_pickup';
          } else {
            const z = brief.zones[0];
            goal = { x: z.x, z: z.z };
            intent = 'recovery_site';
          }
          break;
        }
        case 'denial_of_moving_supplies': {
          const spottedWagons = brief.spottedEnemies.filter((e) => e.role === 'wagon' && e.alive > 0);
          if (spottedWagons.length > 0) {
            // Intercept nearest moving wagon
            const target = nearestEnemy(u, spottedWagons)!;
            goal = { x: target.x, z: target.z };
            intent = `supply_intercept:${target.id}`;
          } else if (brief.convoyRoute && brief.convoyRoute.length >= 2) {
            // Ambush along public convoy road ahead of depot
            const wpIdx = Math.min(
              brief.convoyRoute.length - 1,
              Math.floor(brief.convoyRoute.length * (0.35 + (idx % 2) * 0.25)),
            );
            goal = brief.convoyRoute[wpIdx];
            intent = `supply_ambush_wp:${wpIdx}`;
          }
          break;
        }
        case 'signal_relay_chain': {
          const sorted = [...brief.zones].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
          const active = sorted[brief.activeRelayIndex] ?? sorted[sorted.length - 1];
          goal = { x: active.x, z: active.z };
          intent = `relay_activate:${active.id}`;
          break;
        }
        case 'hold_the_crossing_delay': {
          // Push across the crossing line via the flanking zones
          const targetZone = brief.zones[idx % brief.zones.length];
          goal = { x: targetZone.x, z: targetZone.z };
          intent = `crossing_breach:${targetZone.id}`;
          break;
        }
      }
    } else {
      // Defender / opposing side using only public brief + spotted enemies
      const threat = nearestEnemy(u, brief.spottedEnemies);
      if (threat) {
        goal = { x: threat.x, z: threat.z };
        intent = 'defend_intercept_spotted';
      } else {
        switch (brief.objective) {
          case 'night_reconnaissance': {
            const incomplete = brief.zones.filter((z) => !z.completed);
            const z = incomplete[idx % Math.max(1, incomplete.length)] ?? brief.zones[0];
            goal = { x: z.x, z: z.z };
            intent = `defend_patrol:${z.id}`;
            break;
          }
          case 'breakout': {
            const z = brief.zones[idx % brief.zones.length];
            goal = { x: z.x, z: z.z };
            intent = `defend_seal_exit:${z.id}`;
            break;
          }
          case 'recovery_under_pursuit': {
            if (brief.assetPos) {
              goal = { x: brief.assetPos.x, z: brief.assetPos.z };
              intent = 'defend_pursue_asset';
            } else if (brief.extractionZone) {
              goal = { x: brief.extractionZone.x, z: brief.extractionZone.z };
              intent = 'defend_cut_extract';
            }
            break;
          }
          case 'denial_of_moving_supplies': {
            const depot = brief.zones[0];
            goal = { x: depot.x, z: depot.z };
            intent = 'defend_escort_depot';
            break;
          }
          case 'signal_relay_chain': {
            const sorted = [...brief.zones].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
            const active = sorted[brief.activeRelayIndex] ?? sorted[sorted.length - 1];
            goal = { x: active.x, z: active.z };
            intent = `defend_block_relay:${active.id}`;
            break;
          }
          case 'hold_the_crossing_delay': {
            const z = brief.zones[idx % brief.zones.length];
            goal = { x: z.x, z: z.z };
            intent = `defend_hold_crossing:${z.id}`;
            break;
          }
        }
      }
    }

    const wp = guideWaypoint(terrain, u, goal);
    orders.push({
      squadId: u.id,
      targetX: wp.x,
      targetZ: wp.z,
      intent,
    });
  }

  return orders;
}
