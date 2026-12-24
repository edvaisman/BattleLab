import { digestState } from '../../digest.js';
import {
  advanceOfficersBetweenDays,
  checkCampaignLoss,
  createInitialOfficers,
  evaluateEngagementEligibility,
  evaluateSupplyRoutes,
  getBestSupplyThroughput,
  selectLeadOfficer,
  tickCommitments,
} from './carryover.js';
import { executeSeasonEngagement, initSeasonUnits } from './engine.js';
import { getEngagementSpec, getInitialTerritory } from './theater.js';
import {
  SEASON_CAMPAIGN_VERSION,
  SEASON_THEATER_ID,
  type CampaignOutcome,
  type EngagementEligibility,
  type EngagementId,
  type SeasonCampaignState,
  type SeasonCrashJournal,
  type SeasonRecoveryReport,
  type SeasonRunOptions,
  type SeasonSnapshot,
} from './types.js';

export const INITIAL_SEASON_SUPPLIES = 240;

function computeSeasonDigest(raw: Omit<SeasonCampaignState, 'stateDigest'>): string {
  return digestState(raw);
}

function finalizeSeasonState(raw: Omit<SeasonCampaignState, 'stateDigest'>): SeasonCampaignState {
  return {
    ...raw,
    stateDigest: computeSeasonDigest(raw),
  };
}

export function createSeasonCampaign(
  baseSeed: number,
  campaignId = `season_ashford_${baseSeed}`,
): SeasonCampaignState {
  if (!Number.isSafeInteger(baseSeed) || baseSeed < 0) {
    throw new Error(`Invalid season campaign seed: ${baseSeed}`);
  }
  const territory = getInitialTerritory();
  const bridgeState: 'intact' | 'damaged' | 'destroyed' = 'intact';
  const supplyRoutes = evaluateSupplyRoutes(territory, bridgeState);
  const units = initSeasonUnits(baseSeed);
  const officers = createInitialOfficers();

  return finalizeSeasonState({
    version: SEASON_CAMPAIGN_VERSION,
    campaignId,
    theaterId: SEASON_THEATER_ID,
    baseSeed,
    day: 1,
    completed: false,
    outcome: 'in-progress',
    lossReason: 'none',
    lastEngagementId: null,
    availableEngagements: ['eng-1-dusk-recon'],
    territory,
    bridgeState,
    supplyRoutes,
    suppliesRemaining: INITIAL_SEASON_SUPPLIES,
    suppliesInitial: INITIAL_SEASON_SUPPLIES,
    officers,
    units,
    commitments: [],
    sightings: [],
    consecutiveDefeats: 0,
    totalFriendlyLosses: 0,
    totalEnemyLosses: 0,
    history: [],
  });
}

export function listAvailableSeasonEngagements(state: SeasonCampaignState): EngagementEligibility[] {
  return state.availableEngagements.map((id) => evaluateEngagementEligibility(state, id));
}

export function advanceSeasonEngagement(
  state: SeasonCampaignState,
  engagementId: EngagementId,
  runOpts?: SeasonRunOptions,
): SeasonCampaignState {
  if (state.completed) {
    throw new Error(`Season campaign '${state.campaignId}' is already completed (${state.outcome}).`);
  }
  if (!state.availableEngagements.includes(engagementId)) {
    throw new Error(
      `Engagement '${engagementId}' is not currently reachable. Available: [${state.availableEngagements.join(', ')}]`,
    );
  }
  const eligibility = evaluateEngagementEligibility(state, engagementId);
  if (!eligibility.viable) {
    throw new Error(
      `Engagement '${engagementId}' is blocked: ${eligibility.blockedReasons.join(' | ')}`,
    );
  }

  const spec = getEngagementSpec(engagementId);
  const leadOfficer = selectLeadOfficer(state.officers, runOpts?.leadOfficerId);
  const stride = runOpts?.seedStride ?? 17;
  const engagementSeed = state.baseSeed + state.history.length * stride;

  const exec = executeSeasonEngagement(state, spec, engagementSeed, leadOfficer, runOpts);
  const isDefeat = exec.record.winnerArmyId === 1;
  const isWin = exec.record.winnerArmyId === 0;

  const nextTerritory = {
    ...state.territory,
    [spec.sectorId]: exec.nextTerritory,
  };
  const nextSupplyRoutes = evaluateSupplyRoutes(nextTerritory, exec.nextBridgeState);
  const supplyThroughputAfter = getBestSupplyThroughput(nextSupplyRoutes);

  const nextDay = state.day + 1;
  const { officers: nextOfficers, woundedOfficerId } = advanceOfficersBetweenDays(
    state.officers,
    leadOfficer?.officerId ?? null,
    isDefeat,
    exec.record.costlyWin,
    spec.isRecoveryPath === 'rally_mill',
  );

  const nextCommitments = tickCommitments(
    state.commitments,
    nextDay,
    spec,
    leadOfficer?.officerId ?? null,
    isWin,
  );

  const activeSightings = state.sightings.filter((s) => s.expiresOnDay >= nextDay);
  const nextSightings = exec.newSighting ? [...activeSightings, exec.newSighting] : activeSightings;

  const nextConsecutiveDefeats = isDefeat ? state.consecutiveDefeats + 1 : 0;

  const lossCheck = checkCampaignLoss(
    exec.nextUnits,
    nextSupplyRoutes,
    nextTerritory,
    nextConsecutiveDefeats,
    Boolean(spec.isFinale),
    exec.record.winnerArmyId,
    exec.nextSuppliesRemaining,
  );

  const rawNextOptions = isDefeat ? spec.nextOnDefeat : spec.nextOnWin;
  const completed = lossCheck.lost || Boolean(spec.isFinale) || rawNextOptions.length === 0;

  let outcome: CampaignOutcome = 'in-progress';
  if (lossCheck.lost) {
    outcome = 'defeat';
  } else if (spec.isFinale || rawNextOptions.length === 0) {
    outcome = exec.record.winnerArmyId === 0 ? 'victory' : exec.record.winnerArmyId === 1 ? 'defeat' : 'draw';
  }

  const nextOptions: EngagementId[] = completed ? [] : [...rawNextOptions];
  const finalizedRecord = {
    ...exec.record,
    supplyThroughputAfter,
    woundedOfficerId,
    nextOptions,
  };

  return finalizeSeasonState({
    version: SEASON_CAMPAIGN_VERSION,
    campaignId: state.campaignId,
    theaterId: SEASON_THEATER_ID,
    baseSeed: state.baseSeed,
    day: nextDay,
    completed,
    outcome,
    lossReason: lossCheck.reason,
    lastEngagementId: engagementId,
    availableEngagements: nextOptions,
    territory: nextTerritory,
    bridgeState: exec.nextBridgeState,
    supplyRoutes: nextSupplyRoutes,
    suppliesRemaining: exec.nextSuppliesRemaining,
    suppliesInitial: state.suppliesInitial,
    officers: nextOfficers,
    units: exec.nextUnits,
    commitments: nextCommitments,
    sightings: nextSightings,
    consecutiveDefeats: nextConsecutiveDefeats,
    totalFriendlyLosses: state.totalFriendlyLosses + finalizedRecord.friendlyLosses,
    totalEnemyLosses: state.totalEnemyLosses + finalizedRecord.enemyLosses,
    history: [...state.history, finalizedRecord],
  });
}

export function runSeasonSequence(
  baseSeed: number,
  choices: readonly EngagementId[],
  runOpts?: SeasonRunOptions,
  campaignId?: string,
): SeasonCampaignState {
  let state = createSeasonCampaign(baseSeed, campaignId);
  for (const choice of choices) {
    if (state.completed) break;
    state = advanceSeasonEngagement(state, choice, runOpts);
  }
  return state;
}

export function exportSeasonSnapshot(state: SeasonCampaignState): SeasonSnapshot {
  const payloadJson = JSON.stringify(state);
  return {
    version: SEASON_CAMPAIGN_VERSION,
    campaignId: state.campaignId,
    theaterId: state.theaterId,
    day: state.day,
    battlesCompleted: state.history.length,
    lastEngagementId: state.lastEngagementId,
    digest: state.stateDigest,
    payloadJson,
  };
}

export function importSeasonSnapshot(snapshot: SeasonSnapshot): SeasonCampaignState {
  if (!snapshot || snapshot.version !== SEASON_CAMPAIGN_VERSION) {
    throw new Error(`Unsupported season snapshot version: ${snapshot?.version}`);
  }
  const parsed = JSON.parse(snapshot.payloadJson) as SeasonCampaignState;
  const { stateDigest, ...rest } = parsed;
  const recomputed = computeSeasonDigest(rest);
  if (recomputed !== stateDigest || recomputed !== snapshot.digest) {
    throw new Error(
      `Season snapshot integrity mismatch (expected ${snapshot.digest}, got ${recomputed}).`,
    );
  }
  return parsed;
}

export function forkSeasonFromSnapshot(
  snapshot: SeasonSnapshot,
  nextChoices: readonly EngagementId[],
  runOpts?: SeasonRunOptions,
): SeasonCampaignState {
  let state = importSeasonSnapshot(snapshot);
  for (const choice of nextChoices) {
    if (state.completed) break;
    state = advanceSeasonEngagement(state, choice, runOpts);
  }
  return state;
}

export function saveCrashRecoveryJournal(
  state: SeasonCampaignState,
  previousSnapshot: SeasonSnapshot | null = null,
): SeasonCrashJournal {
  return {
    version: SEASON_CAMPAIGN_VERSION,
    campaignId: state.campaignId,
    primary: exportSeasonSnapshot(state),
    backup: previousSnapshot,
    writtenAtBattleIndex: state.history.length,
  };
}

export function recoverFromCrashBetweenMaps(
  journal: SeasonCrashJournal,
  expectedStateForAudit?: SeasonCampaignState,
): SeasonRecoveryReport {
  let usedBackup = false;
  let recovered: SeasonCampaignState;
  try {
    recovered = importSeasonSnapshot(journal.primary);
  } catch {
    if (!journal.backup) {
      throw new Error('Crash recovery failed: primary snapshot corrupted and no backup available.');
    }
    usedBackup = true;
    recovered = importSeasonSnapshot(journal.backup);
  }

  const ref = expectedStateForAudit;
  const digestMatch = ref ? recovered.stateDigest === ref.stateDigest : true;
  const casualtiesLost = ref ? ref.totalFriendlyLosses - recovered.totalFriendlyLosses : 0;
  const suppliesLost = ref ? ref.suppliesRemaining - recovered.suppliesRemaining : 0;

  return {
    recovered: true,
    usedBackup,
    recoveredAtBattleIndex: recovered.history.length,
    digestMatch,
    casualtiesLost,
    suppliesLost,
    state: recovered,
  };
}

export function verifySeasonParity(a: SeasonCampaignState, b: SeasonCampaignState): {
  exactMatch: boolean;
  digestMatch: boolean;
  friendlyLossesMatch: boolean;
  enemyLossesMatch: boolean;
  suppliesMatch: boolean;
  territoryMatch: boolean;
  officersMatch: boolean;
  commitmentsMatch: boolean;
  sightingsMatch: boolean;
} {
  return {
    exactMatch: a.stateDigest === b.stateDigest,
    digestMatch: a.stateDigest === b.stateDigest,
    friendlyLossesMatch: a.totalFriendlyLosses === b.totalFriendlyLosses,
    enemyLossesMatch: a.totalEnemyLosses === b.totalEnemyLosses,
    suppliesMatch: a.suppliesRemaining === b.suppliesRemaining,
    territoryMatch: JSON.stringify(a.territory) === JSON.stringify(b.territory),
    officersMatch: JSON.stringify(a.officers) === JSON.stringify(b.officers),
    commitmentsMatch: JSON.stringify(a.commitments) === JSON.stringify(b.commitments),
    sightingsMatch: JSON.stringify(a.sightings) === JSON.stringify(b.sightings),
  };
}
