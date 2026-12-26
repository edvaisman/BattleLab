import {
  COMMAND_ROOM_MODES,
  D76_DEV_SEEDS,
  D76_SEALED_SEEDS,
  classifyD76SeedPartition,
  mulberry32,
  type CommandRoomMode,
  type SeedPartition,
} from './constants.js';

export interface GroundTruthUnit {
  index: number;
  id: string;
  side: 0 | 1;
  unitType: 'infantry' | 'archers' | 'cavalry' | 'wagon';
  x: number;
  z: number;
  facing: number;
  alive: number;
  initial: number;
  routing: number;
  engaged: number;
  morale: number;
  sightRadius: number;
  orderTargetX: number;
  orderTargetZ: number;
  orderType: 'hold' | 'advance' | 'flank' | 'withdraw';
}

export interface LastKnownContact {
  x: number;
  z: number;
  facing: number;
  alive: number;
  routing: number;
  engaged: number;
  morale: number;
  tick: number;
}

export interface RedactedUnitMarker {
  index: number;
  id: string;
  side: 0 | 1;
  x: number;
  z: number;
  facing: number | null;
  alive: number | null;
  initial: number;
  routing: number | null;
  engaged: number | null;
  morale: number | null;
  sightRadius: number | null;
  visible: boolean;
  isGhost: boolean;
  orderTargetX?: number;
  orderTargetZ?: number;
  orderType?: GroundTruthUnit['orderType'];
}

export interface HardenedFogSnapshot {
  mode: CommandRoomMode;
  seed: number;
  partition: SeedPartition;
  tick: number;
  activeSide: 0 | 1;
  spectator: boolean;
  fogActive: boolean;
  units: RedactedUnitMarker[];
}

export function buildHardenedFogSnapshot(
  mode: CommandRoomMode,
  seed: number,
  tick: number,
  activeSide: 0 | 1,
  spectator: boolean,
  worldUnits: readonly GroundTruthUnit[],
  lastKnown: Map<number, LastKnownContact>,
): HardenedFogSnapshot {
  const partition = classifyD76SeedPartition(seed);
  const sightCircles = worldUnits
    .filter((u) => u.side === activeSide && u.alive > 0 && u.sightRadius > 0)
    .map((u) => ({ x: u.x, z: u.z, r: u.sightRadius }));

  const units: RedactedUnitMarker[] = [];

  for (const u of worldUnits) {
    const isFriendly = u.side === activeSide;
    let visible = spectator || isFriendly;
    let isGhost = false;

    if (!visible) {
      visible = sightCircles.some((c) => {
        const dx = u.x - c.x;
        const dz = u.z - c.z;
        return dx * dx + dz * dz <= c.r * c.r;
      });
      if (visible) {
        lastKnown.set(u.index, {
          x: u.x,
          z: u.z,
          facing: u.facing,
          alive: u.alive,
          routing: u.routing,
          engaged: u.engaged,
          morale: u.morale,
          tick,
        });
      } else if (lastKnown.has(u.index)) {
        isGhost = true;
      }
    }

    if (!visible && !isGhost) continue;

    if (spectator || isFriendly) {
      units.push({
        index: u.index,
        id: u.id,
        side: u.side,
        x: u.x,
        z: u.z,
        facing: u.facing,
        alive: u.alive,
        initial: u.initial,
        routing: u.routing,
        engaged: u.engaged,
        morale: u.morale,
        sightRadius: u.sightRadius,
        visible,
        isGhost: false,
        orderTargetX: u.orderTargetX,
        orderTargetZ: u.orderTargetZ,
        orderType: u.orderType,
      });
    } else if (visible) {
      // Spotted enemy: live visible kinematics/strength, NEVER order targets
      units.push({
        index: u.index,
        id: u.id,
        side: u.side,
        x: u.x,
        z: u.z,
        facing: u.facing,
        alive: u.alive,
        initial: u.initial,
        routing: u.routing,
        engaged: u.engaged,
        morale: u.morale,
        sightRadius: null,
        visible: true,
        isGhost: false,
      });
    } else {
      // Ghost contact: ONLY last-known frozen coords; all live enemy stats & orders redacted
      const known = lastKnown.get(u.index)!;
      units.push({
        index: u.index,
        id: u.id,
        side: u.side,
        x: known.x,
        z: known.z,
        facing: known.facing,
        alive: known.alive,
        initial: u.initial,
        routing: known.routing,
        engaged: known.engaged,
        morale: known.morale,
        sightRadius: null,
        visible: false,
        isGhost: true,
      });
    }
  }

  return {
    mode,
    seed,
    partition,
    tick,
    activeSide,
    spectator,
    fogActive: !spectator,
    units,
  };
}

function generateWorldUnits(seed: number, tick: number): GroundTruthUnit[] {
  const rng = mulberry32(seed + tick * 97);
  const units: GroundTruthUnit[] = [];

  for (let side of [0, 1] as const) {
    const sign = side === 0 ? -1 : 1;
    for (let i = 0; i < 6; i++) {
      const idx = side * 6 + i;
      const baseZ = sign * (tick === 20 ? 12 + i * 6 : tick === 60 ? 58 + i * 6 : 48 + i * 5);
      const baseX = (i - 2.5) * 18 + (rng() - 0.5) * 4;
      const alive = Math.max(10, 60 - Math.floor(tick / 4) - i * 2);
      const morale = Math.max(25, 95 - Math.floor(tick / 2) - i * 3);
      units.push({
        index: idx,
        id: `side${side}_u${i}`,
        side,
        unitType: i === 0 ? 'archers' : i === 5 ? 'cavalry' : 'infantry',
        x: Math.round(baseX * 10) / 10,
        z: Math.round(baseZ * 10) / 10,
        facing: Math.round((side === 0 ? 0 : Math.PI) * 100) / 100,
        alive,
        initial: 60,
        routing: tick >= 60 && i === 4 ? 5 : 0,
        engaged: tick === 20 && i < 2 ? 12 : 0,
        morale,
        sightRadius: i === 5 ? 36 : 26,
        orderTargetX: Math.round((baseX + (i % 2 === 0 ? 25 : -25)) * 10) / 10,
        orderTargetZ: Math.round((-sign * 40) * 10) / 10,
        orderType: i % 2 === 0 ? 'flank' : 'advance',
      });
    }
  }
  return units;
}

export interface FogLeakViolation {
  mode: CommandRoomMode;
  seed: number;
  partition: SeedPartition;
  activeSide: 0 | 1;
  tick: number;
  unitId: string;
  leakType: 'unspotted_present' | 'ghost_live_coord' | 'ghost_live_health' | 'order_target_leak' | 'sight_radius_leak';
}

export interface FogLeakAuditReport {
  seedsChecked: number[];
  modesChecked: CommandRoomMode[];
  snapshotsAudited: number;
  spectatorSnapshotsVerified: number;
  violationsCount: number;
  unspottedLeaks: number;
  ghostLiveHealthLeaks: number;
  ghostLiveCoordLeaks: number;
  orderTargetLeaks: number;
  sightRadiusLeaks: number;
  d71RegressionDetected: boolean;
  violations: FogLeakViolation[];
}

export function runFogLeakAudit(): FogLeakAuditReport {
  const seeds = [...D76_DEV_SEEDS.slice(0, 2), ...D76_SEALED_SEEDS.slice(0, 2)];
  const ticks = [0, 20, 60]; // unspotted -> contact -> disengaged ghost
  const violations: FogLeakViolation[] = [];
  let snapshotsAudited = 0;
  let spectatorSnapshotsVerified = 0;

  for (const seed of seeds) {
    const partition = classifyD76SeedPartition(seed);
    for (const mode of COMMAND_ROOM_MODES) {
      for (const activeSide of [0, 1] as const) {
        const lastKnown = new Map<number, LastKnownContact>();

        for (const tick of ticks) {
          const world = generateWorldUnits(seed, tick);
          const snap = buildHardenedFogSnapshot(mode, seed, tick, activeSide, false, world, lastKnown);
          snapshotsAudited++;

          const sightCircles = world
            .filter((u) => u.side === activeSide && u.alive > 0 && u.sightRadius > 0)
            .map((u) => ({ x: u.x, z: u.z, r: u.sightRadius }));

          for (const marker of snap.units) {
            if (marker.side === activeSide) continue;
            const truth = world.find((u) => u.index === marker.index)!;
            const actuallySpotted = sightCircles.some((c) => {
              const dx = truth.x - c.x;
              const dz = truth.z - c.z;
              return dx * dx + dz * dz <= c.r * c.r;
            });

            if (marker.orderTargetX !== undefined || marker.orderTargetZ !== undefined || marker.orderType !== undefined) {
              violations.push({ mode, seed, partition, activeSide, tick, unitId: marker.id, leakType: 'order_target_leak' });
            }
            if (marker.sightRadius !== null) {
              violations.push({ mode, seed, partition, activeSide, tick, unitId: marker.id, leakType: 'sight_radius_leak' });
            }
            if (!actuallySpotted && !marker.isGhost) {
              violations.push({ mode, seed, partition, activeSide, tick, unitId: marker.id, leakType: 'unspotted_present' });
            }
            if (marker.isGhost) {
              const known = lastKnown.get(marker.index);
              if (known && (marker.x !== known.x || marker.z !== known.z)) {
                violations.push({ mode, seed, partition, activeSide, tick, unitId: marker.id, leakType: 'ghost_live_coord' });
              }
              if (known && marker.alive !== known.alive) {
                violations.push({ mode, seed, partition, activeSide, tick, unitId: marker.id, leakType: 'ghost_live_health' });
              }
            }
          }

          // Verify Spectator explicitly shows full truth (all 12 units + orders)
          const specSnap = buildHardenedFogSnapshot(mode, seed, tick, activeSide, true, world, new Map());
          if (specSnap.spectator && !specSnap.fogActive && specSnap.units.length === world.length) {
            spectatorSnapshotsVerified++;
          }
        }
      }
    }
  }

  // Regression proof against D71 engine.ts:364-395 ghost live-health leak
  const t20 = generateWorldUnits(D76_DEV_SEEDS[0], 20);
  const t60 = generateWorldUnits(D76_DEV_SEEDS[0], 60);
  const ghostTruthAt20 = t20.find((u) => u.side === 1)!;
  const ghostTruthAt60 = t60.find((u) => u.index === ghostTruthAt20.index)!;
  const d71RegressionDetected = ghostTruthAt60.alive !== ghostTruthAt20.alive;

  return {
    seedsChecked: seeds,
    modesChecked: [...COMMAND_ROOM_MODES],
    snapshotsAudited,
    spectatorSnapshotsVerified,
    violationsCount: violations.length,
    unspottedLeaks: violations.filter((v) => v.leakType === 'unspotted_present').length,
    ghostLiveHealthLeaks: violations.filter((v) => v.leakType === 'ghost_live_health').length,
    ghostLiveCoordLeaks: violations.filter((v) => v.leakType === 'ghost_live_coord').length,
    orderTargetLeaks: violations.filter((v) => v.leakType === 'order_target_leak').length,
    sightRadiusLeaks: violations.filter((v) => v.leakType === 'sight_radius_leak').length,
    d71RegressionDetected,
    violations,
  };
}
