import { ASHFORD_SUPPLY_ROUTES, getEngagementSpec } from './theater.js';
import type {
  CampaignLossReason,
  EngagementEligibility,
  EngagementId,
  EngagementSpec,
  OfficerState,
  PriorCommitment,
  SeasonCampaignState,
  SeasonUnitState,
  SupplyRouteState,
  TerritoryControl,
  TheaterSectorId,
} from './types.js';

export const EXHAUSTION_FATIGUE_THRESHOLD = 0.68;

export function createInitialOfficers(): OfficerState[] {
  return [
    {
      officerId: 'off_halvorsen',
      name: 'Col. Halvorsen',
      rank: 'general',
      specialty: 'assault',
      status: 'available',
      moraleBonus: 2.0,
      recoveryDaysRemaining: 0,
      fatigue: 0.05,
      assignedSectorId: null,
      battlesLed: 0,
    },
    {
      officerId: 'off_mercer',
      name: 'Col. Mercer',
      rank: 'colonel',
      specialty: 'defense',
      status: 'available',
      moraleBonus: 1.5,
      recoveryDaysRemaining: 0,
      fatigue: 0.08,
      assignedSectorId: null,
      battlesLed: 0,
    },
    {
      officerId: 'off_takahashi',
      name: 'Capt. Takahashi',
      rank: 'captain',
      specialty: 'scout',
      status: 'available',
      moraleBonus: 1.0,
      recoveryDaysRemaining: 0,
      fatigue: 0.05,
      assignedSectorId: null,
      battlesLed: 0,
    },
    {
      officerId: 'off_sorensen',
      name: 'Capt. Sorensen',
      rank: 'captain',
      specialty: 'logistics',
      status: 'available',
      moraleBonus: 0.8,
      recoveryDaysRemaining: 0,
      fatigue: 0.04,
      assignedSectorId: 'old_mill',
      battlesLed: 0,
    },
  ];
}

export function evaluateSupplyRoutes(
  territory: Record<TheaterSectorId, TerritoryControl>,
  bridgeState: 'intact' | 'damaged' | 'destroyed',
): SupplyRouteState[] {
  return ASHFORD_SUPPLY_ROUTES.map((spec) => {
    const blockedBySectors: TheaterSectorId[] = [];
    for (const s of [spec.from, ...spec.via]) {
      if (territory[s] === 'enemy') {
        blockedBySectors.push(s);
      }
    }
    const bridgeBlocked = Boolean(spec.requiresBridge && bridgeState === 'destroyed');
    const bridgeDamaged = Boolean(spec.requiresBridge && bridgeState === 'damaged');

    let status: SupplyRouteState['status'] = 'intact';
    let throughputRatio = spec.capacity;

    if (bridgeBlocked || blockedBySectors.length >= 2 || territory[spec.from] === 'enemy') {
      status = 'severed';
      throughputRatio = 0;
    } else if (blockedBySectors.length === 1 || bridgeDamaged) {
      status = 'congested';
      throughputRatio = Number((spec.capacity * (bridgeDamaged ? 0.55 : 0.65)).toFixed(3));
    }

    return {
      id: spec.id,
      label: spec.label,
      status,
      throughputRatio,
      blockedBySectors,
      bridgeBlocked,
    };
  });
}

export function getBestSupplyThroughput(routes: readonly SupplyRouteState[]): number {
  let best = 0;
  for (const r of routes) {
    if (r.throughputRatio > best) best = r.throughputRatio;
  }
  return best;
}

export function getTotalCommittedTroops(commitments: readonly PriorCommitment[], day: number): number {
  let total = 0;
  for (const c of commitments) {
    if (c.active && c.expiresOnDay >= day) {
      total += c.committedTroops;
    }
  }
  return total;
}

export function getArmySeasonSummary(state: SeasonCampaignState) {
  const initialTotal = state.units.reduce((s, u) => s + u.initialCount, 0);
  const aliveTotal = state.units.reduce((s, u) => s + u.aliveCount, 0);
  const ammoInitialTotal = state.units.reduce((s, u) => s + u.ammoInitial, 0);
  const ammoRemainingTotal = state.units.reduce((s, u) => s + u.ammoRemaining, 0);
  const active = state.units.filter((u) => !u.destroyed);
  const totalWeight = Math.max(
    1,
    active.reduce((s, u) => s + Math.max(1, u.aliveCount), 0),
  );
  const avgFatigue =
    active.length > 0
      ? active.reduce((s, u) => s + u.fatigue * Math.max(1, u.aliveCount), 0) / totalWeight
      : 1;
  const exhaustedUnits = active.filter((u) => u.exhausted).length;
  const availableOfficers = state.officers.filter((o) => o.status === 'available').length;
  const committedTroops = getTotalCommittedTroops(state.commitments, state.day);

  return {
    initialTotal,
    aliveTotal,
    aliveRatio: initialTotal > 0 ? aliveTotal / initialTotal : 0,
    ammoInitialTotal,
    ammoRemainingTotal,
    ammoRatio: ammoInitialTotal > 0 ? ammoRemainingTotal / ammoInitialTotal : 1,
    avgFatigue,
    exhaustedUnits,
    availableOfficers,
    committedTroops,
    bestSupplyThroughput: getBestSupplyThroughput(state.supplyRoutes),
  };
}

export function selectLeadOfficer(
  officers: readonly OfficerState[],
  preferredId?: string,
): OfficerState | null {
  if (preferredId) {
    const chosen = officers.find((o) => o.officerId === preferredId && o.status === 'available');
    if (chosen) return chosen;
  }
  const available = officers.filter((o) => o.status === 'available');
  if (available.length === 0) return null;
  // Deterministic priority: highest moraleBonus, then lowest fatigue, then officerId.
  return [...available].sort((a, b) => {
    if (b.moraleBonus !== a.moraleBonus) return b.moraleBonus - a.moraleBonus;
    if (a.fatigue !== b.fatigue) return a.fatigue - b.fatigue;
    return a.officerId.localeCompare(b.officerId);
  })[0];
}

export function advanceOfficersBetweenDays(
  officers: readonly OfficerState[],
  leadOfficerId: string | null,
  isDefeat: boolean,
  isCostlyWin: boolean,
  isRallyMillRecovery: boolean,
): { officers: OfficerState[]; woundedOfficerId: string | null } {
  let woundedOfficerId: string | null = null;
  const next = officers.map((off) => {
    let status = off.status;
    let recoveryDaysRemaining = off.recoveryDaysRemaining;
    let fatigue = off.fatigue;
    let battlesLed = off.battlesLed;

    // Existing wounded/exhausted officers tick down recovery each day.
    if (status === 'wounded' || status === 'exhausted') {
      const recoveryStep = isRallyMillRecovery ? 2 : 1;
      recoveryDaysRemaining = Math.max(0, recoveryDaysRemaining - recoveryStep);
      fatigue = Math.max(0.05, fatigue - (isRallyMillRecovery ? 0.25 : 0.14));
      if (recoveryDaysRemaining === 0) {
        status = 'available';
      }
    } else if (off.officerId === leadOfficerId) {
      battlesLed += 1;
      fatigue = Math.min(1, fatigue + (isDefeat ? 0.34 : isCostlyWin ? 0.24 : 0.14));
      if (isDefeat || (isCostlyWin && fatigue >= 0.55)) {
        status = isDefeat ? 'wounded' : 'exhausted';
        recoveryDaysRemaining = isDefeat ? 2 : 1;
        woundedOfficerId = off.officerId;
      }
    } else if (status === 'available') {
      fatigue = Math.max(0.05, fatigue - 0.1);
    }

    return {
      ...off,
      status,
      recoveryDaysRemaining,
      fatigue: Number(fatigue.toFixed(4)),
      battlesLed,
    };
  });

  return { officers: next, woundedOfficerId };
}

export function tickCommitments(
  commitments: readonly PriorCommitment[],
  nextDay: number,
  engagement: EngagementSpec,
  leadOfficerId: string | null,
  won: boolean,
): PriorCommitment[] {
  const updated = commitments.map((c) => ({
    ...c,
    active: c.active && c.expiresOnDay >= nextDay,
  }));

  if (won && engagement.commitmentCostTroops && engagement.commitmentSectorId) {
    updated.push({
      id: `commit_${engagement.id}_d${nextDay}`,
      sectorId: engagement.commitmentSectorId,
      label: `Garrison at ${engagement.sectorId}`,
      committedTroops: engagement.commitmentCostTroops,
      officerId: leadOfficerId,
      expiresOnDay: nextDay + (engagement.commitmentDurationDays ?? 2) - 1,
      active: true,
    });
  }

  return updated;
}

export function evaluateEngagementEligibility(
  state: SeasonCampaignState,
  engagementId: EngagementId,
): EngagementEligibility {
  const spec = getEngagementSpec(engagementId);
  const summary = getArmySeasonSummary(state);
  const req = spec.requirements;
  const blockedReasons: string[] = [];

  if (req.minAliveRatio !== undefined && summary.aliveRatio < req.minAliveRatio) {
    blockedReasons.push(
      `Insufficient strength: ${(summary.aliveRatio * 100).toFixed(1)}% < ${(req.minAliveRatio * 100).toFixed(0)}%`,
    );
  }
  if (req.minAmmoRatio !== undefined && summary.ammoRatio < req.minAmmoRatio) {
    blockedReasons.push(
      `Low ammo: ${(summary.ammoRatio * 100).toFixed(1)}% < ${(req.minAmmoRatio * 100).toFixed(0)}%`,
    );
  }
  if (req.maxAvgFatigue !== undefined && summary.avgFatigue > req.maxAvgFatigue) {
    blockedReasons.push(
      `Army too exhausted: ${(summary.avgFatigue * 100).toFixed(1)}% > ${(req.maxAvgFatigue * 100).toFixed(0)}%`,
    );
  }
  if (req.requiresBridgeIntact && state.bridgeState !== 'intact') {
    blockedReasons.push(`Stone bridge unavailable (state: ${state.bridgeState})`);
  }
  if (req.requiresSupplyRouteIntact && summary.bestSupplyThroughput <= 0) {
    blockedReasons.push('All supply routes severed');
  }
  if (req.requiresSightingTag) {
    const activeSighting = state.sightings.some(
      (s) => s.revealedRouteTag === req.requiresSightingTag && s.expiresOnDay >= state.day,
    );
    if (!activeSighting) {
      blockedReasons.push(`Missing intel sighting: ${req.requiresSightingTag}`);
    }
  }
  if (req.requiresAvailableOfficer && summary.availableOfficers <= 0) {
    blockedReasons.push('No available officers to lead');
  }

  return {
    engagementId: spec.id,
    label: spec.label,
    day: spec.day,
    sectorId: spec.sectorId,
    viable: blockedReasons.length === 0,
    blockedReasons,
    isRecoveryPath: spec.isRecoveryPath,
  };
}

export function checkCampaignLoss(
  units: readonly SeasonUnitState[],
  supplyRoutes: readonly SupplyRouteState[],
  territory: Record<TheaterSectorId, TerritoryControl>,
  consecutiveDefeats: number,
  isFinale: boolean,
  finaleWinnerArmyId: -1 | 0 | 1 | 2,
  suppliesRemaining: number,
): { lost: boolean; reason: CampaignLossReason } {
  if (units.every((u) => u.destroyed || u.aliveCount <= 0)) {
    return { lost: true, reason: 'army_destroyed' };
  }
  if (isFinale && finaleWinnerArmyId === 1) {
    return { lost: true, reason: 'finale_defeated' };
  }
  const allRoutesSevered = supplyRoutes.every((r) => r.status === 'severed');
  if (allRoutesSevered && suppliesRemaining <= 0) {
    return { lost: true, reason: 'supply_collapse' };
  }
  if (consecutiveDefeats >= 2 && (territory.home_depot === 'enemy' || allRoutesSevered)) {
    return { lost: true, reason: 'consec_defeats_home_lost' };
  }
  return { lost: false, reason: 'none' };
}
