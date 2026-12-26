import { DEFAULT_ASSUMPTIONS, type ScenarioV1 } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../BattleSimulation.js';
import { FIXED_DT, LifecycleState, unpackLifecycle } from '../../types.js';
import { auditConservation } from '../s3/reliability/redTeam.js';
import {
  auditSupplyConservation,
  createInitialBridgeState,
  createInitialSupplyLedger,
  stepBridgeAndLogistics,
  totalSupplyDelivered,
  totalSupplySpawned,
} from '../d112_stochastic_division_stress/logistics.js';
import { D112DownedRescueController } from '../d112_stochastic_division_stress/rescue.js';
import {
  buildScheduledDays,
  generateD112SeedSchedule,
} from '../d112_stochastic_division_stress/schedule.js';
import type {
  D112DayResult,
  D112DaySpec,
  D112RefusalEvent,
  D112RescueEvent,
  D112RosterLedger,
} from '../d112_stochastic_division_stress/types.js';
import {
  canonicalStringify,
  createSignedCheckpoint,
  fnv1a64Hex,
  parseAndValidateCheckpoint,
  validateCheckpointObject,
} from './checkpoint.js';
import { D120CampaignNeuralController, assertD120Seed } from './neuralController.js';
import {
  D120_CHECKPOINT_SCHEMA_VERSION,
  D120_DELIVERY_ID,
  D120_INITIAL_BLUE_ROSTER,
  D120_INITIAL_ENEMY_PER_DAY,
  type D120CampaignCheckpoint,
  type D120CampaignConfig,
  type D120CampaignResult,
  type D120ComponentDigests,
} from './types.js';

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function readMemoryUsage(): { rss: number; heapUsed: number } {
  const proc = (
    globalThis as { process?: { memoryUsage?: () => { rss: number; heapUsed: number } } }
  ).process;
  if (proc && typeof proc.memoryUsage === 'function') {
    const m = proc.memoryUsage();
    return { rss: m.rss, heapUsed: m.heapUsed };
  }
  return { rss: 0, heapUsed: 0 };
}

function cloneBoundary<T>(value: T): T {
  return structuredClone(value);
}

function computePercentile(samples: number[], p: number): number {
  if (samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(3));
}

function splitCounts(total: number, parts: number): number[] {
  const safeTotal = Math.max(0, total);
  const base = Math.floor(safeTotal / parts);
  let rem = safeTotal - base * parts;
  const out: number[] = [];
  for (let i = 0; i < parts; i++) {
    out.push(base + (rem > 0 ? 1 : 0));
    if (rem > 0) rem--;
  }
  return out;
}

function buildDayScenario(
  day: D112DaySpec,
  blueCount: number,
  enemyCount: number,
  seed: number,
): ScenarioV1 {
  const safeBlue = Math.max(18, blueCount);
  const safeEnemy = Math.max(18, enemyCount);
  const daySeed = seed + day.dayNumber * 17;
  const formations: ScenarioV1['formations'] = [];
  const spreadZ = 220;

  const addSide = (armyId: 0 | 1, total: number) => {
    const dir = armyId === 0 ? -1 : 1;
    const facing = armyId === 0 ? Math.PI / 2 : -Math.PI / 2;
    const prefix = armyId === 0 ? 'b' : 'r';
    const infTotal = Math.floor(total * 0.56);
    const archTotal = Math.floor(total * 0.28);
    const cavTotal = total - infTotal - archTotal;
    const infCounts = splitCounts(infTotal, 3);
    const archCounts = splitCounts(archTotal, 2);

    for (let i = 0; i < 3; i++) {
      const z = -spreadZ / 2 + (spreadZ / 2) * i;
      formations.push({
        id: `${prefix}_inf_${i}`,
        name: `${armyId === 0 ? 'Blue' : 'Red'} Infantry Cohort ${i + 1}`,
        armyId,
        unitType: 'sword_cohort',
        count: Math.max(1, infCounts[i]),
        x: dir * day.xOffsetMeters,
        z,
        facing,
        shape: 'line',
        stance: 'charge',
      });
    }

    for (let i = 0; i < 2; i++) {
      const z = -spreadZ * 0.28 + spreadZ * 0.56 * i;
      formations.push({
        id: `${prefix}_arch_${i}`,
        name: `${armyId === 0 ? 'Blue' : 'Red'} Archers ${i + 1}`,
        armyId,
        unitType: 'archers',
        count: Math.max(1, archCounts[i]),
        x: dir * (day.xOffsetMeters + 22),
        z,
        facing,
        shape: 'line',
        stance: 'skirmish',
      });
    }

    formations.push({
      id: `${prefix}_cav_0`,
      name: `${armyId === 0 ? 'Blue' : 'Red'} Cavalry Wing`,
      armyId,
      unitType: 'cavalry',
      count: Math.max(1, cavTotal),
      x: dir * (day.xOffsetMeters + 14),
      z: spreadZ * 0.72,
      facing,
      shape: 'wedge',
      stance: 'charge',
    });
  };

  addSide(0, safeBlue);
  addSide(1, safeEnemy);

  return {
    schemaVersion: 1,
    id: `d120_${day.id}_${seed}`,
    name: `D120 ${day.label}`,
    description: `BattleLab Delivery 120 10,000-soldier division crash-recovery audit (${day.label})`,
    era: 'medieval',
    seed: daySeed,
    terrain: {
      preset: day.terrainPreset,
      size: 'large',
      seed: daySeed % 99_999,
      hillHeight: day.hillHeight,
      forestDensity: day.forestDensity,
      riverWidth: day.riverWidth,
      fortificationStrength: day.fortificationStrength,
    },
    armies: [
      {
        id: 0,
        name: 'Blue Combined-Ops Division',
        factionId: 'high_medieval',
        primaryColor: '#2563eb',
        secondaryColor: '#bfdbfe',
      },
      {
        id: 1,
        name: 'Red Nemesis Division',
        factionId: 'steppe_nomads',
        primaryColor: '#dc2626',
        secondaryColor: '#fecaca',
      },
    ],
    formations,
    assumptions: { ...DEFAULT_ASSUMPTIONS },
  };
}

function applyDayConditioning(
  sim: BattleSimulation,
  day: D112DaySpec,
  seed: number,
  carrySupplyRatio: number,
  opponentMode: D120CampaignConfig['opponentMode'],
): void {
  const supplyMod = 0.08 * Math.min(1, Math.max(0, carrySupplyRatio));
  const span = Math.max(0.01, day.baseStaminaMax - day.baseStaminaMin);
  let state = ((seed + day.dayNumber * 101) ^ 0x5f3759df) >>> 0;
  for (let i = 0; i < sim.agentCount; i++) {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    const u = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    sim.stamina[i] = Math.min(1, day.baseStaminaMin + u * span + supplyMod);
  }

  for (let i = 0; i < sim.formations.length; i++) {
    const f = sim.formations[i];
    const nemesisBoost = f.armyId === 1 && opponentMode === 'neural_nemesis' ? 0.05 : 0;
    f.avgStamina = Math.min(
      1,
      (day.baseStaminaMin + day.baseStaminaMax) * 0.5 + supplyMod + nemesisBoost,
    );
    f.cohesion = Math.min(1, day.baseCohesion + supplyMod * 0.8 + nemesisBoost);
    f.morale = day.baseMorale + (f.armyId === 1 && opponentMode === 'neural_nemesis' ? 3 : 0);
    f.recentDeathsEma = Math.max(2, f.initialCount * 0.06);
  }
}

function checkSpatialAndDead(sim: BattleSimulation): {
  nonFinite: number;
  outOfBounds: number;
  trueDead: number;
} {
  const kin = sim.kinematicsA;
  const halfW = sim.terrain.halfW + 0.05;
  const halfD = sim.terrain.halfD + 0.05;
  let nonFinite = 0;
  let outOfBounds = 0;
  let trueDead = 0;

  for (let i = 0; i < sim.agentCount; i++) {
    const i4 = i * 4;
    const x = kin[i4];
    const z = kin[i4 + 1];
    const vx = kin[i4 + 2];
    const vz = kin[i4 + 3];
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(vx) || !Number.isFinite(vz)) {
      nonFinite++;
    } else if (Math.abs(x) > halfW || Math.abs(z) > halfD) {
      outOfBounds++;
    }
    const life = unpackLifecycle(sim.identityPacked[i]);
    if (life > LifecycleState.ROUTING && life !== LifecycleState.WITHDRAWN) {
      trueDead++;
    }
  }
  return { nonFinite, outOfBounds, trueDead };
}

function armyDeathsAndAlive(sim: BattleSimulation, armyId: 0 | 1): { alive: number; deaths: number } {
  let alive = 0;
  let deaths = 0;
  for (let i = 0; i < sim.formations.length; i++) {
    const f = sim.formations[i];
    if (f.armyId !== armyId) continue;
    alive += f.aliveCount;
    deaths += f.deaths;
  }
  return { alive, deaths };
}

/**
 * Runs a 4-day 10,000-soldier division campaign (5,000 vs 5,000) on attention_memory_v3 + MLP v4 + rescue + bridge arbitration,
 * supporting mid-campaign checkpoint save (`stopAfterDay`) and crash-recovery resume (`resumeFromCheckpoint`).
 */
export function runD120DivisionCampaign(rawConfig: D120CampaignConfig): D120CampaignResult {
  const config = rawConfig.useStructuredCloneHandoff ? cloneBoundary(rawConfig) : rawConfig;
  const split = assertD120Seed(config.seed);

  let validatedCheckpoint: D120CampaignCheckpoint | null = null;
  if (config.resumeFromCheckpoint !== undefined) {
    const vr =
      typeof config.resumeFromCheckpoint === 'string'
        ? parseAndValidateCheckpoint(config.resumeFromCheckpoint)
        : validateCheckpointObject(config.resumeFromCheckpoint);
    if (!vr.ok) {
      throw new Error(`D120 checkpoint validation failed [${vr.code}]: ${vr.message}`);
    }
    validatedCheckpoint = vr.checkpoint;
    if (validatedCheckpoint.seed !== config.seed) {
      throw new Error(
        `D120 checkpoint seed mismatch: checkpoint=${validatedCheckpoint.seed}, config=${config.seed}`,
      );
    }
    if (validatedCheckpoint.opponentMode !== config.opponentMode) {
      throw new Error('D120 checkpoint opponentMode mismatch');
    }
    if (validatedCheckpoint.friendlyOpsMode !== config.friendlyOpsMode) {
      throw new Error('D120 checkpoint friendlyOpsMode mismatch');
    }
  }

  const initialBlueRoster =
    validatedCheckpoint?.initialBlueRoster ?? config.initialBlueRoster ?? D120_INITIAL_BLUE_ROSTER;
  const enemyPerDay =
    validatedCheckpoint?.enemyPerDay ?? config.enemyPerDay ?? D120_INITIAL_ENEMY_PER_DAY;

  const schedule = generateD112SeedSchedule(config.seed);
  if (validatedCheckpoint && validatedCheckpoint.scheduleDigest !== schedule.scheduleDigest) {
    throw new Error('D120 checkpoint scheduleDigest mismatch');
  }
  const scheduledDays = buildScheduledDays(schedule).map((d) => ({
    ...d,
    enemyInitialCount: enemyPerDay,
  }));

  const controller = new D120CampaignNeuralController({
    seed: config.seed,
    opponentMode: config.opponentMode,
    friendlyOpsMode: config.friendlyOpsMode,
  });
  const meta = controller.getMetadata();

  if (validatedCheckpoint) {
    controller.importState(validatedCheckpoint.controllerState);
  }

  const campaignStartMs = nowMs();
  let peakRssBytes = readMemoryUsage().rss;
  let peakHeapUsedBytes = readMemoryUsage().heapUsed;

  let roster: D112RosterLedger = validatedCheckpoint
    ? cloneBoundary(validatedCheckpoint.roster)
    : {
        initialRoster: initialBlueRoster,
        alive: initialBlueRoster,
        killed: 0,
        wounded: 0,
        evacuated: 0,
        rescuedCumulative: 0,
        downsCumulative: 0,
        bleedoutKiaCumulative: 0,
        conservationDrift: 0,
      };

  let bridge = validatedCheckpoint
    ? cloneBoundary(validatedCheckpoint.bridge)
    : createInitialBridgeState(schedule.bridgeRepairTarget);
  let supply = validatedCheckpoint
    ? cloneBoundary(validatedCheckpoint.supply)
    : createInitialSupplyLedger();
  const dayResults: D112DayResult[] = validatedCheckpoint
    ? cloneBoundary(validatedCheckpoint.dayResults)
    : [];
  const refusalEventsSample: D112RefusalEvent[] = validatedCheckpoint
    ? cloneBoundary(validatedCheckpoint.refusalEventsSample)
    : [];
  const rescueEventsSample: D112RescueEvent[] = validatedCheckpoint
    ? cloneBoundary(validatedCheckpoint.rescueEventsSample)
    : [];
  const allTickDurationsMs: number[] = [];

  const acc = validatedCheckpoint
    ? cloneBoundary(validatedCheckpoint.accumulators)
    : {
        totalTicks: 0,
        totalDecisions: 0,
        totalRefusals: 0,
        totalDowns: 0,
        totalRescues: 0,
        totalEvacuations: 0,
        totalBleedoutKia: 0,
        maxRosterDrift: 0,
        maxSupplyDrift: 0,
        totalSimConservationViolations: 0,
        totalTrueDeadViolations: 0,
        totalNonFiniteViolations: 0,
        totalOutOfBoundsViolations: 0,
        totalFogLeakViolations: 0,
        totalBridgeDeadlockTicks: 0,
        peakTotalSoldiersOnField: 0,
      };

  let totalTickTimeMs = 0;
  let maxTickMs = 0;
  const startDay = validatedCheckpoint ? validatedCheckpoint.completedDay + 1 : 1;
  const endDay = config.stopAfterDay ?? 4;
  let emittedCheckpoint: D120CampaignCheckpoint | null = null;

  for (const day of scheduledDays) {
    if (day.dayNumber < startDay) continue;
    if (day.dayNumber > endDay) break;

    if (config.useStructuredCloneHandoff) {
      roster = cloneBoundary(roster);
      bridge = cloneBoundary(bridge);
      supply = cloneBoundary(supply);
      controller.importState(cloneBoundary(controller.exportState()));
    }

    const blueStartDeployable = Math.max(0, roster.alive);
    const builtScenario = buildDayScenario(
      day,
      Math.max(18, blueStartDeployable),
      day.enemyInitialCount,
      config.seed,
    );
    const scenario = config.useStructuredCloneHandoff ? cloneBoundary(builtScenario) : builtScenario;
    const sim = BattleSimulation.forV4(scenario);
    const carrySupplyRatio = totalSupplyDelivered(supply) / Math.max(1, totalSupplySpawned(supply));
    applyDayConditioning(sim, day, config.seed, carrySupplyRatio, config.opponentMode);

    const rescueCtrl = new D112DownedRescueController(
      schedule.bleedoutLimitTicks,
      schedule.evacModulus,
    );
    const blueStartStats = armyDeathsAndAlive(sim, 0);
    const enemyStartStats = armyDeathsAndAlive(sim, 1);
    const totalLiveSoldiersStart = blueStartStats.alive + enemyStartStats.alive;
    if (totalLiveSoldiersStart > acc.peakTotalSoldiersOnField) {
      acc.peakTotalSoldiersOnField = totalLiveSoldiersStart;
    }

    const dayStartMs = nowMs();
    const dayTickDurationsMs: number[] = [];
    let dayTickTimeMs = 0;
    let dayMaxTickMs = 0;
    let downsThisDay = 0;
    let rescuesThisDay = 0;
    let evacuationsThisDay = 0;
    let bleedoutKiaThisDay = 0;
    let refusalsThisDay = 0;
    let decisionsThisDay = 0;
    let bridgeDeadlockThisDay = 0;
    let supplyDeliveredThisDay = 0;
    let supplyConsumedThisDay = 0;
    let supplyLostThisDay = 0;
    let supplyDriftThisDay = 0;
    let simConsViolationsDay = 0;
    let trueDeadViolationsDay = 0;
    let nonFiniteDay = 0;
    let oobDay = 0;
    let fogLeakDay = 0;

    for (let t = 1; t <= day.ticks; t++) {
      const t0 = nowMs();
      sim.step(FIXED_DT);
      const tDt = nowMs() - t0;
      dayTickDurationsMs.push(tDt);
      allTickDurationsMs.push(tDt);
      dayTickTimeMs += tDt;
      totalTickTimeMs += tDt;
      if (tDt > dayMaxTickMs) dayMaxTickMs = tDt;
      if (tDt > maxTickMs) maxTickMs = tDt;
      acc.totalTicks++;

      const dec = controller.maybeDecideAndApply(sim, day);
      decisionsThisDay += dec.decisions;
      refusalsThisDay += dec.refusals;
      fogLeakDay += dec.fogLeakViolations;
      if (refusalEventsSample.length < 24 && dec.refusalEvents.length > 0) {
        for (const ev of dec.refusalEvents) {
          if (refusalEventsSample.length < 24) refusalEventsSample.push(ev);
        }
      }

      const enemyNow = armyDeathsAndAlive(sim, 1);
      const blueNow = armyDeathsAndAlive(sim, 0);
      const enemyPressureRatio = Math.min(
        1,
        enemyNow.alive / Math.max(1, blueNow.alive + enemyNow.alive),
      );

      const logOut = stepBridgeAndLogistics(
        bridge,
        supply,
        day,
        schedule,
        t,
        config.friendlyOpsMode,
        enemyPressureRatio,
      );
      supplyDeliveredThisDay += logOut.deliveredDelta;
      supplyConsumedThisDay += logOut.consumedDelta;
      supplyLostThisDay += logOut.lostDelta;
      bridgeDeadlockThisDay += logOut.deadlockTickDelta;
      if (logOut.supplyDriftMax > supplyDriftThisDay) supplyDriftThisDay = logOut.supplyDriftMax;

      const rescueOut = rescueCtrl.step(sim, day, supply, config.friendlyOpsMode);
      downsThisDay += rescueOut.newDowns;
      rescuesThisDay += rescueOut.rescuedCount;
      evacuationsThisDay += rescueOut.evacuatedCount;
      bleedoutKiaThisDay += rescueOut.bleedoutKiaCount;
      if (rescueEventsSample.length < 24 && rescueOut.events.length > 0) {
        for (const ev of rescueOut.events) {
          if (rescueEventsSample.length < 24) rescueEventsSample.push(ev);
        }
      }

      if (t % 15 === 0 || t === day.ticks) {
        const consAudit = auditConservation(sim);
        if (!consAudit.ok) {
          simConsViolationsDay += consAudit.violations.length;
        }
        const sp = checkSpatialAndDead(sim);
        trueDeadViolationsDay += sp.trueDead;
        nonFiniteDay += sp.nonFinite;
        oobDay += sp.outOfBounds;
      }
    }

    const mem = readMemoryUsage();
    if (mem.rss > peakRssBytes) peakRssBytes = mem.rss;
    if (mem.heapUsed > peakHeapUsedBytes) peakHeapUsedBytes = mem.heapUsed;

    const blueEndStats = armyDeathsAndAlive(sim, 0);
    const enemyEndStats = armyDeathsAndAlive(sim, 1);
    const simDeathsRaw = blueEndStats.deaths;

    const killedThisDay = Math.min(roster.alive, simDeathsRaw);
    roster.alive -= killedThisDay;
    roster.killed += killedThisDay;

    const evacActual = Math.min(roster.alive, evacuationsThisDay);
    roster.alive -= evacActual;
    roster.evacuated += evacActual;

    const bleedoutBeyondDeaths = Math.min(roster.alive, Math.max(0, bleedoutKiaThisDay));
    roster.alive -= bleedoutBeyondDeaths;
    roster.wounded += bleedoutBeyondDeaths;

    roster.rescuedCumulative += rescuesThisDay;
    roster.downsCumulative += downsThisDay;
    roster.bleedoutKiaCumulative += bleedoutKiaThisDay;

    const accounted = roster.alive + roster.killed + roster.wounded + roster.evacuated;
    roster.conservationDrift = Math.abs(roster.initialRoster - accounted);
    if (roster.conservationDrift > acc.maxRosterDrift) acc.maxRosterDrift = roster.conservationDrift;
    if (supplyDriftThisDay > acc.maxSupplyDrift) acc.maxSupplyDrift = supplyDriftThisDay;

    const finalSupplyDrift = auditSupplyConservation(supply);
    if (finalSupplyDrift > acc.maxSupplyDrift) acc.maxSupplyDrift = finalSupplyDrift;

    acc.totalDecisions += decisionsThisDay;
    acc.totalRefusals += refusalsThisDay;
    acc.totalDowns += downsThisDay;
    acc.totalRescues += rescuesThisDay;
    acc.totalEvacuations += evacActual;
    acc.totalBleedoutKia += bleedoutKiaThisDay;
    acc.totalSimConservationViolations += simConsViolationsDay;
    acc.totalTrueDeadViolations += trueDeadViolationsDay;
    acc.totalNonFiniteViolations += nonFiniteDay;
    acc.totalOutOfBoundsViolations += oobDay;
    acc.totalFogLeakViolations += fogLeakDay;
    acc.totalBridgeDeadlockTicks += bridgeDeadlockThisDay;

    const dayElapsedMs = Number((nowMs() - dayStartMs).toFixed(2));
    const dayDigest = fnv1a64Hex(
      [
        config.seed,
        schedule.scheduleDigest,
        meta.commanderWeightDigest,
        config.opponentMode,
        config.friendlyOpsMode,
        day.dayNumber,
        blueEndStats.alive,
        blueEndStats.deaths,
        enemyEndStats.alive,
        enemyEndStats.deaths,
        roster.alive,
        roster.killed,
        roster.wounded,
        roster.evacuated,
        rescuesThisDay,
        refusalsThisDay,
        bridge.status,
        bridge.repairProgress,
        bridge.deadlockTicks,
        supply.ammo.delivered,
        supply.medkits.consumed,
      ].join('|'),
    );

    dayResults.push({
      dayNumber: day.dayNumber,
      dayId: day.id,
      terrainPreset: day.terrainPreset,
      ticksRun: day.ticks,
      dailyAmbushTick: day.dailyAmbushTick,
      ambushDownTarget: day.ambushDownTarget,
      dailyDemolitionTick: day.dailyDemolitionTick,
      decisionIntervalTicks: day.decisionIntervalTicks,
      blueStartAlive: blueStartStats.alive,
      blueEndAlive: blueEndStats.alive,
      blueSimDeaths: blueEndStats.deaths,
      enemyStartAlive: enemyStartStats.alive,
      enemyEndAlive: enemyEndStats.alive,
      enemySimDeaths: enemyEndStats.deaths,
      totalLiveSoldiersStart,
      downsThisDay,
      rescuesThisDay,
      evacuationsThisDay: evacActual,
      bleedoutKiaThisDay,
      refusalsThisDay,
      decisionsThisDay,
      bridgeStatusEnd: bridge.status,
      bridgeDeadlockTicksThisDay: bridgeDeadlockThisDay,
      bridgePermanentlyCleared: bridge.permanentlyCleared,
      supplyDeliveredThisDay,
      supplyConsumedThisDay,
      supplyLostThisDay,
      supplyDriftMax: Math.max(supplyDriftThisDay, finalSupplyDrift),
      rosterDrift: roster.conservationDrift,
      simConservationViolations: simConsViolationsDay,
      trueDeadViolations: trueDeadViolationsDay,
      nonFiniteViolations: nonFiniteDay,
      outOfBoundsViolations: oobDay,
      fogLeakViolations: fogLeakDay,
      dayElapsedMs,
      meanTickMs: Number((dayTickTimeMs / Math.max(1, day.ticks)).toFixed(3)),
      p95TickMs: computePercentile(dayTickDurationsMs, 95),
      maxTickMs: Number(dayMaxTickMs.toFixed(3)),
      dayDigest,
      rosterAfterDay: { ...roster },
    });

    if (config.stopAfterDay === day.dayNumber) {
      emittedCheckpoint = createSignedCheckpoint({
        schemaVersion: D120_CHECKPOINT_SCHEMA_VERSION,
        delivery: D120_DELIVERY_ID,
        seed: config.seed,
        completedDay: day.dayNumber,
        opponentMode: config.opponentMode,
        friendlyOpsMode: config.friendlyOpsMode,
        initialBlueRoster,
        enemyPerDay,
        scheduleDigest: schedule.scheduleDigest,
        commanderWeightDigest: meta.commanderWeightDigest,
        refusalGateCheckpointSha256: meta.refusalGateCheckpointSha256,
        roster: cloneBoundary(roster),
        bridge: cloneBoundary(bridge),
        supply: cloneBoundary(supply),
        controllerState: controller.exportState(),
        dayResults: cloneBoundary(dayResults),
        refusalEventsSample: cloneBoundary(refusalEventsSample),
        rescueEventsSample: cloneBoundary(rescueEventsSample),
        accumulators: cloneBoundary(acc),
      });
    }
  }

  const elapsedMs = Number((nowMs() - campaignStartMs).toFixed(2));
  const veteranSurvivalRate = Number((roster.alive / Math.max(1, roster.initialRoster)).toFixed(4));
  const veteranSurvivalPct = Number((veteranSurvivalRate * 100).toFixed(2));
  const supplyDeliveryRatio = Number(
    (totalSupplyDelivered(supply) / Math.max(1, totalSupplySpawned(supply))).toFixed(4),
  );

  const digests: D120ComponentDigests = {
    roster: fnv1a64Hex(canonicalStringify(roster)),
    supply: fnv1a64Hex(canonicalStringify(supply)),
    bridge: fnv1a64Hex(canonicalStringify(bridge)),
    refusals: fnv1a64Hex(canonicalStringify(refusalEventsSample)),
    rescues: fnv1a64Hex(canonicalStringify(rescueEventsSample)),
    campaign: fnv1a64Hex(dayResults.map((d) => d.dayDigest).join(':')),
  };

  const result: D120CampaignResult = {
    seed: config.seed,
    split,
    opponentMode: config.opponentMode,
    friendlyOpsMode: config.friendlyOpsMode,
    schedule,
    scheduleDigest: schedule.scheduleDigest,
    initialBlueRoster,
    enemyPerDay,
    peakTotalSoldiersOnField: acc.peakTotalSoldiersOnField,
    stoppedAfterDay: config.stopAfterDay ?? null,
    resumedFromDay: validatedCheckpoint ? validatedCheckpoint.completedDay : null,
    checkpoint: emittedCheckpoint,
    days: dayResults,
    finalRoster: { ...roster },
    finalBridge: { ...bridge },
    finalSupply: {
      ammo: { ...supply.ammo },
      rations: { ...supply.rations },
      fuel: { ...supply.fuel },
      medkits: { ...supply.medkits },
    },
    totalTicks: acc.totalTicks,
    totalDecisions: acc.totalDecisions,
    totalRefusals: acc.totalRefusals,
    totalDowns: acc.totalDowns,
    totalRescues: acc.totalRescues,
    totalEvacuations: acc.totalEvacuations,
    totalBleedoutKia: acc.totalBleedoutKia,
    veteranSurvivalPct,
    supplyDeliveryRatio,
    maxRosterDrift: acc.maxRosterDrift,
    maxSupplyDrift: acc.maxSupplyDrift,
    totalSimConservationViolations: acc.totalSimConservationViolations,
    totalTrueDeadViolations: acc.totalTrueDeadViolations,
    totalNonFiniteViolations: acc.totalNonFiniteViolations,
    totalOutOfBoundsViolations: acc.totalOutOfBoundsViolations,
    totalFogLeakViolations: acc.totalFogLeakViolations,
    totalBridgeDeadlockTicks: acc.totalBridgeDeadlockTicks,
    bridgeRepairCompleted: bridge.permanentlyCleared,
    elapsedMs,
    meanTickMs: Number((totalTickTimeMs / Math.max(1, allTickDurationsMs.length)).toFixed(3)),
    p95TickMs: computePercentile(allTickDurationsMs, 95),
    maxTickMs: Number(maxTickMs.toFixed(3)),
    peakRssBytes,
    peakRssMb: Number((peakRssBytes / (1024 * 1024)).toFixed(2)),
    peakHeapUsedBytes,
    commanderWeightDigest: meta.commanderWeightDigest,
    refusalGateCheckpointSha256: meta.refusalGateCheckpointSha256,
    digests,
    refusalEventsSample,
    rescueEventsSample,
  };

  return config.useStructuredCloneHandoff ? cloneBoundary(result) : result;
}
