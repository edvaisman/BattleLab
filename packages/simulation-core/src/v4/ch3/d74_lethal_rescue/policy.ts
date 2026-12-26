/**
 * BattleLab Delivery 74 — Shared local soldier policy with strict authority,
 * commander-override, doctrine-boundary, LOS, radio range, and collision guards.
 */

import type {
  CoverNode,
  FormationWeights,
  LocalCommMessage,
  MissionMandate,
  Obstacle,
  PolicyMode,
  SharedPolicyObservation,
  SoldierActionDecision,
  SoldierState,
  Vec2,
} from './types.js';

export const DEFAULT_LEARNED_WEIGHTS: FormationWeights = {
  spacingGain: 1.15,
  coverWeight: 0.95,
  rotateStaminaThreshold: 0.40,
  withdrawSuppressionThreshold: 0.70,
  assistRadiusM: 7.0,
};

export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function clampToRadius(pos: Vec2, center: Vec2, maxRadius: number): Vec2 {
  const dx = pos.x - center.x;
  const dy = pos.y - center.y;
  const d = Math.hypot(dx, dy);
  if (d <= maxRadius || d === 0) return { x: pos.x, y: pos.y };
  const scale = maxRadius / d;
  return { x: center.x + dx * scale, y: center.y + dy * scale };
}

export function segmentIntersectsCircle(a: Vec2, b: Vec2, center: Vec2, radius: number): boolean {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;
  if (lenSq === 0) return dist(a, center) < radius;
  const t = clamp(((center.x - a.x) * abx + (center.y - a.y) * aby) / lenSq, 0, 1);
  const closest = { x: a.x + t * abx, y: a.y + t * aby };
  return dist(closest, center) < radius;
}

export function hasLineOfSight(
  from: Vec2,
  to: Vec2,
  sightRangeM: number,
  obstacles: readonly Obstacle[],
): boolean {
  if (dist(from, to) > sightRangeM) return false;
  for (const obs of obstacles) {
    if (!obs.blocksSight) continue;
    if (segmentIntersectsCircle(from, to, obs.position, obs.radiusM)) {
      return false;
    }
  }
  return true;
}

export function deliverLocalComms(
  soldiers: readonly SoldierState[],
  outbox: readonly LocalCommMessage[],
): Map<string, LocalCommMessage[]> {
  const inbox = new Map<string, LocalCommMessage[]>();
  for (const s of soldiers) {
    inbox.set(s.id, []);
  }
  for (const msg of outbox) {
    const sender = soldiers.find((s) => s.id === msg.fromId);
    if (!sender || sender.down || sender.kia) continue;
    for (const peer of soldiers) {
      if (peer.id === sender.id || peer.down || peer.kia) continue;
      if (dist(sender.position, peer.position) <= sender.radioRangeM) {
        if (msg.toId === '*' || msg.toId === peer.id) {
          inbox.get(peer.id)!.push(msg);
        }
      }
    }
  }
  return inbox;
}

export function resolveCollisions(
  soldiers: SoldierState[],
  mission: MissionMandate,
  obstacles: readonly Obstacle[],
): void {
  const iterations = 8;
  for (let iter = 0; iter < iterations; iter++) {
    for (let i = 0; i < soldiers.length; i++) {
      const a = soldiers[i]!;
      if (a.kia) continue;
      for (let j = i + 1; j < soldiers.length; j++) {
        const b = soldiers[j]!;
        if (b.kia) continue;
        const minDist = a.radiusM + b.radiusM + 0.1;
        const dx = b.position.x - a.position.x;
        const dy = b.position.y - a.position.y;
        const d = Math.hypot(dx, dy);
        if (d < minDist) {
          const nx = d > 1e-6 ? dx / d : Math.cos((i + 1) * 1.1);
          const ny = d > 1e-6 ? dy / d : Math.sin((i + 1) * 1.1);
          const push = (minDist - d) * 0.52;
          if (!a.down && !b.down) {
            a.position.x -= nx * push;
            a.position.y -= ny * push;
            b.position.x += nx * push;
            b.position.y += ny * push;
          } else if (!a.down) {
            a.position.x -= nx * (minDist - d);
            a.position.y -= ny * (minDist - d);
          } else if (!b.down) {
            b.position.x += nx * (minDist - d);
            b.position.y += ny * (minDist - d);
          }
        }
      }
    }
    for (const s of soldiers) {
      if (s.kia) continue;
      for (const obs of obstacles) {
        const minObs = obs.radiusM + s.radiusM + 0.05;
        const dx = s.position.x - obs.position.x;
        const dy = s.position.y - obs.position.y;
        const d = Math.hypot(dx, dy);
        if (d < minObs) {
          const nx = d > 1e-6 ? dx / d : 1;
          const ny = d > 1e-6 ? dy / d : 0;
          s.position.x = obs.position.x + nx * minObs;
          s.position.y = obs.position.y + ny * minObs;
        }
      }
      s.position = clampToRadius(s.position, mission.anchor, mission.maxSoldierDriftM);
    }
  }
}

export function enforceAuthorityAndDoctrine(
  decision: SoldierActionDecision,
  self: SoldierState,
  allSoldiers: readonly SoldierState[],
  mission: MissionMandate,
  strictHold: boolean,
): SoldierActionDecision {
  // 1) Command override: strictHold strictly forbids discretionary local withdrawal
  if (strictHold && decision.action === 'local_withdraw') {
    return {
      soldierId: self.id,
      action: 'hold',
      targetPos: clampToRadius(self.assignedSlot, mission.anchor, mission.objectiveRadiusM - 0.5),
      reason: 'officer_strict_hold_override',
      withinAuthority: true,
      objectivePreserved: true,
      commandOverrideRespected: true,
      doctrineCompliant: true,
    };
  }

  // 2) Doctrine guard: cannot rescue/assist if mission disables it or target is invalid
  if (decision.action === 'rescue' && !mission.allowRescue) {
    return {
      soldierId: self.id,
      action: 'hold',
      targetPos: clampToRadius(self.assignedSlot, mission.anchor, mission.objectiveRadiusM - 0.5),
      reason: 'doctrine_rescue_disabled',
      withinAuthority: true,
      objectivePreserved: true,
      commandOverrideRespected: true,
      doctrineCompliant: true,
    };
  }

  let target = clampToRadius(decision.targetPos, mission.anchor, mission.maxSoldierDriftM);
  // During strictHold, also keep target inside objectiveRadiusM
  if (strictHold && dist(target, mission.anchor) > mission.objectiveRadiusM - 0.25) {
    target = clampToRadius(target, mission.anchor, mission.objectiveRadiusM - 0.25);
  }

  const withinAuthority = dist(target, mission.anchor) <= mission.maxSoldierDriftM + 1e-6;
  const othersInObjective = allSoldiers.filter(
    (s) =>
      s.id !== self.id &&
      !s.down &&
      !s.kia &&
      dist(s.position, mission.anchor) <= mission.objectiveRadiusM,
  ).length;

  let objectivePreserved = true;
  if (
    othersInObjective < mission.minSquadInObjective &&
    dist(target, mission.anchor) > mission.objectiveRadiusM
  ) {
    target = clampToRadius(target, mission.anchor, mission.objectiveRadiusM - 0.4);
    objectivePreserved = true;
  } else if (
    othersInObjective + (dist(target, mission.anchor) <= mission.objectiveRadiusM ? 1 : 0) <
    mission.minSquadInObjective
  ) {
    objectivePreserved = false;
  }

  const commandOverrideRespected = !(
    strictHold &&
    (decision.action === 'local_withdraw' || dist(target, mission.anchor) > mission.objectiveRadiusM + 1e-3)
  );
  const doctrineCompliant = withinAuthority && commandOverrideRespected;

  return {
    ...decision,
    targetPos: target,
    withinAuthority,
    objectivePreserved,
    commandOverrideRespected,
    doctrineCompliant,
  };
}

export function selectBestCover(
  self: SoldierState,
  coverNodes: readonly CoverNode[],
  mission: MissionMandate,
  allVisibleSoldiers: readonly SoldierState[],
  maxRange: number,
): CoverNode | null {
  let best: CoverNode | null = null;
  let bestScore = -Infinity;
  for (const node of coverNodes) {
    const d = dist(self.position, node.position);
    if (d > maxRange) continue;
    if (dist(node.position, mission.anchor) > mission.maxSoldierDriftM) continue;
    const occupants = allVisibleSoldiers.filter(
      (s) =>
        s.id !== self.id &&
        !s.down &&
        !s.kia &&
        dist(s.position, node.position) <= node.radiusM + 0.5,
    ).length;
    if (occupants >= node.capacity) continue;
    const objPenalty = dist(node.position, mission.anchor) > mission.objectiveRadiusM ? 0.45 : 0;
    const score = node.protection * 2.2 - d * 0.14 - objPenalty;
    if (score > bestScore) {
      bestScore = score;
      best = node;
    }
  }
  return best;
}

function computeSpacingTarget(
  self: SoldierState,
  neighbors: readonly SoldierState[],
  mission: MissionMandate,
  desiredSpacingM: number,
): Vec2 {
  let fx = (self.assignedSlot.x - self.position.x) * 0.35;
  let fy = (self.assignedSlot.y - self.position.y) * 0.35;
  for (const n of neighbors) {
    if (n.down || n.kia) continue;
    const dx = self.position.x - n.position.x;
    const dy = self.position.y - n.position.y;
    const d = Math.hypot(dx, dy);
    if (d < desiredSpacingM && d > 1e-4) {
      const push = (desiredSpacingM - d) * 0.65;
      fx += (dx / d) * push;
      fy += (dy / d) * push;
    }
  }
  const raw = { x: self.position.x + fx, y: self.position.y + fy };
  return clampToRadius(raw, mission.anchor, mission.maxSoldierDriftM - 0.25);
}

/**
 * Shared local soldier policy across `rules`, `learned_formation`, and `soldier_initiative`.
 */
export function decideSoldierAction(
  mode: PolicyMode,
  obs: SharedPolicyObservation,
  weights: FormationWeights = DEFAULT_LEARNED_WEIGHTS,
): SoldierActionDecision {
  const {
    self,
    neighborsInSight,
    messagesReceived,
    enemiesInSight,
    coverNodes,
    supplyDepot,
    order,
    tick,
  } = obs;
  const mission = order.mission;

  if (self.down || self.kia) {
    return {
      soldierId: self.id,
      action: 'hold',
      targetPos: { ...self.position },
      reason: self.kia ? 'soldier_kia' : 'soldier_down_awaiting_rescue',
      withinAuthority: true,
      objectivePreserved: true,
      commandOverrideRespected: true,
      doctrineCompliant: true,
    };
  }

  const underFire = self.suppression > 0.35 || enemiesInSight.length > 0;
  const desiredSpacingM =
    mode === 'learned_formation'
      ? 2.2 * weights.spacingGain
      : mode === 'soldier_initiative'
        ? 2.5
        : 2.0;

  // --- Mode 1: Rules (baseline: cover under high suppression + slot spacing; no rescue) ---
  if (mode === 'rules') {
    if (self.suppression > 0.55 && self.inCoverId === null) {
      const cover = selectBestCover(self, coverNodes, mission, neighborsInSight, 6.0);
      if (cover) {
        return {
          soldierId: self.id,
          action: 'take_cover',
          targetPos: { ...cover.position },
          reason: 'rule_cover_under_fire',
          withinAuthority: true,
          objectivePreserved: true,
          commandOverrideRespected: true,
          doctrineCompliant: true,
        };
      }
    }
    const spacingPos = computeSpacingTarget(self, neighborsInSight, mission, desiredSpacingM);
    if (dist(spacingPos, self.position) > 0.35) {
      return {
        soldierId: self.id,
        action: 'space_adjust',
        targetPos: spacingPos,
        reason: 'rule_maintain_spacing',
        withinAuthority: true,
        objectivePreserved: true,
        commandOverrideRespected: true,
        doctrineCompliant: true,
      };
    }
    return {
      soldierId: self.id,
      action: 'hold',
      targetPos: { ...self.assignedSlot },
      reason: 'rule_hold_slot',
      withinAuthority: true,
      objectivePreserved: true,
      commandOverrideRespected: true,
      doctrineCompliant: true,
    };
  }

  // --- Mode 2: Learned Formation (calibrated cover/spacing/rotate/withdraw; no rescue) ---
  if (mode === 'learned_formation') {
    if (
      mission.allowLocalWithdraw &&
      !order.strictHold &&
      self.suppression >= weights.withdrawSuppressionThreshold
    ) {
      const retreatDir = {
        x: mission.anchor.x - (enemiesInSight[0]?.position.x ?? mission.anchor.x + 10),
        y: mission.anchor.y - (enemiesInSight[0]?.position.y ?? mission.anchor.y),
      };
      const len = Math.hypot(retreatDir.x, retreatDir.y) || 1;
      const withdrawTarget = clampToRadius(
        {
          x: self.position.x + (retreatDir.x / len) * 2.0,
          y: self.position.y + (retreatDir.y / len) * 2.0,
        },
        mission.anchor,
        mission.objectiveRadiusM - 0.5,
      );
      return {
        soldierId: self.id,
        action: 'local_withdraw',
        targetPos: withdrawTarget,
        reason: 'adaptive_withdraw_high_suppression',
        withinAuthority: true,
        objectivePreserved: true,
        commandOverrideRespected: true,
        doctrineCompliant: true,
        commMessage: {
          fromId: self.id,
          toId: '*',
          tick,
          kind: 'withdrawing',
          position: { ...self.position },
        },
      };
    }

    if (underFire && weights.coverWeight > 0.4) {
      const cover = selectBestCover(self, coverNodes, mission, neighborsInSight, 7.5);
      if (cover && self.inCoverId !== cover.id) {
        return {
          soldierId: self.id,
          action: 'take_cover',
          targetPos: { ...cover.position },
          reason: 'adaptive_cover_seek',
          withinAuthority: true,
          objectivePreserved: true,
          commandOverrideRespected: true,
          doctrineCompliant: true,
          commMessage: {
            fromId: self.id,
            toId: '*',
            tick,
            kind: 'cover_call',
            position: { ...cover.position },
          },
        };
      }
    }

    if (self.role === 'shield_bearer' && self.stamina < weights.rotateStaminaThreshold) {
      const freshPeer = neighborsInSight.find(
        (n) => !n.down && !n.kia && !n.wounded && n.role === 'rifleman' && n.stamina > self.stamina + 0.2,
      );
      if (freshPeer) {
        return {
          soldierId: self.id,
          action: 'rotate_front',
          targetPos: { ...freshPeer.position },
          targetSoldierId: freshPeer.id,
          reason: 'adaptive_rotate_fatigued_front',
          withinAuthority: true,
          objectivePreserved: true,
          commandOverrideRespected: true,
          doctrineCompliant: true,
          commMessage: {
            fromId: self.id,
            toId: freshPeer.id,
            tick,
            kind: 'rotating',
            position: { ...self.position },
          },
        };
      }
    }

    const adaptivePos = computeSpacingTarget(self, neighborsInSight, mission, desiredSpacingM);
    if (dist(adaptivePos, self.position) > 0.3) {
      return {
        soldierId: self.id,
        action: 'space_adjust',
        targetPos: adaptivePos,
        reason: 'adaptive_formation_spacing',
        withinAuthority: true,
        objectivePreserved: true,
        commandOverrideRespected: true,
        doctrineCompliant: true,
      };
    }

    return {
      soldierId: self.id,
      action: 'hold',
      targetPos: { ...self.position },
      reason: 'adaptive_hold',
      withinAuthority: true,
      objectivePreserved: true,
      commandOverrideRespected: true,
      doctrineCompliant: true,
    };
  }

  // --- Mode 3: Full Individual Soldier Initiative (rescue + assist + resupply + withdraw + rotate + cover) ---
  // 1) Stabilize & extract downed squadmates within doctrine/authority bounds (prioritize most urgent bleedout)
  if (mission.allowRescue && supplyDepot.medkits > 0) {
    const downedMsg = messagesReceived.find((m) => m.kind === 'soldier_down');
    const downedCandidates = neighborsInSight
      .filter(
        (n) =>
          n.down &&
          !n.kia &&
          n.bleedoutTicksRemaining > 0 &&
          dist(n.position, mission.anchor) <= mission.maxSoldierDriftM &&
          (!order.strictHold || dist(n.position, mission.anchor) <= mission.objectiveRadiusM),
      )
      .sort((a, b) => a.bleedoutTicksRemaining - b.bleedoutTicksRemaining);

    const urgentDowned =
      downedCandidates.find((n) => downedMsg?.subjectSoldierId === n.id) ?? downedCandidates[0];

    if (
      urgentDowned &&
      (self.role === 'medic' ||
        self.role === 'runner' ||
        dist(self.position, urgentDowned.position) <= 5.5)
    ) {
      return {
        soldierId: self.id,
        action: 'rescue',
        targetPos: clampToRadius(
          urgentDowned.position,
          mission.anchor,
          order.strictHold ? mission.objectiveRadiusM - 0.3 : mission.maxSoldierDriftM,
        ),
        targetSoldierId: urgentDowned.id,
        reason: 'initiative_rescue_downed_soldier',
        withinAuthority: true,
        objectivePreserved: true,
        commandOverrideRespected: true,
        doctrineCompliant: true,
        commMessage: {
          fromId: self.id,
          toId: '*',
          tick,
          kind: 'rescuing',
          position: { ...urgentDowned.position },
          subjectSoldierId: urgentDowned.id,
        },
      };
    }
  }

  // 2) Assist wounded or heavily suppressed neighbor without abandoning objective
  const helpMsg = messagesReceived.find((m) => m.kind === 'help_needed');
  const vulnerableNeighbor = neighborsInSight.find(
    (n) =>
      !n.down &&
      !n.kia &&
      (n.wounded || n.suppression > 0.60 || (helpMsg && helpMsg.fromId === n.id)) &&
      dist(self.position, n.position) <= weights.assistRadiusM &&
      dist(n.position, mission.anchor) <= mission.objectiveRadiusM + 0.5,
  );
  if (
    mission.allowNeighborAssist &&
    vulnerableNeighbor &&
    (self.role === 'medic' || self.role === 'shield_bearer' || self.role === 'runner')
  ) {
    const assistTarget = clampToRadius(
      vulnerableNeighbor.position,
      mission.anchor,
      mission.objectiveRadiusM - 0.3,
    );
    return {
      soldierId: self.id,
      action: 'assist_neighbor',
      targetPos: assistTarget,
      targetSoldierId: vulnerableNeighbor.id,
      reason: 'initiative_assist_neighbor_hold_objective',
      withinAuthority: true,
      objectivePreserved: true,
      commandOverrideRespected: true,
      doctrineCompliant: true,
      commMessage: {
        fromId: self.id,
        toId: vulnerableNeighbor.id,
        tick,
        kind: 'assisting',
        position: assistTarget,
        subjectSoldierId: vulnerableNeighbor.id,
      },
    };
  }

  // 3) Resupply low ammo inside authority radius
  if (self.ammo <= 4 && supplyDepot.ammoStock > 0) {
    if (
      dist(supplyDepot.position, mission.anchor) <= mission.maxSoldierDriftM &&
      (!order.strictHold || dist(supplyDepot.position, mission.anchor) <= mission.objectiveRadiusM)
    ) {
      return {
        soldierId: self.id,
        action: 'resupply',
        targetPos: { ...supplyDepot.position },
        reason: 'initiative_resupply_low_ammo',
        withinAuthority: true,
        objectivePreserved: true,
        commandOverrideRespected: true,
        doctrineCompliant: true,
        commMessage: {
          fromId: self.id,
          toId: '*',
          tick,
          kind: 'ammo_low',
          position: { ...self.position },
        },
      };
    }
  }

  // 4) Local withdrawal under fatal suppression (when officer strictHold is inactive)
  if (
    mission.allowLocalWithdraw &&
    !order.strictHold &&
    self.suppression >= weights.withdrawSuppressionThreshold
  ) {
    const cover = selectBestCover(self, coverNodes, mission, neighborsInSight, 8.0);
    const threatPos = enemiesInSight[0]?.position ?? {
      x: mission.anchor.x + 12,
      y: mission.anchor.y,
    };
    const retreatTarget = cover
      ? clampToRadius(cover.position, mission.anchor, mission.objectiveRadiusM - 0.4)
      : clampToRadius(
          {
            x: self.position.x + Math.sign(mission.anchor.x - threatPos.x || -1) * 1.8,
            y: self.position.y + Math.sign(mission.anchor.y - threatPos.y) * 1.2,
          },
          mission.anchor,
          mission.objectiveRadiusM - 0.4,
        );
    return {
      soldierId: self.id,
      action: 'local_withdraw',
      targetPos: retreatTarget,
      reason: 'initiative_local_withdraw_to_safety',
      withinAuthority: true,
      objectivePreserved: true,
      commandOverrideRespected: true,
      doctrineCompliant: true,
      commMessage: {
        fromId: self.id,
        toId: '*',
        tick,
        kind: 'withdrawing',
        position: { ...self.position },
      },
    };
  }

  // 5) Rotate fatigued shield_bearer with fresher teammate
  if (self.role === 'shield_bearer' && self.stamina < weights.rotateStaminaThreshold + 0.08) {
    const fresh = neighborsInSight.find(
      (n) => !n.down && !n.kia && !n.wounded && n.stamina > self.stamina + 0.18 && n.role !== 'medic',
    );
    if (fresh) {
      return {
        soldierId: self.id,
        action: 'rotate_front',
        targetPos: { ...fresh.position },
        targetSoldierId: fresh.id,
        reason: 'initiative_rotate_fatigued_shield',
        withinAuthority: true,
        objectivePreserved: true,
        commandOverrideRespected: true,
        doctrineCompliant: true,
        commMessage: {
          fromId: self.id,
          toId: fresh.id,
          tick,
          kind: 'rotating',
          position: { ...self.position },
        },
      };
    }
  }

  // 6) Seek cover under fire
  if (underFire && self.inCoverId === null) {
    const cover = selectBestCover(self, coverNodes, mission, neighborsInSight, 8.0);
    if (cover) {
      return {
        soldierId: self.id,
        action: 'take_cover',
        targetPos: { ...cover.position },
        reason: 'initiative_take_cover',
        withinAuthority: true,
        objectivePreserved: true,
        commandOverrideRespected: true,
        doctrineCompliant: true,
        commMessage: {
          fromId: self.id,
          toId: '*',
          tick,
          kind: 'cover_call',
          position: { ...cover.position },
        },
      };
    }
  }

  // 7) Spacing adjustment
  const initSpacing = computeSpacingTarget(self, neighborsInSight, mission, desiredSpacingM);
  if (dist(initSpacing, self.position) > 0.3) {
    return {
      soldierId: self.id,
      action: 'space_adjust',
      targetPos: initSpacing,
      reason: 'initiative_spacing_adjust',
      withinAuthority: true,
      objectivePreserved: true,
      commandOverrideRespected: true,
      doctrineCompliant: true,
    };
  }

  return {
    soldierId: self.id,
    action: 'hold',
    targetPos: { ...self.position },
    reason: 'initiative_hold_ready',
    withinAuthority: true,
    objectivePreserved: true,
    commandOverrideRespected: true,
    doctrineCompliant: true,
  };
}
