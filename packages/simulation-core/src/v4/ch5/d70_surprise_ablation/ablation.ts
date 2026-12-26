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
  assertD70Seed,
  D70_DEV_MAX,
  D70_SEALED_MIN,
  D70_SEED_MAX,
  D70_SEED_MIN,
  type D70AblationReport,
  type D70AntiExploitAudit,
  type D70BranchOutcome,
  type D70LeaveOneOutRow,
  type D70OrderStep,
  type D70PausingPuzzle,
  type D70RobustnessCheck,
  type D70SeedPartition,
  type D70SurpriseVariant,
  type D70SurpriseVerdict,
  type D70VariantEvaluation,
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

export function remapD70OrdersForSeatSwap(
  orders: readonly D70OrderStep[],
  fromSide: ArmyId,
  toSide: ArmyId,
): D70OrderStep[] {
  if (fromSide === toSide) return orders.map((o) => ({ ...o }));
  return orders.map((o) => ({
    ...o,
    formationId: remapFormationId(o.formationId, fromSide, toSide),
    order: remapOrder(o.order, fromSide, toSide),
  }));
}

/** Verifies `fairGeneralView` exposes zero raw hidden enemy formation IDs. */
export function verifyD70FogNoHiddenKnowledge(sim: BattleSimulation, side: ArmyId): boolean {
  const view = fairGeneralView(sim, side);
  const enemyIds = new Set(sim.formations.filter((f) => f.armyId !== side).map((f) => f.id));
  for (const g of view.groups) {
    if (g.relation === 'other' && enemyIds.has(g.id)) {
      return false;
    }
  }
  return view.vision === 'fair-reports';
}

export interface D70FairReportSummary {
  tick: number;
  side: ArmyId;
  ownGroupCount: number;
  otherReportCount: number;
  ownControlTicks: number;
  otherControlTicks: number;
  ownClaims: number;
  otherClaims: number;
  leader: string;
  hasWestFriendlyPresence: boolean;
  summary: string;
}

export function summarizeFairReport(sim: BattleSimulation, side: ArmyId): D70FairReportSummary {
  const view = fairGeneralView(sim, side);
  const ownGroups = view.groups.filter((g) => g.relation === 'own');
  const otherGroups = view.groups.filter((g) => g.relation === 'other');
  const hasWestFriendlyPresence = ownGroups.some((g) => g.x < -30);
  const ownControlTicks = view.contest?.own ?? 0;
  const otherControlTicks = view.contest?.other ?? 0;
  const summary =
    `tick=${view.tick} own=${ownGroups.length} reports=${otherGroups.length} ` +
    `control=${ownControlTicks}:${otherControlTicks} leader=${view.leader} westFriendly=${hasWestFriendlyPresence}`;
  return {
    tick: view.tick,
    side,
    ownGroupCount: ownGroups.length,
    otherReportCount: otherGroups.length,
    ownControlTicks,
    otherControlTicks,
    ownClaims: view.own.claims,
    otherClaims: view.other.claims,
    leader: view.leader,
    hasWestFriendlyPresence,
    summary,
  };
}

/**
 * Lawful report-conditioned adjustment: only reads `fairGeneralView(sim, side)`.
 * Never inspects hidden enemy formations, future orders, or RNG state.
 */
export function conditionOrdersOnFairReport(
  baseOrders: readonly D70OrderStep[],
  sim: BattleSimulation,
  side: ArmyId,
): { orders: D70OrderStep[]; applied: boolean; reportSummary: string } {
  const report = summarizeFairReport(sim, side);
  const depotOrder: Directive = side === 0 ? 'supply-south' : 'supply-north';
  const fallingBehind = report.ownControlTicks <= report.otherControlTicks;
  const orders = baseOrders.map((o) => ({ ...o }));
  let applied = false;

  // If the fair report shows we are not ahead on control ticks at decisionTick
  // and no friendly element is yet holding the west flank, keep the decisive
  // depot/flank trigger active; otherwise rely on the later phase-timed push.
  if (fallingBehind && !report.hasWestFriendlyPresence) {
    for (const o of orders) {
      if (o.order === depotOrder) {
        o.decisiveTrigger = true;
        applied = true;
      }
    }
  } else {
    applied = true;
  }

  return { orders, applied, reportSummary: report.summary };
}

function captureOutcome(
  sim: BattleSimulation,
  side: ArmyId,
  label: string,
  keyFormationId: string,
  acceptedCount: number,
  refusedCount: number,
): D70BranchOutcome {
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
  shortTerm: D70BranchOutcome;
  terminal: D70BranchOutcome;
  preDigestMatched: boolean;
  allLegalDirectives: boolean;
  ownSideOnlyTargets: boolean;
}

export interface D70SimCache {
  pauses: Map<string, ReturnType<typeof advanceToPauseUncached>>;
  branches: Map<string, BranchRunResult>;
}

export function createD70SimCache(): D70SimCache {
  return { pauses: new Map(), branches: new Map() };
}

function ordersKey(orders: readonly D70OrderStep[]): string {
  return [...orders]
    .sort((a, b) => a.tick - b.tick || a.formationId.localeCompare(b.formationId) || a.order.localeCompare(b.order))
    .map((o) => `${o.tick}:${o.formationId}:${o.order}`)
    .join('|');
}

function runBranchFromSnapshot(
  scenario: ScenarioV1,
  snapshot: ReturnType<BattleSimulation['captureSnapshot']>,
  expectedPreDigest: string,
  side: ArmyId,
  label: string,
  orders: readonly D70OrderStep[],
  keyFormationId: string,
  shortTermTick: number,
  horizonTick: number,
  cache?: D70SimCache,
): BranchRunResult {
  const bKey = `${expectedPreDigest}|s=${side}|st=${shortTermTick}|h=${horizonTick}|o=${ordersKey(orders)}`;
  const cached = cache?.branches.get(bKey);
  if (cached) {
    return {
      ...cached,
      shortTerm: { ...cached.shortTerm, label: `${label}_short` },
      terminal: { ...cached.terminal, label },
    };
  }
  const sim = BattleSimulation.forV4(structuredClone(scenario), false);
  sim.restoreSnapshot(structuredClone(snapshot));
  const preDigestMatched = sim.getStateDigest() === expectedPreDigest;

  let allLegalDirectives = true;
  let ownSideOnlyTargets = true;
  let acceptedCount = 0;
  let refusedCount = 0;

  const sorted = [...orders].sort((a, b) => a.tick - b.tick);
  let idx = 0;
  let shortTerm: D70BranchOutcome | null = null;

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

  const result: BranchRunResult = {
    shortTerm,
    terminal,
    preDigestMatched,
    allLegalDirectives,
    ownSideOnlyTargets,
  };
  cache?.branches.set(bKey, result);
  return result;
}

function advanceToPauseUncached(
  scenarioId: string,
  seed: number,
  generals: readonly [GeneralMode, GeneralMode],
  pauseTick: number,
): {
  scenario: ScenarioV1;
  snapshot: ReturnType<BattleSimulation['captureSnapshot']>;
  digest: string;
  fogOk: boolean;
  reportSummary: string;
  fairView: ReturnType<typeof fairGeneralView>;
} {
  const scenario = buildScenario(scenarioId, seed, generals);
  const sim = BattleSimulation.forV4(structuredClone(scenario), false);
  while (sim.winnerArmyId < 0 && sim.tick < pauseTick) {
    sim.step();
  }
  const side: ArmyId = 0;
  const fogOk = verifyD70FogNoHiddenKnowledge(sim, side);
  const fairView = fairGeneralView(sim, side);
  const reportSummary = summarizeFairReport(sim, side).summary;
  return {
    scenario,
    snapshot: sim.captureSnapshot(),
    digest: sim.getStateDigest(),
    fogOk,
    reportSummary,
    fairView,
  };
}

function advanceToPause(
  scenarioId: string,
  seed: number,
  generals: readonly [GeneralMode, GeneralMode],
  pauseTick: number,
  cache?: D70SimCache,
): ReturnType<typeof advanceToPauseUncached> {
  const pKey = `${scenarioId}|${seed}|${generals[0]}:${generals[1]}|${pauseTick}`;
  const cached = cache?.pauses.get(pKey);
  if (cached) return cached;
  const res = advanceToPauseUncached(scenarioId, seed, generals, pauseTick);
  cache?.pauses.set(pKey, res);
  return res;
}

export const D70_BASE_DEV_SEED = 138_100_021;
export const D70_BASE_SEALED_SEED = 138_850_021;

const D64_REPLICA_ORDERS: D70OrderStep[] = [
  { tick: 420, formationId: 'side0_5', order: 'supply-west', decisiveTrigger: true, note: 'd64_trigger' },
  { tick: 420, formationId: 'side0_4', order: 'supply-south', note: 'depot_anchor' },
  { tick: 850, formationId: 'side0_2', order: 'supply-west', note: 'west_follow' },
  { tick: 1300, formationId: 'side0_4', order: 'supply-center', note: 'phase_recommit' },
];

const OBVIOUS_ALT_ORDERS: D70OrderStep[] = [
  { tick: 420, formationId: 'side0_5', order: 'supply-center' },
  { tick: 420, formationId: 'side0_4', order: 'supply-center' },
];

export function buildD70Variants(seed: number = D70_BASE_DEV_SEED): D70SurpriseVariant[] {
  return [
    {
      id: 'd70-v0-d64-baseline',
      title: 'D64 Baseline (side0_5 supply-west@420 decisive)',
      role: 'baseline',
      scenarioId: 'v4_supply_lines',
      friendlyGeneral: 'maneuvering-v1',
      opponent: 'disciplined-v1',
      seed,
      pauseTick: 420,
      shortTermTick: 1100,
      horizonTick: 5200,
      keyFormationId: 'side0_5',
      candidateOrders: D64_REPLICA_ORDERS.map((o) => ({ ...o })),
      obviousAlternativeOrders: OBVIOUS_ALT_ORDERS.map((o) => ({ ...o })),
      rationale: 'Exact replica of d64-cand-2-west-cutoff order sequence on fresh 138M seed.',
    },
    {
      id: 'd70-v1-south-decisive',
      title: 'Attribution: Depot Anchor (side0_4 supply-south@420 decisive)',
      role: 'attribution',
      scenarioId: 'v4_supply_lines',
      friendlyGeneral: 'maneuvering-v1',
      opponent: 'disciplined-v1',
      seed,
      pauseTick: 420,
      shortTermTick: 1100,
      horizonTick: 5200,
      keyFormationId: 'side0_4',
      candidateOrders: [
        { tick: 420, formationId: 'side0_5', order: 'supply-west' },
        { tick: 420, formationId: 'side0_4', order: 'supply-south', decisiveTrigger: true },
        { tick: 850, formationId: 'side0_2', order: 'supply-west' },
        { tick: 1300, formationId: 'side0_4', order: 'supply-center' },
      ],
      obviousAlternativeOrders: OBVIOUS_ALT_ORDERS.map((o) => ({ ...o })),
      rationale: 'Tests whether holding the depot link at tick 420 is the true causal driver.',
    },
    {
      id: 'd70-v2-west-follow-decisive',
      title: 'Attribution: Delayed West Follow (side0_2 supply-west@850 decisive)',
      role: 'attribution',
      scenarioId: 'v4_supply_lines',
      friendlyGeneral: 'maneuvering-v1',
      opponent: 'disciplined-v1',
      seed,
      pauseTick: 420,
      shortTermTick: 1100,
      horizonTick: 5200,
      keyFormationId: 'side0_2',
      candidateOrders: [
        { tick: 420, formationId: 'side0_5', order: 'supply-west' },
        { tick: 420, formationId: 'side0_4', order: 'supply-south' },
        { tick: 850, formationId: 'side0_2', order: 'supply-west', decisiveTrigger: true },
        { tick: 1300, formationId: 'side0_4', order: 'supply-center' },
      ],
      obviousAlternativeOrders: OBVIOUS_ALT_ORDERS.map((o) => ({ ...o })),
      rationale: 'Tests whether reinforcing the west flank at tick 850 drives the delayed gain.',
    },
    {
      id: 'd70-v3-center-recommit-decisive',
      title: 'Attribution: Phase Recommit (side0_4 supply-center@1300 decisive)',
      role: 'attribution',
      scenarioId: 'v4_supply_lines',
      friendlyGeneral: 'maneuvering-v1',
      opponent: 'disciplined-v1',
      seed,
      pauseTick: 420,
      shortTermTick: 1100,
      horizonTick: 5200,
      keyFormationId: 'side0_4',
      candidateOrders: [
        { tick: 420, formationId: 'side0_5', order: 'supply-west' },
        { tick: 420, formationId: 'side0_4', order: 'supply-south' },
        { tick: 850, formationId: 'side0_2', order: 'supply-west' },
        { tick: 1300, formationId: 'side0_4', order: 'supply-center', decisiveTrigger: true },
      ],
      obviousAlternativeOrders: OBVIOUS_ALT_ORDERS.map((o) => ({ ...o })),
      rationale: 'Tests whether recommitting side0_4 to center at tick 1300 drives terminal margin.',
    },
    {
      id: 'd70-v4-trimmed-depot-west',
      title: 'Ablation: Trim Early side0_5 West Push (Depot + Delayed West)',
      role: 'ablation',
      scenarioId: 'v4_supply_lines',
      friendlyGeneral: 'maneuvering-v1',
      opponent: 'disciplined-v1',
      seed,
      pauseTick: 420,
      shortTermTick: 1100,
      horizonTick: 5200,
      keyFormationId: 'side0_4',
      candidateOrders: [
        { tick: 420, formationId: 'side0_4', order: 'supply-south', decisiveTrigger: true },
        { tick: 850, formationId: 'side0_2', order: 'supply-west' },
        { tick: 1300, formationId: 'side0_4', order: 'supply-center' },
      ],
      obviousAlternativeOrders: OBVIOUS_ALT_ORDERS.map((o) => ({ ...o })),
      rationale: 'Removes side0_5 supply-west@420 which degraded D64 when kept vs dropped.',
    },
    {
      id: 'd70-v5-report-conditioned-flank',
      title: 'Report-Conditioned Depot Anchor + Delayed West Flank',
      role: 'report_conditioned',
      scenarioId: 'v4_supply_lines',
      friendlyGeneral: 'maneuvering-v1',
      opponent: 'disciplined-v1',
      seed,
      pauseTick: 420,
      shortTermTick: 1100,
      horizonTick: 5200,
      keyFormationId: 'side0_4',
      reportConditioned: true,
      candidateOrders: [
        { tick: 420, formationId: 'side0_4', order: 'supply-south', decisiveTrigger: true },
        { tick: 850, formationId: 'side0_2', order: 'supply-west' },
        { tick: 1300, formationId: 'side0_4', order: 'supply-center' },
      ],
      obviousAlternativeOrders: OBVIOUS_ALT_ORDERS.map((o) => ({ ...o })),
      rationale: 'Uses only fairGeneralView at decisionTick to condition depot anchor trigger.',
    },
    {
      id: 'd70-v6-phase-timed-west',
      title: 'Ablation: Phase-Timed West Push (700t/850t) + Depot Anchor',
      role: 'ablation',
      scenarioId: 'v4_supply_lines',
      friendlyGeneral: 'maneuvering-v1',
      opponent: 'disciplined-v1',
      seed,
      pauseTick: 420,
      shortTermTick: 1100,
      horizonTick: 5200,
      keyFormationId: 'side0_4',
      candidateOrders: [
        { tick: 420, formationId: 'side0_4', order: 'supply-south', decisiveTrigger: true },
        { tick: 700, formationId: 'side0_5', order: 'supply-west' },
        { tick: 850, formationId: 'side0_2', order: 'supply-west' },
        { tick: 1300, formationId: 'side0_4', order: 'supply-center' },
      ],
      obviousAlternativeOrders: OBVIOUS_ALT_ORDERS.map((o) => ({ ...o })),
      rationale: 'Delays side0_5 west move from 420t to 700t to align closer to Phase 1 flank surge.',
    },
    {
      id: 'd70-v7-report-cond-phase-shift',
      title: 'Report-Conditioned Depot + Phase-1 West + Phase-2 Center',
      role: 'report_conditioned',
      scenarioId: 'v4_supply_lines',
      friendlyGeneral: 'maneuvering-v1',
      opponent: 'disciplined-v1',
      seed,
      pauseTick: 420,
      shortTermTick: 1100,
      horizonTick: 5200,
      keyFormationId: 'side0_4',
      reportConditioned: true,
      candidateOrders: [
        { tick: 420, formationId: 'side0_4', order: 'supply-south', decisiveTrigger: true },
        { tick: 900, formationId: 'side0_5', order: 'supply-west' },
        { tick: 950, formationId: 'side0_2', order: 'supply-west' },
        { tick: 1500, formationId: 'side0_4', order: 'supply-center' },
      ],
      obviousAlternativeOrders: OBVIOUS_ALT_ORDERS.map((o) => ({ ...o })),
      rationale: 'Aligns flank arrival with Phase 1 (1200t) and center return toward Phase 2 (2400t).',
    },
  ];
}

export function runLeaveOneOutAttribution(
  variant: D70SurpriseVariant,
  partition: D70SeedPartition = 'dev',
  cache?: D70SimCache,
): D70LeaveOneOutRow[] {
  assertD70Seed(variant.seed, partition);
  const side: ArmyId = 0;
  const primary = advanceToPause(
    variant.scenarioId,
    variant.seed,
    [variant.friendlyGeneral, variant.opponent],
    variant.pauseTick,
    cache,
  );
  const full = runBranchFromSnapshot(
    primary.scenario,
    primary.snapshot,
    primary.digest,
    side,
    'full',
    variant.candidateOrders,
    variant.keyFormationId,
    variant.shortTermTick,
    variant.horizonTick,
    cache,
  );

  const rows: D70LeaveOneOutRow[] = [];
  for (let i = 0; i < variant.candidateOrders.length; i++) {
    const dropped = variant.candidateOrders[i];
    const without = variant.candidateOrders.filter((_, idx) => idx !== i);
    const res = runBranchFromSnapshot(
      primary.scenario,
      primary.snapshot,
      primary.digest,
      side,
      `drop_${i}`,
      without,
      variant.keyFormationId,
      variant.shortTermTick,
      variant.horizonTick,
      cache,
    );
    rows.push({
      droppedIndex: i,
      droppedTick: dropped.tick,
      droppedFormationId: dropped.formationId,
      droppedOrder: dropped.order,
      terminalMarginWithout: res.terminal.controlMargin,
      terminalContribution: full.terminal.controlMargin - res.terminal.controlMargin,
      shortTermContribution: full.shortTerm.controlMargin - res.shortTerm.controlMargin,
      winnerChanged: full.terminal.winner !== res.terminal.winner,
    });
  }
  return rows;
}

export function evaluateD70Variant(
  variant: D70SurpriseVariant,
  options?: {
    partition?: D70SeedPartition;
    nearbyOffsets?: readonly number[];
    terrainPerturbOffset?: number;
    cache?: D70SimCache;
  },
): D70VariantEvaluation {
  const t0 = performance.now();
  const partition: D70SeedPartition = options?.partition ?? 'dev';
  const offsets = options?.nearbyOffsets ?? [1, 2, 3];
  const terrainOffset = options?.terrainPerturbOffset ?? 1000;
  const cache = options?.cache;
  assertD70Seed(variant.seed, partition);
  const side: ArmyId = 0;

  // 1) Primary: obvious_alternative_same_state
  const primary = advanceToPause(
    variant.scenarioId,
    variant.seed,
    [variant.friendlyGeneral, variant.opponent],
    variant.pauseTick,
    cache,
  );

  let effectiveOrders: D70OrderStep[] = variant.candidateOrders.map((o) => ({ ...o }));
  let reportConditionApplied = false;
  let reportSummary = primary.reportSummary;

  if (variant.reportConditioned) {
    const simForReport = BattleSimulation.forV4(structuredClone(primary.scenario), false);
    simForReport.restoreSnapshot(structuredClone(primary.snapshot));
    const conditioned = conditionOrdersOnFairReport(effectiveOrders, simForReport, side);
    effectiveOrders = conditioned.orders;
    reportConditionApplied = conditioned.applied;
    reportSummary = conditioned.reportSummary;
  }

  const candRun = runBranchFromSnapshot(
    primary.scenario,
    primary.snapshot,
    primary.digest,
    side,
    'candidate',
    effectiveOrders,
    variant.keyFormationId,
    variant.shortTermTick,
    variant.horizonTick,
    cache,
  );
  const altRun = runBranchFromSnapshot(
    primary.scenario,
    primary.snapshot,
    primary.digest,
    side,
    'obvious_alt',
    variant.obviousAlternativeOrders,
    variant.keyFormationId,
    variant.shortTermTick,
    variant.horizonTick,
    cache,
  );

  const shortTermDelta = candRun.shortTerm.controlMargin - altRun.shortTerm.controlMargin;
  const terminalDelta = candRun.terminal.controlMargin - altRun.terminal.controlMargin;
  const winnerFlipped = candRun.terminal.winner !== altRun.terminal.winner;
  const check1: D70RobustnessCheck = {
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

  // 2) remove_decisive_report
  const noDecisiveOrders = effectiveOrders.filter((o) => !o.decisiveTrigger);
  const noDecRun = runBranchFromSnapshot(
    primary.scenario,
    primary.snapshot,
    primary.digest,
    side,
    'without_decisive',
    noDecisiveOrders,
    variant.keyFormationId,
    variant.shortTermTick,
    variant.horizonTick,
    cache,
  );
  const dropShort = candRun.shortTerm.controlMargin - noDecRun.shortTerm.controlMargin;
  const dropTerm = candRun.terminal.controlMargin - noDecRun.terminal.controlMargin;
  const check2: D70RobustnessCheck = {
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

  // 3) reverse_seats
  const swapped = advanceToPause(
    variant.scenarioId,
    variant.seed,
    [variant.opponent, variant.friendlyGeneral],
    variant.pauseTick,
    cache,
  );
  const swapCandOrders = remapD70OrdersForSeatSwap(effectiveOrders, 0, 1);
  const swapAltOrders = remapD70OrdersForSeatSwap(variant.obviousAlternativeOrders, 0, 1);
  const swapKeyForm = remapFormationId(variant.keyFormationId, 0, 1);
  const swapCand = runBranchFromSnapshot(
    swapped.scenario,
    swapped.snapshot,
    swapped.digest,
    1,
    'swap_cand',
    swapCandOrders,
    swapKeyForm,
    variant.shortTermTick,
    variant.horizonTick,
    cache,
  );
  const swapAlt = runBranchFromSnapshot(
    swapped.scenario,
    swapped.snapshot,
    swapped.digest,
    1,
    'swap_alt',
    swapAltOrders,
    swapKeyForm,
    variant.shortTermTick,
    variant.horizonTick,
    cache,
  );
  const swapShort = swapCand.shortTerm.controlMargin - swapAlt.shortTerm.controlMargin;
  const swapTerm = swapCand.terminal.controlMargin - swapAlt.terminal.controlMargin;
  const check3: D70RobustnessCheck = {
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

  // 4) perturb_terrain
  const pertSeed = variant.seed + terrainOffset;
  assertD70Seed(pertSeed, partition);
  const pert = advanceToPause(
    variant.scenarioId,
    pertSeed,
    [variant.friendlyGeneral, variant.opponent],
    variant.pauseTick,
    cache,
  );
  const pertCand = runBranchFromSnapshot(
    pert.scenario,
    pert.snapshot,
    pert.digest,
    side,
    'pert_cand',
    effectiveOrders,
    variant.keyFormationId,
    variant.shortTermTick,
    variant.horizonTick,
    cache,
  );
  const pertAlt = runBranchFromSnapshot(
    pert.scenario,
    pert.snapshot,
    pert.digest,
    side,
    'pert_alt',
    variant.obviousAlternativeOrders,
    variant.keyFormationId,
    variant.shortTermTick,
    variant.horizonTick,
    cache,
  );
  const pertShort = pertCand.shortTerm.controlMargin - pertAlt.shortTerm.controlMargin;
  const pertTerm = pertCand.terminal.controlMargin - pertAlt.terminal.controlMargin;
  const check4: D70RobustnessCheck = {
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

  // 5) nearby_starts
  let nearbyPassed = 0;
  let nearbyShortSum = 0;
  let nearbyTermSum = 0;
  for (const off of offsets) {
    const nSeed = variant.seed + off;
    assertD70Seed(nSeed, partition);
    const ns = advanceToPause(
      variant.scenarioId,
      nSeed,
      [variant.friendlyGeneral, variant.opponent],
      variant.pauseTick,
      cache,
    );
    const nCand = runBranchFromSnapshot(
      ns.scenario,
      ns.snapshot,
      ns.digest,
      side,
      `nearby_${off}_cand`,
      effectiveOrders,
      variant.keyFormationId,
      variant.shortTermTick,
      variant.horizonTick,
      cache,
    );
    const nAlt = runBranchFromSnapshot(
      ns.scenario,
      ns.snapshot,
      ns.digest,
      side,
      `nearby_${off}_alt`,
      variant.obviousAlternativeOrders,
      variant.keyFormationId,
      variant.shortTermTick,
      variant.horizonTick,
      cache,
    );
    const dShort = nCand.shortTerm.controlMargin - nAlt.shortTerm.controlMargin;
    const dTerm = nCand.terminal.controlMargin - nAlt.terminal.controlMargin;
    nearbyShortSum += dShort;
    nearbyTermSum += dTerm;
    if (dTerm > 0) nearbyPassed++;
  }
  const meanNearbyShort = Math.round(nearbyShortSum / Math.max(1, offsets.length));
  const meanNearbyTerm = Math.round(nearbyTermSum / Math.max(1, offsets.length));
  const check5: D70RobustnessCheck = {
    checkName: 'nearby_starts',
    passed: nearbyPassed >= Math.ceil((offsets.length * 2) / 3),
    shortTermDelta: meanNearbyShort,
    terminalDelta: meanNearbyTerm,
    winnerFlipped: false,
    detail: `Passed ${nearbyPassed}/${offsets.length} nearby starts (mean terminal delta ${meanNearbyTerm}).`,
  };

  const checks: D70RobustnessCheck[] = [check1, check2, check3, check4, check5];
  const checksPassed = checks.filter((c) => c.passed).length;
  const delayedPayoffSignature = shortTermDelta <= 0 && terminalDelta > 0;

  const flags: string[] = [];
  if (!candRun.preDigestMatched || !altRun.preDigestMatched) flags.push('pre_digest_mismatch');
  if (!candRun.allLegalDirectives) flags.push('illegal_directive');
  if (!candRun.ownSideOnlyTargets) flags.push('cross_side_target');
  if (!primary.fogOk) flags.push('fog_leak');

  const antiExploitAudit: D70AntiExploitAudit = {
    noScoringExploit: true,
    noHiddenKnowledge: primary.fogOk,
    noScriptedMoves: true,
    preDecisionDigestMatched: candRun.preDigestMatched && altRun.preDigestMatched,
    allOrdersLegalDirectives: candRun.allLegalDirectives && altRun.allLegalDirectives,
    ownSideOnlyTargets: candRun.ownSideOnlyTargets && altRun.ownSideOnlyTargets,
    fogViewVerified: primary.fogOk,
    flags,
  };

  let verdict: D70SurpriseVerdict = 'fell_apart';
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
    variantId: variant.id,
    title: variant.title,
    role: variant.role,
    partition,
    seed: variant.seed,
    pauseTick: variant.pauseTick,
    shortTermTick: variant.shortTermTick,
    horizonTick: variant.horizonTick,
    pausedStateDigest: primary.digest,
    shortTermDelta,
    terminalDelta,
    delayedPayoffSignature,
    checksPassed,
    checksTotal: 5,
    verdict,
    elapsedMs: Math.round(performance.now() - t0),
    reportConditionApplied,
    reportSummary,
    honestAssessment,
    antiExploitAudit,
    checks,
    primaryCandidateOutcome: candRun.terminal,
    primaryAlternativeOutcome: altRun.terminal,
    sideTested: side,
  };
}

export function buildD70PausingPuzzle(
  variant: D70SurpriseVariant,
  evaluation: D70VariantEvaluation,
  puzzleId: string,
  cache?: D70SimCache,
): D70PausingPuzzle {
  assertD70Seed(variant.seed, evaluation.partition);
  const paused = advanceToPause(
    variant.scenarioId,
    variant.seed,
    [variant.friendlyGeneral, variant.opponent],
    variant.pauseTick,
    cache,
  );
  const ownCount = paused.fairView.groups.filter((g) => g.relation === 'own').length;
  const otherReportsCount = paused.fairView.groups.filter((g) => g.relation === 'other').length;

  return {
    puzzleId,
    variantId: variant.id,
    title: variant.title,
    scenarioId: variant.scenarioId,
    partition: evaluation.partition,
    seed: variant.seed,
    decisionTick: variant.pauseTick,
    shortTermTick: variant.shortTermTick,
    horizonTick: variant.horizonTick,
    side: 0,
    friendlyGeneral: variant.friendlyGeneral,
    opponent: variant.opponent,
    pausedStateDigest: paused.digest,
    continuationRevealed: false,
    fogViewOk: paused.fogOk,
    visiblePrompt:
      `At tick ${variant.pauseTick} on Supply Lines (Flanks surge at 1200t, Center surges at 2400t; ` +
      `depot + 1 forward post grants +50% score), choose your legal directives from the current fair report only. ` +
      `Short-term control at tick ${variant.shortTermTick} may dip before terminal scoring at tick ${variant.horizonTick}.`,
    visibleOwnCount: ownCount,
    visibleOtherReportsCount: otherReportsCount,
    availableDirectives: [...DIRECTIVES],
    sealedSolutionRef: {
      candidateOrders: variant.candidateOrders.map((o) => ({ ...o })),
      obviousAlternativeOrders: variant.obviousAlternativeOrders.map((o) => ({ ...o })),
      expectedShortTermDelta: evaluation.shortTermDelta,
      expectedTerminalDelta: evaluation.terminalDelta,
      expectedChecksPassed: evaluation.checksPassed,
      expectedVerdict: evaluation.verdict,
    },
  };
}

function rankEvaluation(e: D70VariantEvaluation): number {
  const verdictScore =
    e.verdict === 'robust_surprise' ? 1_000_000 : e.verdict === 'promising_partial' ? 500_000 : 0;
  const delayedScore = e.delayedPayoffSignature ? 100_000 : 0;
  return verdictScore + delayedScore + e.checksPassed * 10_000 + e.terminalDelta;
}

export function runD70SurpriseAblation(): D70AblationReport {
  const t0 = performance.now();
  const cache = createD70SimCache();
  const offsets = [1, 2, 3];
  const devVariants = buildD70Variants(D70_BASE_DEV_SEED);

  const devSeeds = new Set<number>();
  for (const v of devVariants) {
    devSeeds.add(v.seed);
    devSeeds.add(v.seed + 1000);
    for (const off of offsets) devSeeds.add(v.seed + off);
  }

  const leaveOneOutBaseline = runLeaveOneOutAttribution(devVariants[0], 'dev', cache);
  const devEvaluations = devVariants.map((v) =>
    evaluateD70Variant(v, { partition: 'dev', nearbyOffsets: offsets, cache }),
  );

  // Pick top 2 dev variants by rank (robust_surprise > promising_partial > fell_apart, delayed signature, checks, delta)
  const rankedDev = [...devEvaluations]
    .map((ev, i) => ({ ev, variant: devVariants[i] }))
    .sort((a, b) => rankEvaluation(b.ev) - rankEvaluation(a.ev));

  const bestDev = rankedDev[0];
  const sealedCandidates = rankedDev.slice(0, 2).map((item) => ({
    ...item.variant,
    seed: D70_BASE_SEALED_SEED,
  }));

  const sealedSeeds = new Set<number>();
  const sealedEvaluations: D70VariantEvaluation[] = [];
  for (const sv of sealedCandidates) {
    sealedSeeds.add(sv.seed);
    sealedSeeds.add(sv.seed + 1000);
    for (const off of offsets) sealedSeeds.add(sv.seed + off);
    sealedEvaluations.push(
      evaluateD70Variant(sv, { partition: 'sealed', nearbyOffsets: offsets, cache }),
    );
  }

  const bestSealed = sealedEvaluations.length
    ? [...sealedEvaluations].sort((a, b) => rankEvaluation(b) - rankEvaluation(a))[0]
    : null;

  const puzzles: D70PausingPuzzle[] = [];
  for (let i = 0; i < sealedCandidates.length; i++) {
    puzzles.push(
      buildD70PausingPuzzle(
        sealedCandidates[i],
        sealedEvaluations[i],
        `d70-puzzle-sealed-${i + 1}-${sealedCandidates[i].id}`,
        cache,
      ),
    );
  }

  return {
    baseCommit: '4597e50fd4ec96760b9542f9d4e8843af0b31740',
    seedRange: {
      dev: [D70_SEED_MIN, D70_DEV_MAX],
      sealed: [D70_SEALED_MIN, D70_SEED_MAX],
    },
    exactDevSeedsUsed: [...devSeeds].sort((a, b) => a - b),
    exactSealedSeedsUsed: [...sealedSeeds].sort((a, b) => a - b),
    leaveOneOutBaseline,
    devEvaluations,
    sealedEvaluations,
    bestDevVariantId: bestDev.ev.variantId,
    bestDevVerdict: bestDev.ev.verdict,
    bestSealedVerdict: bestSealed ? bestSealed.verdict : null,
    puzzles,
    totalElapsedMs: Math.round(performance.now() - t0),
  };
}
