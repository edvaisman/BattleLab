import { digestState } from '../../../digest.js';
import { SeededRng } from '../../../rng.js';
import {
  computeMultiFileConvoyPermits,
  stepEngineerConvoyRecovery,
  tryDispatchToAlternateFord,
} from './chokeRecovery.js';
import { diagnoseUnitDelay, recordDelayEvent } from './delayDiagnostics.js';
import { parseDrawableRoute } from './drawableRoute.js';
import {
  computeBridgePermits,
  computePassingLaneOffset,
  computeStaggeredDeparture,
  evaluateInfantryScreen,
  runMountedScoutRecon,
  selectFormationMode,
  shouldHoldAtRegroup,
  tryRerouteAroundBlockage,
} from './primitives.js';
import { checkLineOfSight, sampleTerrainEffects } from './terrainSight.js';
import {
  ALL_MOVEMENT_PRIMITIVES,
  createAllEnabledD63Features,
  createAllEnabledPrimitives,
  createDisabledD63Features,
  createDisabledPrimitives,
  createEmptyDelayBreakdown,
  DEFAULT_D63_RECOVERY_CONFIG,
  type D63Config,
  type D63Features,
  type D63Metrics,
  type D63RunResult,
  type D63UnitConfig,
  type D63UnitState,
  type DelayEvent,
  type DelayEventKind,
  type EngineerRecoveryJob,
  type MovementPrimitive,
  type ScenarioKind,
  type TerrainZone,
  type Vec2,
} from './types.js';

function dist(ax: number, az: number, bx: number, bz: number): number {
  return Math.hypot(bx - ax, bz - az);
}

export function buildDefaultArmyUnits(staggered: boolean): D63UnitConfig[] {
  const base: Array<{
    id: string;
    kind: D63UnitConfig['kind'];
    role: NonNullable<D63UnitConfig['role']>;
    size: number;
    baseSpeed: number;
    baseSightRange: number;
    startOffset: Vec2;
  }> = [
    { id: 'scout-1', kind: 'scout', role: 'scout', size: 12, baseSpeed: 5.0, baseSightRange: 95, startOffset: { x: 2, z: 14 } },
    { id: 'screen-1', kind: 'infantry', role: 'screen', size: 24, baseSpeed: 3.1, baseSightRange: 62, startOffset: { x: -2, z: 6 } },
    { id: 'inf-1', kind: 'infantry', role: 'main', size: 48, baseSpeed: 2.9, baseSightRange: 55, startOffset: { x: 0, z: 0 } },
    { id: 'convoy-1', kind: 'wagon', role: 'convoy', size: 18, baseSpeed: 2.2, baseSightRange: 45, startOffset: { x: 0, z: -8 } },
    { id: 'cav-1', kind: 'cavalry', role: 'main', size: 28, baseSpeed: 4.3, baseSightRange: 72, startOffset: { x: 4, z: -14 } },
    { id: 'inf-2', kind: 'infantry', role: 'main', size: 48, baseSpeed: 2.9, baseSightRange: 55, startOffset: { x: -3, z: -20 } },
  ];
  return base.map((u, idx) => ({
    ...u,
    departTick: computeStaggeredDeparture(idx, u.role, staggered),
  }));
}

export function buildD63Scenario(
  scenario: ScenarioKind,
  seed: number,
  overrides?: Partial<D63Config>,
): D63Config {
  const baseRoute = {
    id: `${scenario}-main`,
    label: `Main road (${scenario})`,
    waypoints: [
      { x: 0, z: -140 },
      { x: 0, z: -60 },
      { x: 0, z: 20 },
      { x: 0, z: 100 },
      { x: 0, z: 145 },
    ],
    sampleStep: 20,
  };

  const altRoute = {
    id: `${scenario}-bypass`,
    label: `East bypass / ford (${scenario})`,
    waypoints: [
      { x: 0, z: -140 },
      { x: 26, z: -70 },
      { x: 44, z: 0 },
      { x: 38, z: 75 },
      { x: 0, z: 145 },
    ],
    sampleStep: 20,
  };

  let zones: TerrainZone[] = [];
  let stopConvoyAtTick: number | undefined;
  let regroupPoint: Vec2 | undefined;

  if (scenario === 'clear_road') {
    zones = [
      { id: 'east-woods', kind: 'woodland', x: 48, z: 0, radiusX: 20, radiusZ: 35, intensity: 0.55, label: 'East flanking woods' },
      { id: 'gentle-rise', kind: 'gradient', x: 0, z: 45, radiusX: 16, radiusZ: 18, intensity: 0.25, label: 'Gentle road rise' },
    ];
    regroupPoint = { x: 0, z: 112 };
  } else if (scenario === 'choke_point') {
    zones = [
      { id: 'bridge-choke', kind: 'constriction', x: 0, z: 0, radiusX: 14, radiusZ: 24, intensity: 0.85, width: 9, label: 'Stone bridge choke' },
      { id: 'approach-mud', kind: 'mud', x: -2, z: -32, radiusX: 16, radiusZ: 16, intensity: 0.72, label: 'Churning bridge mud' },
      { id: 'west-woods', kind: 'woodland', x: -18, z: 18, radiusX: 18, radiusZ: 28, intensity: 0.78, label: 'West bank woods' },
      { id: 'far-ridge', kind: 'gradient', x: 0, z: 58, radiusX: 22, radiusZ: 16, intensity: 0.62, label: 'Far bank ridge' },
      { id: 'bypass-mud', kind: 'mud', x: 42, z: 10, radiusX: 14, radiusZ: 14, intensity: 0.4, label: 'Ford bank mud' },
    ];
    regroupPoint = { x: 0, z: 86 };
  } else {
    zones = [
      { id: 'cut-span', kind: 'road_cut', x: 0, z: 22, radiusX: 14, radiusZ: 16, intensity: 1.0, activeFromTick: 55, blocked: true, label: 'Collapsed culvert' },
      { id: 'road-woods', kind: 'woodland', x: 10, z: -12, radiusX: 16, radiusZ: 20, intensity: 0.65, label: 'Ambush copse' },
      { id: 'road-mud', kind: 'mud', x: 0, z: -48, radiusX: 12, radiusZ: 14, intensity: 0.55, label: 'Rain-soaked bend' },
      { id: 'bypass-ridge', kind: 'gradient', x: 42, z: 32, radiusX: 16, radiusZ: 18, intensity: 0.48, label: 'Bypass knoll' },
    ];
    stopConvoyAtTick = 50;
    regroupPoint = { x: 0, z: 118 };
  }

  return {
    enabled: true,
    seed,
    maxTicks: 900,
    dt: 0.25,
    primitives: createDisabledPrimitives(),
    d63Features: createDisabledD63Features(),
    recovery: { ...DEFAULT_D63_RECOVERY_CONFIG },
    route: baseRoute,
    alternateRoute: altRoute,
    zones,
    halfW: 180,
    halfD: 180,
    stopConvoyAtTick,
    regroupPoint,
    bridgeCapacity: 1,
    passingLaneOffset: 7.5,
    stragglerThreshold: 12,
    crowdingDistance: 7.5,
    ...overrides,
  };
}

function digestSimulation(
  units: readonly D63UnitState[],
  metrics: D63Metrics,
  seed: number,
  ticks: number,
): string {
  return digestState({
    tag: 'd63',
    seed,
    ticks,
    units: units.map((u) => ({
      id: u.id,
      x: Number(u.x.toFixed(3)),
      z: Number(u.z.toFixed(3)),
      fatigue: Number(u.fatigue.toFixed(4)),
      stragglers: u.stragglers,
      arrived: u.arrived,
      arrivalTick: u.arrivalTick,
      stoppages: u.stoppages,
      alt: u.usingAlternateRoute,
      ford: u.dispatchedToFord,
      rec: u.permanentlyRecovered,
    })),
    metrics,
  });
}

export function runD63Simulation(
  scenario: ScenarioKind,
  config: D63Config,
  label = 'run',
  unitDefs?: D63UnitConfig[],
): D63RunResult {
  const rng = new SeededRng(config.seed);
  const effectivePrimitives: Record<MovementPrimitive, boolean> = config.enabled
    ? { ...config.primitives }
    : createDisabledPrimitives();
  const effectiveD63: D63Features = config.enabled
    ? { ...config.d63Features }
    : createDisabledD63Features();
  const effectiveConfig: D63Config = {
    ...config,
    primitives: effectivePrimitives,
    d63Features: effectiveD63,
  };

  const validatedRoute = parseDrawableRoute(
    effectiveConfig.route,
    effectiveConfig.halfW,
    effectiveConfig.halfD,
    effectiveConfig.zones,
    2.9,
    effectiveConfig.dt,
  );
  const altValidated = effectiveConfig.alternateRoute
    ? parseDrawableRoute(
        effectiveConfig.alternateRoute,
        effectiveConfig.halfW,
        effectiveConfig.halfD,
        effectiveConfig.zones,
        2.9,
        effectiveConfig.dt,
      )
    : null;
  const altPoints = altValidated?.valid ? altValidated.waypoints : null;

  const defs = unitDefs ?? buildDefaultArmyUnits(effectivePrimitives.staggered_routes);
  const start = validatedRoute.waypoints[0] ?? { x: 0, z: -140 };
  const routeLen = Math.max(1, validatedRoute.totalLength);

  const units: D63UnitState[] = defs.map((d) => ({
    id: d.id,
    kind: d.kind,
    role: d.role ?? 'main',
    size: d.size,
    x: start.x + d.startOffset.x,
    z: start.z + d.startOffset.z,
    vx: 0,
    vz: 0,
    baseSpeed: d.baseSpeed,
    baseSightRange: d.baseSightRange,
    fatigue: 0,
    stragglers: 0,
    formation: 'column',
    waypointIndex: Math.min(1, Math.max(0, validatedRoute.waypoints.length - 1)),
    usingAlternateRoute: false,
    dispatchedToFord: false,
    routePoints: validatedRoute.waypoints.map((p) => ({ x: p.x, z: p.z })),
    departTick: d.departTick ?? 0,
    arrived: false,
    arrivalTick: null,
    haltedByScenario: false,
    permanentlyRecovered: false,
    stallTicks: 0,
    stoppages: 0,
    crowdingTicks: 0,
    lastSightRange: d.baseSightRange,
    lastSpeedMultiplier: 1.0,
    scheduledEtaTicks: Math.max(1, Math.ceil(routeLen / (d.baseSpeed * effectiveConfig.dt))) + (d.departTick ?? 0),
    knownBlockage: null,
    waitingForRegroup: false,
    regroupCompleted: false,
    bridgeHoldTicks: 0,
    consecutiveBridgeHoldTicks: 0,
    passingOffset: 0,
    lastProgressTick: d.departTick ?? 0,
    lastProgressX: start.x + d.startOffset.x,
    lastProgressZ: start.z + d.startOffset.z,
  }));

  const events: DelayEvent[] = [];
  const engineerJobs = new Map<string, EngineerRecoveryJob>();
  const unitBreakdowns: Record<string, Record<DelayEventKind, number>> = {};
  for (const u of units) unitBreakdowns[u.id] = createEmptyDelayBreakdown();
  const logDelay = (evt: DelayEvent) => {
    if (evt.delayTicks <= 0) return;
    const b = unitBreakdowns[evt.unitId];
    if (b) b[evt.kind] += evt.delayTicks;
    recordDelayEvent(events, evt, 512);
  };

  let reroutesTriggered = 0;
  let fordDispatches = 0;
  let bridgeHolds = 0;
  let passingOvertakes = 0;
  let transitions = 0;
  let regroupsCompleted = 0;
  let scoutDetections = 0;
  let screenBlocks = 0;
  let blockedFailures = 0;
  let engineerJobsCleared = 0;
  let engineerWorkTicks = 0;
  let engineerThreatTicks = 0;
  let engineerInterrupts = 0;

  let ticksExecuted = 0;
  for (let tick = 1; tick <= effectiveConfig.maxTicks; tick++) {
    ticksExecuted = tick;

    // Scenario-injected stopped convoy (road cut / breakdown after departure).
    if (effectiveConfig.stopConvoyAtTick !== undefined && tick === effectiveConfig.stopConvoyAtTick) {
      const convoy = units.find((u) => u.role === 'convoy' && !u.arrived && !u.permanentlyRecovered);
      if (convoy) {
        convoy.haltedByScenario = true;
        convoy.vx = 0;
        convoy.vz = 0;
        logDelay({
          tick,
          unitId: convoy.id,
          kind: 'stoppage',
          delayTicks: 20,
          x: convoy.x,
          z: convoy.z,
          detail: 'Convoy halted on main road after departure.',
        });
      }
    }

    // D63 Fix 2: Interruptible engineer recovery of halted convoys.
    if (effectiveD63.engineerConvoyRecovery) {
      const engRes = stepEngineerConvoyRecovery(
        units,
        engineerJobs,
        effectiveConfig.zones,
        altPoints,
        tick,
        effectiveConfig.recovery,
      );
      engineerWorkTicks += engRes.workTicksDelta;
      engineerThreatTicks += engRes.threatTicksDelta;
      engineerInterrupts += engRes.interruptDelta;
      for (const cleared of engRes.clearedThisTick) {
        engineerJobsCleared++;
        logDelay({
          tick,
          unitId: cleared.id,
          kind: 'engineer_recovery',
          delayTicks: Math.max(1, engineerJobs.get(cleared.id)?.workTicks ?? 1),
          x: cleared.x,
          z: cleared.z,
          detail: `Engineers cleared halted ${cleared.id}; resuming march${cleared.usingAlternateRoute ? ' via bypass' : ''}.`,
        });
      }
    }

    // 5. Mounted scouts recon broadcast.
    if (effectivePrimitives.mounted_scouts) {
      for (const scout of units) {
        const spotted = runMountedScoutRecon(scout, units, effectiveConfig.zones, tick);
        if (spotted) {
          let newlyNotified = false;
          for (const ally of units) {
            if (!ally.knownBlockage) {
              ally.knownBlockage = { ...spotted };
              newlyNotified = true;
            }
          }
          if (newlyNotified) scoutDetections++;
        }
      }
    }

    // 1. Bridge traffic permits (D63 multi-file priority scheduling vs D48 baseline).
    const permits = effectivePrimitives.bridge_traffic_control
      ? effectiveD63.multiFileConvoyScheduling
        ? computeMultiFileConvoyPermits(
            units,
            effectiveConfig.zones,
            tick,
            effectiveConfig.bridgeCapacity,
            effectiveConfig.recovery,
          )
        : computeBridgePermits(units, effectiveConfig.zones, tick, effectiveConfig.bridgeCapacity)
      : null;

    let allDone = true;
    for (const u of units) {
      if (u.arrived) continue;
      if (u.haltedByScenario) {
        if (effectiveD63.engineerConvoyRecovery) {
          allDone = false;
        }
        continue;
      }
      allDone = false;

      if (tick < u.departTick) continue;

      // 4. Infantry screen hazard buffer.
      if (effectivePrimitives.infantry_screens && u.role === 'screen') {
        const screenRes = evaluateInfantryScreen(u, units, effectiveConfig.zones, tick);
        if (screenRes.active) screenBlocks++;
      }

      // Own line-of-sight blockage detection.
      if (!u.knownBlockage) {
        for (const z of effectiveConfig.zones) {
          if (z.kind !== 'road_cut' || z.blocked === false || (z.activeFromTick ?? 0) > tick) continue;
          const los = checkLineOfSight(u.x, u.z, z.x, z.z, u.lastSightRange, effectiveConfig.zones, tick);
          if (los.visible) {
            u.knownBlockage = { x: z.x, z: z.z };
            break;
          }
        }
        if (!u.knownBlockage) {
          for (const other of units) {
            if (!other.haltedByScenario || other.arrived) continue;
            const los = checkLineOfSight(u.x, u.z, other.x, other.z, u.lastSightRange, effectiveConfig.zones, tick);
            if (los.visible) {
              u.knownBlockage = { x: other.x, z: other.z };
              break;
            }
          }
        }
      }

      // 8. Reroute around stopped convoy / road cut.
      if (effectivePrimitives.convoy_reroute && u.knownBlockage && !u.usingAlternateRoute) {
        const switched = tryRerouteAroundBlockage(u, effectiveConfig, altPoints);
        if (switched) {
          reroutesTriggered++;
          logDelay({
            tick,
            unitId: u.id,
            kind: 'convoy_reroute',
            delayTicks: 6,
            x: u.x,
            z: u.z,
            detail: `Switched to alternate bypass around blockage at (${u.knownBlockage.x.toFixed(0)}, ${u.knownBlockage.z.toFixed(0)}).`,
          });
        }
      }

      // Advance waypoint pointer.
      let target = u.routePoints[Math.min(u.waypointIndex, u.routePoints.length - 1)];
      if (dist(u.x, u.z, target.x, target.z) <= 10) {
        if (u.waypointIndex < u.routePoints.length - 1) {
          u.waypointIndex++;
          target = u.routePoints[u.waypointIndex];
        } else {
          u.arrived = true;
          u.arrivalTick = tick;
          u.vx = 0;
          u.vz = 0;
          continue;
        }
      }

      const rawDx = target.x - u.x;
      const rawDz = target.z - u.z;
      const rawD = Math.hypot(rawDx, rawDz) || 1;
      const dirX = rawDx / rawD;
      const dirZ = rawDz / rawD;

      const sample = sampleTerrainEffects(u.x, u.z, dirX, dirZ, u.kind, effectiveConfig.zones, tick);
      u.lastSightRange = u.baseSightRange * sample.sightRangeMultiplier;
      u.lastSpeedMultiplier = sample.speedMultiplier;

      // 6. Column-to-line transition.
      const nearConstriction = effectiveConfig.zones.some(
        (z) =>
          z.kind === 'constriction' &&
          (z.activeFromTick ?? 0) <= tick &&
          Math.abs(u.x - z.x) <= z.radiusX + 18 &&
          Math.abs(u.z - z.z) <= z.radiusZ + 26,
      );
      const nextMode = selectFormationMode(u, sample.inConstriction, nearConstriction, effectivePrimitives.column_to_line);
      if (nextMode !== u.formation) {
        u.formation = nextMode;
        transitions++;
        logDelay({
          tick,
          unitId: u.id,
          kind: 'column_transition',
          delayTicks: 2,
          x: u.x,
          z: u.z,
          detail: `Reformed to ${nextMode} for ${sample.inConstriction || nearConstriction ? 'constriction' : 'open ground'}.`,
        });
      }

      // 7. Regroup point hold (bounded during D63 choke recovery).
      const regroupCap =
        effectiveD63.dynamicAlternateFord || effectiveD63.multiFileConvoyScheduling
          ? effectiveConfig.recovery.regroupMaxWaitTicks
          : 90;
      if (shouldHoldAtRegroup(u, units, effectiveConfig.regroupPoint, effectivePrimitives.regroup_points, regroupCap)) {
        u.waitingForRegroup = true;
        u.bridgeHoldTicks++;
        u.vx = 0;
        u.vz = 0;
        u.fatigue = Math.max(0, u.fatigue - 0.002);
        logDelay({
          tick,
          unitId: u.id,
          kind: 'regroup_wait',
          delayTicks: 1,
          x: u.x,
          z: u.z,
          detail: 'Waiting briefly at regroup point for trailing column.',
        });
        continue;
      } else if (u.waitingForRegroup) {
        u.waitingForRegroup = false;
        u.regroupCompleted = true;
        regroupsCompleted++;
      }

      // 1. Bridge traffic control hold (with D63 Fix 1B dynamic alternate-ford dispatch).
      if (permits && !permits.has(u.id)) {
        u.bridgeHoldTicks++;
        u.consecutiveBridgeHoldTicks++;
        bridgeHolds++;

        if (effectiveD63.dynamicAlternateFord) {
          const dispatched = tryDispatchToAlternateFord(
            u,
            altPoints,
            effectiveConfig.zones,
            tick,
            effectiveConfig.recovery,
          );
          if (dispatched) {
            fordDispatches++;
            reroutesTriggered++;
            logDelay({
              tick,
              unitId: u.id,
              kind: 'ford_dispatch',
              delayTicks: 4,
              x: u.x,
              z: u.z,
              detail: `Bridge queue wait exceeded ${effectiveConfig.recovery.fordDispatchWaitThreshold} ticks; dispatched to parallel ford.`,
            });
            continue;
          }
        }

        u.vx = 0;
        u.vz = 0;
        u.stoppages++;
        logDelay({
          tick,
          unitId: u.id,
          kind: 'bridge_wait',
          delayTicks: 1,
          x: u.x,
          z: u.z,
          detail: 'Held at bridge approach by traffic control permit.',
        });
        continue;
      } else {
        u.consecutiveBridgeHoldTicks = 0;
      }

      // 3. Passing lanes.
      let laneTargetX = target.x;
      if (effectivePrimitives.passing_lanes) {
        const lane = computePassingLaneOffset(u, units, sample.inConstriction, effectiveConfig.passingLaneOffset);
        if (lane.overtaking && u.passingOffset === 0) {
          passingOvertakes++;
        }
        u.passingOffset = lane.offset;
        laneTargetX = target.x + lane.offset;
      } else {
        u.passingOffset = 0;
      }

      const steerDx = laneTargetX - u.x;
      const steerDz = target.z - u.z;
      const steerD = Math.hypot(steerDx, steerDz) || 1;
      const sdx = steerDx / steerD;
      const sdz = steerDz / steerD;

      // Crowding check with nearby units.
      let crowdNeighbors = 0;
      for (const other of units) {
        if (other.id === u.id || other.arrived) continue;
        const d = dist(u.x, u.z, other.x, other.z);
        if (d < effectiveConfig.crowdingDistance) {
          crowdNeighbors++;
        }
      }
      if (crowdNeighbors > 0) {
        u.crowdingTicks += crowdNeighbors;
        if (tick % 4 === 0) {
          logDelay({
            tick,
            unitId: u.id,
            kind: 'congestion',
            delayTicks: 1,
            x: u.x,
            z: u.z,
            detail: `Crowded by ${crowdNeighbors} nearby unit(s).`,
          });
        }
      }

      const blockedByUnit = !effectivePrimitives.passing_lanes
        ? units.some(
            (other) =>
              other.id !== u.id &&
              !other.arrived &&
              other.z > u.z + 0.5 &&
              other.z - u.z < 12 &&
              Math.abs(other.x - u.x) < 6 &&
              (other.haltedByScenario || Math.hypot(other.vx, other.vz) < 0.25),
          )
        : false;

      if (blockedByUnit) {
        u.vx = 0;
        u.vz = 0;
        u.stoppages++;
        u.stallTicks++;
        logDelay({
          tick,
          unitId: u.id,
          kind: 'stoppage',
          delayTicks: 1,
          x: u.x,
          z: u.z,
          detail: 'Blocked directly behind stationary/slow unit with no passing lane.',
        });
        continue;
      }

      const crowdPenalty = Math.max(0.28, 1 - crowdNeighbors * 0.26);
      const fatiguePenalty = u.fatigue > 0.5 ? Math.max(0.62, 1 - (u.fatigue - 0.5) * 0.65) : 1.0;
      const formMul = u.formation === 'line' ? 0.96 : u.formation === 'screen' ? 0.94 : 1.0;
      const moveSpeed = u.baseSpeed * sample.speedMultiplier * crowdPenalty * fatiguePenalty * formMul;

      const candX = Math.max(
        -effectiveConfig.halfW + 4,
        Math.min(effectiveConfig.halfW - 4, u.x + sdx * moveSpeed * effectiveConfig.dt),
      );
      const candZ = Math.max(
        -effectiveConfig.halfD + 4,
        Math.min(effectiveConfig.halfD - 4, u.z + sdz * moveSpeed * effectiveConfig.dt),
      );
      const nextSample = sampleTerrainEffects(candX, candZ, sdx, sdz, u.kind, effectiveConfig.zones, tick);

      if (nextSample.isBlocked) {
        u.vx = 0;
        u.vz = 0;
        u.stoppages++;
        u.stallTicks++;
        blockedFailures++;
        logDelay({
          tick,
          unitId: u.id,
          kind: 'road_cut',
          delayTicks: 1,
          x: u.x,
          z: u.z,
          detail: 'Stopped at impassable road cut with no active bypass.',
        });
        continue;
      }

      u.vx = sdx * moveSpeed;
      u.vz = sdz * moveSpeed;
      u.x = candX;
      u.z = candZ;

      const fatigueRate = 0.0014 * sample.fatigueMultiplier * (1 + crowdNeighbors * 0.12);
      u.fatigue = Math.min(1, u.fatigue + fatigueRate);

      if (tick % 10 === 0) {
        if (sample.inMud) {
          logDelay({ tick, unitId: u.id, kind: 'mud', delayTicks: 2, x: u.x, z: u.z, detail: 'Slowed by mud footing.' });
        }
        if (sample.inWoodland) {
          logDelay({ tick, unitId: u.id, kind: 'woodland', delayTicks: 1, x: u.x, z: u.z, detail: 'Slowed & sight-limited by woodland.' });
        }
        if (sample.inGradient) {
          logDelay({ tick, unitId: u.id, kind: 'gradient', delayTicks: 2, x: u.x, z: u.z, detail: 'Slowed by steep gradient.' });
        }
        if (sample.inConstriction) {
          logDelay({ tick, unitId: u.id, kind: 'constriction', delayTicks: 2, x: u.x, z: u.z, detail: 'Compressed inside narrow choke/bridge.' });
        }
        if (u.fatigue > 0.65) {
          logDelay({ tick, unitId: u.id, kind: 'fatigue', delayTicks: 1, x: u.x, z: u.z, detail: 'High exhaustion reducing pace.' });
        }
      }

      const stragglerChance =
        (sample.stragglerRisk * 0.04 + (crowdNeighbors > 0 ? 0.025 : 0) + (u.fatigue > 0.45 ? 0.03 : 0)) *
        (effectivePrimitives.regroup_points ? 0.55 : 1.0) *
        (effectivePrimitives.column_to_line ? 0.85 : 1.0);
      if (rng.next() < stragglerChance && u.stragglers < u.size) {
        u.stragglers++;
      }

      const progress = dist(u.x, u.z, u.lastProgressX, u.lastProgressZ);
      if (progress >= 2.0) {
        u.lastProgressX = u.x;
        u.lastProgressZ = u.z;
        u.lastProgressTick = tick;
      } else if (tick - u.lastProgressTick >= 35) {
        u.stoppages++;
        u.lastProgressTick = tick;
        logDelay({
          tick,
          unitId: u.id,
          kind: 'stoppage',
          delayTicks: 5,
          x: u.x,
          z: u.z,
          detail: 'Silent stall detected (<2m progress in 35 ticks).',
        });
      }
    }

    if (allDone) break;
  }

  const arrivedUnits = units.filter((u) => u.arrived);
  const stoppages = units.reduce((sum, u) => sum + u.stoppages, 0);
  const stragglers = units.reduce((sum, u) => sum + u.stragglers, 0);
  const crowding = units.reduce((sum, u) => sum + u.crowdingTicks, 0);
  const avgFatigue = units.reduce((sum, u) => sum + u.fatigue, 0) / Math.max(1, units.length);
  const success = arrivedUnits.length / Math.max(1, units.length);
  const avgArrivalTick =
    arrivedUnits.length > 0
      ? arrivedUnits.reduce((sum, u) => sum + (u.arrivalTick ?? 0), 0) / arrivedUnits.length
      : null;

  const delayReports = units.map((u) => diagnoseUnitDelay(u, events, effectiveConfig.maxTicks, unitBreakdowns[u.id]));
  const maxLateTicks = delayReports.reduce((m, r) => Math.max(m, r.lateByTicks), 0);

  const metrics: D63Metrics = {
    stoppages,
    stragglers,
    crowding,
    fatigue: Number(avgFatigue.toFixed(4)),
    success: Number(success.toFixed(4)),
    allArrived: arrivedUnits.length === units.length,
    avgArrivalTick: avgArrivalTick !== null ? Number(avgArrivalTick.toFixed(2)) : null,
    maxLateTicks,
    reroutesTriggered,
    fordDispatches,
    bridgeHolds,
    passingOvertakes,
    transitions,
    regroupsCompleted,
    scoutDetections,
    screenBlocks,
    blockedFailures,
    engineerJobsCleared,
    engineerWorkTicks,
    engineerThreatTicks,
    engineerInterrupts,
  };

  const enabledPrimitives = ALL_MOVEMENT_PRIMITIVES.filter((p) => effectivePrimitives[p]);
  const digest = digestSimulation(units, metrics, effectiveConfig.seed, ticksExecuted);

  return {
    label,
    scenario,
    seed: effectiveConfig.seed,
    digest,
    metrics,
    enabledPrimitives,
    d63Features: { ...effectiveD63 },
    delayReports,
    engineerJobs: Array.from(engineerJobs.values()),
    route: validatedRoute,
    ticksExecuted,
  };
}

/**
 * Convenience helper to run D48 baseline (all 8 primitives ON, D63 OFF) vs
 * D63 recovered (all 8 primitives ON, D63 ON) on the same scenario & seed.
 */
export function runD63BeforeAfter(
  scenario: ScenarioKind,
  seed: number,
  recoveryOverrides?: Partial<D63Config['recovery']>,
): { before: D63RunResult; after: D63RunResult } {
  const beforeCfg = buildD63Scenario(scenario, seed, {
    enabled: true,
    primitives: createAllEnabledPrimitives(),
    d63Features: createDisabledD63Features(),
    recovery: { ...DEFAULT_D63_RECOVERY_CONFIG, ...recoveryOverrides },
  });
  const afterCfg = buildD63Scenario(scenario, seed, {
    enabled: true,
    primitives: createAllEnabledPrimitives(),
    d63Features: createAllEnabledD63Features(),
    recovery: { ...DEFAULT_D63_RECOVERY_CONFIG, ...recoveryOverrides },
  });
  return {
    before: runD63Simulation(scenario, beforeCfg, 'd48_baseline'),
    after: runD63Simulation(scenario, afterCfg, 'd63_recovered'),
  };
}
