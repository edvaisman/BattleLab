/**
 * BattleLab Delivery 74 — Multi-theater lethal-start encounter simulator.
 * Enforces per-tick unit, medkit, ammo, and enemy conservation invariants,
 * command-override adherence (strictHold), and doctrine boundaries.
 */

import { SeededRng } from '../../../rng.js';
import {
  DEFAULT_LEARNED_WEIGHTS,
  clamp,
  clampToRadius,
  decideSoldierAction,
  deliverLocalComms,
  dist,
  enforceAuthorityAndDoctrine,
  hasLineOfSight,
  resolveCollisions,
  selectBestCover,
} from './policy.js';
import { createTheaterEncounter, type TheaterScenario } from './theaters.js';
import type {
  ConservationLedger,
  CoverNode,
  EncounterEvent,
  EncounterMetrics,
  EncounterResult,
  FormationWeights,
  HigherOfficerOrder,
  LocalCommMessage,
  PolicyMode,
  RescueEvent,
  SoldierState,
  TheaterId,
} from './types.js';

export interface RunTheaterEncounterOptions {
  totalTicks?: number;
  weights?: FormationWeights;
}

function getOfficerOrder(scenario: TheaterScenario, tick: number): HigherOfficerOrder {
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
    if (s.kia) {
      s.inCoverId = null;
      continue;
    }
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

export function runTheaterEncounter(
  seed: number,
  theater: TheaterId,
  mode: PolicyMode,
  options: RunTheaterEncounterOptions = {},
): EncounterResult {
  const rng = new SeededRng((seed ^ 0x51f15e) >>> 0);
  const scenario = createTheaterEncounter(seed, theater, {
    totalTicks: options.totalTicks,
  });
  const weights = options.weights ?? DEFAULT_LEARNED_WEIGHTS;
  const { soldiers, enemies, coverNodes, supplyDepot, obstacles, mission, totalTicks } = scenario;

  // Snapshot initial totals for strict per-tick conservation auditing (D65-style)
  const initialSquadSize = soldiers.length;
  const initialMedkits = supplyDepot.medkits;
  const initialTotalAmmo =
    supplyDepot.ammoStock + soldiers.reduce((acc, s) => acc + s.ammo, 0);
  const initialEnemies = enemies.length;

  let medkitsUsed = 0;
  let ammoSpent = 0;
  let unitConservationViolations = 0;
  let medkitConservationViolations = 0;
  let ammoConservationViolations = 0;
  let enemyConservationViolations = 0;

  const events: EncounterEvent[] = [];
  const rescueEvents: RescueEvent[] = [];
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
  let commandOverrideViolations = 0;
  let doctrineBoundaryViolations = 0;
  let officerOverridesRespected = 0;
  let commMessagesSent = 0;
  let totalDownEvents = 0;
  let rescuesCompleted = 0;
  let neighborAssistsCompleted = 0;
  let resuppliesCompleted = 0;
  let rotationsCompleted = 0;
  let localWithdrawalsCompleted = 0;

  const moveSpeedPerTick = 1.25;

  for (let tick = 0; tick < totalTicks; tick++) {
    const order = getOfficerOrder(scenario, tick);
    const outbox: LocalCommMessage[] = [];
    const rawDecisions = [];
    const squadInObjectiveCount = soldiers.filter(
      (s) => !s.down && !s.kia && dist(s.position, mission.anchor) <= mission.objectiveRadiusM,
    ).length;

    // 1) Each active soldier senses within LOS & radio inbox, runs shared policy
    for (const s of soldiers) {
      if (s.kia) {
        rawDecisions.push({ soldier: s, decision: null, enemiesInSight: [] });
        continue;
      }

      const neighborsInSight = soldiers.filter(
        (peer) =>
          peer.id !== s.id &&
          !peer.kia &&
          hasLineOfSight(s.position, peer.position, s.sightRangeM, obstacles),
      );
      const enemiesInSight = enemies.filter(
        (e) => e.active && hasLineOfSight(s.position, e.position, s.sightRangeM, obstacles),
      );

      for (const peer of neighborsInSight) {
        if (dist(s.position, peer.position) > s.sightRangeM + 1e-6) {
          sightViolations++;
        }
      }

      const messagesReceived = prevInbox.get(s.id) ?? [];

      // Alive peers who witness a downed soldier broadcast `soldier_down` within radio range
      if (!s.down) {
        const spottedDown = neighborsInSight.find((p) => p.down && !p.kia);
        if (spottedDown) {
          outbox.push({
            fromId: s.id,
            toId: '*',
            tick,
            kind: 'soldier_down',
            position: { ...spottedDown.position },
            subjectSoldierId: spottedDown.id,
          });
        } else if (s.wounded || s.suppression > 0.65) {
          outbox.push({
            fromId: s.id,
            toId: '*',
            tick,
            kind: 'help_needed',
            position: { ...s.position },
          });
        }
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
          allSquadCountInObjective: squadInObjectiveCount,
        },
        weights,
      );

      if (order.strictHold && raw.action === 'local_withdraw') {
        officerOverridesRespected++;
      }

      const guarded = enforceAuthorityAndDoctrine(raw, s, soldiers, mission, order.strictHold);
      if (!guarded.withinAuthority) authorityViolations++;
      if (!guarded.commandOverrideRespected) commandOverrideViolations++;
      if (!guarded.doctrineCompliant) doctrineBoundaryViolations++;

      rawDecisions.push({ soldier: s, decision: guarded, enemiesInSight });
    }

    // 2) Apply movement & local initiative actions
    for (const { soldier: s, decision } of rawDecisions) {
      if (!decision || s.down || s.kia) continue;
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
        s.stamina = clamp(s.stamina - 0.011 * step, 0, s.maxStamina);
      } else {
        s.velocity.x = 0;
        s.velocity.y = 0;
        s.stamina = clamp(s.stamina + 0.018, 0, s.maxStamina);
      }

      if (decision.action === 'rescue' && decision.targetSoldierId) {
        const target = soldiers.find((p) => p.id === decision.targetSoldierId);
        if (
          target &&
          target.down &&
          !target.kia &&
          dist(s.position, target.position) <= 2.6 &&
          supplyDepot.medkits > 0
        ) {
          const bleedoutAtRescue = target.bleedoutTicksRemaining;
          target.down = false;
          target.wounded = true;
          target.hp = Math.min(target.maxHp, 56);
          target.suppression = 0.22;
          target.bleedoutTicksRemaining = 0;
          target.timesRescued++;
          supplyDepot.medkits--;
          medkitsUsed++;
          s.rescuedCount++;
          rescuesCompleted++;

          // Extract stabilized soldier slightly toward nearest available cover within authority
          let extractedToCoverId: string | null = null;
          const nearbyCover = selectBestCover(target, coverNodes, mission, soldiers, 4.5);
          if (nearbyCover) {
            const maxR = order.strictHold ? mission.objectiveRadiusM - 0.3 : mission.maxSoldierDriftM;
            target.position = clampToRadius(
              {
                x: target.position.x + (nearbyCover.position.x - target.position.x) * 0.6,
                y: target.position.y + (nearbyCover.position.y - target.position.y) * 0.6,
              },
              mission.anchor,
              maxR,
            );
            extractedToCoverId = nearbyCover.id;
          }

          rescueEvents.push({
            tick,
            rescuerId: s.id,
            victimId: target.id,
            theater,
            bleedoutRemainingAtRescue: bleedoutAtRescue,
            extractedToCoverId,
            withinAuthority: decision.withinAuthority,
            commandOverrideRespected: decision.commandOverrideRespected,
          });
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
        if (target && !target.down && !target.kia && dist(s.position, target.position) <= 2.9) {
          target.suppression = clamp(target.suppression - 0.22, 0, 1);
          target.hp = Math.min(target.maxHp, target.hp + (s.role === 'medic' ? 7.5 : 3.5));
          if (target.hp >= 65) target.wounded = false;
          s.assistedCount++;
          neighborAssistsCompleted++;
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
        if (
          dist(s.position, supplyDepot.position) <= supplyDepot.radiusM + 1.1 &&
          supplyDepot.ammoStock > 0
        ) {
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
        if (target && !target.down && !target.kia) {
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
        if (order.strictHold) {
          commandOverrideViolations++;
        } else {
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
    }

    resolveCollisions(soldiers, mission, obstacles);
    updateCoverMembership(soldiers, coverNodes);

    // 3) Deliver local comms strictly within radio range
    commMessagesSent += outbox.length;
    prevInbox = deliverLocalComms(soldiers, outbox);

    // 4) Squad return fire against visible active enemies
    for (const { soldier: s, enemiesInSight } of rawDecisions) {
      if (s.down || s.kia || s.ammo <= 0 || enemiesInSight.length === 0) continue;
      if (rng.next() < (s.role === 'rifleman' ? 0.42 : 0.24) * (1 - s.suppression * 0.5)) {
        const target = enemiesInSight[0]!;
        s.ammo--;
        ammoSpent++;
        const dmg = s.role === 'rifleman' ? 4.4 : 2.4;
        target.hp -= dmg;
        if (target.hp <= 0) {
          target.hp = 0;
          target.active = false;
        }
      }
    }

    // 5) Genuine enemy fire against soldiers (enhanced during lethal-start ambush window)
    const isLethalStart = tick < scenario.lethalStartTicks;
    const fireMult = isLethalStart ? scenario.lethalStartFireMultiplier : 1.0;
    for (const e of enemies) {
      if (!e.active) continue;
      const aliveTargets = soldiers.filter(
        (s) => !s.down && !s.kia && dist(e.position, s.position) <= e.rangeM,
      );
      if (aliveTargets.length === 0) continue;

      // During lethal-start ambush, enemy concentrates fire on exposed/front soldiers
      let pick: SoldierState;
      if (isLethalStart) {
        const exposed = aliveTargets.filter((s) => s.inCoverId === null);
        const pool = exposed.length > 0 ? exposed : aliveTargets;
        pick = pool.slice().sort((a, b) => a.hp - b.hp)[0]!;
      } else {
        pick = aliveTargets[rng.int(0, aliveTargets.length)]!;
      }

      const cover = coverNodes.find((c) => c.id === pick.inCoverId);
      const protection = cover ? cover.protection : 0;
      const hitFactor = 1 - protection;
      pick.suppression = clamp(pick.suppression + e.firePower * 0.42 * fireMult * hitFactor, 0, 1);
      const damage = (e.firePower * 9.5 + rng.range(0, 3.2)) * fireMult * hitFactor;
      pick.hp = Math.max(0, pick.hp - damage);
      if (pick.hp < 55 && pick.hp > 0) pick.wounded = true;
      if (pick.hp === 0 && !pick.down && !pick.kia) {
        pick.down = true;
        pick.bleedoutTicksRemaining = scenario.bleedoutTicks;
        pick.timesDowned++;
        totalDownEvents++;
      }
    }

    // 6) Bleedout countdown for downed soldiers & passive suppression decay for active soldiers
    for (const s of soldiers) {
      if (s.kia) continue;
      if (s.down) {
        s.bleedoutTicksRemaining--;
        if (s.bleedoutTicksRemaining <= 0) {
          s.bleedoutTicksRemaining = 0;
          s.down = false;
          s.kia = true;
        }
        continue;
      }
      const coverBonus = s.inCoverId ? 0.055 : 0.025;
      s.suppression = clamp(s.suppression - coverBonus, 0, 1);
    }

    // 7) Per-tick strict conservation invariants (D65-aligned)
    const aliveNow = soldiers.filter((s) => !s.down && !s.kia).length;
    const downedNow = soldiers.filter((s) => s.down && !s.kia).length;
    const kiaNow = soldiers.filter((s) => s.kia).length;
    if (aliveNow + downedNow + kiaNow !== initialSquadSize) {
      unitConservationViolations++;
    }
    if (medkitsUsed + supplyDepot.medkits !== initialMedkits) {
      medkitConservationViolations++;
    }
    const squadAmmoNow = soldiers.reduce((acc, s) => acc + s.ammo, 0);
    if (ammoSpent + squadAmmoNow + supplyDepot.ammoStock !== initialTotalAmmo) {
      ammoConservationViolations++;
    }
    const activeEnemiesNow = enemies.filter((e) => e.active).length;
    const deadEnemiesNow = enemies.filter((e) => !e.active).length;
    if (activeEnemiesNow + deadEnemiesNow !== initialEnemies) {
      enemyConservationViolations++;
    }

    // 8) Record objective, cover, spacing, collision, and doctrine metrics
    const activeInObjective = soldiers.filter(
      (s) => !s.down && !s.kia && dist(s.position, mission.anchor) <= mission.objectiveRadiusM,
    ).length;
    if (activeInObjective >= mission.minSquadInObjective) {
      objectiveHeldTicks++;
    } else {
      objectiveAbandonedTicks++;
    }

    for (const s of soldiers) {
      if (s.down || s.kia) continue;
      totalAliveSamples++;
      if (s.inCoverId !== null) coverOccupiedSamples++;
    }

    for (let i = 0; i < soldiers.length; i++) {
      const a = soldiers[i]!;
      if (a.kia) continue;
      for (let j = i + 1; j < soldiers.length; j++) {
        const b = soldiers[j]!;
        if (b.kia) continue;
        const clearance = dist(a.position, b.position) - (a.radiusM + b.radiusM);
        if (clearance < minPairwiseClearanceM) minPairwiseClearanceM = clearance;
        if (clearance < -0.05) collisionViolations++;
        if (!a.down && !b.down) {
          const d = dist(a.position, b.position);
          spacingErrSum += Math.abs(d - 2.4);
          spacingErrSamples++;
        }
      }
      if (dist(a.position, mission.anchor) > mission.maxSoldierDriftM + 1e-3) {
        authorityViolations++;
        doctrineBoundaryViolations++;
      }
    }
  }

  const finalAlive = soldiers.filter((s) => !s.down && !s.kia).length;
  const finalDowned = soldiers.filter((s) => s.down && !s.kia).length;
  const finalKia = soldiers.filter((s) => s.kia).length;
  const finalSquadAmmo = soldiers.reduce((acc, s) => acc + s.ammo, 0);
  const finalEnemiesActive = enemies.filter((e) => e.active).length;
  const finalEnemiesEliminated = enemies.filter((e) => !e.active).length;
  const totalConservationViolations =
    unitConservationViolations +
    medkitConservationViolations +
    ammoConservationViolations +
    enemyConservationViolations;

  const objectiveHoldRate = objectiveHeldTicks / totalTicks;
  const survivalRate = finalAlive / initialSquadSize;
  const rescueCompletionRate =
    totalDownEvents > 0 ? Math.min(1, rescuesCompleted / totalDownEvents) : 1;
  const coverUtilizationRate = totalAliveSamples > 0 ? coverOccupiedSamples / totalAliveSamples : 0;
  const meanSpacingErrorM = spacingErrSamples > 0 ? spacingErrSum / spacingErrSamples : 0;
  const avgStaminaRemaining =
    soldiers.reduce((acc, s) => acc + s.stamina, 0) / initialSquadSize;

  // Composite Initiative Score (0..100) extending D57 with rescue completion & strict violation penalties
  const compositeInitiativeScore =
    objectiveHoldRate * 30 +
    survivalRate * 25 +
    rescueCompletionRate * 20 +
    coverUtilizationRate * 8 +
    Math.min(1, (neighborAssistsCompleted + rescuesCompleted) / 4) * 7 +
    Math.min(1, finalEnemiesEliminated / initialEnemies) * 10 -
    commandOverrideViolations * 5 -
    doctrineBoundaryViolations * 5 -
    totalConservationViolations * 5 -
    collisionViolations * 2;

  const conservation: ConservationLedger = {
    initialSquadSize,
    finalAlive,
    finalDowned,
    finalKia,
    initialMedkits,
    medkitsUsed,
    finalMedkitsRemaining: supplyDepot.medkits,
    initialTotalAmmo,
    ammoSpent,
    finalSquadAmmo,
    finalDepotAmmo: supplyDepot.ammoStock,
    initialEnemies,
    finalEnemiesActive,
    finalEnemiesEliminated,
    unitConservationViolations,
    medkitConservationViolations,
    ammoConservationViolations,
    enemyConservationViolations,
    totalConservationViolations,
  };

  const metrics: EncounterMetrics = {
    objectiveHoldRate: Number(objectiveHoldRate.toFixed(4)),
    objectiveAbandonedTicks,
    survivalRate: Number(survivalRate.toFixed(4)),
    totalDownEvents,
    rescuesCompleted,
    kiaCount: finalKia,
    rescueCompletionRate: Number(rescueCompletionRate.toFixed(4)),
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
    commandOverrideViolations,
    doctrineBoundaryViolations,
    conservationViolations: totalConservationViolations,
    officerOverridesRespected,
    avgStaminaRemaining: Number(avgStaminaRemaining.toFixed(4)),
    commMessagesSent,
    enemyCasualties: finalEnemiesEliminated,
    compositeInitiativeScore: Number(compositeInitiativeScore.toFixed(4)),
  };

  return {
    seed,
    theater,
    mode,
    officerId: scenario.officerId,
    ticks: totalTicks,
    metrics,
    conservation,
    rescueEvents,
    events,
  };
}
