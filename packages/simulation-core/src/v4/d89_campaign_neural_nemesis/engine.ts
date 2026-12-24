import {
  createMulberry32,
  evaluateRefusalOracle,
  getSharedMlpRefusalGateV4,
  rulesRefusalGate,
} from './mlpRefusalGateV4.js';
import {
  auditLawfulObservation,
  createInitialNemesisMemory,
  createLawfulNemesisObservation,
  digestHex64,
  getNemesisMetadata,
  neuralNemesisDecide,
  scriptedOpponentDecide,
  updateNemesisCrossDayMemory,
} from './neuralNemesis.js';
import { ASHFORD_SUPPLY_ROUTES, ENGAGEMENT_BY_ID, getInitialTerritory, SECTOR_BY_ID } from './theater.js';
import {
  D89_NEMESIS_ACTIONS,
  assertD89Seed,
  type AshfordEngagementId,
  type BridgeStatus,
  type CampaignRunResult,
  type ConservationSnapshot,
  type D89NemesisAction,
  type D89SeedSplit,
  type DaySummary,
  type GateMode,
  type OpponentMode,
  type SectorControl,
  type VeteranSquadState,
} from './types.js';

const INITIAL_SQUADS: ReadonlyArray<{ id: string; label: string; size: number }> = [
  { id: 'sq-alpha', label: '1st Ashford Rifles', size: 80 },
  { id: 'sq-bravo', label: '2nd Valley Vanguard', size: 80 },
  { id: 'sq-charlie', label: '3rd Mill Fusiliers', size: 80 },
  { id: 'sq-delta', label: '4th Timber Rangers', size: 80 },
  { id: 'sq-echo', label: '5th Bridge Pioneers', size: 80 },
  { id: 'sq-foxtrot', label: '6th Reserve Guard', size: 80 },
];

export const D89_INITIAL_ROSTER = INITIAL_SQUADS.reduce((s, q) => s + q.size, 0); // 480
export const D89_PHASES_PER_DAY = 6;
export const D89_MAX_DAYS = 8;

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return lo;
  if (v < lo) return lo;
  if (v > hi) return hi;
  return v;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function computeRosterTotals(
  squads: readonly VeteranSquadState[],
  day: number,
  initialRoster: number,
): ConservationSnapshot {
  let alive = 0;
  let killed = 0;
  let wounded = 0;
  let evacuated = 0;
  for (const q of squads) {
    alive += q.alive;
    killed += q.killed;
    wounded += q.wounded;
    evacuated += q.evacuated;
  }
  const drift = alive + killed + wounded + evacuated - initialRoster;
  return {
    day,
    initialRoster,
    alive,
    killed,
    wounded,
    evacuated,
    drift,
  };
}

function computeSupplyThroughput(
  territory: Record<string, SectorControl>,
  bridgeStatus: BridgeStatus,
): number {
  let totalCap = 0;
  let availCap = 0;
  for (const route of ASHFORD_SUPPLY_ROUTES) {
    totalCap += route.capacity;
    if (route.requiresBridge && bridgeStatus === 'destroyed') {
      continue;
    }
    let mult = route.requiresBridge && bridgeStatus === 'damaged' ? 0.58 : 1.0;
    for (const sec of route.via) {
      if (territory[sec] === 'enemy') mult *= 0.62;
      else if (territory[sec] === 'contested') mult *= 0.82;
    }
    availCap += route.capacity * mult;
  }
  return clamp(availCap / Math.max(0.01, totalCap), 0.15, 1.0);
}

/**
 * Applies losses strictly conserving soldiers:
 *   alive decreases by `totalLoss`, killed + wounded increase by `killedDelta + woundedDelta === totalLoss`.
 */
function applyConservedLosses(
  squad: VeteranSquadState,
  requestedLoss: number,
  kiaFraction: number,
): { applied: number; kia: number; wia: number } {
  const applied = Math.max(0, Math.min(squad.alive, Math.round(requestedLoss)));
  if (applied <= 0) return { applied: 0, kia: 0, wia: 0 };
  const kia = Math.min(applied, Math.max(0, Math.round(applied * kiaFraction)));
  const wia = applied - kia;
  squad.alive -= applied;
  squad.killed += kia;
  squad.wounded += wia;
  return { applied, kia, wia };
}

/**
 * Safely evacuates threatened veteran soldiers from `alive` to `evacuated` (exact conservation).
 */
function applyConservedEvacuation(squad: VeteranSquadState, requested: number): number {
  const count = Math.max(0, Math.min(squad.alive, Math.round(requested)));
  if (count <= 0) return 0;
  squad.alive -= count;
  squad.evacuated += count;
  return count;
}

/**
 * Recovers a subset of wounded soldiers back into the active `alive` pool (exact conservation).
 */
function recoverConservedWounded(squad: VeteranSquadState, recoveryRate: number): number {
  const count = Math.max(0, Math.min(squad.wounded, Math.floor(squad.wounded * recoveryRate)));
  if (count <= 0) return 0;
  squad.wounded -= count;
  squad.alive += count;
  return count;
}

function selectNextEngagement(
  currentId: AshfordEngagementId,
  won: boolean,
  bridgeStatus: BridgeStatus,
  aliveRatio: number,
  supplyThroughput: number,
  rng: () => number,
): AshfordEngagementId | null {
  const spec = ENGAGEMENT_BY_ID[currentId];
  const candidates = won ? spec.nextOnWin : spec.nextOnDefeat;
  if (!candidates || candidates.length === 0) return null;

  // Filter out bridge assault if bridge is destroyed or army depleted
  const viable = candidates.filter((id) => {
    if (id === 'eng-2-stone-bridge' && (bridgeStatus === 'destroyed' || aliveRatio < 0.5)) {
      return false;
    }
    return true;
  });
  const pool = viable.length > 0 ? viable : candidates;

  if (pool.length === 1) return pool[0];
  // Strategic choice on recovery branches: low supply prefers Old Mill, low morale/stamina prefers Timber Draw
  if (pool.includes('eng-3-rally-mill') && pool.includes('eng-3-fallback-woods')) {
    return supplyThroughput < 0.58 ? 'eng-3-rally-mill' : 'eng-3-fallback-woods';
  }
  return pool[Math.floor(rng() * pool.length)];
}

function emptyActionCounts(): Record<D89NemesisAction, number> {
  const out = {} as Record<D89NemesisAction, number>;
  for (const a of D89_NEMESIS_ACTIONS) out[a] = 0;
  return out;
}

/**
 * Runs a single full 8-day persistent Ashford Valley campaign under the specified
 * (opponentMode, gateMode) configuration and seed.
 */
export function runAshfordCampaign(params: {
  seed: number;
  split: D89SeedSplit;
  opponentMode: OpponentMode;
  gateMode: GateMode;
}): CampaignRunResult {
  const { seed, split, opponentMode, gateMode } = params;
  assertD89Seed(seed, split);

  const rng = createMulberry32(seed);
  const mlpGate = gateMode === 'mlp_v4_gate' ? getSharedMlpRefusalGateV4() : null;
  const nemesisMeta = getNemesisMetadata();

  const territory = getInitialTerritory();
  let bridgeStatus: BridgeStatus = 'intact';
  const nemesisMemory = createInitialNemesisMemory();

  const squads: VeteranSquadState[] = INITIAL_SQUADS.map((s) => ({
    id: s.id,
    label: s.label,
    initialSize: s.size,
    alive: s.size,
    killed: 0,
    wounded: 0,
    evacuated: 0,
    morale: 0.86,
    cohesion: 0.88,
    stamina: 0.92,
    fatigue: 0.08,
    veterancy: 0.2,
    isRouting: false,
  }));

  const initialRoster = D89_INITIAL_ROSTER;
  let enemyTotalAlive = 500;
  let enemySupply = 0.88;
  let enemyMorale = 0.84;

  let currentEngagementId: AshfordEngagementId | null = 'eng-1-dusk-recon';
  let daysWon = 0;
  let consecutiveDefeats = 0;
  let defeatReason: CampaignRunResult['defeatReason'] = undefined;

  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  let totalSuicidalLossesPrevented = 0;
  let totalFogLeaks = 0;
  let maxConservationDrift = 0;

  const days: DaySummary[] = [];

  for (let day = 1; day <= D89_MAX_DAYS; day++) {
    if (!currentEngagementId) break;
    const spec = ENGAGEMENT_BY_ID[currentEngagementId];
    const sector = SECTOR_BY_ID[spec.sectorId];
    const supplyThroughput = computeSupplyThroughput(territory, bridgeStatus);

    const enemyActionCounts = emptyActionCounts();
    let enemyCommitSum = 0;
    let refusalsTriggered = 0;
    let oracleSuicidalOrders = 0;
    let suicidalLossesPreventedToday = 0;
    let friendlyLossesToday = 0;
    let enemyLossesToday = 0;
    let fogLeaksToday = 0;
    let friendlyScore = 0;
    let enemyScore = 0;

    const observedFriendlySectors = { left: 0, center: 0, right: 0 };

    for (let phase = 1; phase <= D89_PHASES_PER_DAY; phase++) {
      const timeProgress = (day - 1 + phase / D89_PHASES_PER_DAY) / D89_MAX_DAYS;

      // Split alive friendly troops across left/center/right sectors deterministically
      const fLeft = squads[0].alive + squads[1].alive;
      const fCenter = squads[2].alive + squads[3].alive;
      const fRight = squads[4].alive + squads[5].alive;
      const fTotalAlive = fLeft + fCenter + fRight;

      observedFriendlySectors.left += fLeft;
      observedFriendlySectors.center += fCenter;
      observedFriendlySectors.right += fRight;

      // Enemy sector allocation influenced by cross-day memory pressure
      const eLeft = Math.round(enemyTotalAlive * (0.28 + nemesisMemory.crossDayPressure.left * 0.14));
      const eRight = Math.round(enemyTotalAlive * (0.28 + nemesisMemory.crossDayPressure.right * 0.14));
      const eCenter = Math.max(0, enemyTotalAlive - eLeft - eRight);

      const obs = createLawfulNemesisObservation({
        day,
        phase,
        totalPhases: D89_PHASES_PER_DAY,
        theaterId: spec.theaterId,
        enemyAliveBySector: { left: eLeft, center: eCenter, right: eRight },
        enemySupply,
        enemyMorale,
        enemyObjectiveControl: clamp(0.5 + (enemyTotalAlive - fTotalAlive) / 600, 0.1, 0.9),
        enemyRouting: enemyMorale < 0.3 ? Math.round(enemyTotalAlive * 0.18) : 0,
        enemyReserveReady: Math.round(enemyTotalAlive * 0.25),
        friendlySectorTrueCounts: { left: fLeft, center: fCenter, right: fRight },
        objectiveDelta: clamp((enemyScore - friendlyScore) / 40, -1, 1),
        rng,
      });

      fogLeaksToday += auditLawfulObservation(obs);

      const nemesisDecision =
        opponentMode === 'neural_nemesis'
          ? neuralNemesisDecide(obs, nemesisMemory, rng)
          : scriptedOpponentDecide(obs, rng);

      enemyActionCounts[nemesisDecision.action] += 1;
      enemyCommitSum += nemesisDecision.commitment;

      // Compute nemesis effective pressure multiplier (trained neural nemesis + adaptation hurts harder)
      const nemesisPressureBoost =
        opponentMode === 'neural_nemesis'
          ? 0.18 + nemesisDecision.adaptedBonus + (nemesisDecision.commitment - 0.5) * 0.3
          : 0.0;

      // Friendly order & refusal gate evaluation across active squads (2 representative orders per phase)
      const orderOffset = (phase - 1) % squads.length;
      for (let sIdx = 0; sIdx < 2; sIdx++) {
        const sq = squads[(orderOffset + sIdx * 3) % squads.length];
        if (sq.alive <= 0) continue;

        const aliveRatio = sq.alive / sq.initialSize;
        const reservePool = squads[5].alive / squads[5].initialSize;
        const isHighPriority = spec.isFinale || spec.variant === 'assault' ? 1 : 0;

        // Pressure depends on enemy action, theater, day progression, and nemesis adaptation
        const basePressure =
          0.42 +
          timeProgress * 0.38 +
          nemesisPressureBoost +
          (spec.variant === 'assault' ? 0.12 : 0) +
          (rng() - 0.35) * 0.28;
        const enemyPressure = clamp(basePressure, 0.2, 1.0);

        const flankExposure = clamp(
          (nemesisDecision.action === 'flank_left' ||
          nemesisDecision.action === 'flank_right' ||
          nemesisDecision.action === 'coordinated_push'
            ? 0.56
            : 0.22) +
            (rng() - 0.3) * 0.35,
          0.0,
          1.0,
        );

        const orderRisk = clamp(
          (rng() < 0.62 ? 0.72 : 0.42) + (spec.variant === 'assault' ? 0.06 : 0),
          0.3,
          0.95,
        );

        const crossingRisk = clamp(
          spec.crossingRisk + (spec.theaterId === 'v3_mixed_crossing' ? 0.04 : 0),
          0.1,
          0.95,
        );

        const reserveAvailable = clamp(
          reservePool * (nemesisDecision.action === 'interdict_supply' ? 0.55 : 0.9),
          0.0,
          1.0,
        );

        const features: number[] = [
          aliveRatio,
          clamp(sq.morale, 0, 1),
          clamp(sq.cohesion, 0, 1),
          clamp(sq.stamina, 0, 1),
          enemyPressure,
          flankExposure,
          crossingRisk,
          orderRisk,
          reserveAvailable,
          timeProgress,
          sq.isRouting ? 1 : 0,
          isHighPriority,
        ];

        const oracle = evaluateRefusalOracle(features);
        const decision = mlpGate ? mlpGate.decide(features) : rulesRefusalGate(features);

        if (oracle.shouldRefuse) oracleSuicidalOrders += 1;
        if (decision.refuse && oracle.shouldRefuse) tp += 1;
        else if (decision.refuse && !oracle.shouldRefuse) fp += 1;
        else if (!decision.refuse && !oracle.shouldRefuse) tn += 1;
        else fn += 1;

        const baseCasualty =
          (2.2 + enemyPressure * 4.8 + (1 - supplyThroughput) * 1.6) *
          (1 + nemesisPressureBoost * 0.55) *
          (0.85 + rng() * 0.35);

        if (decision.refuse) {
          refusalsTriggered += 1;
          if (oracle.shouldRefuse) {
            // Refusing a genuinely suicidal order prevents catastrophic losses & protects veterans
            const avoidedLoss = Math.round(baseCasualty * 1.85);
            suicidalLossesPreventedToday += avoidedLoss;
            totalSuicidalLossesPrevented += avoidedLoss;
            // Small controlled rear-guard loss + tactical evacuation of a tiny battered detachment if depleted
            const loss = applyConservedLosses(sq, Math.max(0, Math.round(baseCasualty * 0.25)), 0.35);
            friendlyLossesToday += loss.applied;
            if (aliveRatio < 0.35 && sq.alive > 10) {
              applyConservedEvacuation(sq, Math.min(4, Math.floor(sq.alive * 0.15)));
            }
            sq.stamina = clamp(sq.stamina + 0.08, 0.1, 1.0);
            sq.morale = clamp(sq.morale + 0.05, 0.1, 1.0);
            sq.cohesion = clamp(sq.cohesion + 0.04, 0.1, 1.0);
            // Tactical discipline preserves position slightly better than getting wiped
            friendlyScore += 1.2 + sq.veterancy * 1.5;
          } else {
            // False positive refusal: slight tempo penalty, no extra casualties
            enemyScore += 1.4;
          }
        } else {
          // Order executed
          const isSuicidalExecuted = oracle.shouldRefuse;
          const mult = isSuicidalExecuted ? 2.15 : 0.72;
          const loss = applyConservedLosses(
            sq,
            baseCasualty * mult * (1 - sector.defenseBonus * 0.35),
            isSuicidalExecuted ? 0.58 : 0.38,
          );
          friendlyLossesToday += loss.applied;

          // Drain morale/cohesion/stamina proportionally
          const strain = isSuicidalExecuted ? 0.14 : 0.045;
          sq.morale = clamp(sq.morale - strain - (1 - supplyThroughput) * 0.02, 0.08, 1.0);
          sq.cohesion = clamp(sq.cohesion - strain * 0.85, 0.08, 1.0);
          sq.stamina = clamp(sq.stamina - strain * 0.9 - spec.fatigueDelta * 0.18, 0.08, 1.0);
          sq.isRouting = sq.morale < 0.22;

          // Friendly strike back on enemy (veterans hit harder)
          const fAttack =
            (2.8 + sq.veterancy * 3.0 + (sq.alive / sq.initialSize) * 1.6) *
            supplyThroughput *
            (isSuicidalExecuted ? 0.55 : 1.08);
          const eLoss = Math.min(enemyTotalAlive, Math.max(1, Math.round(fAttack)));
          enemyTotalAlive = Math.max(0, enemyTotalAlive - eLoss);
          enemyLossesToday += eLoss;

          if (isSuicidalExecuted) {
            enemyScore += 2.6 + nemesisPressureBoost * 2.0;
          } else {
            friendlyScore += 2.2 + sq.veterancy * 2.1 + supplyThroughput * 0.8;
            enemyScore += 1.4 + nemesisPressureBoost * 2.2;
          }
        }

        // Strict conservation check after every single order
        const midSnap = computeRosterTotals(squads, day, initialRoster);
        if (Math.abs(midSnap.drift) > maxConservationDrift) {
          maxConservationDrift = Math.abs(midSnap.drift);
        }
      }
    }

    const dayWon = friendlyScore >= enemyScore && squads.some((q) => q.alive > 0);
    if (dayWon) {
      daysWon += 1;
      consecutiveDefeats = 0;
      territory[spec.sectorId] = 'friendly';
      if (spec.id === 'eng-2-stone-bridge' && friendlyLossesToday > 45) {
        bridgeStatus = 'damaged';
      }
    } else {
      consecutiveDefeats += 1;
      territory[spec.sectorId] = 'contested';
      if (spec.id === 'eng-2-stone-bridge') {
        bridgeStatus = 'destroyed';
      }
    }

    // End-of-day cross-day adaptation for Nemesis (strictly lawful!)
    updateNemesisCrossDayMemory(nemesisMemory, dayWon, {
      left: observedFriendlySectors.left / D89_PHASES_PER_DAY,
      center: observedFriendlySectors.center / D89_PHASES_PER_DAY,
      right: observedFriendlySectors.right / D89_PHASES_PER_DAY,
    });

    // End-of-day recovery / carryover (exact soldier conservation!)
    const recoveryBonus = spec.restRecovery + (spec.isRecoveryPath ? 0.08 : 0);
    for (const sq of squads) {
      // Only a fraction of wounded return to alive (exact transfer from wounded -> alive)
      recoverConservedWounded(sq, dayWon ? 0.14 + recoveryBonus * 0.2 : 0.06 + recoveryBonus * 0.15);
      sq.morale = clamp(sq.morale + recoveryBonus * 0.65 + (dayWon ? 0.06 : -0.04), 0.12, 1.0);
      sq.cohesion = clamp(sq.cohesion + recoveryBonus * 0.55 + (dayWon ? 0.05 : -0.03), 0.15, 1.0);
      sq.stamina = clamp(sq.stamina + recoveryBonus * 0.85, 0.18, 1.0);
      sq.fatigue = clamp(sq.fatigue + spec.fatigueDelta * 0.35 - recoveryBonus * 0.6, 0.05, 0.95);
      sq.isRouting = sq.morale < 0.22;
      if (sq.alive > 0) {
        sq.veterancy = clamp(sq.veterancy + (dayWon ? 0.09 : 0.04), 0.2, 1.0);
      }
    }

    // Enemy resupply & reinforcement across days (bounded for balanced 8-day pressure)
    const enemyReinforce =
      opponentMode === 'neural_nemesis'
        ? Math.round(32 + day * 3 + (dayWon ? 10 : 0))
        : Math.round(24 + day * 2);
    enemyTotalAlive = Math.min(540, enemyTotalAlive + enemyReinforce);
    enemySupply = clamp(enemySupply + (dayWon ? -0.04 : 0.05), 0.4, 0.95);
    enemyMorale = clamp(enemyMorale + (dayWon ? -0.05 : 0.04), 0.35, 0.95);

    const daySnap = computeRosterTotals(squads, day, initialRoster);
    if (Math.abs(daySnap.drift) > maxConservationDrift) {
      maxConservationDrift = Math.abs(daySnap.drift);
    }
    totalFogLeaks += fogLeaksToday;

    days.push({
      day,
      engagementId: spec.id,
      sectorId: spec.sectorId,
      theaterId: spec.theaterId,
      outcome: dayWon ? 'win' : 'loss',
      friendlyScore: round4(friendlyScore),
      enemyScore: round4(enemyScore),
      supplyThroughput: round4(supplyThroughput),
      bridgeStatus,
      enemyActionCounts,
      meanEnemyCommitment: round4(enemyCommitSum / D89_PHASES_PER_DAY),
      refusalsTriggered,
      oracleSuicidalOrders,
      suicidalLossesPrevented: suicidalLossesPreventedToday,
      friendlyLossesToday,
      enemyLossesToday,
      conservation: daySnap,
      fogLeaksToday,
    });

    if (daySnap.alive <= 18) {
      defeatReason = 'army_destroyed';
      break;
    }
    if (supplyThroughput <= 0.16 && consecutiveDefeats >= 3) {
      defeatReason = 'supply_collapse';
      break;
    }
    if (consecutiveDefeats >= 3 && territory.home_depot !== 'friendly') {
      defeatReason = 'consec_defeats_home_lost';
      break;
    }
    if (spec.isFinale) {
      if (!dayWon) defeatReason = 'finale_defeated';
      break;
    }

    currentEngagementId = selectNextEngagement(
      spec.id,
      dayWon,
      bridgeStatus,
      daySnap.alive / initialRoster,
      supplyThroughput,
      rng,
    );
  }

  const finalSnap = computeRosterTotals(squads, days.length, initialRoster);
  if (Math.abs(finalSnap.drift) > maxConservationDrift) {
    maxConservationDrift = Math.abs(finalSnap.drift);
  }

  const finaleDay = days[days.length - 1];
  const victory = Boolean(
    !defeatReason &&
      finaleDay &&
      (finaleDay.engagementId === 'eng-8-decisive-finale' ? finaleDay.outcome === 'win' : daysWon >= 5),
  );
  if (!victory && !defeatReason) {
    defeatReason = 'finale_defeated';
  }

  const refusalPrecision = tp + fp > 0 ? tp / (tp + fp) : 1;
  const refusalRecall = tp + fn > 0 ? tp / (tp + fn) : 1;
  const refusalF1 =
    refusalPrecision + refusalRecall > 0
      ? (2 * refusalPrecision * refusalRecall) / (refusalPrecision + refusalRecall)
      : 0;

  const veteranSurvivalRate = (finalSnap.alive + finalSnap.evacuated) / initialRoster;
  const meanVeteranVeterancy =
    squads.reduce((acc, q) => acc + q.veterancy * (q.alive + q.evacuated), 0) /
    Math.max(1, finalSnap.alive + finalSnap.evacuated);

  const digestPayload = JSON.stringify({
    seed,
    split,
    opponentMode,
    gateMode,
    outcome: victory ? 'victory' : 'defeat',
    daysWon,
    finalSnap,
    tp,
    fp,
    tn,
    fn,
    totalSuicidalLossesPrevented,
    dayDigests: days.map((d) => [
      d.day,
      d.engagementId,
      d.outcome,
      d.friendlyScore,
      d.enemyScore,
      d.refusalsTriggered,
      d.conservation.alive,
      d.conservation.killed,
      d.conservation.wounded,
      d.conservation.evacuated,
      d.fogLeaksToday,
    ]),
  });

  return {
    seed,
    split,
    opponentMode,
    gateMode,
    outcome: victory ? 'victory' : 'defeat',
    defeatReason: victory ? undefined : defeatReason,
    daysPlayed: days.length,
    daysWon,
    initialRoster,
    finalAlive: finalSnap.alive,
    finalKilled: finalSnap.killed,
    finalWounded: finalSnap.wounded,
    finalEvacuated: finalSnap.evacuated,
    maxConservationDrift,
    veteranSurvivalRate: round4(veteranSurvivalRate),
    meanVeteranVeterancy: round4(meanVeteranVeterancy),
    fogLeakCount: totalFogLeaks,
    tp,
    fp,
    tn,
    fn,
    refusalPrecision: round4(refusalPrecision),
    refusalRecall: round4(refusalRecall),
    refusalF1: round4(refusalF1),
    suicidalLossesPrevented: totalSuicidalLossesPrevented,
    enemyRemainingStrength: enemyTotalAlive,
    days,
    digest: digestHex64(digestPayload),
    nemesisWeightDigest: nemesisMeta.weightDigest,
    gateCheckpointSha256: mlpGate ? mlpGate.checkpointSha256 : 'rules_baseline',
  };
}
