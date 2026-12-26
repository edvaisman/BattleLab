import {
  DEFAULT_ASSUMPTIONS,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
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
} from './logistics.js';
import { D99CampaignNeuralController, assertD99Seed } from './neuralController.js';
import { D99DownedRescueController } from './rescue.js';
import {
  D99_CAMPAIGN_DAYS,
  D99_INITIAL_BLUE_ROSTER,
  type D99CampaignConfig,
  type D99CampaignResult,
  type D99DayResult,
  type D99DaySpec,
  type D99RefusalEvent,
  type D99RescueEvent,
  type D99RosterLedger,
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
  day: D99DaySpec,
  blueCount: number,
  enemyCount: number,
  seed: number,
): ScenarioV1 {
  const safeBlue = Math.max(12, blueCount);
  const safeEnemy = Math.max(12, enemyCount);
  const daySeed = seed + day.dayNumber * 17;
  const formations: ScenarioV1['formations'] = [];
  const spreadZ = 60;

  const addSide = (armyId: 0 | 1, total: number) => {
    const dir = armyId === 0 ? -1 : 1;
    const facing = armyId === 0 ? Math.PI / 2 : -Math.PI / 2;
    const prefix = armyId === 0 ? 'b' : 'r';
    const infTotal = Math.floor(total * 0.56);
    const archTotal = Math.floor(total * 0.28);
    const cavTotal = total - infTotal - archTotal;
    const infCounts = splitCounts(infTotal, 2);

    for (let i = 0; i < 2; i++) {
      const z = -spreadZ / 2 + spreadZ * i;
      formations.push({
        id: `${prefix}_inf_${i}`,
        name: `${armyId === 0 ? 'Blue' : 'Red'} Infantry ${i + 1}`,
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

    formations.push({
      id: `${prefix}_arch_0`,
      name: `${armyId === 0 ? 'Blue' : 'Red'} Archers`,
      armyId,
      unitType: 'archers',
      count: Math.max(1, archTotal),
      x: dir * (day.xOffsetMeters + 16),
      z: 0,
      facing,
      shape: 'line',
      stance: 'skirmish',
    });

    formations.push({
      id: `${prefix}_cav_0`,
      name: `${armyId === 0 ? 'Blue' : 'Red'} Cavalry`,
      armyId,
      unitType: 'cavalry',
      count: Math.max(1, cavTotal),
      x: dir * (day.xOffsetMeters + 8),
      z: spreadZ * 0.65,
      facing,
      shape: 'wedge',
      stance: 'charge',
    });
  };

  addSide(0, safeBlue);
  addSide(1, safeEnemy);

  return {
    schemaVersion: 1,
    id: `d99_${day.id}_${seed}`,
    name: `D99 ${day.label}`,
    description: `BattleLab Delivery 99 combined-ops live campaign (${day.label})`,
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
        name: 'Blue Combined-Ops Force',
        factionId: 'high_medieval',
        primaryColor: '#2563eb',
        secondaryColor: '#bfdbfe',
      },
      {
        id: 1,
        name: 'Red Nemesis Force',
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
  day: D99DaySpec,
  seed: number,
  carrySupplyRatio: number,
  opponentMode: D99CampaignConfig['opponentMode'],
): void {
  // Supply availability from previous day modulates stamina/cohesion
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
    f.avgStamina = Math.min(1, (day.baseStaminaMin + day.baseStaminaMax) * 0.5 + supplyMod + nemesisBoost);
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
 * Runs a 4-day persistent combined-ops campaign inside REAL live BattleSimulation ticks.
 * Carries forward exact surviving soldier roster, wounded/evacuated/rescued counts,
 * bridge status, exact integer supply ledger, and neural commander memory day-to-day.
 */
export function runD99CombinedOpsCampaign(config: D99CampaignConfig): D99CampaignResult {
  const split = assertD99Seed(config.seed);
  const initialBlueRoster = config.initialBlueRoster ?? D99_INITIAL_BLUE_ROSTER;
  const controller = new D99CampaignNeuralController({
    seed: config.seed,
    opponentMode: config.opponentMode,
    friendlyOpsMode: config.friendlyOpsMode,
  });
  const meta = controller.getMetadata();

  const roster: D99RosterLedger = {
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

  const bridge = createInitialBridgeState();
  const supply = createInitialSupplyLedger();
  const dayResults: D99DayResult[] = [];
  const refusalEventsSample: D99RefusalEvent[] = [];
  const rescueEventsSample: D99RescueEvent[] = [];

  let totalTicks = 0;
  let totalDecisions = 0;
  let totalRefusals = 0;
  let totalDowns = 0;
  let totalRescues = 0;
  let totalEvacuations = 0;
  let totalBleedoutKia = 0;
  let maxRosterDrift = 0;
  let maxSupplyDrift = 0;
  let totalSimConservationViolations = 0;
  let totalTrueDeadViolations = 0;
  let totalNonFiniteViolations = 0;
  let totalOutOfBoundsViolations = 0;
  let totalFogLeakViolations = 0;
  let totalBridgeDeadlockTicks = 0;

  for (const day of D99_CAMPAIGN_DAYS) {
    // Only living deployable veterans enter the next day's live BattleSimulation
    const blueStartDeployable = Math.max(0, roster.alive);
    const scenario = buildDayScenario(
      day,
      Math.max(12, blueStartDeployable),
      day.enemyInitialCount,
      config.seed,
    );
    const sim = BattleSimulation.forV4(scenario);
    const carrySupplyRatio = totalSupplyDelivered(supply) / Math.max(1, totalSupplySpawned(supply));
    applyDayConditioning(sim, day, config.seed, carrySupplyRatio, config.opponentMode);

    const rescueCtrl = new D99DownedRescueController(22);

    const blueStartStats = armyDeathsAndAlive(sim, 0);
    const enemyStartStats = armyDeathsAndAlive(sim, 1);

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
      sim.step(FIXED_DT);
      totalTicks++;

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
      const enemyPressureRatio = Math.min(1, enemyNow.alive / Math.max(1, blueNow.alive + enemyNow.alive));

      const logOut = stepBridgeAndLogistics(
        bridge,
        supply,
        day,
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

      // Per-tick live BattleSimulation audits every 15 ticks and on final tick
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

    const blueEndStats = armyDeathsAndAlive(sim, 0);
    const enemyEndStats = armyDeathsAndAlive(sim, 1);
    const simDeathsRaw = blueEndStats.deaths;

    // Update exact cross-day roster ledger preserving conservation invariant:
    // alive + killed + wounded + evacuated === initialRoster
    const killedThisDay = Math.min(roster.alive, simDeathsRaw);
    roster.alive -= killedThisDay;
    roster.killed += killedThisDay;

    // Evacuated soldiers move cleanly from alive -> evacuated
    const evacActual = Math.min(roster.alive, evacuationsThisDay);
    roster.alive -= evacActual;
    roster.evacuated += evacActual;

    // Wounded (unresolved downs or bleedout losses beyond sim deaths) move from alive -> wounded
    const bleedoutBeyondDeaths = Math.min(roster.alive, Math.max(0, bleedoutKiaThisDay));
    roster.alive -= bleedoutBeyondDeaths;
    roster.wounded += bleedoutBeyondDeaths;

    roster.rescuedCumulative += rescuesThisDay;
    roster.downsCumulative += downsThisDay;
    roster.bleedoutKiaCumulative += bleedoutKiaThisDay;

    const accounted = roster.alive + roster.killed + roster.wounded + roster.evacuated;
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
    totalBleedoutKia += bleedoutKiaThisDay;
    totalSimConservationViolations += simConsViolationsDay;
    totalTrueDeadViolations += trueDeadViolationsDay;
    totalNonFiniteViolations += nonFiniteDay;
    totalOutOfBoundsViolations += oobDay;
    totalFogLeakViolations += fogLeakDay;
    totalBridgeDeadlockTicks += bridgeDeadlockThisDay;

    const dayDigest = fnv1aHex(
      [
        config.seed,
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
      blueStartAlive: blueStartStats.alive,
      blueEndAlive: blueEndStats.alive,
      blueSimDeaths: blueEndStats.deaths,
      enemyStartAlive: enemyStartStats.alive,
      enemyEndAlive: enemyEndStats.alive,
      enemySimDeaths: enemyEndStats.deaths,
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
      dayDigest,
      rosterAfterDay: { ...roster },
    });
  }

  const veteranSurvivalRate = Number((roster.alive / Math.max(1, roster.initialRoster)).toFixed(4));
  const rescueRate =
    totalDowns > 0 ? Number(((totalRescues + totalEvacuations) / totalDowns).toFixed(4)) : 0;
  const supplyDeliveryRatio = Number(
    (totalSupplyDelivered(supply) / Math.max(1, totalSupplySpawned(supply))).toFixed(4),
  );
  const campaignDigest = fnv1aHex(dayResults.map((d) => d.dayDigest).join(':'));

  return {
    seed: config.seed,
    split,
    opponentMode: config.opponentMode,
    friendlyOpsMode: config.friendlyOpsMode,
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
    totalBleedoutKia,
    veteranSurvivalRate,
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
    commanderWeightDigest: meta.commanderWeightDigest,
    refusalGateCheckpointSha256: meta.refusalGateCheckpointSha256,
    campaignDigest,
    refusalEventsSample,
    rescueEventsSample,
  };
}
