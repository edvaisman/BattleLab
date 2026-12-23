import {
  DIRECTIVES,
  profileGame,
  type ArmyId,
  type Directive,
  type GeneralMode,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../../BattleSimulation.js';
import { controlPoints } from '../../../v3/objective.js';
import { fairGeneralView } from '../../../v3/generalView.js';
import {
  assertT9Seed,
  classifyT9Seed,
  DEFAULT_MAX_TICKS,
  MIDPOINT_TICK,
  type BattleOutcomeSnapshot,
  type CounterplayEvaluation,
  type CounterplayRecipe,
  type CounterplaySummary,
  type CounterplayArchetype,
  type LeakageAudit,
  type OrderExecutionRecord,
  type PairedBranchResult,
  type PlayerOrderStep,
} from './types.js';

function snapshotOutcome(sim: BattleSimulation, side: ArmyId): BattleOutcomeSnapshot {
  const score = sim.mission?.current.score;
  const controlTicks: [number, number] = score?.controlTicks
    ? [score.controlTicks[0], score.controlTicks[1]]
    : [0, 0];
  const points = controlPoints(controlTicks);
  const alive0 = sim.formations.reduce((sum, f) => sum + (f.armyId === 0 ? f.aliveCount : 0), 0);
  const alive1 = sim.formations.reduce((sum, f) => sum + (f.armyId === 1 ? f.aliveCount : 0), 0);
  const enemy = (1 - side) as ArmyId;
  return {
    tick: sim.tick,
    winner: sim.winnerArmyId,
    reason: score?.reason ?? null,
    points: [points[0], points[1]],
    controlTicks,
    controlMargin: controlTicks[side] - controlTicks[enemy],
    alive: [alive0, alive1],
    digest: sim.getStateDigest(),
  };
}

function remapFormationId(formationId: string, fromSide: ArmyId, toSide: ArmyId): string {
  if (fromSide === toSide) return formationId;
  const fromPrefix = `side${fromSide}_`;
  const toPrefix = `side${toSide}_`;
  return formationId.startsWith(fromPrefix) ? toPrefix + formationId.slice(fromPrefix.length) : formationId;
}

function remapOrder(order: Directive, fromSide: ArmyId, toSide: ArmyId): Directive {
  if (fromSide === toSide) return order;
  if (order === 'supply-south') return 'supply-north';
  if (order === 'supply-north') return 'supply-south';
  return order;
}

export function remapStepsForSide(
  steps: PlayerOrderStep[],
  fromSide: ArmyId,
  toSide: ArmyId,
): PlayerOrderStep[] {
  if (fromSide === toSide) return steps.map((s) => ({ ...s }));
  return steps.map((s) => ({
    ...s,
    formationId: remapFormationId(s.formationId, fromSide, toSide),
    order: remapOrder(s.order, fromSide, toSide),
  }));
}

function isLegalDirective(order: string): order is Directive {
  return (DIRECTIVES as readonly string[]).includes(order);
}

/**
 * Verifies that the fair/player view at the decision point exposes only own-side
 * formations and authorized delivered reports (never raw enemy formation IDs).
 */
export function verifyFogViewNoLeakage(sim: BattleSimulation, side: ArmyId): boolean {
  const view = fairGeneralView(sim, side);
  const enemyIds = new Set(sim.formations.filter((f) => f.armyId !== side).map((f) => f.id));
  for (const g of view.groups) {
    if (g.relation === 'other' && enemyIds.has(g.id)) {
      return false;
    }
  }
  return view.vision === 'fair-reports';
}

function buildScenario(scenarioId: string, seed: number, generals: [GeneralMode, GeneralMode]): ScenarioV1 {
  const setup = profileGame(scenarioId, seed);
  if (!setup || !setup.mission) {
    throw new Error(`Unable to build scenario ${scenarioId} for seed ${seed}`);
  }
  setup.mission.generals = [generals[0], generals[1]];
  return setup;
}

function runBranch(
  baseScenario: ScenarioV1,
  snapshot: ReturnType<BattleSimulation['captureSnapshot']>,
  expectedPreDigest: string,
  side: ArmyId,
  branchLabel: string,
  steps: PlayerOrderStep[],
  keyFormationId: string | null,
  maxTicks: number,
): { result: PairedBranchResult; preDigestMatched: boolean; allLegal: boolean; ownOnly: boolean } {
  const sim = new BattleSimulation(structuredClone(baseScenario), false);
  sim.restoreSnapshot(structuredClone(snapshot));
  const preDigestMatched = sim.getStateDigest() === expectedPreDigest;

  const sorted = steps.slice().sort((a, b) => a.tick - b.tick);
  let stepIdx = 0;
  const records: OrderExecutionRecord[] = [];
  let allLegal = true;
  let ownOnly = true;
  let midpoint: BattleOutcomeSnapshot | null = null;

  const applyDueOrders = () => {
    while (stepIdx < sorted.length && sorted[stepIdx].tick === sim.tick) {
      const s = sorted[stepIdx++];
      if (!isLegalDirective(s.order)) {
        allLegal = false;
        records.push({
          tick: s.tick,
          formationId: s.formationId,
          order: s.order,
          accepted: false,
          reason: 'illegal-directive',
        });
        continue;
      }
      const f = sim.formations.find((form) => form.id === s.formationId);
      if (!f) {
        records.push({
          tick: s.tick,
          formationId: s.formationId,
          order: s.order,
          accepted: false,
          reason: 'formation-not-found',
        });
        continue;
      }
      if (f.armyId !== side) {
        ownOnly = false;
        records.push({
          tick: s.tick,
          formationId: s.formationId,
          order: s.order,
          accepted: false,
          reason: 'cross-army-target-blocked',
        });
        continue;
      }
      const accepted = sim.mission!.queue(sim, f.index, s.order);
      records.push({
        tick: s.tick,
        formationId: s.formationId,
        order: s.order,
        accepted,
        reason: accepted ? undefined : 'refused-by-mission-validator',
      });
    }
  };

  while (sim.winnerArmyId < 0 && sim.tick < maxTicks) {
    applyDueOrders();
    sim.step();
    if (sim.tick === MIDPOINT_TICK && !midpoint) {
      midpoint = snapshotOutcome(sim, side);
    }
  }

  // If the battle ended before MIDPOINT_TICK, record the terminal snapshot as midpoint too.
  if (!midpoint) {
    midpoint = snapshotOutcome(sim, side);
  }
  const terminal = snapshotOutcome(sim, side);

  // Any leftover future steps that never fired because battle ended early are kept as refused/unfired.
  while (stepIdx < sorted.length) {
    const s = sorted[stepIdx++];
    records.push({
      tick: s.tick,
      formationId: s.formationId,
      order: s.order,
      accepted: false,
      reason: 'battle-ended-before-order-tick',
    });
  }

  const keyForm = keyFormationId ? sim.formations.find((f) => f.id === keyFormationId) : undefined;

  const acceptedCount = records.filter((r) => r.accepted).length;
  const refusedCount = records.length - acceptedCount;

  return {
    preDigestMatched,
    allLegal,
    ownOnly,
    result: {
      branchLabel,
      orders: records,
      acceptedCount,
      refusedCount,
      midpoint,
      terminal,
      reachedTerminal: terminal.winner >= 0,
      keyUnitAliveAtEnd: keyForm ? keyForm.aliveCount : null,
    },
  };
}

export interface EvaluateOptions {
  seed?: number;
  side?: ArmyId;
  generals?: [GeneralMode, GeneralMode];
  maxTicks?: number;
  enforceSplit?: 'dev' | 'sealed';
}

/**
 * Evaluates a CounterplayRecipe from a bit-exact pre-decision snapshot through
 * both midpoint (tick 1,800) and real terminal outcome, comparing against both
 * the autonomous baseline and a cheaper explanation.
 *
 * ZERO private council injection, ZERO cross-army lookups, ZERO environment flags.
 */
export function evaluateCounterplayRecipe(
  recipe: CounterplayRecipe,
  opts: EvaluateOptions = {},
): CounterplayEvaluation {
  const seed = opts.seed ?? recipe.devSeed;
  assertT9Seed(seed, opts.enforceSplit);
  const split = classifyT9Seed(seed);
  const side: ArmyId = opts.side ?? recipe.side;
  const roleSwapped = side !== recipe.side;
  const generals: [GeneralMode, GeneralMode] = opts.generals
    ? [opts.generals[0], opts.generals[1]]
    : roleSwapped
      ? [recipe.generals[1], recipe.generals[0]]
      : [recipe.generals[0], recipe.generals[1]];
  const maxTicks = opts.maxTicks ?? DEFAULT_MAX_TICKS;
  if (!Number.isSafeInteger(maxTicks) || maxTicks <= 0) throw new Error('Invalid test horizon');

  const candidateSteps = remapStepsForSide(recipe.orders, recipe.side, side);
  const cheaperSteps = remapStepsForSide(recipe.cheaperAlternative.orders, recipe.side, side);

  const allTicks = [...candidateSteps.map((s) => s.tick), ...cheaperSteps.map((s) => s.tick)];
  if (!allTicks.every((t) => Number.isSafeInteger(t) && t >= 0)) throw new Error('Invalid decision tick');
  const preDecisionTick = allTicks.length > 0 ? Math.min(maxTicks, ...allTicks) : 0;

  const baseScenario = buildScenario(recipe.scenarioId, seed, generals);
  const warm = new BattleSimulation(structuredClone(baseScenario), false);
  while (warm.winnerArmyId < 0 && warm.tick < preDecisionTick) {
    warm.step();
  }
  const preDecisionDigest = warm.getStateDigest();
  const fogViewVerified = verifyFogViewNoLeakage(warm, side);
  const snapshot = warm.captureSnapshot();

  const keyFormationId = candidateSteps[0]?.formationId ?? null;

  const baseRun = runBranch(
    baseScenario,
    snapshot,
    preDecisionDigest,
    side,
    'autonomous_baseline',
    [],
    keyFormationId,
    maxTicks,
  );
  const candRun = runBranch(
    baseScenario,
    snapshot,
    preDecisionDigest,
    side,
    recipe.id,
    candidateSteps,
    keyFormationId,
    maxTicks,
  );
  const cheapRun = runBranch(
    baseScenario,
    snapshot,
    preDecisionDigest,
    side,
    recipe.cheaperAlternative.kind,
    cheaperSteps,
    keyFormationId,
    maxTicks,
  );

  const midpointMarginDelta = candRun.result.midpoint.controlMargin - baseRun.result.midpoint.controlMargin;
  const terminalMarginDelta = candRun.result.terminal.controlMargin - baseRun.result.terminal.controlMargin;
  const vsCheaperTerminalDelta =
    candRun.result.terminal.controlMargin - cheapRun.result.terminal.controlMargin;

  const midpointToTerminalReversed =
    midpointMarginDelta !== 0 &&
    terminalMarginDelta !== 0 &&
    Math.sign(midpointMarginDelta) !== Math.sign(terminalMarginDelta);

  const hadRefusal = candRun.result.refusedCount > 0 || cheapRun.result.refusedCount > 0;
  const reachedTerminal =
    baseRun.result.reachedTerminal && candRun.result.reachedTerminal && cheapRun.result.reachedTerminal;

  const winnerFlippedVsBaseline =
    reachedTerminal && candRun.result.terminal.winner !== baseRun.result.terminal.winner;

  const leakageAudit: LeakageAudit = {
    preDecisionDigestMatched:
      baseRun.preDigestMatched && candRun.preDigestMatched && cheapRun.preDigestMatched,
    allOrdersLegalDirectives: baseRun.allLegal && candRun.allLegal && cheapRun.allLegal,
    noCouncilInjection: true,
    ownSideOnlyTargets: baseRun.ownOnly && candRun.ownOnly && cheapRun.ownOnly,
    fogViewVerified,
  };

  // A refused comparison or an early cut cannot be counted as a discovery.
  const valid = reachedTerminal && !hadRefusal && Object.values(leakageAudit).every(Boolean);
  const beatsBaseline = valid && terminalMarginDelta > 0;
  const beatsCheaperExplanation = valid && vsCheaperTerminalDelta > 0;
  const succeeded = beatsBaseline && beatsCheaperExplanation;
  return {
    recipeId: recipe.id,
    archetype: recipe.archetype,
    classification: recipe.classification,
    scenarioId: recipe.scenarioId,
    seed,
    split,
    side,
    roleSwapped,
    generals,
    preDecisionTick,
    preDecisionDigest,
    baseline: baseRun.result,
    candidate: candRun.result,
    cheaperExplanation: cheapRun.result,
    midpointMarginDelta,
    terminalMarginDelta,
    vsCheaperTerminalDelta,
    midpointToTerminalReversed: reachedTerminal && midpointToTerminalReversed,
    winnerFlippedVsBaseline,
    beatsBaseline,
    beatsCheaperExplanation,
    hadRefusal,
    reachedTerminal,
    succeeded,
    leakageAudit,
  };
}

export function summarizeEvaluations(rows: CounterplayEvaluation[]): CounterplaySummary {
  const archetypes: CounterplayArchetype[] = [
    'sacrificial_diversion',
    'delayed_reserve',
    'apparently_bad_retreat',
  ];
  const byArchetype = {} as CounterplaySummary['byArchetype'];
  for (const a of archetypes) {
    const sub = rows.filter((r) => r.archetype === a);
    const n = sub.length;
    byArchetype[a] = {
      total: n,
      beatsBaseline: sub.filter((r) => r.beatsBaseline).length,
      beatsCheaper: sub.filter((r) => r.beatsCheaperExplanation).length,
      midpointToTerminalReversals: sub.filter((r) => r.midpointToTerminalReversed).length,
      refusals: sub.filter((r) => r.hadRefusal).length,
      meanMidpointDelta: n ? Math.round(sub.reduce((s, r) => s + r.midpointMarginDelta, 0) / n) : 0,
      meanTerminalDelta: n ? Math.round(sub.reduce((s, r) => s + r.terminalMarginDelta, 0) / n) : 0,
      meanVsCheaperTerminalDelta: n
        ? Math.round(sub.reduce((s, r) => s + r.vsCheaperTerminalDelta, 0) / n)
        : 0,
    };
  }

  return {
    totalEvaluations: rows.length,
    terminalCount: rows.filter((r) => r.reachedTerminal).length,
    midpointToTerminalReversals: rows.filter((r) => r.midpointToTerminalReversed).length,
    winnerFlips: rows.filter((r) => r.winnerFlippedVsBaseline).length,
    refusals: rows.filter((r) => r.hadRefusal).length,
    failures: rows.filter((r) => !r.succeeded).length,
    beatsBaselineCount: rows.filter((r) => r.beatsBaseline).length,
    beatsCheaperCount: rows.filter((r) => r.beatsCheaperExplanation).length,
    byArchetype,
  };
}
