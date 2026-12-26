import {
  DEFAULT_ASSUMPTIONS,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../BattleSimulation.js';
import { FIXED_DT, LifecycleState, unpackLifecycle } from '../../types.js';
import {
  auditSupplyConservation,
  createInitialBridgeState,
  createInitialSupplyLedger,
  stepBridgeAndLogistics,
  totalSupplyDelivered,
  totalSupplySpawned,
} from './logistics.js';
import { D124CampaignNeuralController, assertD124Seed } from './neuralController.js';
import { D124DownedRescueController } from './rescue.js';
import { buildScheduledDays, generateD124SeedSchedule } from './schedule.js';
import {
  D124_INITIAL_BLUE_ROSTER,
  type D124CampaignConfig,
  type D124CampaignResult,
  type D124DayResult,
  type D124DaySpec,
  type D124RefusalEvent,
  type D124RescueEvent,
  type D124RosterLedger,
} from './types.js';

function fnv1aHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x84222325;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function readMemoryUsage(): { rss: number; heapUsed: number } {
  const proc = (globalThis as { process?: { memoryUsage?: () => { rss: number; heapUsed: number } } }).process;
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
  day: D124DaySpec,
  blueCount: number,
  enemyCount: number,
  seed: number,
): ScenarioV1 {
  const safeBlue = Math.max(18, blueCount);
  const safeEnemy = Math.max(18, enemyCount);
  const daySeed = seed + day.dayNumber * 17;
  const formations: ScenarioV1['formations'] = [];
  const spreadZ = 140;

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
        x: dir * (day.xOffsetMeters + 16),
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
      x: dir * (day.xOffsetMeters + 10),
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
    id: `d124_${day.id}_${seed}`,
    name: `D124 ${day.label}`,
    description: `BattleLab Delivery 124 long-horizon 800-tick/day Ashford Valley showdown (${day.label})`,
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
        name: 'Red Nemesis Doctrine',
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
  day: D124DaySpec,
  seed: number,
  carrySupplyRatio: number,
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
    const nemesisBoost = f.armyId === 1 ? 0.04 : 0;
    f.avgStamina = Math.min(1, (day.baseStaminaMin + day.baseStaminaMax) * 0.5 + supplyMod + nemesisBoost);
    f.cohesion = Math.min(1, day.baseCohesion + supplyMod * 0.8 + nemesisBoost);
    f.morale = day.baseMorale + (f.armyId === 1 ? 2 : 0);
    f.recentDeathsEma = Math.max(1, f.initialCount * 0.04);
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
    if (life === LifecycleState.DEAD) {
      if (sim.hp[i] > 0 || Math.abs(vx) > 1e-3 || Math.abs(vz) > 1e-3) {
        trueDead++;
      }
    } else if (life === LifecycleState.DYING && sim.hp[i] > 0) {
      trueDead++;
    }
  }
  return { nonFinite, outOfBounds, trueDead };
}

function auditD124Conservation(sim: BattleSimulation): { ok: boolean; violations: number } {
  let violations = 0;
  let totalInitial = 0;
  let totalAlive = 0;
  let totalDeaths = 0;
  let totalWithdrawn = 0;

  for (let i = 0; i < sim.formations.length; i++) {
    const f = sim.formations[i];
    const withdrawn = f.movement.withdrawn;
    totalInitial += f.initialCount;
    totalAlive += f.aliveCount;
    totalDeaths += f.deaths;
    totalWithdrawn += withdrawn;
    if (f.aliveCount < 0 || f.aliveCount > f.initialCount) violations++;
    if (f.deaths < 0 || f.deaths > f.initialCount) violations++;
    if (withdrawn < 0 || withdrawn > f.initialCount) violations++;
    if (f.aliveCount + f.deaths + withdrawn !== f.initialCount) violations++;
  }

  for (let i = 0; i < sim.agentCount; i++) {
    const hp = sim.hp[i];
    const maxHp = sim.maxHp[i];
    if (!Number.isFinite(hp) || !Number.isFinite(maxHp)) {
      violations++;
    } else if (hp < -1e-4 || hp > maxHp + 1e-3) {
      violations++;
    }
  }

  if (totalAlive + totalDeaths + totalWithdrawn !== totalInitial) {
    violations++;
  }

  return { ok: violations === 0, violations };
}

function armyStats(sim: BattleSimulation, armyId: 0 | 1): {
  alive: number;
  deaths: number;
  engaged: number;
} {
  let alive = 0;
  let deaths = 0;
  let engaged = 0;
  for (let i = 0; i < sim.formations.length; i++) {
    const f = sim.formations[i];
    if (f.armyId !== armyId) continue;
    alive += f.aliveCount;
    deaths += f.deaths;
    engaged += f.engagedCount;
  }
  return { alive, deaths, engaged };
}

/**
 * Runs a 4-day long-horizon (800 ticks/day) Ashford Valley campaign (600 Blue vs 600 Red)
 * inside live BattleSimulation ticks with non-overlapping KIA/bleedout/wounded accounting.
 */
export function runD124LongHorizonCampaign(rawConfig: D124CampaignConfig): D124CampaignResult {
  const config = rawConfig.useStructuredCloneHandoff ? cloneBoundary(rawConfig) : rawConfig;
  const split = assertD124Seed(config.seed);
  const initialBlueRoster = config.initialBlueRoster ?? D124_INITIAL_BLUE_ROSTER;
  const schedule = generateD124SeedSchedule(config.seed);
  const scheduledDays = buildScheduledDays(schedule);

  const controller = new D124CampaignNeuralController({
    seed: config.seed,
    opponentMode: config.opponentMode,
    friendlyOpsMode: config.friendlyOpsMode,
  });
  const meta = controller.getMetadata();

  const campaignStartMs = nowMs();
  let peakRssBytes = readMemoryUsage().rss;
  let peakHeapUsedBytes = readMemoryUsage().heapUsed;

  let roster: D124RosterLedger = {
    initialRoster: initialBlueRoster,
    alive: initialBlueRoster,
    evacuated: 0,
    permanentKia: 0,
    bleedoutDeaths: 0,
    nonEvacuatedWounded: 0,
    totalPermanentLosses: 0,
    trueBlueVeteranSurvivors: initialBlueRoster,
    rescuedCumulative: 0,
    downsCumulative: 0,
    combatKiaWhileDownedCumulative: 0,
    conservationDrift: 0,
  };

  let bridge = createInitialBridgeState(schedule.bridgeRepairTarget);
  let supply = createInitialSupplyLedger();
  const dayResults: D124DayResult[] = [];
  const refusalEventsSample: D124RefusalEvent[] = [];
  const rescueEventsSample: D124RescueEvent[] = [];
  const allTickDurationsMs: number[] = [];
  const campaignEnemyStanceCounts: Record<string, number> = {};

  let totalTicks = 0;
  let totalTickTimeMs = 0;
  let maxTickMs = 0;
  let totalDecisions = 0;
  let totalRefusals = 0;
  let totalDowns = 0;
  let totalRescues = 0;
  let totalEvacuations = 0;
  let totalPermanentKia = 0;
  let totalBleedoutDeaths = 0;
  let totalCombatKiaWhileDowned = 0;
  let totalNonEvacuatedWounded = 0;
  let totalEnemySimDeaths = 0;
  let maxRosterDrift = 0;
  let maxSupplyDrift = 0;
  let totalSimConservationViolations = 0;
  let totalTrueDeadViolations = 0;
  let totalNonFiniteViolations = 0;
  let totalOutOfBoundsViolations = 0;
  let totalFogLeakViolations = 0;
  let totalBridgeDeadlockTicks = 0;
  let peakTotalSoldiersOnField = 0;
  let peakEngagedCount = 0;

  for (const day of scheduledDays) {
    if (config.useStructuredCloneHandoff) {
      roster = cloneBoundary(roster);
      bridge = cloneBoundary(bridge);
      supply = cloneBoundary(supply);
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
    applyDayConditioning(sim, day, config.seed, carrySupplyRatio);

    const rescueCtrl = new D124DownedRescueController(
      schedule.bleedoutLimitTicks,
      schedule.evacModulus,
    );
    const blueStartStats = armyStats(sim, 0);
    const enemyStartStats = armyStats(sim, 1);
    const totalLiveSoldiersStart = blueStartStats.alive + enemyStartStats.alive;
    if (totalLiveSoldiersStart > peakTotalSoldiersOnField) {
      peakTotalSoldiersOnField = totalLiveSoldiersStart;
    }

    const dayStartMs = nowMs();
    const dayTickDurationsMs: number[] = [];
    const dayEnemyStanceCounts: Record<string, number> = {};
    let dayTickTimeMs = 0;
    let dayMaxTickMs = 0;
    let dayPeakEngaged = 0;
    let downsThisDay = 0;
    let rescuesThisDay = 0;
    let evacuationsThisDay = 0;
    let bleedoutDeathsThisDay = 0;
    let combatKiaWhileDownedThisDay = 0;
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
      totalTicks++;

      const dec = controller.maybeDecideAndApply(sim, day);
      decisionsThisDay += dec.decisions;
      refusalsThisDay += dec.refusals;
      fogLeakDay += dec.fogLeakViolations;
      if (dec.enemyStanceChosen) {
        dayEnemyStanceCounts[dec.enemyStanceChosen] = (dayEnemyStanceCounts[dec.enemyStanceChosen] ?? 0) + 1;
        campaignEnemyStanceCounts[dec.enemyStanceChosen] = (campaignEnemyStanceCounts[dec.enemyStanceChosen] ?? 0) + 1;
      }
      if (refusalEventsSample.length < 32 && dec.refusalEvents.length > 0) {
        for (const ev of dec.refusalEvents) {
          if (refusalEventsSample.length < 32) refusalEventsSample.push(ev);
        }
      }

      const enemyNow = armyStats(sim, 1);
      const blueNow = armyStats(sim, 0);
      const engagedNow = blueNow.engaged + enemyNow.engaged;
      if (engagedNow > dayPeakEngaged) dayPeakEngaged = engagedNow;
      if (engagedNow > peakEngagedCount) peakEngagedCount = engagedNow;
      const enemyPressureRatio = Math.min(1, enemyNow.alive / Math.max(1, blueNow.alive + enemyNow.alive));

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
      bleedoutDeathsThisDay += rescueOut.bleedoutDeathCount;
      combatKiaWhileDownedThisDay += rescueOut.combatKiaWhileDownedCount;
      if (rescueEventsSample.length < 32 && rescueOut.events.length > 0) {
        for (const ev of rescueOut.events) {
          if (rescueEventsSample.length < 32) rescueEventsSample.push(ev);
        }
      }

      if (t % 100 === 0 || t === day.ticks) {
        const consAudit = auditD124Conservation(sim);
        if (!consAudit.ok) {
          simConsViolationsDay += consAudit.violations;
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

    const blueEndStats = armyStats(sim, 0);
    const enemyEndStats = armyStats(sim, 1);
    const nonEvacuatedWoundedRaw = rescueCtrl.getNonEvacuatedWoundedAtDayEnd(sim);

    // Exact non-overlapping roster accounting (bounded by deployable roster.alive):
    const permanentKiaThisDay = Math.min(roster.alive, blueEndStats.deaths);
    roster.alive -= permanentKiaThisDay;
    roster.permanentKia += permanentKiaThisDay;

    const evacActual = Math.min(roster.alive, evacuationsThisDay);
    roster.alive -= evacActual;
    roster.evacuated += evacActual;

    const bleedoutActual = Math.min(roster.alive, bleedoutDeathsThisDay);
    roster.alive -= bleedoutActual;
    roster.bleedoutDeaths += bleedoutActual;

    const nonEvacActual = Math.min(roster.alive, nonEvacuatedWoundedRaw);
    roster.alive -= nonEvacActual;
    roster.nonEvacuatedWounded += nonEvacActual;

    roster.totalPermanentLosses =
      roster.permanentKia + roster.bleedoutDeaths + roster.nonEvacuatedWounded;
    roster.trueBlueVeteranSurvivors = roster.alive + roster.evacuated;
    roster.rescuedCumulative += rescuesThisDay;
    roster.downsCumulative += downsThisDay;
    roster.combatKiaWhileDownedCumulative += combatKiaWhileDownedThisDay;

    const accounted = roster.trueBlueVeteranSurvivors + roster.totalPermanentLosses;
    roster.conservationDrift = Math.abs(roster.initialRoster - accounted);
    if (roster.conservationDrift > maxRosterDrift) maxRosterDrift = roster.conservationDrift;
    if (supplyDriftThisDay > maxSupplyDrift) maxSupplyDrift = supplyDriftThisDay;

    const finalSupplyDrift = auditSupplyConservation(supply);
    if (finalSupplyDrift > maxSupplyDrift) maxSupplyDrift = finalSupplyDrift;

    totalDecisions += decisionsThisDay;
    totalRefusals += refusalsThisDay;
    totalDowns += downsThisDay;
    totalRescues += rescuesThisDay;
    totalEvacuations += evacActual;
    totalPermanentKia += permanentKiaThisDay;
    totalBleedoutDeaths += bleedoutActual;
    totalCombatKiaWhileDowned += combatKiaWhileDownedThisDay;
    totalNonEvacuatedWounded += nonEvacActual;
    totalEnemySimDeaths += enemyEndStats.deaths;
    totalSimConservationViolations += simConsViolationsDay;
    totalTrueDeadViolations += trueDeadViolationsDay;
    totalNonFiniteViolations += nonFiniteDay;
    totalOutOfBoundsViolations += oobDay;
    totalFogLeakViolations += fogLeakDay;
    totalBridgeDeadlockTicks += bridgeDeadlockThisDay;

    const dayElapsedMs = Number((nowMs() - dayStartMs).toFixed(2));
    const dayDigest = fnv1aHex(
      [
        config.seed,
        schedule.scheduleDigest,
        config.opponentMode,
        config.friendlyOpsMode,
        day.dayNumber,
        blueEndStats.alive,
        blueEndStats.deaths,
        enemyEndStats.alive,
        enemyEndStats.deaths,
        roster.alive,
        roster.permanentKia,
        roster.bleedoutDeaths,
        roster.nonEvacuatedWounded,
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
      xOffsetMeters: day.xOffsetMeters,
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
      peakEngagedCount: dayPeakEngaged,
      downsThisDay,
      rescuesThisDay,
      evacuationsThisDay: evacActual,
      permanentKiaThisDay,
      bleedoutDeathsThisDay: bleedoutActual,
      combatKiaWhileDownedThisDay,
      nonEvacuatedWoundedThisDay: nonEvacActual,
      refusalsThisDay,
      decisionsThisDay,
      enemyStanceCounts: dayEnemyStanceCounts,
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
  }

  const elapsedMs = Number((nowMs() - campaignStartMs).toFixed(2));
  const veteranSurvivalRate = Number(
    (roster.trueBlueVeteranSurvivors / Math.max(1, roster.initialRoster)).toFixed(4),
  );
  const veteranSurvivalPct = Number((veteranSurvivalRate * 100).toFixed(2));
  const rescueRate =
    totalDowns > 0 ? Number(((totalRescues + totalEvacuations) / totalDowns).toFixed(4)) : 0;
  const supplyDeliveryRatio = Number(
    (totalSupplyDelivered(supply) / Math.max(1, totalSupplySpawned(supply))).toFixed(4),
  );
  const campaignDigest = fnv1aHex(dayResults.map((d) => d.dayDigest).join(':'));

  const result: D124CampaignResult = {
    seed: config.seed,
    split,
    opponentMode: config.opponentMode,
    friendlyOpsMode: config.friendlyOpsMode,
    schedule,
    scheduleDigest: schedule.scheduleDigest,
    initialBlueRoster,
    peakTotalSoldiersOnField,
    peakEngagedCount,
    days: dayResults,
    finalRoster: { ...roster },
    finalBridge: { ...bridge },
    finalSupply: {
      ammo: { ...supply.ammo },
      rations: { ...supply.rations },
      fuel: { ...supply.fuel },
      medkits: { ...supply.medkits },
    },
    totalTicks,
    totalDecisions,
    totalRefusals,
    totalDowns,
    totalRescues,
    totalEvacuations,
    totalPermanentKia,
    totalBleedoutDeaths,
    totalCombatKiaWhileDowned,
    totalNonEvacuatedWounded,
    totalPermanentLosses: roster.totalPermanentLosses,
    totalEnemySimDeaths,
    enemyStanceCounts: campaignEnemyStanceCounts,
    veteranSurvivalRate,
    veteranSurvivalPct,
    rescueRate,
    supplyDeliveryRatio,
    maxRosterDrift,
    maxSupplyDrift,
    totalSimConservationViolations,
    totalTrueDeadViolations,
    totalNonFiniteViolations,
    totalOutOfBoundsViolations,
    totalFogLeakViolations,
    totalBridgeDeadlockTicks,
    bridgeRepairCompleted: bridge.permanentlyCleared,
    elapsedMs,
    meanTickMs: Number((totalTickTimeMs / Math.max(1, totalTicks)).toFixed(3)),
    p95TickMs: computePercentile(allTickDurationsMs, 95),
    maxTickMs: Number(maxTickMs.toFixed(3)),
    peakRssBytes,
    peakRssMb: Number((peakRssBytes / (1024 * 1024)).toFixed(2)),
    peakHeapUsedBytes,
    friendlyWeightDigest: meta.friendlyWeightDigest,
    nemesisWeightDigest: meta.nemesisWeightDigest,
    nemesisParamCount: meta.nemesisParamCount,
    refusalGateCheckpointSha256: meta.refusalGateCheckpointSha256,
    campaignDigest,
    refusalEventsSample,
    rescueEventsSample,
  };

  return config.useStructuredCloneHandoff ? cloneBoundary(result) : result;
}
