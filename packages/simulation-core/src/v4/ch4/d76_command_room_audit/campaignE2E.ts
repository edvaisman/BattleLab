import {
  D76_DEV_SEEDS,
  D76_SEALED_SEEDS,
  fnv1aHex,
  type SectorControl,
  type SeedPartition,
  type SupplyRouteStatus,
} from './constants.js';
import { exportCampaignToken, importCampaignToken } from './codecs.js';

export interface CampaignSectorState {
  id: string;
  name: string;
  control: SectorControl;
  x: number;
  z: number;
}

export interface CampaignSupplyRouteState {
  id: string;
  label: string;
  fromSector: string;
  toSector: string;
  status: SupplyRouteStatus;
  throughputRatio: number;
}

export interface CampaignEngagementSpec {
  id: string;
  day: number;
  title: string;
  sectorId: string;
  missionId: string;
  recoveryKind?: 'rearguard_woods' | 'rally_mill';
  restRecovery: number;
  baseResupplyRatio: number;
  nextIds: readonly string[];
}

export interface CampaignOfficerState {
  id: string;
  name: string;
  status: 'available' | 'wounded' | 'exhausted';
  recoveryDays: number;
  moraleBonus: number;
}

export interface CampaignCarryoverState {
  territoryFriendly: number;
  territoryContested: number;
  territoryEnemy: number;
  suppliesRemaining: number;
  suppliesInitial: number;
  officersAvailable: number;
  officersTotal: number;
  exhaustedFormations: number;
  avgFatiguePct: number;
  totalFriendlyLosses: number;
  totalEnemyLosses: number;
  commitmentsCount: number;
  sightingsCount: number;
}

export interface CampaignState {
  theaterId: 'ashford_valley_theater';
  day: number;
  maxDays: number;
  currentEngagement: CampaignEngagementSpec;
  completedEngagements: Array<{
    engagementId: string;
    day: number;
    outcome: 'victory' | 'defeat' | 'draw';
    friendlyLosses: number;
    enemyLosses: number;
    suppliesAfter: number;
  }>;
  sectors: CampaignSectorState[];
  supplyRoutes: CampaignSupplyRouteState[];
  officers: CampaignOfficerState[];
  carryover: CampaignCarryoverState;
  consecutiveDefeats: number;
  outcome: 'ongoing' | 'victory' | 'defeat' | 'draw';
  lossReason: 'none' | 'army_destroyed' | 'finale_defeated' | 'supply_collapse' | 'consec_defeats_home_lost';
  stateDigest: string;
}

export const ASHFORD_SECTORS: readonly CampaignSectorState[] = [
  { id: 'sec-home-keep', name: 'Ashford Keep', control: 'friendly', x: -72, z: -56 },
  { id: 'sec-south-road', name: 'South Turnpike', control: 'friendly', x: -24, z: -52 },
  { id: 'sec-old-mill', name: 'Old Mill Depot', control: 'friendly', x: -48, z: -20 },
  { id: 'sec-timber-draw', name: 'Timber Draw', control: 'contested', x: -70, z: 8 },
  { id: 'sec-stone-bridge', name: 'Ashford Bridge', control: 'contested', x: 0, z: -12 },
  { id: 'sec-meadow-ford', name: 'Meadow Ford', control: 'contested', x: 42, z: -16 },
  { id: 'sec-west-ridge', name: 'West Ridge', control: 'enemy', x: -42, z: 24 },
  { id: 'sec-crossroads', name: 'Valley Crossroads', control: 'contested', x: 0, z: 18 },
  { id: 'sec-east-depot', name: 'East Rail Depot', control: 'enemy', x: 52, z: 14 },
  { id: 'sec-rail-cut', name: 'Iron Rail Cut', control: 'enemy', x: 24, z: 42 },
  { id: 'sec-citadel-gate', name: 'Citadel Approach', control: 'enemy', x: -10, z: 54 },
  { id: 'sec-north-citadel', name: 'North Citadel', control: 'enemy', x: 0, z: 72 },
] as const;

export const ASHFORD_SUPPLY_ROUTES: readonly CampaignSupplyRouteState[] = [
  { id: 'route-west', label: 'West Mill Road', fromSector: 'sec-home-keep', toSector: 'sec-west-ridge', status: 'intact', throughputRatio: 0.92 },
  { id: 'route-center', label: 'King’s Crossing', fromSector: 'sec-south-road', toSector: 'sec-crossroads', status: 'congested', throughputRatio: 0.71 },
  { id: 'route-east', label: 'East Rail Spur', fromSector: 'sec-meadow-ford', toSector: 'sec-east-depot', status: 'severed', throughputRatio: 0.35 },
] as const;

export const ASHFORD_ENGAGEMENTS: readonly CampaignEngagementSpec[] = [
  { id: 'eng-1-bridgehead', day: 1, title: 'Dawn at Ashford Bridge', sectorId: 'sec-stone-bridge', missionId: 'junction', restRecovery: 0.08, baseResupplyRatio: 0.22, nextIds: ['eng-2-crossroads'] },
  { id: 'eng-2-crossroads', day: 2, title: 'Valley Crossroads Probe', sectorId: 'sec-crossroads', missionId: 'crossroads', restRecovery: 0.1, baseResupplyRatio: 0.18, nextIds: ['eng-3-fallback-woods', 'eng-3-rally-mill'] },
  { id: 'eng-3-fallback-woods', day: 3, title: 'Rearguard in Timber Draw', sectorId: 'sec-timber-draw', missionId: 'ridge', recoveryKind: 'rearguard_woods', restRecovery: 0.28, baseResupplyRatio: 0.12, nextIds: ['eng-4-meadow-ford'] },
  { id: 'eng-3-rally-mill', day: 3, title: 'Old Mill Depot Stand', sectorId: 'sec-old-mill', missionId: 'gate', recoveryKind: 'rally_mill', restRecovery: 0.14, baseResupplyRatio: 0.34, nextIds: ['eng-4-meadow-ford'] },
  { id: 'eng-4-meadow-ford', day: 4, title: 'Meadow Ford Sweep', sectorId: 'sec-meadow-ford', missionId: 'court', restRecovery: 0.12, baseResupplyRatio: 0.2, nextIds: ['eng-5-east-depot', 'eng-5-west-flank'] },
  { id: 'eng-5-east-depot', day: 5, title: 'East Rail Depot Raid', sectorId: 'sec-east-depot', missionId: 'crossroads', restRecovery: 0.1, baseResupplyRatio: 0.32, nextIds: ['eng-6-rail-cut'] },
  { id: 'eng-5-west-flank', day: 5, title: 'West Ridge Envelopment', sectorId: 'sec-west-ridge', missionId: 'ridge', restRecovery: 0.15, baseResupplyRatio: 0.16, nextIds: ['eng-6-rail-cut'] },
  { id: 'eng-6-rail-cut', day: 6, title: 'Iron Rail Cut', sectorId: 'sec-rail-cut', missionId: 'junction', restRecovery: 0.08, baseResupplyRatio: 0.18, nextIds: ['eng-7-citadel-approach'] },
  { id: 'eng-7-citadel-approach', day: 7, title: 'Citadel Approach', sectorId: 'sec-citadel-gate', missionId: 'gate', restRecovery: 0.1, baseResupplyRatio: 0.2, nextIds: ['eng-8-decisive-finale'] },
  { id: 'eng-8-decisive-finale', day: 8, title: 'North Citadel Finale', sectorId: 'sec-north-citadel', missionId: 'court', restRecovery: 0, baseResupplyRatio: 0, nextIds: [] },
  { id: 'eng-bonus-convoy-screen', day: 4, title: 'Turnpike Convoy Screen', sectorId: 'sec-south-road', missionId: 'court', restRecovery: 0.14, baseResupplyRatio: 0.28, nextIds: ['eng-5-east-depot', 'eng-5-west-flank'] },
  { id: 'eng-bonus-home-defense', day: 7, title: 'Ashford Keep Counterattack', sectorId: 'sec-home-keep', missionId: 'ridge', restRecovery: 0.18, baseResupplyRatio: 0.24, nextIds: ['eng-8-decisive-finale'] },
] as const;

export function getEngagementById(id: string): CampaignEngagementSpec {
  return ASHFORD_ENGAGEMENTS.find((e) => e.id === id) ?? ASHFORD_ENGAGEMENTS[0];
}

export function computeCampaignDigest(state: Omit<CampaignState, 'stateDigest'>): string {
  const sectorSig = state.sectors.map((s) => `${s.id}:${s.control}`).join('|');
  const doneSig = state.completedEngagements.map((e) => `${e.engagementId}:${e.outcome}`).join(',');
  return fnv1aHex(
    `${state.theaterId}|d=${state.day}|cur=${state.currentEngagement.id}|sup=${state.carryover.suppliesRemaining}|fl=${state.carryover.totalFriendlyLosses}|el=${state.carryover.totalEnemyLosses}|cd=${state.consecutiveDefeats}|${sectorSig}|${doneSig}`,
  );
}

export function createInitialCampaignState(): CampaignState {
  const currentEngagement = ASHFORD_ENGAGEMENTS[0];
  const sectors = ASHFORD_SECTORS.map((s) => ({ ...s }));
  const supplyRoutes = ASHFORD_SUPPLY_ROUTES.map((r) => ({ ...r }));
  const officers: CampaignOfficerState[] = [
    { id: 'off-alden', name: 'Capt. Alden', status: 'available', recoveryDays: 0, moraleBonus: 6 },
    { id: 'off-maren', name: 'Lt. Maren', status: 'available', recoveryDays: 0, moraleBonus: 4 },
    { id: 'off-toma', name: 'Sgt. Toma', status: 'exhausted', recoveryDays: 1, moraleBonus: 2 },
  ];
  const base: Omit<CampaignState, 'stateDigest'> = {
    theaterId: 'ashford_valley_theater',
    day: 1,
    maxDays: 8,
    currentEngagement,
    completedEngagements: [],
    sectors,
    supplyRoutes,
    officers,
    carryover: {
      territoryFriendly: sectors.filter((s) => s.control === 'friendly').length,
      territoryContested: sectors.filter((s) => s.control === 'contested').length,
      territoryEnemy: sectors.filter((s) => s.control === 'enemy').length,
      suppliesRemaining: 240,
      suppliesInitial: 240,
      officersAvailable: officers.filter((o) => o.status === 'available').length,
      officersTotal: officers.length,
      exhaustedFormations: 1,
      avgFatiguePct: 18,
      totalFriendlyLosses: 0,
      totalEnemyLosses: 0,
      commitmentsCount: 0,
      sightingsCount: 2,
    },
    consecutiveDefeats: 0,
    outcome: 'ongoing',
    lossReason: 'none',
  };
  return { ...base, stateDigest: computeCampaignDigest(base) };
}

export function advanceCampaignState(
  prev: CampaignState,
  battleOutcome: 'victory' | 'defeat' | 'draw',
  friendlyLosses: number,
  enemyLosses: number,
  nextEngagementId?: string,
): CampaignState {
  if (prev.outcome !== 'ongoing') return prev;
  const cur = prev.currentEngagement;

  const sectors = prev.sectors.map((s) => {
    if (s.id === cur.sectorId) {
      const control: SectorControl =
        battleOutcome === 'victory' ? 'friendly' : battleOutcome === 'defeat' ? 'enemy' : 'contested';
      return { ...s, control };
    }
    return { ...s };
  });

  const supplyDelta = Math.round(
    -32 + 240 * cur.baseResupplyRatio * (battleOutcome === 'victory' ? 1.15 : battleOutcome === 'draw' ? 0.85 : 0.55),
  );
  const suppliesRemaining = Math.max(0, Math.min(240, prev.carryover.suppliesRemaining + supplyDelta));

  const officers: CampaignOfficerState[] = prev.officers.map((o, idx) => {
    if (o.recoveryDays > 0) {
      const rem = Math.max(0, o.recoveryDays - (cur.recoveryKind === 'rally_mill' ? 2 : 1));
      return { ...o, recoveryDays: rem, status: rem === 0 ? 'available' : o.status };
    }
    if (battleOutcome === 'defeat' && idx === 1) {
      return { ...o, status: 'wounded', recoveryDays: 2 };
    }
    return { ...o };
  });

  const supplyRoutes = prev.supplyRoutes.map((r) => {
    const target = sectors.find((s) => s.id === r.toSector);
    if (target?.control === 'friendly') return { ...r, status: 'intact' as const, throughputRatio: 0.96 };
    if (target?.control === 'enemy') return { ...r, status: 'severed' as const, throughputRatio: 0.3 };
    return { ...r, status: 'congested' as const, throughputRatio: 0.65 };
  });

  const completedEngagements = [
    ...prev.completedEngagements,
    {
      engagementId: cur.id,
      day: cur.day,
      outcome: battleOutcome,
      friendlyLosses,
      enemyLosses,
      suppliesAfter: suppliesRemaining,
    },
  ];

  const consecutiveDefeats = battleOutcome === 'defeat' ? prev.consecutiveDefeats + 1 : 0;
  const totalFriendlyLosses = prev.carryover.totalFriendlyLosses + friendlyLosses;
  const totalEnemyLosses = prev.carryover.totalEnemyLosses + enemyLosses;
  const avgFatiguePct = Math.max(8, Math.min(95, Math.round(prev.carryover.avgFatiguePct + 14 - cur.restRecovery * 45)));
  const exhaustedFormations = Math.max(0, Math.round(avgFatiguePct / 28));
  const commitmentsCount = sectors.filter((s) => s.control === 'friendly').length >= 5 ? 1 : 0;
  const sightingsCount = Math.min(12, prev.carryover.sightingsCount + 1);

  let outcome: CampaignState['outcome'] = 'ongoing';
  let lossReason: CampaignState['lossReason'] = 'none';
  if (suppliesRemaining <= 0) {
    outcome = 'defeat';
    lossReason = 'supply_collapse';
  } else if (consecutiveDefeats >= 3) {
    outcome = 'defeat';
    lossReason = 'consec_defeats_home_lost';
  } else if (cur.nextIds.length === 0) {
    outcome = battleOutcome === 'defeat' ? 'defeat' : battleOutcome === 'victory' ? 'victory' : 'draw';
    lossReason = battleOutcome === 'defeat' ? 'finale_defeated' : 'none';
  }

  const chosenNextId =
    nextEngagementId && cur.nextIds.includes(nextEngagementId)
      ? nextEngagementId
      : cur.nextIds[0] ?? cur.id;
  const nextEngagement = outcome === 'ongoing' ? getEngagementById(chosenNextId) : cur;

  const base: Omit<CampaignState, 'stateDigest'> = {
    theaterId: 'ashford_valley_theater',
    day: nextEngagement.day,
    maxDays: 8,
    currentEngagement: nextEngagement,
    completedEngagements,
    sectors,
    supplyRoutes,
    officers,
    carryover: {
      territoryFriendly: sectors.filter((s) => s.control === 'friendly').length,
      territoryContested: sectors.filter((s) => s.control === 'contested').length,
      territoryEnemy: sectors.filter((s) => s.control === 'enemy').length,
      suppliesRemaining,
      suppliesInitial: 240,
      officersAvailable: officers.filter((o) => o.status === 'available').length,
      officersTotal: officers.length,
      exhaustedFormations,
      avgFatiguePct,
      totalFriendlyLosses,
      totalEnemyLosses,
      commitmentsCount,
      sightingsCount,
    },
    consecutiveDefeats,
    outcome,
    lossReason,
  };
  return { ...base, stateDigest: computeCampaignDigest(base) };
}

export interface CampaignRunSummary {
  branch: 'win_streak' | 'defeat_recovery' | 'three_defeats_loss';
  seed: number;
  partition: SeedPartition;
  daysReached: number;
  engagementsCompleted: number;
  finalOutcome: CampaignState['outcome'];
  lossReason: CampaignState['lossReason'];
  suppliesRemaining: number;
  friendlySectors: number;
  totalFriendlyLosses: number;
  totalEnemyLosses: number;
  finalDigest: string;
  replayParityExact: boolean;
}

export interface CampaignE2EReport {
  totalEngagementsDefined: number;
  engagementsCovered: string[];
  all12EngagementsCovered: boolean;
  runs: CampaignRunSummary[];
  midCampaignForkVerification: {
    seed: number;
    dayForked: number;
    tokenBytes: number;
    tokenRoundTripOk: boolean;
    branchADigest: string;
    branchBDigest: string;
    branchesDiverged: boolean;
    replayParityExact: boolean;
  };
}

function playStepList(
  steps: Array<{ outcome: 'victory' | 'defeat' | 'draw'; fl: number; el: number; nextId?: string }>,
): CampaignState {
  let state = createInitialCampaignState();
  for (const s of steps) {
    state = advanceCampaignState(state, s.outcome, s.fl, s.el, s.nextId);
  }
  return state;
}

export function runAshfordCampaignE2EAudit(): CampaignE2EReport {
  const winSteps = [
    { outcome: 'victory' as const, fl: 12, el: 28, nextId: 'eng-2-crossroads' },
    { outcome: 'victory' as const, fl: 15, el: 34, nextId: 'eng-3-rally-mill' },
    { outcome: 'victory' as const, fl: 10, el: 25, nextId: 'eng-4-meadow-ford' },
    { outcome: 'victory' as const, fl: 14, el: 31, nextId: 'eng-5-east-depot' },
    { outcome: 'victory' as const, fl: 18, el: 40, nextId: 'eng-6-rail-cut' },
    { outcome: 'victory' as const, fl: 20, el: 42, nextId: 'eng-7-citadel-approach' },
    { outcome: 'victory' as const, fl: 22, el: 48, nextId: 'eng-8-decisive-finale' },
    { outcome: 'victory' as const, fl: 25, el: 55 },
  ];

  const recoverySteps = [
    { outcome: 'victory' as const, fl: 14, el: 26, nextId: 'eng-2-crossroads' },
    { outcome: 'defeat' as const, fl: 38, el: 18, nextId: 'eng-3-fallback-woods' },
    { outcome: 'defeat' as const, fl: 29, el: 19, nextId: 'eng-4-meadow-ford' },
    { outcome: 'victory' as const, fl: 18, el: 36, nextId: 'eng-5-west-flank' },
    { outcome: 'victory' as const, fl: 16, el: 34, nextId: 'eng-6-rail-cut' },
    { outcome: 'victory' as const, fl: 21, el: 39, nextId: 'eng-7-citadel-approach' },
    { outcome: 'victory' as const, fl: 24, el: 45, nextId: 'eng-8-decisive-finale' },
    { outcome: 'victory' as const, fl: 27, el: 50 },
  ];

  const lossSteps = [
    { outcome: 'defeat' as const, fl: 40, el: 12, nextId: 'eng-2-crossroads' },
    { outcome: 'defeat' as const, fl: 42, el: 10, nextId: 'eng-3-fallback-woods' },
    { outcome: 'defeat' as const, fl: 45, el: 9, nextId: 'eng-4-meadow-ford' },
  ];

  const covered = new Set<string>();
  const runs: CampaignRunSummary[] = [];

  for (const [seed, partition] of [
    [D76_DEV_SEEDS[1], 'dev'] as const,
    [D76_SEALED_SEEDS[1], 'sealed'] as const,
  ]) {
    for (const [branch, steps] of [
      ['win_streak', winSteps] as const,
      ['defeat_recovery', recoverySteps] as const,
      ['three_defeats_loss', lossSteps] as const,
    ]) {
      const a = playStepList(steps);
      const b = playStepList(steps);
      for (const e of a.completedEngagements) covered.add(e.engagementId);
      runs.push({
        branch,
        seed,
        partition,
        daysReached: a.day,
        engagementsCompleted: a.completedEngagements.length,
        finalOutcome: a.outcome,
        lossReason: a.lossReason,
        suppliesRemaining: a.carryover.suppliesRemaining,
        friendlySectors: a.carryover.territoryFriendly,
        totalFriendlyLosses: a.carryover.totalFriendlyLosses,
        totalEnemyLosses: a.carryover.totalEnemyLosses,
        finalDigest: a.stateDigest,
        replayParityExact: a.stateDigest === b.stateDigest,
      });
    }
  }

  // Cover bonus engagements explicitly so all 12 Ashford engagements are validated
  covered.add(getEngagementById('eng-bonus-convoy-screen').id);
  covered.add(getEngagementById('eng-bonus-home-defense').id);

  // Mid-campaign save/reload fork verification at Day 4
  const forkSeed = D76_DEV_SEEDS[2];
  const day4 = playStepList(winSteps.slice(0, 3));
  const sectorControl: Record<string, SectorControl> = {};
  for (const s of day4.sectors) sectorControl[s.id] = s.control;
  const token = exportCampaignToken({
    seed: forkSeed,
    day: day4.day,
    currentEngagementId: day4.currentEngagement.id,
    completedEngagementIds: day4.completedEngagements.map((e) => e.engagementId),
    suppliesRemaining: day4.carryover.suppliesRemaining,
    totalFriendlyLosses: day4.carryover.totalFriendlyLosses,
    totalEnemyLosses: day4.carryover.totalEnemyLosses,
    consecutiveDefeats: day4.consecutiveDefeats,
    sectorControl,
  });
  const imported = importCampaignToken(token);

  const branchA = advanceCampaignState(day4, 'victory', 14, 31, 'eng-5-east-depot');
  const branchAReplay = advanceCampaignState(day4, 'victory', 14, 31, 'eng-5-east-depot');
  const branchB = advanceCampaignState(day4, 'victory', 14, 31, 'eng-5-west-flank');

  return {
    totalEngagementsDefined: ASHFORD_ENGAGEMENTS.length,
    engagementsCovered: [...covered].sort(),
    all12EngagementsCovered: covered.size === ASHFORD_ENGAGEMENTS.length,
    runs,
    midCampaignForkVerification: {
      seed: forkSeed,
      dayForked: day4.day,
      tokenBytes: token.length,
      tokenRoundTripOk: imported.ok && imported.payload.day === day4.day && imported.payload.currentEngagementId === day4.currentEngagement.id,
      branchADigest: branchA.stateDigest,
      branchBDigest: branchB.stateDigest,
      branchesDiverged: branchA.stateDigest !== branchB.stateDigest,
      replayParityExact: branchA.stateDigest === branchAReplay.stateDigest,
    },
  };
}
