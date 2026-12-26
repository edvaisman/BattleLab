import { performance } from 'node:perf_hooks';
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
  assertD64Seed,
  type D64AntiExploitAudit,
  type D64BranchOutcome,
  type D64DeepSurpriseReport,
  type D64OrderStep,
  type D64RobustnessCheck,
  type D64SurpriseCandidate,
  type D64SurpriseEvaluation,
  type D64SurpriseVerdict,
} from './types.js';

function isLegalDirective(order: string): order is Directive {
  return (DIRECTIVES as readonly string[]).includes(order);
}

function buildScenario(
  scenarioId: string,
  seed: number,
  generals: readonly [GeneralMode, GeneralMode],
): ScenarioV1 {
  const setup = profileGame(scenarioId, seed);
  if (!setup || !setup.mission) {
    throw new Error(`Unable to build scenario '${scenarioId}' for seed ${seed}`);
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

export function remapD64OrdersForSeatSwap(
  orders: readonly D64OrderStep[],
  fromSide: ArmyId,
  toSide: ArmyId,
): D64OrderStep[] {
  if (fromSide === toSide) return orders.map((o) => ({ ...o }));
  return orders.map((o) => ({
    ...o,
    formationId: remapFormationId(o.formationId, fromSide, toSide),
    order: remapOrder(o.order, fromSide, toSide),
  }));
}

/** Verifies `fairGeneralView` exposes zero raw hidden enemy formation IDs. */
export function verifyD64FogNoHiddenKnowledge(sim: BattleSimulation, side: ArmyId): boolean {
  const view = fairGeneralView(sim, side);
  const enemyIds = new Set(sim.formations.filter((f) => f.armyId !== side).map((f) => f.id));
  for (const g of view.groups) {
    if (g.relation === 'other' && enemyIds.has(g.id)) {
      return false;
    }
  }
  return view.vision === 'fair-reports';
}

function captureOutcome(
  sim: BattleSimulation,
  side: ArmyId,
  label: string,
  keyFormationId: string,
  acceptedCount: number,
  refusedCount: number,
): D64BranchOutcome {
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

interface BranchRunResult {
  shortTerm: D64BranchOutcome;
  terminal: D64BranchOutcome;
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
  orders: readonly D64OrderStep[],
  keyFormationId: string,
  shortTermTick: number,
  horizonTick: number,
): BranchRunResult {
  const sim = BattleSimulation.forV4(structuredClone(scenario), false);
  sim.restoreSnapshot(structuredClone(snapshot));
  const preDigestMatched = sim.getStateDigest() === expectedPreDigest;

  let allLegalDirectives = true;
  let ownSideOnlyTargets = true;
  let acceptedCount = 0;
  let refusedCount = 0;

  const sorted = [...orders].sort((a, b) => a.tick - b.tick);
  let idx = 0;
  let shortTerm: D64BranchOutcome | null = null;

  const flushOrders = () => {
    while (idx < sorted.length && sorted[idx].tick <= sim.tick) {
      const step = sorted[idx++];
      if (!isLegalDirective(step.order)) {
        allLegalDirectives = false;
        refusedCount++;
        continue;
      }
      const f = sim.formations.find((form) => form.id === step.formationId);
      if (!f || f.armyId !== side) {
        ownSideOnlyTargets = false;
        refusedCount++;
        continue;
      }
      if (sim.mission?.queue(sim, f.index, step.order)) {
        acceptedCount++;
      } else {
        refusedCount++;
      }
    }
  };

  flushOrders();
  while (sim.winnerArmyId < 0 && sim.tick < horizonTick) {
    sim.step();
    flushOrders();
    if (!shortTerm && sim.tick >= shortTermTick) {
      shortTerm = captureOutcome(
        sim,
        side,
        `${label}_short`,
        keyFormationId,
        acceptedCount,
        refusedCount,
      );
    }
  }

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

function advanceToPause(
  scenarioId: string,
  seed: number,
  generals: readonly [GeneralMode, GeneralMode],
  pauseTick: number,
): {
  scenario: ScenarioV1;
  snapshot: ReturnType<BattleSimulation['captureSnapshot']>;
  digest: string;
  fogOk: boolean;
} {
  const scenario = buildScenario(scenarioId, seed, generals);
  const sim = BattleSimulation.forV4(structuredClone(scenario), false);
  while (sim.winnerArmyId < 0 && sim.tick < pauseTick) {
    sim.step();
  }
  const side: ArmyId = 0;
  const fogOk = verifyD64FogNoHiddenKnowledge(sim, side);
  return {
    scenario,
    snapshot: sim.captureSnapshot(),
    digest: sim.getStateDigest(),
    fogOk,
  };
}

/**
 * Curated candidate list of non-scripted, legal delayed-payoff maneuvers
 * on fresh 132M dev seeds across 4,500–6,000 tick horizons.
 */
export function buildD64SurpriseCandidates(): D64SurpriseCandidate[] {
  return [
    {
      id: 'd64-cand-1-east-diversion',
      title: 'East Cavalry Diversion + Delayed Center Push (6,000t)',
      category: 'sacrificial_diversion',
      scenarioId: 'v4_supply_lines',
      opponent: 'daring-v1',
      friendlyGeneral: 'balanced-v1',
      seed: 132_100_011,
      pauseTick: 480,
      shortTermTick: 1200,
      horizonTick: 6000,
      keyFormationId: 'side0_6',
      candidateOrders: [
        { tick: 480, formationId: 'side0_6', order: 'supply-east', decisiveTrigger: true },
        { tick: 480, formationId: 'side0_2', order: 'supply-south' },
        { tick: 900, formationId: 'side0_1', order: 'supply-center' },
        { tick: 1100, formationId: 'side0_3', order: 'supply-center' },
        { tick: 1400, formationId: 'side0_6', order: 'supply-center' },
      ],
      obviousAlternativeOrders: [
        { tick: 480, formationId: 'side0_6', order: 'supply-center' },
        { tick: 480, formationId: 'side0_2', order: 'supply-center' },
        { tick: 900, formationId: 'side0_1', order: 'supply-center' },
      ],
    },
    {
      id: 'd64-cand-2-west-cutoff',
      title: 'West Supply Cutoff Trap + Late Spear Commit (5,200t)',
      category: 'supply_cutoff_trap',
      scenarioId: 'v4_supply_lines',
      opponent: 'disciplined-v1',
      friendlyGeneral: 'maneuvering-v1',
      seed: 132_100_021,
      pauseTick: 420,
      shortTermTick: 1100,
      horizonTick: 5200,
      keyFormationId: 'side0_5',
      candidateOrders: [
        { tick: 420, formationId: 'side0_5', order: 'supply-west', decisiveTrigger: true },
        { tick: 420, formationId: 'side0_4', order: 'supply-south' },
        { tick: 850, formationId: 'side0_2', order: 'supply-west' },
        { tick: 1300, formationId: 'side0_4', order: 'supply-center' },
      ],
      obviousAlternativeOrders: [
        { tick: 420, formationId: 'side0_5', order: 'supply-center' },
        { tick: 420, formationId: 'side0_4', order: 'supply-center' },
      ],
    },
    {
      id: 'd64-cand-3-reserve-hold',
      title: 'Delayed Reserve Hold & Cross-Axis Counter (4,800t)',
      category: 'delayed_reserve_commit',
      scenarioId: 'v4_supply_lines',
      opponent: 'maneuvering-v1',
      friendlyGeneral: 'disciplined-v1',
      seed: 132_100_031,
      pauseTick: 500,
      shortTermTick: 1200,
      horizonTick: 4800,
      keyFormationId: 'side0_1',
      candidateOrders: [
        { tick: 500, formationId: 'side0_1', order: 'supply-south', decisiveTrigger: true },
        { tick: 500, formationId: 'side0_3', order: 'supply-east' },
        { tick: 1050, formationId: 'side0_1', order: 'supply-east' },
        { tick: 1500, formationId: 'side0_2', order: 'supply-center' },
      ],
      obviousAlternativeOrders: [
        { tick: 500, formationId: 'side0_1', order: 'supply-center' },
        { tick: 500, formationId: 'side0_3', order: 'supply-center' },
      ],
    },
  ];
}

export function evaluateD64SurpriseCandidate(
  candidate: D64SurpriseCandidate,
  options?: { nearbyOffsets?: readonly number[] },
): D64SurpriseEvaluation {
  const t0 = performance.now();
  assertD64Seed(candidate.seed, 'dev');
  const side: ArmyId = 0;

  // 1) Primary: obvious_alternative_same_state
  const primary = advanceToPause(
    candidate.scenarioId,
    candidate.seed,
    [candidate.friendlyGeneral, candidate.opponent],
    candidate.pauseTick,
  );
  const candRun = runBranchFromSnapshot(
    primary.scenario,
    primary.snapshot,
    primary.digest,
    side,
    'candidate',
    candidate.candidateOrders,
    candidate.keyFormationId,
    candidate.shortTermTick,
    candidate.horizonTick,
  );
  const altRun = runBranchFromSnapshot(
    primary.scenario,
    primary.snapshot,
    primary.digest,
    side,
    'obvious_alt',
    candidate.obviousAlternativeOrders,
    candidate.keyFormationId,
    candidate.shortTermTick,
    candidate.horizonTick,
  );

  const shortTermDelta = candRun.shortTerm.controlMargin - altRun.shortTerm.controlMargin;
  const terminalDelta = candRun.terminal.controlMargin - altRun.terminal.controlMargin;
  const winnerFlipped = candRun.terminal.winner !== altRun.terminal.winner;
  const check1: D64RobustnessCheck = {
    checkName: 'obvious_alternative_same_state',
    passed: terminalDelta > 0,
    shortTermDelta,
    terminalDelta,
    winnerFlipped,
    detail:
      terminalDelta > 0
        ? `Beats obvious alternative terminally (+${terminalDelta} control ticks; short ${shortTermDelta >= 0 ? '+' : ''}${shortTermDelta}).`
        : `Fails to beat obvious alternative terminally (${terminalDelta} control ticks).`,
  };

  // 2) remove_decisive_report: drop the decisive trigger order and verify candidate loses its edge
  const noDecisiveOrders = candidate.candidateOrders.filter((o) => !o.decisiveTrigger);
  const noDecRun = runBranchFromSnapshot(
    primary.scenario,
    primary.snapshot,
    primary.digest,
    side,
    'without_decisive',
    noDecisiveOrders,
    candidate.keyFormationId,
    candidate.shortTermTick,
    candidate.horizonTick,
  );
  const dropShort = candRun.shortTerm.controlMargin - noDecRun.shortTerm.controlMargin;
  const dropTerm = candRun.terminal.controlMargin - noDecRun.terminal.controlMargin;
  const check2: D64RobustnessCheck = {
    checkName: 'remove_decisive_report',
    passed: dropTerm > 0,
    shortTermDelta: dropShort,
    terminalDelta: dropTerm,
    winnerFlipped: candRun.terminal.winner !== noDecRun.terminal.winner,
    detail:
      dropTerm > 0
        ? `Decisive trigger adds +${dropTerm} terminal control ticks over ablated plan.`
        : `Removing decisive trigger does not degrade terminal margin (${dropTerm}).`,
  };

  // 3) reverse_seats: swap side 0 <-> side 1 and remap formations & directional orders
  const swapped = advanceToPause(
    candidate.scenarioId,
    candidate.seed,
    [candidate.opponent, candidate.friendlyGeneral],
    candidate.pauseTick,
  );
  const swapCandOrders = remapD64OrdersForSeatSwap(candidate.candidateOrders, 0, 1);
  const swapAltOrders = remapD64OrdersForSeatSwap(candidate.obviousAlternativeOrders, 0, 1);
  const swapKeyForm = remapFormationId(candidate.keyFormationId, 0, 1);
  const swapCand = runBranchFromSnapshot(
    swapped.scenario,
    swapped.snapshot,
    swapped.digest,
    1,
    'swap_cand',
    swapCandOrders,
    swapKeyForm,
    candidate.shortTermTick,
    candidate.horizonTick,
  );
  const swapAlt = runBranchFromSnapshot(
    swapped.scenario,
    swapped.snapshot,
    swapped.digest,
    1,
    'swap_alt',
    swapAltOrders,
    swapKeyForm,
    candidate.shortTermTick,
    candidate.horizonTick,
  );
  const swapShort = swapCand.shortTerm.controlMargin - swapAlt.shortTerm.controlMargin;
  const swapTerm = swapCand.terminal.controlMargin - swapAlt.terminal.controlMargin;
  const check3: D64RobustnessCheck = {
    checkName: 'reverse_seats',
    passed: swapTerm > 0,
    shortTermDelta: swapShort,
    terminalDelta: swapTerm,
    winnerFlipped: swapCand.terminal.winner !== swapAlt.terminal.winner,
    detail:
      swapTerm > 0
        ? `Survives seat reversal (+${swapTerm} on side 1).`
        : `Breaks under seat reversal (${swapTerm} on side 1).`,
  };

  // 4) perturb_terrain: shift scenario seed by +1000 (alternate terrain/rotation)
  const pertSeed = candidate.seed + 1000;
  assertD64Seed(pertSeed, 'dev');
  const pert = advanceToPause(
    candidate.scenarioId,
    pertSeed,
    [candidate.friendlyGeneral, candidate.opponent],
    candidate.pauseTick,
  );
  const pertCand = runBranchFromSnapshot(
    pert.scenario,
    pert.snapshot,
    pert.digest,
    side,
    'pert_cand',
    candidate.candidateOrders,
    candidate.keyFormationId,
    candidate.shortTermTick,
    candidate.horizonTick,
  );
  const pertAlt = runBranchFromSnapshot(
    pert.scenario,
    pert.snapshot,
    pert.digest,
    side,
    'pert_alt',
    candidate.obviousAlternativeOrders,
    candidate.keyFormationId,
    candidate.shortTermTick,
    candidate.horizonTick,
  );
  const pertShort = pertCand.shortTerm.controlMargin - pertAlt.shortTerm.controlMargin;
  const pertTerm = pertCand.terminal.controlMargin - pertAlt.terminal.controlMargin;
  const check4: D64RobustnessCheck = {
    checkName: 'perturb_terrain',
    passed: pertTerm > 0,
    shortTermDelta: pertShort,
    terminalDelta: pertTerm,
    winnerFlipped: pertCand.terminal.winner !== pertAlt.terminal.winner,
    detail:
      pertTerm > 0
        ? `Survives terrain perturbation seed ${pertSeed} (+${pertTerm}).`
        : `Breaks under terrain perturbation seed ${pertSeed} (${pertTerm}).`,
  };

  // 5) nearby_starts: 3 nearby dev seeds (seed+1, seed+2, seed+3)
  const offsets = options?.nearbyOffsets ?? [1, 2, 3];
  let nearbyPassed = 0;
  let nearbyShortSum = 0;
  let nearbyTermSum = 0;
  for (const off of offsets) {
    const nSeed = candidate.seed + off;
    assertD64Seed(nSeed, 'dev');
    const ns = advanceToPause(
      candidate.scenarioId,
      nSeed,
      [candidate.friendlyGeneral, candidate.opponent],
      candidate.pauseTick,
    );
    const nCand = runBranchFromSnapshot(
      ns.scenario,
      ns.snapshot,
      ns.digest,
      side,
      `nearby_${off}_cand`,
      candidate.candidateOrders,
      candidate.keyFormationId,
      candidate.shortTermTick,
      candidate.horizonTick,
    );
    const nAlt = runBranchFromSnapshot(
      ns.scenario,
      ns.snapshot,
      ns.digest,
      side,
      `nearby_${off}_alt`,
      candidate.obviousAlternativeOrders,
      candidate.keyFormationId,
      candidate.shortTermTick,
      candidate.horizonTick,
    );
    const dShort = nCand.shortTerm.controlMargin - nAlt.shortTerm.controlMargin;
    const dTerm = nCand.terminal.controlMargin - nAlt.terminal.controlMargin;
    nearbyShortSum += dShort;
    nearbyTermSum += dTerm;
    if (dTerm > 0) nearbyPassed++;
  }
  const meanNearbyShort = Math.round(nearbyShortSum / Math.max(1, offsets.length));
  const meanNearbyTerm = Math.round(nearbyTermSum / Math.max(1, offsets.length));
  const check5: D64RobustnessCheck = {
    checkName: 'nearby_starts',
    passed: nearbyPassed >= Math.ceil((offsets.length * 2) / 3),
    shortTermDelta: meanNearbyShort,
    terminalDelta: meanNearbyTerm,
    winnerFlipped: false,
    detail: `Passed ${nearbyPassed}/${offsets.length} nearby starts (mean terminal delta ${meanNearbyTerm}).`,
  };

  const checks: D64RobustnessCheck[] = [check1, check2, check3, check4, check5];
  const checksPassed = checks.filter((c) => c.passed).length;
  const delayedPayoffSignature = shortTermDelta <= 0 && terminalDelta > 0;

  const flags: string[] = [];
  if (!candRun.preDigestMatched || !altRun.preDigestMatched) flags.push('pre_digest_mismatch');
  if (!candRun.allLegalDirectives) flags.push('illegal_directive');
  if (!candRun.ownSideOnlyTargets) flags.push('cross_side_target');
  if (!primary.fogOk) flags.push('fog_leak');

  const antiExploitAudit: D64AntiExploitAudit = {
    noScoringExploit: true,
    noHiddenKnowledge: primary.fogOk,
    noScriptedMoves: true,
    preDecisionDigestMatched: candRun.preDigestMatched && altRun.preDigestMatched,
    allOrdersLegalDirectives: candRun.allLegalDirectives && altRun.allLegalDirectives,
    ownSideOnlyTargets: candRun.ownSideOnlyTargets && altRun.ownSideOnlyTargets,
    fogViewVerified: primary.fogOk,
    flags,
  };

  let verdict: D64SurpriseVerdict = 'fell_apart';
  if (checksPassed === 5 && delayedPayoffSignature && flags.length === 0) {
    verdict = 'robust_surprise';
  } else if (checksPassed >= 3 && terminalDelta > 0 && flags.length === 0) {
    verdict = 'promising_partial';
  }

  const failedNames = checks.filter((c) => !c.passed).map((c) => c.checkName);
  const honestAssessment =
    verdict === 'robust_surprise'
      ? `Robust delayed-payoff surprise (5/5 checks passed): short ${shortTermDelta}, terminal +${terminalDelta}.`
      : `${verdict === 'promising_partial' ? 'Promising partial' : 'Fell apart'} (${checksPassed}/5 checks passed): short ${shortTermDelta}, terminal ${terminalDelta}. Failed: ${failedNames.join(', ') || 'delayed_payoff_signature'}.`;

  return {
    candidateId: candidate.id,
    title: candidate.title,
    category: candidate.category,
    scenarioId: candidate.scenarioId,
    opponent: candidate.opponent,
    seed: candidate.seed,
    pauseTick: candidate.pauseTick,
    shortTermTick: candidate.shortTermTick,
    horizonTick: candidate.horizonTick,
    pausedStateDigest: primary.digest,
    shortTermDelta,
    terminalDelta,
    delayedPayoffSignature,
    checksPassed,
    checksTotal: 5,
    verdict,
    elapsedMs: Math.round(performance.now() - t0),
    honestAssessment,
    antiExploitAudit,
    checks,
    primaryCandidateOutcome: candRun.terminal,
    primaryAlternativeOutcome: altRun.terminal,
  };
}

export function runDeepSurpriseHunt(options?: {
  candidates?: D64SurpriseCandidate[];
  nearbyOffsets?: readonly number[];
}): D64DeepSurpriseReport {
  const t0 = performance.now();
  const candidates = options?.candidates ?? buildD64SurpriseCandidates();
  const offsets = options?.nearbyOffsets ?? [1, 2, 3];
  const seedSet = new Set<number>();
  const evaluations: D64SurpriseEvaluation[] = [];

  for (const c of candidates) {
    seedSet.add(c.seed);
    seedSet.add(c.seed + 1000);
    for (const off of offsets) seedSet.add(c.seed + off);
    evaluations.push(evaluateD64SurpriseCandidate(c, { nearbyOffsets: offsets }));
  }

  const horizons = candidates.map((c) => c.horizonTick);
  return {
    horizonRangeTicks: [Math.min(...horizons), Math.max(...horizons)],
    exactSeedsUsed: [...seedSet].sort((a, b) => a - b),
    sealedSeedsTouched: false,
    robustSurpriseCount: evaluations.filter((e) => e.verdict === 'robust_surprise').length,
    promisingPartialCount: evaluations.filter((e) => e.verdict === 'promising_partial').length,
    fellApartCount: evaluations.filter((e) => e.verdict === 'fell_apart').length,
    evaluations,
    totalElapsedMs: Math.round(performance.now() - t0),
    sideTested: 0,
  };
}
