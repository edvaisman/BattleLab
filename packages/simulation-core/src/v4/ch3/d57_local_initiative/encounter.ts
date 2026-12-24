/**
 * Neon #164 Delivery 57 — Small-encounter simulator.
 * Runs identical higher officer orders across:
 *   - control_noop (changes nothing)
 *   - rules
 *   - learned_formation
 *   - soldier_initiative
 */

import { SeededRng } from '../../../rng.js';
import {
  DEFAULT_LEARNED_WEIGHTS,
  clamp,
  decideSoldierAction,
  deliverLocalComms,
  dist,
  enforceAuthorityAndObjective,
  hasLineOfSight,
  resolveCollisions,
} from './policy.js';
import type {
  CoverNode,
  EncounterEvent,
  EncounterMetrics,
  EncounterResult,
  EnemyContact,
  FormationWeights,
  HigherOfficerOrder,
  LocalCommMessage,
  MissionMandate,
  NeighborHelpSummary,
  Obstacle,
  PolicyMode,
  SoldierRole,
  SoldierState,
  SupplyDepot,
} from './types.js';

export interface EncounterScenario {
  seed: number;
  officerId: string;
  officerName: string;
  mission: MissionMandate;
  soldiers: SoldierState[];
  enemies: EnemyContact[];
  coverNodes: CoverNode[];
  supplyDepot: SupplyDepot;
  obstacles: Obstacle[];
  totalTicks: number;
  strictHoldWindow: [number, number];
}

export interface RunEncounterOptions {
  totalTicks?: number;
  weights?: FormationWeights;
  woundedNeighborDemo?: boolean;
}

const ROLE_ORDER: SoldierRole[] = [
  'shield_bearer',
  'shield_bearer',
  'rifleman',
  'rifleman',
  'medic',
  'runner',
];

export function createSmallEncounter(
  seed: number,
  options: { totalTicks?: number; woundedNeighborDemo?: boolean } = {},
): EncounterScenario {
  const rng = new SeededRng(seed);
  const anchor = { x: 0, y: 0 };
  const mission: MissionMandate = {
    id: `mandate-d57-${seed}`,
    anchor,
    objectiveRadiusM: 8.0,
    maxSoldierDriftM: 10.5,
    minSquadInObjective: 3,
    allowLocalWithdraw: true,
    allowNeighborAssist: true,
  };

  const slots = [
    { x: 2.2, y: -1.6 },
    { x: 2.2, y: 1.6 },
    { x: 0.2, y: -2.4 },
    { x: 0.2, y: 2.4 },
    { x: -1.5, y: 0.0 },
    { x: -2.2, y: 1.8 },
  ];

  const soldiers: SoldierState[] = ROLE_ORDER.map((role, idx) => {
    const slot = slots[idx]!;
    const jitterX = rng.range(-0.2, 0.2);
    const jitterY = rng.range(-0.2, 0.2);
    const isDemoVictim = Boolean(options.woundedNeighborDemo && idx === 0);
    return {
      id: `s${idx + 1}_${role}`,
      role,
      position: { x: slot.x + jitterX, y: slot.y + jitterY },
      velocity: { x: 0, y: 0 },
      facingRad: 0,
      radiusM: 0.45,
      hp: isDemoVictim ? 42 : 100,
      maxHp: 100,
      wounded: isDemoVictim,
      down: false,
      suppression: isDemoVictim ? 0.72 : rng.range(0.05, 0.18),
      stamina: role === 'shield_bearer' ? 0.72 : rng.range(0.8, 0.98),
      maxStamina: 1.0,
      ammo: role === 'rifleman' ? 6 : 10,
      maxAmmo: 14,
      inCoverId: null,
      sightRangeM: 18.0,
      radioRangeM: 12.0,
      assignedSlot: { ...slot },
      missionId: mission.id,
      fatigueTicks: 0,
      assistedCount: 0,
      rescuedCount: 0,
      resuppliedCount: 0,
      rotatedCount: 0,
      withdrawCount: 0,
    };
  });

  const coverNodes: CoverNode[] = [
    { id: 'c_north', position: { x: 1.8, y: -3.6 }, radiusM: 1.1, protection: 0.58, capacity: 2 },
    { id: 'c_south', position: { x: 1.8, y: 3.6 }, radiusM: 1.1, protection: 0.58, capacity: 2 },
    { id: 'c_center', position: { x: -0.4, y: 0.0 }, radiusM: 1.2, protection: 0.65, capacity: 2 },
    { id: 'c_rear', position: { x: -3.6, y: -1.4 }, radiusM: 1.1, protection: 0.52, capacity: 2 },
  ];

  const supplyDepot: SupplyDepot = {
    id: 'depot_main',
    position: { x: -4.2, y: 2.2 },
    ammoStock: 40,
    medkits: 8,
    radiusM: 1.3,
  };

  const obstacles: Obstacle[] = [
    { id: 'pillar_n', position: { x: 5.5, y: -3.2 }, radiusM: 1.1, blocksSight: true },
    { id: 'pillar_s', position: { x: 5.5, y: 3.2 }, radiusM: 1.1, blocksSight: true },
  ];

  const enemies: EnemyContact[] = [
    {
      id: 'e_front',
      position: { x: 12.5, y: rng.range(-1.2, 1.2) },
      hp: 85,
      maxHp: 85,
      firePower: 0.34,
      rangeM: 19.0,
      flankAngleRad: 0,
      active: true,
    },
    {
      id: 'e_north_flank',
      position: { x: 10.2, y: -7.2 + rng.range(-0.6, 0.6) },
      hp: 65,
      maxHp: 65,
      firePower: 0.28,
      rangeM: 17.0,
      flankAngleRad: -0.55,
      active: true,
    },
    {
      id: 'e_south_flank',
      position: { x: 10.4, y: 7.0 + rng.range(-0.6, 0.6) },
      hp: 65,
      maxHp: 65,
      firePower: 0.28,
      rangeM: 17.0,
      flankAngleRad: 0.55,
      active: true,
    },
  ];

  return {
    seed,
    officerId: 'officer_capt_v4',
    officerName: 'Captain Holdfast',
    mission,
    soldiers,
    enemies,
    coverNodes,
    supplyDepot,
    obstacles,
    totalTicks: options.totalTicks ?? 80,
    strictHoldWindow: [30, 38],
  };
}

function getOfficerOrder(scenario: EncounterScenario, tick: number): HigherOfficerOrder {
  const [start, end] = scenario.strictHoldWindow;
  const strictHold = tick >= start && tick <= end;
  const priorityEnemy = scenario.enemies.find((e) => e.active);
  return {
    officerId: scenario.officerId,
    officerName: scenario.officerName,
    tick,
    mission: scenario.mission,
    priorityTargetId: priorityEnemy?.id,
    strictHold,
  };
}

function updateCoverMembership(soldiers: SoldierState[], coverNodes: readonly CoverNode[]): void {
  for (const s of soldiers) {
    let found: string | null = null;
    for (const c of coverNodes) {
      if (dist(s.position, c.position) <= c.radiusM + 0.55) {
        found = c.id;
        break;
      }
    }
    s.inCoverId = found;
  }
}

export function runEncounter(
  seed: number,
  mode: PolicyMode,
  options: RunEncounterOptions = {},
): EncounterResult {
  const rng = new SeededRng((seed ^ 0x51f15e) >>> 0);
  const scenario = createSmallEncounter(seed, {
    totalTicks: options.totalTicks,
    woundedNeighborDemo: options.woundedNeighborDemo,
  });
  const weights = options.weights ?? DEFAULT_LEARNED_WEIGHTS;
  const { soldiers, enemies, coverNodes, supplyDepot, obstacles, mission, totalTicks } = scenario;

  const events: EncounterEvent[] = [];
  let prevInbox = new Map<string, LocalCommMessage[]>();
  for (const s of soldiers) prevInbox.set(s.id, []);

  let objectiveHeldTicks = 0;
  let objectiveAbandonedTicks = 0;
  let coverOccupiedSamples = 0;
  let totalAliveSamples = 0;
  let spacingErrSum = 0;
  let spacingErrSamples = 0;
  let minPairwiseClearanceM = Infinity;
  let collisionViolations = 0;
  let sightViolations = 0;
  let authorityViolations = 0;
  let officerOverridesRespected = 0;
  let commMessagesSent = 0;
  let rescuesCompleted = 0;
  let neighborAssistsCompleted = 0;
  let resuppliesCompleted = 0;
  let rotationsCompleted = 0;
  let localWithdrawalsCompleted = 0;

  let demoHelperId = '';
  let demoAssistActions = 0;
  let demoRescueActions = 0;
  const demoVictimId = soldiers[0]!.id;

  const moveSpeedPerTick = 1.15;

  for (let tick = 0; tick < totalTicks; tick++) {
    const order = getOfficerOrder(scenario, tick);
    const outbox: LocalCommMessage[] = [];
    const rawDecisions = [];

    // 1) Each soldier senses within sight/LOS & radio inbox, runs shared policy
    for (const s of soldiers) {
      const neighborsInSight = soldiers.filter(
        (peer) =>
          peer.id !== s.id &&
          hasLineOfSight(s.position, peer.position, s.sightRangeM, obstacles),
      );
      const enemiesInSight = enemies.filter(
        (e) => e.active && hasLineOfSight(s.position, e.position, s.sightRangeM, obstacles),
      );
      // Verify sight invariant
      for (const peer of neighborsInSight) {
        if (dist(s.position, peer.position) > s.sightRangeM + 1e-6) {
          sightViolations++;
        }
      }
      const messagesReceived = prevInbox.get(s.id) ?? [];

      // Emit local help_needed broadcast when wounded or heavily suppressed (outside control_noop)
      if (mode !== 'control_noop' && !s.down && (s.wounded || s.suppression > 0.65)) {
        outbox.push({
          fromId: s.id,
          toId: '*',
          tick,
          kind: 'help_needed',
          position: { ...s.position },
        });
      }

      const raw = decideSoldierAction(
        mode,
        {
          tick,
          self: s,
          neighborsInSight,
          messagesReceived,
          enemiesInSight,
          coverNodes,
          supplyDepot,
          obstacles,
          order,
        },
        weights,
      );
      if (order.strictHold && raw.action === 'local_withdraw') {
        officerOverridesRespected++;
      }
      const guarded = enforceAuthorityAndObjective(raw, s, soldiers, mission, Boolean(order.strictHold));
      if (!guarded.withinAuthority) authorityViolations++;
      rawDecisions.push({ soldier: s, decision: guarded, enemiesInSight });
    }

    // 2) Apply movement & local initiative actions (control_noop performs zero state edits)
    if (mode !== 'control_noop') {
      for (const { soldier: s, decision } of rawDecisions) {
        if (s.down) continue;
        if (decision.commMessage) {
          outbox.push(decision.commMessage);
        }
        const dx = decision.targetPos.x - s.position.x;
        const dy = decision.targetPos.y - s.position.y;
        const d = Math.hypot(dx, dy);
        if (d > 0.05 && decision.action !== 'hold') {
          const step = Math.min(d, moveSpeedPerTick);
          s.velocity.x = (dx / d) * step;
          s.velocity.y = (dy / d) * step;
          s.position.x += s.velocity.x;
          s.position.y += s.velocity.y;
          s.facingRad = Math.atan2(dy, dx);
          s.stamina = clamp(s.stamina - 0.012 * step, 0, s.maxStamina);
        } else {
          s.velocity.x = 0;
          s.velocity.y = 0;
          s.stamina = clamp(s.stamina + 0.018, 0, s.maxStamina);
        }

        // Action-specific effects
        if (decision.action === 'rescue' && decision.targetSoldierId) {
          const target = soldiers.find((p) => p.id === decision.targetSoldierId);
          if (target && target.down && dist(s.position, target.position) <= 2.4 && supplyDepot.medkits > 0) {
            target.down = false;
            target.wounded = true;
            target.hp = Math.min(target.maxHp, 52);
            target.suppression = 0.25;
            supplyDepot.medkits--;
            s.rescuedCount++;
            rescuesCompleted++;
            if (target.id === demoVictimId) {
              demoHelperId = s.id;
              demoRescueActions++;
            }
            events.push({
              tick,
              soldierId: s.id,
              action: decision.action,
              targetSoldierId: target.id,
              reason: decision.reason,
              withinAuthority: decision.withinAuthority,
              objectivePreserved: decision.objectivePreserved,
            });
          }
        } else if (decision.action === 'assist_neighbor' && decision.targetSoldierId) {
          const target = soldiers.find((p) => p.id === decision.targetSoldierId);
          if (target && !target.down && dist(s.position, target.position) <= 2.8) {
            target.suppression = clamp(target.suppression - 0.22, 0, 1);
            target.hp = Math.min(target.maxHp, target.hp + (s.role === 'medic' ? 8 : 3.5));
            if (target.hp >= 65) target.wounded = false;
            s.assistedCount++;
            neighborAssistsCompleted++;
            if (target.id === demoVictimId) {
              demoHelperId = s.id;
              demoAssistActions++;
            }
            events.push({
              tick,
              soldierId: s.id,
              action: decision.action,
              targetSoldierId: target.id,
              reason: decision.reason,
              withinAuthority: decision.withinAuthority,
              objectivePreserved: decision.objectivePreserved,
            });
          }
        } else if (decision.action === 'resupply') {
          if (dist(s.position, supplyDepot.position) <= supplyDepot.radiusM + 1.1 && supplyDepot.ammoStock > 0) {
            const take = Math.min(supplyDepot.ammoStock, s.maxAmmo - s.ammo);
            if (take > 0) {
              s.ammo += take;
              supplyDepot.ammoStock -= take;
              s.resuppliedCount++;
              resuppliesCompleted++;
              events.push({
                tick,
                soldierId: s.id,
                action: decision.action,
                reason: decision.reason,
                withinAuthority: decision.withinAuthority,
                objectivePreserved: decision.objectivePreserved,
              });
            }
          }
        } else if (decision.action === 'rotate_front' && decision.targetSoldierId) {
          const target = soldiers.find((p) => p.id === decision.targetSoldierId);
          if (target && !target.down) {
            const tmp = s.assignedSlot;
            s.assignedSlot = target.assignedSlot;
            target.assignedSlot = tmp;
            s.stamina = clamp(s.stamina + 0.08, 0, s.maxStamina);
            s.rotatedCount++;
            rotationsCompleted++;
            events.push({
              tick,
              soldierId: s.id,
              action: decision.action,
              targetSoldierId: target.id,
              reason: decision.reason,
              withinAuthority: decision.withinAuthority,
              objectivePreserved: decision.objectivePreserved,
            });
          }
        } else if (decision.action === 'local_withdraw') {
          s.suppression = clamp(s.suppression - 0.14, 0, 1);
          s.withdrawCount++;
          localWithdrawalsCompleted++;
          events.push({
            tick,
            soldierId: s.id,
            action: decision.action,
            reason: decision.reason,
            withinAuthority: decision.withinAuthority,
            objectivePreserved: decision.objectivePreserved,
          });
        }
      }

      resolveCollisions(soldiers, mission, obstacles);
      updateCoverMembership(soldiers, coverNodes);
    }

    // 3) Deliver local comms strictly within radio range
    commMessagesSent += outbox.length;
    prevInbox = deliverLocalComms(soldiers, outbox);

    // 4) Squad return fire against visible active enemies
    for (const { soldier: s, enemiesInSight } of rawDecisions) {
      if (s.down || s.ammo <= 0 || enemiesInSight.length === 0) continue;
      if (rng.next() < (s.role === 'rifleman' ? 0.42 : 0.24) * (1 - s.suppression * 0.5)) {
        const target = enemiesInSight[0]!;
        s.ammo--;
        const dmg = s.role === 'rifleman' ? 4.2 : 2.3;
        target.hp -= dmg;
        if (target.hp <= 0) {
          target.hp = 0;
          target.active = false;
        }
      }
    }

    // 5) Enemy fire against soldiers (same RNG draw sequence across modes)
    for (const e of enemies) {
      if (!e.active) continue;
      const aliveTargets = soldiers.filter((s) => !s.down && dist(e.position, s.position) <= e.rangeM);
      if (aliveTargets.length === 0) continue;
      // Pick closest or random target deterministically
      const pick = aliveTargets[rng.int(0, aliveTargets.length)]!;
      const cover = coverNodes.find((c) => c.id === pick.inCoverId);
      const protection = cover ? cover.protection : 0;
      const hitFactor = 1 - protection;
      pick.suppression = clamp(pick.suppression + e.firePower * 0.48 * hitFactor, 0, 1);
      const damage = (e.firePower * 9.5 + rng.range(0, 3.2)) * hitFactor;
      pick.hp = Math.max(0, pick.hp - damage);
      if (pick.hp < 55 && pick.hp > 0) pick.wounded = true;
      if (pick.hp === 0) pick.down = true;
    }

    // Passive suppression decay
    for (const s of soldiers) {
      if (s.down) continue;
      const coverBonus = s.inCoverId ? 0.055 : 0.025;
      s.suppression = clamp(s.suppression - coverBonus, 0, 1);
    }

    // 6) Record invariants & metrics for this tick
    const activeInObjective = soldiers.filter(
      (s) => !s.down && dist(s.position, mission.anchor) <= mission.objectiveRadiusM,
    ).length;
    if (activeInObjective >= mission.minSquadInObjective) {
      objectiveHeldTicks++;
    } else {
      objectiveAbandonedTicks++;
    }

    for (const s of soldiers) {
      if (s.down) continue;
      totalAliveSamples++;
      if (s.inCoverId !== null) coverOccupiedSamples++;
    }

    for (let i = 0; i < soldiers.length; i++) {
      for (let j = i + 1; j < soldiers.length; j++) {
        const a = soldiers[i]!;
        const b = soldiers[j]!;
        const clearance = dist(a.position, b.position) - (a.radiusM + b.radiusM);
        if (clearance < minPairwiseClearanceM) minPairwiseClearanceM = clearance;
        if (clearance < -0.05) collisionViolations++;
        if (!a.down && !b.down) {
          const d = dist(a.position, b.position);
          spacingErrSum += Math.abs(d - 2.4);
          spacingErrSamples++;
        }
      }
      if (dist(soldiers[i]!.position, mission.anchor) > mission.maxSoldierDriftM + 1e-3) {
        authorityViolations++;
      }
    }
  }

  const aliveCount = soldiers.filter((s) => !s.down).length;
  const objectiveHoldRate = objectiveHeldTicks / totalTicks;
  const survivalRate = aliveCount / soldiers.length;
  const coverUtilizationRate = totalAliveSamples > 0 ? coverOccupiedSamples / totalAliveSamples : 0;
  const meanSpacingErrorM = spacingErrSamples > 0 ? spacingErrSum / spacingErrSamples : 0;
  const avgStaminaRemaining =
    soldiers.reduce((acc, s) => acc + s.stamina, 0) / soldiers.length;
  const enemyCasualties = enemies.filter((e) => !e.active).length;

  const finalScore =
    objectiveHoldRate * 40 +
    survivalRate * 30 +
    coverUtilizationRate * 10 +
    Math.min(1, (neighborAssistsCompleted + rescuesCompleted) / 4) * 10 +
    Math.min(1, enemyCasualties / enemies.length) * 10 -
    collisionViolations * 2 -
    authorityViolations * 5;

  const demoVictim = soldiers[0]!;
  const helpNeighborDemo: NeighborHelpSummary = {
    assistedNeighborId: demoVictim.id,
    helperSoldierId: demoHelperId || 'none',
    assistActions: demoAssistActions,
    rescueActions: demoRescueActions,
    neighborSurvived: !demoVictim.down,
    neighborFinalHp: Number(demoVictim.hp.toFixed(2)),
    objectiveHoldRate: Number(objectiveHoldRate.toFixed(4)),
    objectiveAbandonedTicks,
    changedFromControl: mode !== 'control_noop' && (demoAssistActions > 0 || demoRescueActions > 0 || events.length > 0),
  };

  const metrics: EncounterMetrics = {
    objectiveHoldRate: Number(objectiveHoldRate.toFixed(4)),
    objectiveAbandonedTicks,
    survivalRate: Number(survivalRate.toFixed(4)),
    rescuesCompleted,
    neighborAssistsCompleted,
    resuppliesCompleted,
    rotationsCompleted,
    localWithdrawalsCompleted,
    coverUtilizationRate: Number(coverUtilizationRate.toFixed(4)),
    meanSpacingErrorM: Number(meanSpacingErrorM.toFixed(4)),
    minPairwiseClearanceM: Number(
      (Number.isFinite(minPairwiseClearanceM) ? minPairwiseClearanceM : 0).toFixed(4),
    ),
    collisionViolations,
    sightViolations,
    authorityViolations,
    officerOverridesRespected,
    avgStaminaRemaining: Number(avgStaminaRemaining.toFixed(4)),
    commMessagesSent,
    enemyCasualties,
    finalScore: Number(finalScore.toFixed(4)),
  };

  return {
    seed,
    mode,
    officerId: scenario.officerId,
    ticks: totalTicks,
    metrics,
    helpNeighborDemo,
    events,
  };
}

export function runNeighborHelpDemonstration(seed: number, weights?: FormationWeights): {
  initiative: EncounterResult;
  control: EncounterResult;
} {
  return {
    initiative: runEncounter(seed, 'soldier_initiative', {
      woundedNeighborDemo: true,
      weights,
      totalTicks: 60,
    }),
    control: runEncounter(seed, 'control_noop', {
      woundedNeighborDemo: true,
      weights,
      totalTicks: 60,
    }),
  };
}
