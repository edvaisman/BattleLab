import type { BattlefieldTerrain } from '@battlelab/terrain';
import { createMissionTerrain } from './layouts.js';
import { planCenterCircleRush, planObjectiveAware } from './planners.js';
import {
  assertS3Seed,
  type MissionLayoutSpec,
  type MissionRunResult,
  type PlannedOrder,
  type Point2D,
  type PublicMissionBrief,
  type PublicUnitObservation,
  type S3MissionTerminalReason,
  type S3PlannerKind,
  type SquadSpawnSpec,
} from './types.js';

interface UnitRuntime {
  id: string;
  side: 0 | 1;
  role: SquadSpawnSpec['role'];
  initial: number;
  alive: number;
  hpPool: number;
  maxHpPerUnit: number;
  x: number;
  z: number;
  speed: number;
  power: number;
  attackRange: number;
  sightRange: number;
  carryingAsset: boolean;
  /** For wagons in denial_of_moving_supplies. */
  waypointIdx: number;
  delivered: boolean;
  destroyed: boolean;
  /** For breakout exit tracking. */
  escaped: boolean;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fnv64Hex(parts: Array<string | number>): string {
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const str = parts.join('|');
  for (let i = 0; i < str.length; i++) {
    h ^= BigInt(str.charCodeAt(i));
    h = (h * prime) & 0xffffffffffffffffn;
  }
  return h.toString(16).padStart(16, '0');
}

function dist(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(ax - bx, az - bz);
}

function effectiveSight(
  observer: UnitRuntime,
  target: UnitRuntime,
  terrain: BattlefieldTerrain,
  visibilityMultiplier: number,
): number {
  const cover = terrain.getForestCover(target.x, target.z);
  const coverFactor = 1 - Math.min(0.65, cover * 0.65);
  return observer.sightRange * visibilityMultiplier * coverFactor;
}

function initUnit(spec: SquadSpawnSpec, side: 0 | 1): UnitRuntime {
  return {
    id: spec.id,
    side,
    role: spec.role,
    initial: spec.count,
    alive: spec.count,
    hpPool: spec.count * spec.hp,
    maxHpPerUnit: spec.hp,
    x: spec.x,
    z: spec.z,
    speed: spec.speed,
    power: spec.power,
    attackRange: spec.attackRange,
    sightRange: spec.sightRange,
    carryingAsset: false,
    waypointIdx: 0,
    delivered: false,
    destroyed: false,
    escaped: false,
  };
}

export interface RunMissionOptions {
  seed: number;
  attackerPlanner: S3PlannerKind;
  defenderPlanner: S3PlannerKind;
  terrain?: BattlefieldTerrain;
  /** Re-plan interval in ticks (10 Hz -> 15 ticks = 1.5 s). */
  replanInterval?: number;
}

export function runMissionEpisode(
  layout: MissionLayoutSpec,
  options: RunMissionOptions,
): MissionRunResult {
  const seed = assertS3Seed(options.seed);
  const rng = mulberry32(seed);
  const terrain = options.terrain ?? createMissionTerrain(layout);
  const dt = 0.1; // 10 Hz fixed timestep
  const replanInterval = options.replanInterval ?? 15;

  const units: UnitRuntime[] = [
    ...layout.attackerSquads.map((s) => initUnit(s, 0)),
    ...layout.defenderSquads.map((s) => initUnit(s, 1)),
  ];

  const zoneProgress = new Float64Array(layout.zones.length);
  const zoneCompleted = new Uint8Array(layout.zones.length);
  let activeRelayIndex = 0;

  // Recovery asset starts at zones[0]
  let assetPos: Point2D | null =
    layout.objective === 'recovery_under_pursuit' && layout.zones.length > 0
      ? { x: layout.zones[0].x, z: layout.zones[0].z }
      : null;
  let assetCarrierId: string | null = null;
  let assetExtracted = false;

  const centerControlTicks: [number, number] = [0, 0];
  let distanceTraveled = 0;

  const orderMap = new Map<string, PlannedOrder>();

  const buildBrief = (side: 0 | 1, tick: number): PublicMissionBrief => {
    const own = units.filter((u) => u.side === side && u.alive > 0 && !u.escaped && !u.delivered);
    const enemy = units.filter((u) => u.side !== side && u.alive > 0 && !u.escaped && !u.delivered);

    const spottedIds = new Set<string>();
    const spotted: PublicUnitObservation[] = [];
    for (const e of enemy) {
      let seen = false;
      for (const o of own) {
        if (dist(o.x, o.z, e.x, e.z) <= effectiveSight(o, e, terrain, layout.visibilityMultiplier)) {
          seen = true;
          break;
        }
      }
      // Public convoy wagons on open roads are slightly easier to hear/spot along route
      if (seen && !spottedIds.has(e.id)) {
        spottedIds.add(e.id);
        spotted.push({
          id: e.id,
          side: e.side,
          role: e.role,
          x: e.x,
          z: e.z,
          alive: e.alive,
          initial: e.initial,
          carryingAsset: e.carryingAsset,
        });
      }
    }

    const wagons = units.filter((u) => u.role === 'wagon');
    return {
      layoutId: layout.id,
      objective: layout.objective,
      side,
      tick,
      maxTicks: layout.maxTicks,
      visibilityMultiplier: layout.visibilityMultiplier,
      bounds: { halfW: terrain.halfW, halfD: terrain.halfD },
      zones: layout.zones.map((z, i) => ({
        ...z,
        progress: zoneProgress[i],
        completed: zoneCompleted[i] === 1,
      })),
      extractionZone: layout.extractionZone,
      convoyRoute: layout.convoyRoute,
      crossingLineZ: layout.crossingLineZ,
      crossingDirection: layout.crossingDirection,
      targetQuorum: layout.targetQuorum,
      ownUnits: own.map((o) => ({
        id: o.id,
        side: o.side,
        role: o.role,
        x: o.x,
        z: o.z,
        alive: o.alive,
        initial: o.initial,
        carryingAsset: o.carryingAsset,
      })),
      spottedEnemies: spotted,
      assetPos: assetPos ? { ...assetPos } : null,
      assetCarrierId,
      activeRelayIndex,
      wagonsDelivered: wagons.filter((w) => w.delivered).length,
      wagonsDestroyed: wagons.filter((w) => w.destroyed).length,
      wagonsTotal: wagons.length,
    };
  };

  const applyPlanner = (side: 0 | 1, planner: S3PlannerKind, tick: number) => {
    const brief = buildBrief(side, tick);
    const orders =
      planner === 'objective_aware'
        ? planObjectiveAware(brief, terrain)
        : planCenterCircleRush(brief);
    for (const o of orders) {
      orderMap.set(o.squadId, o);
    }
  };

  let winner: 0 | 1 | 'draw' = 'draw';
  let reason: S3MissionTerminalReason | null = null;
  let endTick = layout.maxTicks;
  let objectiveProgress = 0;

  const sortedRelays =
    layout.objective === 'signal_relay_chain'
      ? layout.zones
          .map((z, idx) => ({ z, idx }))
          .sort((a, b) => (a.z.order ?? a.idx) - (b.z.order ?? b.idx))
      : [];

  for (let tick = 0; tick < layout.maxTicks; tick++) {
    if (tick % replanInterval === 0) {
      applyPlanner(0, options.attackerPlanner, tick);
      applyPlanner(1, options.defenderPlanner, tick);
    }

    // Move units along terrain
    for (const u of units) {
      if (u.alive <= 0 || u.escaped || u.delivered || u.destroyed) continue;

      let tx = u.x;
      let tz = u.z;

      if (u.role === 'wagon' && layout.convoyRoute && layout.convoyRoute.length > 0) {
        const wp = layout.convoyRoute[Math.min(u.waypointIdx, layout.convoyRoute.length - 1)];
        tx = wp.x;
        tz = wp.z;
        if (dist(u.x, u.z, wp.x, wp.z) <= 10 && u.waypointIdx < layout.convoyRoute.length - 1) {
          u.waypointIdx++;
        }
      } else {
        const order = orderMap.get(u.id);
        if (order) {
          tx = order.targetX;
          tz = order.targetZ;
        }
      }

      const dx = tx - u.x;
      const dz = tz - u.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.5) {
        const dirX = dx / d;
        const dirZ = dz / d;
        const slope = terrain.getDirectionalSlope(u.x, u.z, dirX, dirZ);
        const slopeFactor = Math.max(0.55, Math.min(1.12, 1 - slope * 0.45));
        const jitter = 0.96 + rng() * 0.08;
        const step = Math.min(d, u.speed * slopeFactor * jitter * dt);
        const nx = u.x + dirX * step;
        const nz = u.z + dirZ * step;
        const resolved = terrain.resolveObstacles(nx, nz, 1.5, u.z, u.x);
        distanceTraveled += dist(u.x, u.z, resolved.x, resolved.z);
        u.x = resolved.x;
        u.z = resolved.z;
      }

      // Sync carried asset position
      if (u.carryingAsset && assetPos) {
        assetPos.x = u.x;
        assetPos.z = u.z;
      }

      // Check wagon delivery at depot
      if (u.role === 'wagon' && layout.zones.length > 0) {
        const depot = layout.zones[0];
        if (dist(u.x, u.z, depot.x, depot.z) <= depot.radius) {
          u.delivered = true;
        }
      }
    }

    // Resolve honest symmetric combat between opposing squads in range
    const damage = new Float64Array(units.length);
    for (let i = 0; i < units.length; i++) {
      const a = units[i];
      if (a.alive <= 0 || a.escaped || a.delivered || a.destroyed || a.power <= 0) continue;
      let targetIdx = -1;
      let bestDist = Infinity;
      for (let j = 0; j < units.length; j++) {
        const b = units[j];
        if (b.side === a.side || b.alive <= 0 || b.escaped || b.delivered || b.destroyed) continue;
        const d = dist(a.x, a.z, b.x, b.z);
        if (d <= a.attackRange && d < bestDist) {
          bestDist = d;
          targetIdx = j;
        }
      }
      if (targetIdx >= 0) {
        const target = units[targetIdx];
        const cover = terrain.getForestCover(target.x, target.z);
        const coverMult = 1 - Math.min(0.4, cover * 0.4);
        const elevDiff = terrain.getHeight(a.x, a.z) - terrain.getHeight(target.x, target.z);
        const elevMult = Math.max(0.85, Math.min(1.15, 1 + elevDiff * 0.02));
        const raw = a.alive * a.power * 3.8 * coverMult * elevMult * dt;
        damage[targetIdx] += raw;
      }
    }

    for (let i = 0; i < units.length; i++) {
      if (damage[i] <= 0) continue;
      const u = units[i];
      u.hpPool = Math.max(0, u.hpPool - damage[i]);
      u.alive = Math.ceil(u.hpPool / u.maxHpPerUnit);
      if (u.alive <= 0) {
        u.alive = 0;
        if (u.role === 'wagon') u.destroyed = true;
        if (u.carryingAsset) {
          u.carryingAsset = false;
          assetCarrierId = null;
        }
      }
    }

    // Track center circle occupancy (telemetry comparison metric)
    let c0 = 0;
    let c1 = 0;
    for (const u of units) {
      if (u.alive <= 0 || u.escaped || u.delivered) continue;
      if (dist(u.x, u.z, 0, 0) <= 55) {
        if (u.side === 0) c0 += u.alive;
        else c1 += u.alive;
      }
    }
    if (c0 > c1) centerControlTicks[0]++;
    else if (c1 > c0) centerControlTicks[1]++;

    // Alive counts
    const attActive = units.filter((u) => u.side === 0 && u.alive > 0 && !u.escaped);
    const attAliveTotal = units
      .filter((u) => u.side === 0)
      .reduce((s, u) => s + (u.alive > 0 ? u.alive : 0), 0);
    const defCombatAlive = units
      .filter((u) => u.side === 1 && u.role !== 'wagon' && u.alive > 0)
      .reduce((s, u) => s + u.alive, 0);

    // Objective-specific genuine state transitions & terminal conditions
    if (layout.objective === 'night_reconnaissance') {
      for (let i = 0; i < layout.zones.length; i++) {
        if (zoneCompleted[i] === 1) continue;
        const z = layout.zones[i];
        const inside = attActive.some((u) => dist(u.x, u.z, z.x, z.z) <= z.radius);
        if (inside) {
          zoneProgress[i]++;
          if (zoneProgress[i] >= (z.dwellTicks ?? 40)) {
            zoneCompleted[i] = 1;
          }
        }
      }
      const doneCount = zoneCompleted.reduce((s, v) => s + v, 0);
      objectiveProgress = doneCount;
      const extracted =
        doneCount >= layout.targetQuorum &&
        layout.extractionZone !== undefined &&
        attActive.some(
          (u) => dist(u.x, u.z, layout.extractionZone!.x, layout.extractionZone!.z) <= layout.extractionZone!.radius,
        );
      if (extracted) {
        winner = 0;
        reason = 'recon-complete';
        endTick = tick + 1;
        break;
      }
      if (attAliveTotal < layout.minAttackerSurvivors) {
        winner = 1;
        reason = 'recon-intercepted';
        endTick = tick + 1;
        break;
      }
    } else if (layout.objective === 'breakout') {
      let escapedPeople = 0;
      for (const u of units) {
        if (u.side !== 0 || u.alive <= 0) continue;
        if (u.escaped) {
          escapedPeople += u.alive;
          continue;
        }
        if (layout.zones.some((z) => dist(u.x, u.z, z.x, z.z) <= z.radius)) {
          u.escaped = true;
          escapedPeople += u.alive;
        }
      }
      objectiveProgress = escapedPeople;
      if (escapedPeople >= layout.targetQuorum) {
        winner = 0;
        reason = 'breakout-escaped';
        endTick = tick + 1;
        break;
      }
      if (attAliveTotal < layout.minAttackerSurvivors) {
        winner = 1;
        reason = 'breakout-contained';
        endTick = tick + 1;
        break;
      }
    } else if (layout.objective === 'recovery_under_pursuit') {
      if (!assetCarrierId && assetPos) {
        const picker = attActive.find((u) => dist(u.x, u.z, assetPos!.x, assetPos!.z) <= 32);
        if (picker) {
          picker.carryingAsset = true;
          assetCarrierId = picker.id;
        }
      }
      const carrier = assetCarrierId ? units.find((u) => u.id === assetCarrierId && u.alive > 0) : undefined;
      if (carrier && layout.extractionZone) {
        if (
          dist(carrier.x, carrier.z, layout.extractionZone.x, layout.extractionZone.z) <=
          layout.extractionZone.radius
        ) {
          assetExtracted = true;
        }
      }
      objectiveProgress = assetExtracted ? 1 : assetCarrierId ? 0.5 : 0;
      if (assetExtracted) {
        winner = 0;
        reason = 'recovery-extracted';
        endTick = tick + 1;
        break;
      }
      if (attAliveTotal < layout.minAttackerSurvivors) {
        winner = 1;
        reason = 'recovery-lost';
        endTick = tick + 1;
        break;
      }
    } else if (layout.objective === 'denial_of_moving_supplies') {
      const wagons = units.filter((u) => u.role === 'wagon');
      const destroyed = wagons.filter((w) => w.destroyed).length;
      const delivered = wagons.filter((w) => w.delivered).length;
      objectiveProgress = destroyed;
      if (destroyed >= layout.targetQuorum) {
        winner = 0;
        reason = 'supply-denied';
        endTick = tick + 1;
        break;
      }
      if (delivered > wagons.length - layout.targetQuorum) {
        winner = 1;
        reason = 'supply-delivered';
        endTick = tick + 1;
        break;
      }
      if (attAliveTotal < layout.minAttackerSurvivors) {
        winner = 1;
        reason = 'supply-delivered';
        endTick = tick + 1;
        break;
      }
    } else if (layout.objective === 'signal_relay_chain') {
      if (activeRelayIndex < sortedRelays.length) {
        const current = sortedRelays[activeRelayIndex];
        const inside = attActive.some((u) => dist(u.x, u.z, current.z.x, current.z.z) <= current.z.radius);
        if (inside) {
          zoneProgress[current.idx]++;
          if (zoneProgress[current.idx] >= (current.z.dwellTicks ?? 25)) {
            zoneCompleted[current.idx] = 1;
            activeRelayIndex++;
          }
        }
      }
      objectiveProgress = activeRelayIndex;
      if (activeRelayIndex >= layout.targetQuorum) {
        winner = 0;
        reason = 'relay-transmitted';
        endTick = tick + 1;
        break;
      }
      if (attAliveTotal < layout.minAttackerSurvivors) {
        winner = 1;
        reason = 'relay-severed';
        endTick = tick + 1;
        break;
      }
    } else if (layout.objective === 'hold_the_crossing_delay') {
      const lineZ = layout.crossingLineZ ?? 0;
      const dir = layout.crossingDirection ?? 'south_to_north';
      const crossedPeople = attActive
        .filter((u) => (dir === 'south_to_north' ? u.z <= lineZ : u.z >= lineZ))
        .reduce((s, u) => s + u.alive, 0);
      objectiveProgress = crossedPeople;
      if (crossedPeople >= layout.targetQuorum) {
        winner = 0;
        reason = 'crossing-breached';
        endTick = tick + 1;
        break;
      }
      if (attAliveTotal < layout.minAttackerSurvivors) {
        winner = 1;
        reason = 'delay-held';
        endTick = tick + 1;
        break;
      }
      if (defCombatAlive <= 0 && crossedPeople > 0) {
        winner = 0;
        reason = 'delay-overrun';
        endTick = tick + 1;
        break;
      }
    }
  }

  // Deadline termination if loop completed without early terminal trigger
  if (reason === null) {
    switch (layout.objective) {
      case 'night_reconnaissance':
        winner = 1;
        reason = 'recon-expired';
        break;
      case 'breakout':
        winner = 1;
        reason = 'breakout-expired';
        break;
      case 'recovery_under_pursuit':
        winner = 1;
        reason = 'recovery-expired';
        break;
      case 'denial_of_moving_supplies': {
        const wagons = units.filter((u) => u.role === 'wagon');
        const destroyed = wagons.filter((w) => w.destroyed).length;
        winner = destroyed >= layout.targetQuorum ? 0 : 1;
        reason = 'supply-expired';
        break;
      }
      case 'signal_relay_chain':
        winner = 1;
        reason = 'relay-expired';
        break;
      case 'hold_the_crossing_delay':
        winner = 1;
        reason = 'delay-held';
        break;
    }
  }

  const attackerInitial = layout.attackerSquads.reduce((s, u) => s + u.count, 0);
  const defenderInitial = layout.defenderSquads.reduce((s, u) => s + u.count, 0);
  const attackerAlive = units.filter((u) => u.side === 0).reduce((s, u) => s + u.alive, 0);
  const defenderAlive = units.filter((u) => u.side === 1).reduce((s, u) => s + u.alive, 0);

  const normalizedProgress = Math.min(1, objectiveProgress / Math.max(1, layout.targetQuorum));
  const attackerObjectiveScore = Number(((winner === 0 ? 1 : 0) + normalizedProgress * 0.5).toFixed(4));

  const digest = fnv64Hex([
    layout.id,
    seed,
    options.attackerPlanner,
    options.defenderPlanner,
    winner,
    reason,
    endTick,
    attackerAlive,
    defenderAlive,
    objectiveProgress.toFixed(2),
    Math.round(distanceTraveled * 10),
  ]);

  return {
    layoutId: layout.id,
    objective: layout.objective,
    seed,
    attackerPlanner: options.attackerPlanner,
    defenderPlanner: options.defenderPlanner,
    winner,
    reason,
    endTick,
    attackerInitial,
    attackerAlive,
    defenderInitial,
    defenderAlive,
    objectiveProgress: Number(objectiveProgress.toFixed(3)),
    objectiveTarget: layout.targetQuorum,
    attackerObjectiveScore,
    distanceTraveled: Number(distanceTraveled.toFixed(2)),
    centerControlTicks,
    digest,
  };
}
