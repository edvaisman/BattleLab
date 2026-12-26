import { fnv1aHex } from './challenge.js';
import type {
  CampaignEngagementSpec,
  CampaignHudState,
  CampaignOfficerState,
  CampaignSectorState,
  CampaignSupplyRouteState,
  IntentPlanId,
  PuzzleHudState,
  PuzzleId,
  PuzzleSpec,
  RescueGroupState,
  RescueHudState,
  SectorControl,
  SeedPartition,
} from './types.js';

/* ── Bridge Rescue (D43 `no_one_left_behind_300`) ────────────────────────── */

export const RESCUE_BRIDGE_THREAT_TICK = 25;
export const RESCUE_BRIDGE_DAMAGE_TICK = 40;
export const RESCUE_BRIDGE_LOST_TICK = 50;
export const RESCUE_REPORT_ARRIVAL_TICK = 58;
export const RESCUE_DEADLINE_TICK = 260;

export function createInitialRescueState(): RescueHudState {
  const groups: RescueGroupState[] = [
    { id: 'side0_wagon_1', label: 'Wagon 1 (Med)', kind: 'wagon', headcount: 35, progressPct: 12, status: 'crossing' },
    { id: 'side0_wagon_2', label: 'Wagon 2 (Supply)', kind: 'wagon', headcount: 35, progressPct: 6, status: 'queued' },
    { id: 'side0_wagon_3', label: 'Wagon 3 (Civ)', kind: 'wagon', headcount: 35, progressPct: 0, status: 'queued' },
    { id: 'side0_escort_archers', label: 'Escort Archers', kind: 'escort', headcount: 25, progressPct: 18, status: 'crossing' },
    { id: 'side0_rearguard', label: 'Rear Guard', kind: 'rearguard', headcount: 20, progressPct: 0, status: 'queued' },
  ];
  const totalHeadcount = groups.reduce((acc, g) => acc + g.headcount, 0);
  return {
    scenarioId: 'no_one_left_behind_300',
    bridgeState: 'intact',
    bridgeIntegrityPct: 100,
    bridgeLostAtTick: null,
    reportArrivedTick: null,
    alternateRoute: 'none',
    groups,
    rescuedGroups: 0,
    totalGroups: groups.length,
    rescuedHeadcount: 0,
    totalHeadcount,
    rescueProgressPct: 0,
    extractionDeadlineTick: RESCUE_DEADLINE_TICK,
    rearGuardHoldTicks: 0,
    outcome: 'ongoing',
  };
}

export function stepRescueState(
  state: RescueHudState,
  tick: number,
  intentPlan: IntentPlanId,
): { state: RescueHudState; events: string[] } {
  if (state.outcome !== 'ongoing') {
    return { state, events: [] };
  }

  const events: string[] = [];
  const next: RescueHudState = {
    ...state,
    groups: state.groups.map((g) => ({ ...g })),
  };

  // Bridge degradation curve grounded in D43 timeline (lost at tick 50, report at tick 58)
  if (tick >= RESCUE_BRIDGE_LOST_TICK && next.bridgeState !== 'destroyed') {
    next.bridgeState = 'destroyed';
    next.bridgeIntegrityPct = 0;
    next.bridgeLostAtTick = RESCUE_BRIDGE_LOST_TICK;
    events.push(`Bridge collapsed at tick ${RESCUE_BRIDGE_LOST_TICK}! Main span impassable.`);
  } else if (tick >= RESCUE_BRIDGE_DAMAGE_TICK && next.bridgeState !== 'damaged' && next.bridgeState !== 'destroyed') {
    next.bridgeState = 'damaged';
    next.bridgeIntegrityPct = 35;
    events.push(`Bridge under heavy sapper fire — integrity down to 35%.`);
  } else if (tick >= RESCUE_BRIDGE_THREAT_TICK && next.bridgeState === 'intact') {
    next.bridgeState = 'threatened';
    next.bridgeIntegrityPct = 72;
    events.push(`Scouts report raider sappers approaching the main bridge.`);
  }

  if (tick >= RESCUE_REPORT_ARRIVAL_TICK && next.reportArrivedTick === null) {
    next.reportArrivedTick = RESCUE_REPORT_ARRIVAL_TICK;
    events.push(`Bridge-loss courier arrived at HQ (tick ${RESCUE_REPORT_ARRIVAL_TICK}). East Ford alternate lane available.`);
  }

  const speedMult =
    intentPlan === 'rescue-escort' ? 1.25 : intentPlan === 'hold-crossing' ? 0.95 : 0.72;
  const routeFactor =
    next.bridgeState === 'destroyed'
      ? next.alternateRoute === 'east_ford'
        ? 0.9
        : 0.15
      : 1.0;

  if (intentPlan === 'hold-crossing' || intentPlan === 'rescue-escort') {
    next.rearGuardHoldTicks = Math.min(tick, next.rearGuardHoldTicks + 1);
  }

  for (const g of next.groups) {
    if (g.status === 'rescued' || g.status === 'lost') continue;
    const baseRate = g.kind === 'escort' ? 0.75 : g.kind === 'wagon' ? 0.58 : 0.42;
    g.progressPct = Math.min(100, Math.round((g.progressPct + baseRate * speedMult * routeFactor) * 10) / 10);
    if (g.progressPct >= 100) {
      g.status = 'rescued';
      events.push(`${g.label} cleared extraction line!`);
    } else if (next.bridgeState === 'destroyed' && next.alternateRoute === 'east_ford') {
      g.status = 'rerouted';
    } else if (g.progressPct > 5) {
      g.status = 'crossing';
    }
  }

  next.rescuedGroups = next.groups.filter((g) => g.status === 'rescued').length;
  next.rescuedHeadcount = next.groups
    .filter((g) => g.status === 'rescued')
    .reduce((acc, g) => acc + g.headcount, 0);
  next.rescueProgressPct = Math.round(
    next.groups.reduce((acc, g) => acc + g.progressPct, 0) / next.groups.length,
  );

  if (next.rescuedGroups === next.totalGroups) {
    next.outcome = 'rescued_all';
    events.push(`All ${next.totalGroups} convoy groups (${next.rescuedHeadcount}/${next.totalHeadcount} people) extracted safely!`);
  } else if (tick >= next.extractionDeadlineTick) {
    if (next.rescuedGroups >= 3) {
      next.outcome = 'partial_rescue';
      events.push(`Extraction deadline reached: ${next.rescuedGroups}/${next.totalGroups} groups saved.`);
    } else {
      next.outcome = 'raider_victory';
      events.push(`Raiders delayed the convoy past deadline (${next.rescuedGroups}/${next.totalGroups} saved).`);
    }
  }

  return { state: next, events };
}

/* ── Ashford Valley 8-Day Campaign (D52 `ashford_valley_theater`) ────────── */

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
  {
    id: 'eng-1-bridgehead',
    day: 1,
    title: 'Dawn at Ashford Bridge',
    sectorId: 'sec-stone-bridge',
    missionId: 'junction',
    restRecovery: 0.08,
    baseResupplyRatio: 0.22,
    nextIds: ['eng-2-crossroads'],
    summary: 'Secure the central stone span to open the valley supply trunk.',
  },
  {
    id: 'eng-2-crossroads',
    day: 2,
    title: 'Valley Crossroads Probe',
    sectorId: 'sec-crossroads',
    missionId: 'crossroads',
    restRecovery: 0.1,
    baseResupplyRatio: 0.18,
    nextIds: ['eng-3-fallback-woods', 'eng-3-rally-mill'],
    summary: 'Contest the valley road hub. Defeat opens two recovery paths.',
  },
  {
    id: 'eng-3-fallback-woods',
    day: 3,
    title: 'Rearguard in Timber Draw',
    sectorId: 'sec-timber-draw',
    missionId: 'ridge',
    recoveryKind: 'rearguard_woods',
    restRecovery: 0.28,
    baseResupplyRatio: 0.12,
    nextIds: ['eng-4-meadow-ford'],
    summary: 'Break contact into cover to rest exhausted formations and stabilize morale.',
  },
  {
    id: 'eng-3-rally-mill',
    day: 3,
    title: 'Old Mill Depot Stand',
    sectorId: 'sec-old-mill',
    missionId: 'gate',
    recoveryKind: 'rally_mill',
    restRecovery: 0.14,
    baseResupplyRatio: 0.34,
    nextIds: ['eng-4-meadow-ford'],
    summary: 'Hold the supply hub to replenish ammo and accelerate officer recovery.',
  },
  {
    id: 'eng-4-meadow-ford',
    day: 4,
    title: 'Meadow Ford Sweep',
    sectorId: 'sec-meadow-ford',
    missionId: 'court',
    restRecovery: 0.12,
    baseResupplyRatio: 0.2,
    nextIds: ['eng-5-east-depot', 'eng-5-west-flank'],
    summary: 'Pivot across the eastern shallows. Unlocks the Day 5 operational fork.',
  },
  {
    id: 'eng-5-east-depot',
    day: 5,
    title: 'East Rail Depot Raid',
    sectorId: 'sec-east-depot',
    missionId: 'crossroads',
    restRecovery: 0.1,
    baseResupplyRatio: 0.32,
    nextIds: ['eng-6-rail-cut'],
    summary: 'Branch A: Seize the eastern rail spur to restore full depot throughput.',
  },
  {
    id: 'eng-5-west-flank',
    day: 5,
    title: 'West Ridge Envelopment',
    sectorId: 'sec-west-ridge',
    missionId: 'ridge',
    restRecovery: 0.15,
    baseResupplyRatio: 0.16,
    nextIds: ['eng-6-rail-cut'],
    summary: 'Branch B: Take the high ground overlooking the northern rail approach.',
  },
  {
    id: 'eng-6-rail-cut',
    day: 6,
    title: 'Iron Rail Cut',
    sectorId: 'sec-rail-cut',
    missionId: 'junction',
    restRecovery: 0.08,
    baseResupplyRatio: 0.18,
    nextIds: ['eng-7-citadel-approach'],
    summary: 'Sever enemy reinforcement trains before the final ascent.',
  },
  {
    id: 'eng-7-citadel-approach',
    day: 7,
    title: 'Citadel Approach',
    sectorId: 'sec-citadel-gate',
    missionId: 'gate',
    restRecovery: 0.1,
    baseResupplyRatio: 0.2,
    nextIds: ['eng-8-decisive-finale'],
    summary: 'Breach the outer redoubts while conserving reserve cohesion.',
  },
  {
    id: 'eng-8-decisive-finale',
    day: 8,
    title: 'North Citadel Finale',
    sectorId: 'sec-north-citadel',
    missionId: 'court',
    restRecovery: 0.0,
    baseResupplyRatio: 0.0,
    nextIds: [],
    summary: 'Decisive Day 8 battle for control of Ashford Valley.',
  },
  {
    id: 'eng-bonus-convoy-screen',
    day: 4,
    title: 'Turnpike Convoy Screen',
    sectorId: 'sec-south-road',
    missionId: 'court',
    restRecovery: 0.14,
    baseResupplyRatio: 0.28,
    nextIds: ['eng-5-east-depot', 'eng-5-west-flank'],
    summary: 'Protect rear supply wagons moving toward the valley crossing.',
  },
  {
    id: 'eng-bonus-home-defense',
    day: 7,
    title: 'Ashford Keep Counterattack',
    sectorId: 'sec-home-keep',
    missionId: 'ridge',
    restRecovery: 0.18,
    baseResupplyRatio: 0.24,
    nextIds: ['eng-8-decisive-finale'],
    summary: 'Emergency defense if the home keep is threatened late in the season.',
  },
] as const;

export function getEngagementById(id: string): CampaignEngagementSpec {
  return ASHFORD_ENGAGEMENTS.find((e) => e.id === id) ?? ASHFORD_ENGAGEMENTS[0];
}

export function computeCampaignDigest(state: Omit<CampaignHudState, 'stateDigest'>): string {
  const sectorSig = state.sectors.map((s) => `${s.id}:${s.control}`).join('|');
  const doneSig = state.completedEngagements.map((e) => `${e.engagementId}:${e.outcome}`).join(',');
  return fnv1aHex(
    `${state.theaterId}|d=${state.day}|cur=${state.currentEngagement.id}|sup=${state.carryover.suppliesRemaining}|fl=${state.carryover.totalFriendlyLosses}|el=${state.carryover.totalEnemyLosses}|cd=${state.consecutiveDefeats}|${sectorSig}|${doneSig}`,
  );
}

export function createInitialCampaignState(): CampaignHudState {
  const currentEngagement = ASHFORD_ENGAGEMENTS[0];
  const sectors = ASHFORD_SECTORS.map((s) => ({ ...s }));
  const supplyRoutes = ASHFORD_SUPPLY_ROUTES.map((r) => ({ ...r }));
  const officers: CampaignOfficerState[] = [
    { id: 'off-alden', name: 'Capt. Alden', status: 'available', recoveryDays: 0, moraleBonus: 6 },
    { id: 'off-maren', name: 'Lt. Maren', status: 'available', recoveryDays: 0, moraleBonus: 4 },
    { id: 'off-toma', name: 'Sgt. Toma', status: 'exhausted', recoveryDays: 1, moraleBonus: 2 },
  ];
  const nextOptions = currentEngagement.nextIds.map((id) => getEngagementById(id));
  const base: Omit<CampaignHudState, 'stateDigest'> = {
    theaterId: 'ashford_valley_theater',
    day: 1,
    maxDays: 8,
    currentEngagement,
    completedEngagements: [],
    nextOptions,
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
  prev: CampaignHudState,
  battleOutcome: 'victory' | 'defeat' | 'draw',
  friendlyLosses: number,
  enemyLosses: number,
  nextEngagementId?: string,
): CampaignHudState {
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
    const targetSector = sectors.find((s) => s.id === r.toSector);
    if (targetSector?.control === 'friendly') {
      return { ...r, status: 'intact' as const, throughputRatio: 0.96 };
    }
    if (targetSector?.control === 'enemy') {
      return { ...r, status: 'severed' as const, throughputRatio: 0.3 };
    }
    return { ...r, status: 'congested' as const, throughputRatio: 0.65 };
  });

  const completedEngagements = [
    ...prev.completedEngagements,
    {
      engagementId: cur.id,
      day: cur.day,
      title: cur.title,
      outcome: battleOutcome,
      friendlyLosses,
      enemyLosses,
      suppliesAfter: suppliesRemaining,
    },
  ];

  const consecutiveDefeats = battleOutcome === 'defeat' ? prev.consecutiveDefeats + 1 : 0;
  const totalFriendlyLosses = prev.carryover.totalFriendlyLosses + friendlyLosses;
  const totalEnemyLosses = prev.carryover.totalEnemyLosses + enemyLosses;
  const avgFatiguePct = Math.max(
    8,
    Math.min(95, Math.round(prev.carryover.avgFatiguePct + 14 - cur.restRecovery * 45)),
  );
  const exhaustedFormations = Math.max(0, Math.round(avgFatiguePct / 28));
  const commitmentsCount = sectors.filter((s) => s.control === 'friendly').length >= 5 ? 1 : 0;
  const sightingsCount = Math.min(12, prev.carryover.sightingsCount + 1);

  let outcome: CampaignHudState['outcome'] = 'ongoing';
  let lossReason: CampaignHudState['lossReason'] = 'none';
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
  const nextOptions = outcome === 'ongoing' ? nextEngagement.nextIds.map((id) => getEngagementById(id)) : [];

  const base: Omit<CampaignHudState, 'stateDigest'> = {
    theaterId: 'ashford_valley_theater',
    day: nextEngagement.day,
    maxDays: 8,
    currentEngagement: nextEngagement,
    completedEngagements,
    nextOptions,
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

/* ── D70 5/5 Surprise Puzzles ────────────────────────────────────────────── */

const D70_V4_SPEC: PuzzleSpec = {
  id: 'd70-v4-trimmed-depot-west',
  title: 'Trimmed Depot-West Cutoff (D70-v4)',
  shortTitle: 'v4 Trimmed Depot-West',
  scenario: 'v4_supply_lines',
  missionId: 'crossroads',
  decisionTick: 420,
  shortTermTick: 1100,
  horizonTick: 5200,
  visibleOwnCount: 10,
  visibleOtherReportsCount: 1,
  reportSummary: 'tick=420 own=10 reports=1 control=336:336 leader=neither westFriendly=true',
  decisiveTrigger: 'side0_4: supply-south @ tick 420 → follow west cutoff',
  prompt:
    'At tick 420, control is tied 336:336 and only 1 enemy report is visible under fog. Do you absorb a short-term dip to anchor supply-south and pivot west, take the obvious direct fight, or hold default?',
  options: [
    {
      id: 'candidate',
      label: 'Anchor South + Pivot West (Surprise Line)',
      intentPlan: 'ordered-withdrawal',
      description: 'Accepts short-term control dip (~-264 to -300 ticks) to lock the depot anchor and win late.',
    },
    {
      id: 'obvious_alternative',
      label: 'Direct Center Push (Obvious Alt)',
      intentPlan: 'rescue-escort',
      description: 'Looks stronger at tick 1100 but loses control margin before horizon tick 5200.',
    },
    {
      id: 'hold_default',
      label: 'Hold Crossing Baseline',
      intentPlan: 'hold-crossing',
      description: 'Standard defensive line with no depot-west flank commitment.',
    },
  ],
  devBenchmark: {
    partition: 'dev',
    referenceSeed: 138100021,
    checksPassed: 4,
    checksTotal: 5,
    verdict: 'promising_partial',
    shortTermDelta: -264,
    terminalDelta: 4385,
    delayedPayoffSignature: true,
    checks: [
      { checkName: 'obvious_alternative_same_state', passed: true, shortTermDelta: -264, terminalDelta: 4385, detail: 'Beats obvious alternative terminally (+4385 control ticks).' },
      { checkName: 'remove_decisive_report', passed: true, shortTermDelta: -102, terminalDelta: 1321, detail: 'Removing decisive anchor drops terminal margin by 1321.' },
      { checkName: 'reverse_seats', passed: false, shortTermDelta: -180, terminalDelta: -127, detail: 'Narrowly misses seat reversal on dev seed (-127).' },
      { checkName: 'perturb_terrain', passed: true, shortTermDelta: -210, terminalDelta: 4043, detail: 'Survives terrain perturbation (+4043).' },
      { checkName: 'nearby_starts', passed: true, shortTermDelta: -240, terminalDelta: 4594, detail: 'Passed nearby starts (mean +4594).' },
    ],
  },
  sealedBenchmark: {
    partition: 'sealed',
    referenceSeed: 138850021,
    checksPassed: 5,
    checksTotal: 5,
    verdict: 'robust_surprise',
    shortTermDelta: -300,
    terminalDelta: 1221,
    delayedPayoffSignature: true,
    checks: [
      { checkName: 'obvious_alternative_same_state', passed: true, shortTermDelta: -300, terminalDelta: 1221, detail: 'Genuine delayed payoff: -300 short, +1221 terminal.' },
      { checkName: 'remove_decisive_report', passed: true, shortTermDelta: -118, terminalDelta: 844, detail: 'Decisive anchor contributes +844 terminal control ticks.' },
      { checkName: 'reverse_seats', passed: true, shortTermDelta: -90, terminalDelta: 560, detail: 'Passes seat reversal (+560 on side 1).' },
      { checkName: 'perturb_terrain', passed: true, shortTermDelta: -245, terminalDelta: 5069, detail: 'Survives sealed terrain perturbation (+5069).' },
      { checkName: 'nearby_starts', passed: true, shortTermDelta: -220, terminalDelta: 6093, detail: 'Passed sealed nearby starts (mean +6093).' },
    ],
  },
  antiExploitClean: true,
  fogViewOk: true,
};

const D70_V5_SPEC: PuzzleSpec = {
  ...D70_V4_SPEC,
  id: 'd70-v5-report-conditioned-flank',
  title: 'Report-Conditioned Flank (D70-v5)',
  shortTitle: 'v5 Report-Cond. Flank',
  reportSummary: 'ownControlTicks <= otherControlTicks && !westFriendly (fairGeneralView conditioned)',
  decisiveTrigger: 'Lawful report check triggers depot-south anchor + west flank commitment',
  prompt:
    'Using only lawful HQ reports (`fairGeneralView`, zero hidden enemy knowledge), condition your flank on control parity and west-lane status before committing.',
};

export const SURPRISE_PUZZLES: Record<PuzzleId, PuzzleSpec> = {
  'd70-v4-trimmed-depot-west': D70_V4_SPEC,
  'd70-v5-report-conditioned-flank': D70_V5_SPEC,
};

export function createInitialPuzzleState(puzzleId: PuzzleId, partition: SeedPartition): PuzzleHudState {
  const spec = SURPRISE_PUZZLES[puzzleId];
  const activeBenchmark = partition === 'sealed' ? spec.sealedBenchmark : spec.devBenchmark;
  return {
    puzzleId,
    spec,
    activeBenchmark,
    pausedAtDecisionBeat: true,
    chosenOption: null,
    decisionLocked: false,
    continuationRevealed: false,
    playerMatchedBestLine: null,
  };
}
