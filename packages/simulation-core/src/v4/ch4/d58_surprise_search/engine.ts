import {
  DIRECTIVES,
  profileGame,
  type ArmyId,
  type Directive,
  type GeneralMode,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../../BattleSimulation.js';
import { fairGeneralView } from '../../../v3/generalView.js';
import {
  assertD58Seed,
  classifyD58Seed,
  type AntiExploitAudit,
  type BranchOutcome,
  type D58SeedSplit,
  type OrderStep,
  type RobustnessCheckResult,
  type SurpriseCandidate,
  type SurpriseEvaluation,
  type SurpriseVerdict,
} from './types.js';

function isLegalDirective(order: string): order is Directive {
  return (DIRECTIVES as readonly string[]).includes(order);
}

function captureOutcome(
  sim: BattleSimulation,
  side: ArmyId,
  label: string,
  keyFormationId: string,
  acceptedCount: number,
  refusedCount: number,
): BranchOutcome {
  const score = sim.mission?.current.score;
  const controlTicks: [number, number] = score?.controlTicks
    ? [score.controlTicks[0], score.controlTicks[1]]
    : [0, 0];
  const enemy = (1 - side) as ArmyId;
  const alive0 = sim.formations.reduce((s, f) => s + (f.armyId === 0 ? f.aliveCount : 0), 0);
  const alive1 = sim.formations.reduce((s, f) => s + (f.armyId === 1 ? f.aliveCount : 0), 0);
  const keyForm = sim.formations.find((f) => f.id === keyFormationId);
  return {
    label,
    tick: sim.tick,
    winner: sim.winnerArmyId,
    reachedTerminal: sim.winnerArmyId >= 0,
    controlTicks,
    controlMargin: controlTicks[side] - controlTicks[enemy],
    alive: [alive0, alive1],
    keyFormationAlive: keyForm ? keyForm.aliveCount : null,
    acceptedCount,
    refusedCount,
    digest: sim.getStateDigest(),
  };
}

function buildScenario(
  scenarioId: string,
  seed: number,
  generals: readonly [GeneralMode, GeneralMode],
): ScenarioV1 {
  const setup = profileGame(scenarioId, seed);
  if (!setup || !setup.mission) {
    throw new Error(`Unable to construct BattleLab scenario '${scenarioId}' for seed ${seed}`);
  }
  setup.mission.generals = [generals[0], generals[1]];
  return setup;
}

function remapFormationId(formationId: string, fromSide: ArmyId, toSide: ArmyId): string {
  if (fromSide === toSide) return formationId;
  const fromPrefix = `side${fromSide}_`;
  const toPrefix = `side${toSide}_`;
  return formationId.startsWith(fromPrefix)
    ? toPrefix + formationId.slice(fromPrefix.length)
    : formationId;
}

function remapOrder(order: Directive, fromSide: ArmyId, toSide: ArmyId): Directive {
  if (fromSide === toSide) return order;
  if (order === 'supply-south') return 'supply-north';
  if (order === 'supply-north') return 'supply-south';
  return order;
}

export function remapOrdersForSeatSwap(
  orders: readonly OrderStep[],
  fromSide: ArmyId,
  toSide: ArmyId,
): OrderStep[] {
  if (fromSide === toSide) return orders.map((o) => ({ ...o }));
  return orders.map((o) => ({
    ...o,
    formationId: remapFormationId(o.formationId, fromSide, toSide),
    order: remapOrder(o.order, fromSide, toSide),
  }));
}

/**
 * Verifies that `fairGeneralView(sim, side)` exposes zero raw hidden enemy formation IDs.
 */
export function verifyFogNoHiddenKnowledge(sim: BattleSimulation, side: ArmyId): boolean {
  const view = fairGeneralView(sim, side);
  const enemyIds = new Set(sim.formations.filter((f) => f.armyId !== side).map((f) => f.id));
  for (const g of view.groups) {
    if (g.relation === 'other' && enemyIds.has(g.id)) {
      return false;
    }
  }
  return view.vision === 'fair-reports';
}

interface BranchRunResult {
  shortTerm: BranchOutcome;
  terminal: BranchOutcome;
  preDigestMatched: boolean;
  allLegalDirectives: boolean;
  ownSideOnlyTargets: boolean;
}

function runBranchFromSnapshot(
  scenario: ScenarioV1,
  snapshot: ReturnType<BattleSimulation['captureSnapshot']>,
  expectedPreDigest: string,
  side: ArmyId,
  label: string,
  orders: readonly OrderStep[],
  keyFormationId: string,
  shortTermCheckTick: number,
  horizonTicks: number,
): BranchRunResult {
  const sim = BattleSimulation.forV4(structuredClone(scenario), false);
  sim.restoreSnapshot(structuredClone(snapshot));
  const preDigestMatched = sim.getStateDigest() === expectedPreDigest;

  const sorted = orders.slice().sort((a, b) => a.tick - b.tick);
  let idx = 0;
  let acceptedCount = 0;
  let refusedCount = 0;
  let allLegalDirectives = true;
  let ownSideOnlyTargets = true;
  let shortTerm: BranchOutcome | null = null;

  const applyDueOrders = () => {
    while (idx < sorted.length && sorted[idx].tick === sim.tick) {
      const step = sorted[idx++];
      if (!isLegalDirective(step.order)) {
        allLegalDirectives = false;
        refusedCount++;
        continue;
      }
      const f = sim.formations.find((form) => form.id === step.formationId);
      if (!f) {
        refusedCount++;
        continue;
      }
      if (f.armyId !== side) {
        ownSideOnlyTargets = false;
        refusedCount++;
        continue;
      }
      const ok = sim.mission!.queue(sim, f.index, step.order);
      if (ok) acceptedCount++;
      else refusedCount++;
    }
  };

  while (sim.winnerArmyId < 0 && sim.tick < horizonTicks) {
    applyDueOrders();
    sim.step();
    if (!shortTerm && sim.tick >= shortTermCheckTick) {
      shortTerm = captureOutcome(sim, side, label, keyFormationId, acceptedCount, refusedCount);
    }
  }

  // Unfired orders after battle ends count as refused.
  refusedCount += sorted.length - idx;
  const terminal = captureOutcome(sim, side, label, keyFormationId, acceptedCount, refusedCount);
  if (!shortTerm) shortTerm = terminal;

  return {
    shortTerm,
    terminal,
    preDigestMatched,
    allLegalDirectives,
    ownSideOnlyTargets,
  };
}

function summarizeReport(sim: BattleSimulation, side: ArmyId): {
  present: boolean;
  summary: string | null;
} {
  const report = sim.mission?.current.reports?.[side] ?? null;
  if (!report) return { present: false, summary: null };
  const span = Math.round(report.front?.span ?? 0);
  return {
    present: true,
    summary: `Report from group ${report.source} observed at tick ${report.tick} (received ${report.received}), approx span ${span}.`,
  };
}

function runPairOnScenario(
  scenario: ScenarioV1,
  side: ArmyId,
  candidateOrders: readonly OrderStep[],
  altOrders: readonly OrderStep[],
  keyFormationId: string,
  decisionTick: number,
  shortTermCheckTick: number,
  horizonTicks: number,
  stripDecisiveReport: boolean,
): {
  pausedDigest: string;
  decisiveReportPresent: boolean;
  decisiveReportSummary: string | null;
  fogOk: boolean;
  cand: BranchRunResult;
  alt: BranchRunResult;
} {
  const warm = BattleSimulation.forV4(structuredClone(scenario), false);
  while (warm.winnerArmyId < 0 && warm.tick < decisionTick) {
    warm.step();
  }
  const reportInfo = summarizeReport(warm, side);
  if (stripDecisiveReport && warm.mission?.current.reports) {
    warm.mission.current.reports[side] = null;
  }
  const pausedDigest = warm.getStateDigest();
  const fogOk = verifyFogNoHiddenKnowledge(warm, side);
  const snapshot = warm.captureSnapshot();

  const cand = runBranchFromSnapshot(
    scenario,
    snapshot,
    pausedDigest,
    side,
    'candidate',
    candidateOrders,
    keyFormationId,
    shortTermCheckTick,
    horizonTicks,
  );
  const alt = runBranchFromSnapshot(
    scenario,
    snapshot,
    pausedDigest,
    side,
    'obvious_alternative',
    altOrders,
    keyFormationId,
    shortTermCheckTick,
    horizonTicks,
  );

  return {
    pausedDigest,
    decisiveReportPresent: reportInfo.present,
    decisiveReportSummary: reportInfo.summary,
    fogOk,
    cand,
    alt,
  };
}

function perturbTerrainScenario(base: ScenarioV1, seed: number): ScenarioV1 {
  const perturbed = structuredClone(base);
  // Bounded deterministic terrain perturbation preserving scenario validity.
  const t = perturbed.terrain;
  t.seed = seed + 17;
  t.hillHeight = Math.max(0, Math.min(1, Math.round((t.hillHeight + 0.15) * 100) / 100));
  t.forestDensity = Math.max(0, Math.min(0.6, Math.round((t.forestDensity + 0.08) * 100) / 100));
  return perturbed;
}

/**
 * Evaluates a single candidate delayed-payoff surprise across all 5 required robustness checks:
 * 1. obvious_alternative_same_state
 * 2. remove_decisive_report
 * 3. reverse_seats
 * 4. perturb_terrain
 * 5. nearby_starts
 */
export interface EvaluateSurpriseOptions {
  readonly enforceSplit?: D58SeedSplit;
  readonly nearbyOffsets?: readonly number[];
}

export function evaluateSurpriseCandidate(
  candidate: SurpriseCandidate,
  enforceSplit?: D58SeedSplit | EvaluateSurpriseOptions,
): SurpriseEvaluation {
  const splitOpt = typeof enforceSplit === 'string' ? enforceSplit : enforceSplit?.enforceSplit;
  const nearbyOffsets =
    typeof enforceSplit === 'object' && enforceSplit?.nearbyOffsets
      ? enforceSplit.nearbyOffsets
      : [1, 2, 3];
  assertD58Seed(candidate.seed, splitOpt);
  const split = classifyD58Seed(candidate.seed);

  // 1. Primary comparison: obvious alternative at the exact same paused state.
  const primaryScenario = buildScenario(candidate.scenarioId, candidate.seed, candidate.generals);
  const primary = runPairOnScenario(
    primaryScenario,
    candidate.side,
    candidate.candidateOrders,
    candidate.obviousAlternative.orders,
    candidate.keyFormationId,
    candidate.decisionTick,
    candidate.shortTermCheckTick,
    candidate.horizonTicks,
    false,
  );
  const primaryShortDelta = primary.cand.shortTerm.controlMargin - primary.alt.shortTerm.controlMargin;
  const primaryTermDelta = primary.cand.terminal.controlMargin - primary.alt.terminal.controlMargin;
  const primaryWinnerFlipped = primary.cand.terminal.winner !== primary.alt.terminal.winner;
  const delayedPayoffSignature = primaryShortDelta <= 0 && primaryTermDelta > 0;

  const check1: RobustnessCheckResult = {
    checkName: 'obvious_alternative_same_state',
    passed: primaryTermDelta > 0 && primary.cand.terminal.refusedCount === 0,
    candidateShortTermMargin: primary.cand.shortTerm.controlMargin,
    alternativeShortTermMargin: primary.alt.shortTerm.controlMargin,
    shortTermDelta: primaryShortDelta,
    candidateTerminalMargin: primary.cand.terminal.controlMargin,
    alternativeTerminalMargin: primary.alt.terminal.controlMargin,
    terminalDelta: primaryTermDelta,
    winnerFlipped: primaryWinnerFlipped,
    detail: delayedPayoffSignature
      ? `Delayed payoff confirmed: starts ${primaryShortDelta} at tick ${candidate.shortTermCheckTick}, finishes +${primaryTermDelta} at tick ${primary.cand.terminal.tick}.`
      : primaryTermDelta > 0
        ? `Beats alternative by +${primaryTermDelta} terminally (short-term ${primaryShortDelta}).`
        : `Fails to beat obvious alternative terminally (${primaryTermDelta}).`,
  };

  // 2. Remove the decisive report.
  const noReport = runPairOnScenario(
    primaryScenario,
    candidate.side,
    candidate.candidateOrders,
    candidate.obviousAlternative.orders,
    candidate.keyFormationId,
    candidate.decisionTick,
    candidate.shortTermCheckTick,
    candidate.horizonTicks,
    true,
  );
  const nrShortDelta = noReport.cand.shortTerm.controlMargin - noReport.alt.shortTerm.controlMargin;
  const nrTermDelta = noReport.cand.terminal.controlMargin - noReport.alt.terminal.controlMargin;
  const check2: RobustnessCheckResult = {
    checkName: 'remove_decisive_report',
    passed: nrTermDelta > 0,
    candidateShortTermMargin: noReport.cand.shortTerm.controlMargin,
    alternativeShortTermMargin: noReport.alt.shortTerm.controlMargin,
    shortTermDelta: nrShortDelta,
    candidateTerminalMargin: noReport.cand.terminal.controlMargin,
    alternativeTerminalMargin: noReport.alt.terminal.controlMargin,
    terminalDelta: nrTermDelta,
    winnerFlipped: noReport.cand.terminal.winner !== noReport.alt.terminal.winner,
    detail: primary.decisiveReportPresent
      ? nrTermDelta > 0
        ? `Holds (+${nrTermDelta}) even after stripping decisive report.`
        : `Collapses (${nrTermDelta}) when decisive report is removed.`
      : `No active report at pause tick; baseline advantage without report is ${nrTermDelta}.`,
  };

  // 3. Reverse seats (swap side 0 <-> 1, swap generals, remap formation IDs & north/south orders).
  const swappedSide = (1 - candidate.side) as ArmyId;
  const swappedGenerals: [GeneralMode, GeneralMode] = [candidate.generals[1], candidate.generals[0]];
  const swappedScenario = buildScenario(candidate.scenarioId, candidate.seed, swappedGenerals);
  const swappedCandOrders = remapOrdersForSeatSwap(candidate.candidateOrders, candidate.side, swappedSide);
  const swappedAltOrders = remapOrdersForSeatSwap(
    candidate.obviousAlternative.orders,
    candidate.side,
    swappedSide,
  );
  const swappedKeyForm = remapFormationId(candidate.keyFormationId, candidate.side, swappedSide);
  const swapped = runPairOnScenario(
    swappedScenario,
    swappedSide,
    swappedCandOrders,
    swappedAltOrders,
    swappedKeyForm,
    candidate.decisionTick,
    candidate.shortTermCheckTick,
    candidate.horizonTicks,
    false,
  );
  const swShortDelta = swapped.cand.shortTerm.controlMargin - swapped.alt.shortTerm.controlMargin;
  const swTermDelta = swapped.cand.terminal.controlMargin - swapped.alt.terminal.controlMargin;
  const check3: RobustnessCheckResult = {
    checkName: 'reverse_seats',
    passed: swTermDelta > 0,
    candidateShortTermMargin: swapped.cand.shortTerm.controlMargin,
    alternativeShortTermMargin: swapped.alt.shortTerm.controlMargin,
    shortTermDelta: swShortDelta,
    candidateTerminalMargin: swapped.cand.terminal.controlMargin,
    alternativeTerminalMargin: swapped.alt.terminal.controlMargin,
    terminalDelta: swTermDelta,
    winnerFlipped: swapped.cand.terminal.winner !== swapped.alt.terminal.winner,
    detail: swTermDelta > 0
      ? `Survives seat reversal (+${swTermDelta} on side ${swappedSide}).`
      : `Reversal failure (${swTermDelta} on side ${swappedSide}) — side/asymmetry dependent.`,
  };

  // 4. Perturb terrain deterministically.
  const terrainScenario = perturbTerrainScenario(primaryScenario, candidate.seed);
  const terrain = runPairOnScenario(
    terrainScenario,
    candidate.side,
    candidate.candidateOrders,
    candidate.obviousAlternative.orders,
    candidate.keyFormationId,
    candidate.decisionTick,
    candidate.shortTermCheckTick,
    candidate.horizonTicks,
    false,
  );
  const trShortDelta = terrain.cand.shortTerm.controlMargin - terrain.alt.shortTerm.controlMargin;
  const trTermDelta = terrain.cand.terminal.controlMargin - terrain.alt.terminal.controlMargin;
  const check4: RobustnessCheckResult = {
    checkName: 'perturb_terrain',
    passed: trTermDelta > 0,
    candidateShortTermMargin: terrain.cand.shortTerm.controlMargin,
    alternativeShortTermMargin: terrain.alt.shortTerm.controlMargin,
    shortTermDelta: trShortDelta,
    candidateTerminalMargin: terrain.cand.terminal.controlMargin,
    alternativeTerminalMargin: terrain.alt.terminal.controlMargin,
    terminalDelta: trTermDelta,
    winnerFlipped: terrain.cand.terminal.winner !== terrain.alt.terminal.winner,
    detail: trTermDelta > 0
      ? `Holds under terrain perturbation (+0.15 hillHeight, +0.08 forestDensity, delta ${trTermDelta}).`
      : `Breaks under terrain perturbation (${trTermDelta}).`,
  };

  // 5. Repeat on nearby starts (default seed + 1, seed + 2, seed + 3 within same partition).
  const nearbySubs = nearbyOffsets.map((offset) => {
    const nearbySeed = candidate.seed + offset;
    assertD58Seed(nearbySeed, split);
    const ns = buildScenario(candidate.scenarioId, nearbySeed, candidate.generals);
    const nr = runPairOnScenario(
      ns,
      candidate.side,
      candidate.candidateOrders,
      candidate.obviousAlternative.orders,
      candidate.keyFormationId,
      candidate.decisionTick,
      candidate.shortTermCheckTick,
      candidate.horizonTicks,
      false,
    );
    const sDelta = nr.cand.shortTerm.controlMargin - nr.alt.shortTerm.controlMargin;
    const tDelta = nr.cand.terminal.controlMargin - nr.alt.terminal.controlMargin;
    return {
      label: `seed=${nearbySeed}`,
      passed: tDelta > 0,
      shortTermDelta: sDelta,
      terminalDelta: tDelta,
      winnerFlipped: nr.cand.terminal.winner !== nr.alt.terminal.winner,
    };
  });
  const nearbyPassedCount = nearbySubs.filter((s) => s.passed).length;
  const meanNearbyTerm = Math.round(
    nearbySubs.reduce((s, x) => s + x.terminalDelta, 0) / nearbySubs.length,
  );
  const meanNearbyShort = Math.round(
    nearbySubs.reduce((s, x) => s + x.shortTermDelta, 0) / nearbySubs.length,
  );
  const check5: RobustnessCheckResult = {
    checkName: 'nearby_starts',
    passed: nearbyPassedCount >= 2,
    candidateShortTermMargin: meanNearbyShort,
    alternativeShortTermMargin: 0,
    shortTermDelta: meanNearbyShort,
    candidateTerminalMargin: meanNearbyTerm,
    alternativeTerminalMargin: 0,
    terminalDelta: meanNearbyTerm,
    winnerFlipped: nearbySubs.some((s) => s.winnerFlipped),
    detail: `Passed ${nearbyPassedCount}/${nearbySubs.length} nearby starts (mean terminal delta ${meanNearbyTerm}).`,
    subChecks: nearbySubs,
  };

  const checks: RobustnessCheckResult[] = [check1, check2, check3, check4, check5];
  const checksPassed = checks.filter((c) => c.passed).length;

  const auditFlags: string[] = [];
  if (!primary.cand.preDigestMatched || !primary.alt.preDigestMatched) {
    auditFlags.push('pre-decision-digest-mismatch');
  }
  if (!primary.cand.allLegalDirectives || !primary.alt.allLegalDirectives) {
    auditFlags.push('illegal-directive-detected');
  }
  if (!primary.cand.ownSideOnlyTargets || !primary.alt.ownSideOnlyTargets) {
    auditFlags.push('cross-army-target-detected');
  }
  if (!primary.fogOk) {
    auditFlags.push('fog-leakage-detected');
  }

  const antiExploitAudit: AntiExploitAudit = {
    noScoringExploit:
      candidate.exclusionsChecked.includes('scoring_exploit') &&
      primary.cand.terminal.refusedCount === 0,
    noHiddenKnowledge:
      candidate.exclusionsChecked.includes('hidden_knowledge') && primary.fogOk,
    noScriptedMoves:
      candidate.exclusionsChecked.includes('scripted_moves') &&
      primary.cand.allLegalDirectives &&
      primary.alt.allLegalDirectives,
    preDecisionDigestMatched: primary.cand.preDigestMatched && primary.alt.preDigestMatched,
    allOrdersLegalDirectives: primary.cand.allLegalDirectives && primary.alt.allLegalDirectives,
    ownSideOnlyTargets: primary.cand.ownSideOnlyTargets && primary.alt.ownSideOnlyTargets,
    fogViewVerified: primary.fogOk,
    flags: auditFlags,
  };

  let verdict: SurpriseVerdict;
  if (!check1.passed || checksPassed <= 2) {
    verdict = 'fell_apart';
  } else if (checksPassed >= 4 && delayedPayoffSignature) {
    verdict = 'robust_surprise';
  } else {
    verdict = 'fragile_surprise';
  }

  const honestAssessment =
    verdict === 'robust_surprise'
      ? `Passed ${checksPassed}/5 robustness checks with terminal edge +${primaryTermDelta} (short-term ${primaryShortDelta}).`
      : verdict === 'fragile_surprise'
        ? `Partial surprise (${checksPassed}/5 checks passed): beats alternative on primary seed (+${primaryTermDelta}), but fails on ${checks.filter((c) => !c.passed).map((c) => c.checkName).join(', ')}.`
        : `Fell apart (${checksPassed}/5 checks passed): primary terminal delta ${primaryTermDelta}. Failed: ${checks.filter((c) => !c.passed).map((c) => c.checkName).join(', ')}.`;

  return {
    candidateId: candidate.id,
    label: candidate.label,
    category: candidate.category,
    opponentCategory: candidate.opponentCategory,
    scenarioId: candidate.scenarioId,
    seed: candidate.seed,
    split,
    side: candidate.side,
    generals: candidate.generals,
    decisionTick: candidate.decisionTick,
    shortTermCheckTick: candidate.shortTermCheckTick,
    horizonTicks: candidate.horizonTicks,
    pausedStateDigest: primary.pausedDigest,
    decisiveReportPresentAtPause: primary.decisiveReportPresent,
    decisiveReportSummary: primary.decisiveReportSummary,
    candidateShortTerm: primary.cand.shortTerm,
    alternativeShortTerm: primary.alt.shortTerm,
    candidateTerminal: primary.cand.terminal,
    alternativeTerminal: primary.alt.terminal,
    shortTermDelta: primaryShortDelta,
    terminalDelta: primaryTermDelta,
    delayedPayoffSignature,
    checks,
    checksPassed,
    checksTotal: checks.length,
    antiExploitAudit,
    verdict,
    honestAssessment,
  };
}
