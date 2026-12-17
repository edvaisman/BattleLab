import { BattleSimulation } from '@battlelab/simulation-core';
import type { ArmyId } from '@battlelab/scenario-schema';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import type { PlannedAssignment } from '../../packages/simulation-core/src/v3/armyGeneral.js';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import {
  methods as ALL_METHODS,
  tactics as ALL_TACTICS,
  type Directive,
  type Formation,
  type Tactic,
  type TacticPlan,
} from '../../packages/simulation-core/src/v3/chain/types.js';
import { inZone } from '../../packages/simulation-core/src/v3/objective.js';

export const REPERTOIRE_BOARDS = [
  'v3_ridge',
  'neon_salt_plain_standard',
  'neon_lantern_relay',
  'v3_district',
] as const;

export type RepertoireBoardId = (typeof REPERTOIRE_BOARDS)[number];

export const REPERTOIRE_SEEDS = [17700000, 17700001, 17700002, 17700003] as const;
export const REPERTOIRE_SEATS: readonly ArmyId[] = [0, 1];
export const EQUIVALENT_TARGET_TOLERANCE_M = 0.5;

export interface CanonicalOrder {
  groupIndex: number;
  partner: number;
  task: string;
  post: number;
  method: string;
  x: number;
  z: number;
  releaseReserve: boolean;
}

export interface CanonicalBundle {
  key: string;
  isNoOp: boolean;
  orderCount: number;
  orders: CanonicalOrder[];
}

export type UnitDiffKind =
  | 'identical'
  | 'method_only_equivalent_target'
  | 'target_only_same_method'
  | 'coupled_method_and_target'
  | 'added_or_dropped_order';

export interface UnitOrderDiff {
  groupIndex: number;
  groupId: string;
  role: string;
  drill: string;
  equipmentKey: string;
  kind: UnitDiffKind;
  baseTask: string | null;
  altTask: string | null;
  baseMethod: string | null;
  altMethod: string | null;
  targetShiftM: number | null;
  postChanged: boolean;
  partnerChanged: boolean;
}

export interface OfferOptionSummary {
  index: number;
  tactic: Tactic;
  goal: string;
  score: number;
  canonicalKey: string;
  isNoOp: boolean;
  orderCount: number;
  methods: string[];
  tasks: string[];
}

export interface CommanderReviewRecord {
  board: string;
  seed: number;
  seat: ArmyId;
  tick: number;
  slot: number;
  post: number;
  duty: Directive;
  memberCount: number;
  memberPeople: number;
  bypassedPick: boolean;
  choices: number;
  distinctCanonicalChoices: number;
  hasDuplicateCanonical: boolean;
  hasNoOpOption: boolean;
  selectedIndex: number;
  selectedTactic: Tactic;
  selectedCanonicalKey: string;
  selectedIsNoOp: boolean;
  acceptedRecipients: number;
  options: OfferOptionSummary[];
  /** Unit-level diff between selected option and runner-up (when choices >= 2). */
  runnerUpDiffKinds: Record<UnitDiffKind, number>;
}

export interface CapabilityStats {
  key: string;
  acceptedOrders: number;
  peopleOrderedTotal: number;
  tasks: Record<string, number>;
  methods: Record<string, number>;
  distinctMethodsOfferedInReviews: string[];
  distinctTasksOfferedInReviews: string[];
  reviewsWherePresent: number;
  reviewsWithMethodChoice: number;
  reviewsWithEquivalentTargetMethodChoice: number;
}

export interface SubstitutionRequest {
  board: string;
  seed: number;
  seat: ArmyId;
  targetTick: number;
  targetSlot: number;
  altIndex: number;
  label: string;
}

export interface SubstitutionTrace {
  label: string;
  board: string;
  seed: number;
  seat: ArmyId;
  targetTick: number;
  targetSlot: number;
  duty: Directive;
  memberCount: number;
  memberPeopleAtDecision: number;
  preDecisionVerifiedIdentical: boolean;
  baseTactic: Tactic;
  altTactic: Tactic;
  baseCanonicalKey: string;
  altCanonicalKey: string;
  baseIsNoOp: boolean;
  altIsNoOp: boolean;
  unitDiffs: UnitOrderDiff[];
  diffSummary: Record<UnitDiffKind, number>;
  /** Local behavioral trace over [targetTick, targetTick + 400] for affected units. */
  localWindowTicks: number;
  localBehavior: {
    immediateAcceptedDiff: number;
    maxCentroidDivergenceM: number;
    meanCentroidDivergenceM: number;
    firstMovementDivergenceTick: number | null;
    baseAmmoSpent: number;
    altAmmoSpent: number;
    ammoSpentDelta: number;
    basePeopleLost: number;
    altPeopleLost: number;
    peopleLostDelta: number;
    baseInsideTicks: number;
    altInsideTicks: number;
    insideTicksDelta: number;
    baseReliefOrRallyEvents: number;
    altReliefOrRallyEvents: number;
    anyLocalBehaviorChanged: boolean;
  };
  /** Full-episode outcome comparison. */
  outcome: {
    baseEndTick: number;
    altEndTick: number;
    baseEndReason: string;
    altEndReason: string;
    baseWinner: number;
    altWinner: number;
    winnerChanged: boolean;
  };
}

export interface RepertoireStudyReport {
  boards: readonly string[];
  seeds: readonly number[];
  seats: readonly ArmyId[];
  totals: {
    runs: number;
    /** Strictly separated units of observation: reviews vs recipients vs people. */
    commanderReviewsTotal: number;
    oneOptionBypassReviews: number;
    bypassBreakdown: { empty: number; occupiedKeep: number; occupiedOrders: number };
    multiOptionPickReviews: number;
    multiOptionWithZeroRealChoice: number;
    reviewsWithNoOpOption: number;
    reviewsSelectingNoOp: number;
    reviewsWithDuplicateCanonicalOptions: number;
    acceptedRecipientOrdersTotal: number;
    acceptedPeopleTotal: number;
    tacticsOffered: Record<string, number>;
    tacticsSelected: Record<string, number>;
    neverOfferedTactics: string[];
    neverSelectedTactics: string[];
    acceptedTasks: Record<string, number>;
    acceptedMethods: Record<string, number>;
    neverUsedMethods: string[];
    /** Pairwise option comparison across all multi-option reviews (selected vs every alternate). */
    alternateOptionPairDiffs: {
      totalAlternatePairs: number;
      identicalCanonicalBundles: number;
      pureMethodOnlyEquivalentTargetPairs: number;
      pureTargetOnlySameMethodPairs: number;
      coupledMethodAndTargetPairs: number;
      addedOrDroppedOrderOnlyPairs: number;
    };
    byRole: Record<string, CapabilityStats>;
    byDrill: Record<string, CapabilityStats>;
    byEquipment: Record<string, CapabilityStats>;
  };
  witnesses: {
    noOpChoiceExamples: CommanderReviewRecord[];
    oneOptionBypassExamples: CommanderReviewRecord[];
    duplicateCanonicalExamples: CommanderReviewRecord[];
    sameNameDifferentBundleExamples: Array<{
      tactic: Tactic;
      board: string;
      seed: number;
      seat: ArmyId;
      tickA: number;
      keyA: string;
      tickB: number;
      keyB: string;
    }>;
  };
  substitutions: SubstitutionTrace[];
}

function round1(n: number) {
  return Math.round(n * 10) / 10;
}
function round2(n: number) {
  return Math.round(n * 100) / 100;
}

export function equipmentTag(u: Pick<Formation, 'mounted' | 'shield' | 'reach' | 'supplies'>): string {
  const parts: string[] = [];
  parts.push(u.mounted ? 'mounted' : 'foot');
  parts.push(u.shield ? 'shield' : 'unshielded');
  parts.push(u.reach > 0 ? 'ranged' : 'melee');
  return parts.join('+');
}

export function canonicalizeOrders(orders: readonly PlannedAssignment[]): CanonicalBundle {
  const norm: CanonicalOrder[] = orders
    .map((o) => ({
      groupIndex: o.groupIndex,
      partner: o.partner,
      task: o.task,
      post: o.post,
      method: o.method ?? '',
      x: round1(o.x),
      z: round1(o.z),
      releaseReserve: !!o.releaseReserve,
    }))
    .sort((a, b) => a.groupIndex - b.groupIndex);
  const key = norm
    .map(
      (o) =>
        `${o.groupIndex}:${o.partner}:${o.task}:${o.post}:${o.method}:${o.x},${o.z}:${o.releaseReserve ? 1 : 0}`,
    )
    .join('|');
  return {
    key: key || 'NOOP',
    isNoOp: norm.length === 0,
    orderCount: norm.length,
    orders: norm,
  };
}

export function diffCanonicalPlans(
  baseOrders: readonly PlannedAssignment[],
  altOrders: readonly PlannedAssignment[],
  unitsByIndex: ReadonlyMap<number, Formation>,
): UnitOrderDiff[] {
  const baseMap = new Map(baseOrders.map((o) => [o.groupIndex, o]));
  const altMap = new Map(altOrders.map((o) => [o.groupIndex, o]));
  const allIds = [...new Set([...baseMap.keys(), ...altMap.keys()])].sort((a, b) => a - b);
  const diffs: UnitOrderDiff[] = [];

  for (const id of allIds) {
    const b = baseMap.get(id);
    const a = altMap.get(id);
    const u = unitsByIndex.get(id);
    const groupId = b?.groupId ?? a?.groupId ?? u?.id ?? `group_${id}`;
    const role = u?.role ?? 'unknown';
    const drill = u?.drill ?? 'unknown';
    const eq = u ? equipmentTag(u) : 'unknown';

    if (!b || !a) {
      diffs.push({
        groupIndex: id,
        groupId,
        role,
        drill,
        equipmentKey: eq,
        kind: 'added_or_dropped_order',
        baseTask: b?.task ?? null,
        altTask: a?.task ?? null,
        baseMethod: b?.method ?? null,
        altMethod: a?.method ?? null,
        targetShiftM: null,
        postChanged: (b?.post ?? -99) !== (a?.post ?? -99),
        partnerChanged: (b?.partner ?? -99) !== (a?.partner ?? -99),
      });
      continue;
    }

    const targetShiftM = round2(Math.hypot(a.x - b.x, a.z - b.z));
    const postChanged = a.post !== b.post;
    const partnerChanged = a.partner !== b.partner;
    const taskChanged = a.task !== b.task;
    const methodChanged = (a.method ?? '') !== (b.method ?? '');
    const targetMoved = targetShiftM > EQUIVALENT_TARGET_TOLERANCE_M || postChanged;

    let kind: UnitDiffKind = 'identical';
    if (
      !methodChanged &&
      !targetMoved &&
      !taskChanged &&
      !partnerChanged &&
      a.releaseReserve === b.releaseReserve
    ) {
      kind = 'identical';
    } else if (methodChanged && !targetMoved && !taskChanged && !partnerChanged) {
      kind = 'method_only_equivalent_target';
    } else if (!methodChanged && (targetMoved || taskChanged || partnerChanged)) {
      kind = 'target_only_same_method';
    } else {
      kind = 'coupled_method_and_target';
    }

    diffs.push({
      groupIndex: id,
      groupId,
      role,
      drill,
      equipmentKey: eq,
      kind,
      baseTask: b.task,
      altTask: a.task,
      baseMethod: b.method ?? null,
      altMethod: a.method ?? null,
      targetShiftM,
      postChanged,
      partnerChanged,
    });
  }
  return diffs;
}

function emptyDiffCounts(): Record<UnitDiffKind, number> {
  return {
    identical: 0,
    method_only_equivalent_target: 0,
    target_only_same_method: 0,
    coupled_method_and_target: 0,
    added_or_dropped_order: 0,
  };
}

function getOrCreateCap(map: Map<string, CapabilityStats>, key: string): CapabilityStats {
  let c = map.get(key);
  if (!c) {
    c = {
      key,
      acceptedOrders: 0,
      peopleOrderedTotal: 0,
      tasks: {},
      methods: {},
      distinctMethodsOfferedInReviews: [],
      distinctTasksOfferedInReviews: [],
      reviewsWherePresent: 0,
      reviewsWithMethodChoice: 0,
      reviewsWithEquivalentTargetMethodChoice: 0,
    };
    map.set(key, c);
  }
  return c;
}

function addUnique(arr: string[], val: string) {
  if (!arr.includes(val)) arr.push(val);
}

interface CapturedMultiReview {
  tick: number;
  slot: number;
  duty: Directive;
  units: Formation[];
  options: TacticPlan[];
  selectedIndex: number;
  runnerUpIndex: number;
}

export interface EpisodeRepertoireData {
  board: string;
  seed: number;
  seat: ArmyId;
  reviews: CommanderReviewRecord[];
  multiCaptures: CapturedMultiReview[];
  acceptedOrders: Array<{
    tick: number;
    groupIndex: number;
    role: string;
    drill: string;
    equipmentKey: string;
    people: number;
    task: string;
    method: string;
  }>;
  pairStats: RepertoireStudyReport['totals']['alternateOptionPairDiffs'];
  capabilityReviewAccum: {
    byRole: Map<string, CapabilityStats>;
    byDrill: Map<string, CapabilityStats>;
    byEquipment: Map<string, CapabilityStats>;
  };
}

export function runRepertoireEpisode(
  board: string,
  seed: number,
  seat: ArmyId,
  maxTicks = Infinity,
): EpisodeRepertoireData {
  const game = loadGame(board);
  if (!game || !game.mission) throw new Error(`Unknown board: ${board}`);
  game.seed = seed;
  game.mission.generals = seat === 0 ? ['command-rules', 'fair'] : ['fair', 'command-rules'];

  const multiByTickSlot = new Map<string, CapturedMultiReview>();
  const multiCaptures: CapturedMultiReview[] = [];
  const chosenMethodByTickGroup = new Map<string, string>();

  const council: Council = {
    fingerprint: scripted.fingerprint,
    pick(b, slot, duty, units, options, memory) {
      const res = scripted.pick(b, slot, duty, units, options, memory);
      if (b.v.side === seat && slot >= 0) {
        const tOptions = options as TacticPlan[];
        const runnerUpIndex =
          tOptions
            .map((_, i) => i)
            .filter((i) => i !== res.index)
            .sort((a, c) => res.logits[c] - res.logits[a])[0] ?? res.index;
        const cap: CapturedMultiReview = {
          tick: b.v.tick,
          slot,
          duty,
          units: units.map((u) => ({ ...u })),
          options: tOptions,
          selectedIndex: res.index,
          runnerUpIndex,
        };
        multiByTickSlot.set(`${b.v.tick}:${slot}`, cap);
        multiCaptures.push(cap);
        const chosen = tOptions[res.index];
        for (const o of chosen.orders) {
          chosenMethodByTickGroup.set(`${b.v.tick}:${o.groupIndex}`, o.method ?? 'none');
        }
      }
      return res;
    },
  };

  const w = new BattleSimulation(game, false, undefined, undefined, council);
  const reviews: CommanderReviewRecord[] = [];
  const acceptedOrders: EpisodeRepertoireData['acceptedOrders'] = [];
  const byRole = new Map<string, CapabilityStats>();
  const byDrill = new Map<string, CapabilityStats>();
  const byEquipment = new Map<string, CapabilityStats>();
  const pairStats = {
    totalAlternatePairs: 0,
    identicalCanonicalBundles: 0,
    pureMethodOnlyEquivalentTargetPairs: 0,
    pureTargetOnlySameMethodPairs: 0,
    coupledMethodAndTargetPairs: 0,
    addedOrDroppedOrderOnlyPairs: 0,
  };

  let lastSeenReviewTick = -1;

  while (w.winnerArmyId < 0 && w.tick < maxTicks) {
    const tickBefore = w.tick;
    w.step();
    const tickNow = w.tick;
    const state = w.mission!.current;
    const mem = state.generalDecision?.sides[seat];
    if (!mem || mem.lastReviewTick !== tickNow || mem.lastReviewTick === lastSeenReviewTick) {
      continue;
    }
    lastSeenReviewTick = tickNow;

    const chain = mem.chain;
    if (!chain) continue;

    // Record accepted recipients (separating recipients vs living people).
    for (const r of mem.recipients) {
      if (!r.accepted) continue;
      const f = w.formations[r.groupIndex];
      const g = state.groups[r.groupIndex];
      const gear = g.field!.gear;
      const eq = equipmentTag({
        mounted: g.riding,
        shield: gear.panel,
        reach: gear.reach,
        supplies: g.tokens,
      });
      const method =
        chosenMethodByTickGroup.get(`${tickBefore}:${r.groupIndex}`) ??
        chosenMethodByTickGroup.get(`${tickNow}:${r.groupIndex}`) ??
        'none';
      const people = f.aliveCount;
      acceptedOrders.push({
        tick: tickNow,
        groupIndex: r.groupIndex,
        role: g.profile.role,
        drill: g.profile.drill,
        equipmentKey: eq,
        people,
        task: r.task,
        method,
      });
      for (const [m, k] of [
        [byRole, g.profile.role],
        [byDrill, g.profile.drill],
        [byEquipment, eq],
      ] as const) {
        const cap = getOrCreateCap(m, k);
        cap.acceptedOrders++;
        cap.peopleOrderedTotal += people;
        cap.tasks[r.task] = (cap.tasks[r.task] ?? 0) + 1;
        cap.methods[method] = (cap.methods[method] ?? 0) + 1;
      }
    }

    // Record EVERY commander review, INCLUDING 1-option reviews that bypassed Council.pick!
    for (const c of chain.commanders) {
      const multi =
        multiByTickSlot.get(`${tickBefore}:${c.slot}`) ?? multiByTickSlot.get(`${tickNow}:${c.slot}`);
      if ((c.choices === 1) !== !multi) throw Error('Council and commander review disagree');
      const memberPeople = c.members.reduce((sum, idx) => sum + w.formations[idx].aliveCount, 0);

      if (!multi) {
        // 1-option review that bypassed Council.pick
        const isNoOp = c.accepted === 0;
        const singleKey = isNoOp ? 'NOOP' : `BYPASS_${c.tactic}_${c.accepted}`;
        reviews.push({
          board,
          seed,
          seat,
          tick: tickNow,
          slot: c.slot,
          post: c.post,
          duty: c.duty,
          memberCount: c.members.length,
          memberPeople,
          bypassedPick: true,
          choices: c.choices,
          distinctCanonicalChoices: 1,
          hasDuplicateCanonical: false,
          hasNoOpOption: isNoOp,
          selectedIndex: 0,
          selectedTactic: c.tactic,
          selectedCanonicalKey: singleKey,
          selectedIsNoOp: isNoOp,
          acceptedRecipients: c.accepted,
          options: [
            {
              index: 0,
              tactic: c.tactic,
              goal: c.goal,
              score: c.score,
              canonicalKey: singleKey,
              isNoOp,
              orderCount: c.accepted,
              methods: [],
              tasks: [],
            },
          ],
          runnerUpDiffKinds: emptyDiffCounts(),
        });
        continue;
      }

      const bundles = multi.options.map((opt) => canonicalizeOrders(opt.orders));
      const distinctKeys = new Set(bundles.map((b) => b.key));
      const unitsByIndex = new Map(multi.units.map((u) => [u.index, u]));

      // Track per-capability offered choices in this review
      for (const u of multi.units) {
        const offeredMethods = new Set<string>();
        const offeredTasks = new Set<string>();
        const targetToMethods = new Map<string, Set<string>>();
        for (const opt of multi.options) {
          const ord = opt.orders.find((o) => o.groupIndex === u.index);
          if (!ord) continue;
          const m = ord.method ?? 'none';
          offeredMethods.add(m);
          offeredTasks.add(ord.task);
          const tKey = `${ord.post}:${Math.round(ord.x)}:${Math.round(ord.z)}`;
          const set = targetToMethods.get(tKey) ?? new Set<string>();
          set.add(m);
          targetToMethods.set(tKey, set);
        }
        const eq = equipmentTag(u);
        for (const [map, key] of [
          [byRole, u.role],
          [byDrill, u.drill],
          [byEquipment, eq],
        ] as const) {
          const cap = getOrCreateCap(map, key);
          cap.reviewsWherePresent++;
          for (const m of offeredMethods) addUnique(cap.distinctMethodsOfferedInReviews, m);
          for (const t of offeredTasks) addUnique(cap.distinctTasksOfferedInReviews, t);
          if (offeredMethods.size >= 2) cap.reviewsWithMethodChoice++;
          if ([...targetToMethods.values()].some((s) => s.size >= 2)) {
            cap.reviewsWithEquivalentTargetMethodChoice++;
          }
        }
      }

      // Pairwise comparison of selected option against every alternate option
      const selOpt = multi.options[multi.selectedIndex];
      const selBundle = bundles[multi.selectedIndex];
      const runnerUpDiffKinds = emptyDiffCounts();

      for (let i = 0; i < multi.options.length; i++) {
        if (i === multi.selectedIndex) continue;
        pairStats.totalAlternatePairs++;
        if (bundles[i].key === selBundle.key) {
          pairStats.identicalCanonicalBundles++;
          continue;
        }
        const diffs = diffCanonicalPlans(selOpt.orders, multi.options[i].orders, unitsByIndex);
        const nonIdent = diffs.filter((d) => d.kind !== 'identical');
        if (i === multi.runnerUpIndex) {
          for (const d of diffs) runnerUpDiffKinds[d.kind]++;
        }
        if (nonIdent.length === 0) {
          pairStats.identicalCanonicalBundles++;
        } else if (nonIdent.every((d) => d.kind === 'method_only_equivalent_target')) {
          pairStats.pureMethodOnlyEquivalentTargetPairs++;
        } else if (nonIdent.every((d) => d.kind === 'target_only_same_method')) {
          pairStats.pureTargetOnlySameMethodPairs++;
        } else if (nonIdent.every((d) => d.kind === 'added_or_dropped_order')) {
          pairStats.addedOrDroppedOrderOnlyPairs++;
        } else {
          pairStats.coupledMethodAndTargetPairs++;
        }
      }

      reviews.push({
        board,
        seed,
        seat,
        tick: tickNow,
        slot: c.slot,
        post: c.post,
        duty: c.duty,
        memberCount: c.members.length,
        memberPeople,
        bypassedPick: false,
        choices: multi.options.length,
        distinctCanonicalChoices: distinctKeys.size,
        hasDuplicateCanonical: distinctKeys.size < multi.options.length,
        hasNoOpOption: bundles.some((b) => b.isNoOp),
        selectedIndex: multi.selectedIndex,
        selectedTactic: selOpt.id,
        selectedCanonicalKey: selBundle.key,
        selectedIsNoOp: selBundle.isNoOp,
        acceptedRecipients: c.accepted,
        options: multi.options.map((opt, idx) => ({
          index: idx,
          tactic: opt.id,
          goal: opt.goal,
          score: opt.score,
          canonicalKey: bundles[idx].key,
          isNoOp: bundles[idx].isNoOp,
          orderCount: bundles[idx].orderCount,
          methods: [...new Set(opt.orders.map((o) => o.method ?? 'none'))].sort(),
          tasks: [...new Set(opt.orders.map((o) => o.task))].sort(),
        })),
        runnerUpDiffKinds,
      });
    }
  }

  return {
    board,
    seed,
    seat,
    reviews,
    multiCaptures,
    acceptedOrders,
    pairStats,
    capabilityReviewAccum: { byRole, byDrill, byEquipment },
  };
}

interface SnapshotTick {
  positions: Map<number, { x: number; z: number }>;
  totalAmmo: number;
  totalPeople: number;
  insideCount: number;
  reliefOrRally: number;
}

function runSingleTrajectory(
  req: SubstitutionRequest,
  applySubstitution: boolean,
  localWindowTicks = 400,
  maxTicks = Infinity,
): {
  preDecisionFingerprint: string;
  duty: Directive;
  memberIds: number[];
  memberPeopleAtDecision: number;
  unitsByIndex: Map<number, Formation>;
  basePlan: TacticPlan;
  altPlan: TacticPlan;
  immediateAccepted: number;
  snaps: Map<number, SnapshotTick>;
  endTick: number;
  endReason: string;
  winner: number;
} {
  const game = loadGame(req.board);
  if (!game || !game.mission) throw new Error(`Unknown board: ${req.board}`);
  game.seed = req.seed;
  game.mission.generals = req.seat === 0 ? ['command-rules', 'fair'] : ['fair', 'command-rules'];

  let preDecisionFingerprint = '';
  let capturedDuty: Directive = 'continue';
  let memberIds: number[] = [];
  let memberPeopleAtDecision = 0;
  let unitsByIndex = new Map<number, Formation>();
  let basePlan: TacticPlan | null = null;
  let altPlan: TacticPlan | null = null;
  let targetPost = 0;
  let decisionTick = -1;

  const council: Council = {
    fingerprint: scripted.fingerprint,
    pick(b, slot, duty, units, options, memory) {
      const res = scripted.pick(b, slot, duty, units, options, memory);
      if (b.v.side === req.seat && slot === req.targetSlot && b.v.tick === req.targetTick) {
        const tOptions = options as TacticPlan[];
        if (!tOptions[req.altIndex]) {
          throw new Error(
            `Invalid altIndex ${req.altIndex} for ${req.board} seed ${req.seed} tick ${req.targetTick} slot ${req.targetSlot}`,
          );
        }
        decisionTick = b.v.tick;
        capturedDuty = duty;
        memberIds = units.map((u) => u.index);
        memberPeopleAtDecision = units.reduce((s, u) => s + u.people, 0);
        unitsByIndex = new Map(units.map((u) => [u.index, { ...u }]));
        basePlan = tOptions[res.index];
        altPlan = tOptions[req.altIndex];
        targetPost = units[0]?.post ?? 0;
        preDecisionFingerprint = JSON.stringify({
          tick: b.v.tick,
          slot,
          duty,
          remaining: b.v.remaining,
          contest: b.v.contest,
          units: units.map((u) => [
            u.index,
            round2(u.x),
            round2(u.z),
            u.people,
            round3(u.energy),
            round3(u.stress),
            u.stock,
            u.post,
          ]),
          optionKeys: tOptions.map((o) => [o.id, canonicalizeOrders(o.orders).key]),
        });
        if (applySubstitution) {
          return { ...res, index: req.altIndex };
        }
      }
      return res;
    },
  };

  const w = new BattleSimulation(game, false, undefined, undefined, council);
  const snaps = new Map<number, SnapshotTick>();
  let immediateAccepted = 0;

  while (w.winnerArmyId < 0 && w.tick < maxTicks) {
    w.step();
    if (decisionTick >= 0 && w.tick >= decisionTick && w.tick <= decisionTick + localWindowTicks) {
      const state = w.mission!.current;
      if (w.tick === decisionTick || w.tick === decisionTick + 1) {
        const mem = state.generalDecision?.sides[req.seat];
        if (mem && mem.lastReviewTick === w.tick) {
          immediateAccepted = mem.recipients.filter(
            (r) => r.accepted && memberIds.includes(r.groupIndex),
          ).length;
        }
      }
      const positions = new Map<number, { x: number; z: number }>();
      let totalAmmo = 0;
      let totalPeople = 0;
      let insideCount = 0;
      let reliefOrRally = 0;
      const zone = state.score.zones[targetPost];
      for (const idx of memberIds) {
        const f = w.formations[idx];
        const g = state.groups[idx];
        positions.set(idx, { x: f.centroidX, z: f.centroidZ });
        totalAmmo += g.tokens;
        totalPeople += f.aliveCount;
        if (
          zone &&
          (inZone(zone, f.centroidX, f.centroidZ) || (g.post === targetPost && g.field!.inside > 0))
        ) {
          insideCount++;
        }
        const task = g.field!.order.task;
        if (task === 'relieve' || task === 'rally') reliefOrRally++;
      }
      snaps.set(w.tick - decisionTick, {
        positions,
        totalAmmo,
        totalPeople,
        insideCount,
        reliefOrRally,
      });
    }
  }

  if (!basePlan || !altPlan) {
    throw new Error(
      `Target review not reached: ${req.board} seed=${req.seed} seat=${req.seat} tick=${req.targetTick} slot=${req.targetSlot}`,
    );
  }

  return {
    preDecisionFingerprint,
    duty: capturedDuty,
    memberIds,
    memberPeopleAtDecision,
    unitsByIndex,
    basePlan,
    altPlan,
    immediateAccepted,
    snaps,
    endTick: w.tick,
    endReason: w.mission!.current.score.reason || 'unknown',
    winner: w.winnerArmyId,
  };
}

function round3(n: number) {
  return Math.round(n * 1000) / 1000;
}

export function runControlledSubstitution(
  req: SubstitutionRequest,
  localWindowTicks = 400,
  maxTicks = Infinity,
): SubstitutionTrace {
  const base = runSingleTrajectory(req, false, localWindowTicks, maxTicks);
  const alt = runSingleTrajectory(req, true, localWindowTicks, maxTicks);

  const preDecisionVerifiedIdentical =
    base.preDecisionFingerprint !== '' && base.preDecisionFingerprint === alt.preDecisionFingerprint;

  const baseBundle = canonicalizeOrders(base.basePlan.orders);
  const altBundle = canonicalizeOrders(alt.altPlan.orders);
  const unitDiffs = diffCanonicalPlans(base.basePlan.orders, alt.altPlan.orders, base.unitsByIndex);
  const diffSummary = emptyDiffCounts();
  for (const d of unitDiffs) diffSummary[d.kind]++;

  let maxCentroidDivergenceM = 0;
  let sumDivergence = 0;
  let countDivergence = 0;
  let firstMovementDivergenceTick: number | null = null;
  let baseInsideTicks = 0;
  let altInsideTicks = 0;
  let baseReliefOrRallyEvents = 0;
  let altReliefOrRallyEvents = 0;

  const maxOffset = Math.min(
    localWindowTicks,
    Math.max(...base.snaps.keys(), 0),
    Math.max(...alt.snaps.keys(), 0),
  );
  const startSnapBase = base.snaps.get(0) ?? base.snaps.get(1);
  const startSnapAlt = alt.snaps.get(0) ?? alt.snaps.get(1);
  const endSnapBase = base.snaps.get(maxOffset);
  const endSnapAlt = alt.snaps.get(maxOffset);

  for (let dt = 0; dt <= maxOffset; dt++) {
    const sb = base.snaps.get(dt);
    const sa = alt.snaps.get(dt);
    if (!sb || !sa) continue;
    baseInsideTicks += sb.insideCount;
    altInsideTicks += sa.insideCount;
    baseReliefOrRallyEvents += sb.reliefOrRally;
    altReliefOrRallyEvents += sa.reliefOrRally;
    for (const idx of base.memberIds) {
      const pb = sb.positions.get(idx);
      const pa = sa.positions.get(idx);
      if (!pb || !pa) continue;
      const dist = Math.hypot(pa.x - pb.x, pa.z - pb.z);
      if (dist > maxCentroidDivergenceM) maxCentroidDivergenceM = dist;
      sumDivergence += dist;
      countDivergence++;
      if (firstMovementDivergenceTick === null && dist > 0.25) {
        firstMovementDivergenceTick = req.targetTick + dt;
      }
    }
  }

  const baseAmmoSpent =
    startSnapBase && endSnapBase ? Math.max(0, startSnapBase.totalAmmo - endSnapBase.totalAmmo) : 0;
  const altAmmoSpent =
    startSnapAlt && endSnapAlt ? Math.max(0, startSnapAlt.totalAmmo - endSnapAlt.totalAmmo) : 0;
  const basePeopleLost =
    startSnapBase && endSnapBase ? Math.max(0, startSnapBase.totalPeople - endSnapBase.totalPeople) : 0;
  const altPeopleLost =
    startSnapAlt && endSnapAlt ? Math.max(0, startSnapAlt.totalPeople - endSnapAlt.totalPeople) : 0;

  const anyLocalBehaviorChanged =
    alt.immediateAccepted !== base.immediateAccepted ||
    maxCentroidDivergenceM > 0.25 ||
    altAmmoSpent !== baseAmmoSpent ||
    altPeopleLost !== basePeopleLost ||
    altInsideTicks !== baseInsideTicks ||
    altReliefOrRallyEvents !== baseReliefOrRallyEvents;

  return {
    label: req.label,
    board: req.board,
    seed: req.seed,
    seat: req.seat,
    targetTick: req.targetTick,
    targetSlot: req.targetSlot,
    duty: base.duty,
    memberCount: base.memberIds.length,
    memberPeopleAtDecision: base.memberPeopleAtDecision,
    preDecisionVerifiedIdentical,
    baseTactic: base.basePlan.id,
    altTactic: alt.altPlan.id,
    baseCanonicalKey: baseBundle.key,
    altCanonicalKey: altBundle.key,
    baseIsNoOp: baseBundle.isNoOp,
    altIsNoOp: altBundle.isNoOp,
    unitDiffs,
    diffSummary,
    localWindowTicks,
    localBehavior: {
      immediateAcceptedDiff: alt.immediateAccepted - base.immediateAccepted,
      maxCentroidDivergenceM: round2(maxCentroidDivergenceM),
      meanCentroidDivergenceM: countDivergence ? round2(sumDivergence / countDivergence) : 0,
      firstMovementDivergenceTick,
      baseAmmoSpent,
      altAmmoSpent,
      ammoSpentDelta: altAmmoSpent - baseAmmoSpent,
      basePeopleLost,
      altPeopleLost,
      peopleLostDelta: altPeopleLost - basePeopleLost,
      baseInsideTicks,
      altInsideTicks,
      insideTicksDelta: altInsideTicks - baseInsideTicks,
      baseReliefOrRallyEvents,
      altReliefOrRallyEvents,
      anyLocalBehaviorChanged,
    },
    outcome: {
      baseEndTick: base.endTick,
      altEndTick: alt.endTick,
      baseEndReason: base.endReason,
      altEndReason: alt.endReason,
      baseWinner: base.winner,
      altWinner: alt.winner,
      winnerChanged: base.winner !== alt.winner,
    },
  };
}

function mergeCapabilityMaps(dest: Map<string, CapabilityStats>, src: Map<string, CapabilityStats>) {
  for (const [k, v] of src.entries()) {
    const cur = getOrCreateCap(dest, k);
    cur.acceptedOrders += v.acceptedOrders;
    cur.peopleOrderedTotal += v.peopleOrderedTotal;
    cur.reviewsWherePresent += v.reviewsWherePresent;
    cur.reviewsWithMethodChoice += v.reviewsWithMethodChoice;
    cur.reviewsWithEquivalentTargetMethodChoice += v.reviewsWithEquivalentTargetMethodChoice;
    for (const [tk, tv] of Object.entries(v.tasks)) cur.tasks[tk] = (cur.tasks[tk] ?? 0) + tv;
    for (const [mk, mv] of Object.entries(v.methods)) cur.methods[mk] = (cur.methods[mk] ?? 0) + mv;
    for (const m of v.distinctMethodsOfferedInReviews) addUnique(cur.distinctMethodsOfferedInReviews, m);
    for (const t of v.distinctTasksOfferedInReviews) addUnique(cur.distinctTasksOfferedInReviews, t);
  }
}

function mapToRecord(m: Map<string, CapabilityStats>): Record<string, CapabilityStats> {
  const out: Record<string, CapabilityStats> = {};
  for (const k of [...m.keys()].sort()) {
    const v = m.get(k)!;
    v.distinctMethodsOfferedInReviews.sort();
    v.distinctTasksOfferedInReviews.sort();
    out[k] = v;
  }
  return out;
}

export function runRepertoireStudy(
  boards: readonly string[] = REPERTOIRE_BOARDS,
  seeds: readonly number[] = REPERTOIRE_SEEDS,
  seats: readonly ArmyId[] = REPERTOIRE_SEATS,
): RepertoireStudyReport {
  const allReviews: CommanderReviewRecord[] = [];
  const episodes: EpisodeRepertoireData[] = [];
  const byRole = new Map<string, CapabilityStats>();
  const byDrill = new Map<string, CapabilityStats>();
  const byEquipment = new Map<string, CapabilityStats>();

  const tacticsOffered: Record<string, number> = {};
  const tacticsSelected: Record<string, number> = {};
  const acceptedTasks: Record<string, number> = {};
  const acceptedMethods: Record<string, number> = {};
  const pairStats = {
    totalAlternatePairs: 0,
    identicalCanonicalBundles: 0,
    pureMethodOnlyEquivalentTargetPairs: 0,
    pureTargetOnlySameMethodPairs: 0,
    coupledMethodAndTargetPairs: 0,
    addedOrDroppedOrderOnlyPairs: 0,
  };

  let acceptedRecipientOrdersTotal = 0;
  let acceptedPeopleTotal = 0;

  for (const board of boards) {
    for (const seed of seeds) {
      for (const seat of seats) {
        const ep = runRepertoireEpisode(board, seed, seat);
        episodes.push(ep);
        allReviews.push(...ep.reviews);
        mergeCapabilityMaps(byRole, ep.capabilityReviewAccum.byRole);
        mergeCapabilityMaps(byDrill, ep.capabilityReviewAccum.byDrill);
        mergeCapabilityMaps(byEquipment, ep.capabilityReviewAccum.byEquipment);

        pairStats.totalAlternatePairs += ep.pairStats.totalAlternatePairs;
        pairStats.identicalCanonicalBundles += ep.pairStats.identicalCanonicalBundles;
        pairStats.pureMethodOnlyEquivalentTargetPairs += ep.pairStats.pureMethodOnlyEquivalentTargetPairs;
        pairStats.pureTargetOnlySameMethodPairs += ep.pairStats.pureTargetOnlySameMethodPairs;
        pairStats.coupledMethodAndTargetPairs += ep.pairStats.coupledMethodAndTargetPairs;
        pairStats.addedOrDroppedOrderOnlyPairs += ep.pairStats.addedOrDroppedOrderOnlyPairs;

        for (const a of ep.acceptedOrders) {
          acceptedRecipientOrdersTotal++;
          acceptedPeopleTotal += a.people;
          acceptedTasks[a.task] = (acceptedTasks[a.task] ?? 0) + 1;
          acceptedMethods[a.method] = (acceptedMethods[a.method] ?? 0) + 1;
        }
        for (const r of ep.reviews) {
          tacticsSelected[r.selectedTactic] = (tacticsSelected[r.selectedTactic] ?? 0) + 1;
          for (const opt of r.options) {
            tacticsOffered[opt.tactic] = (tacticsOffered[opt.tactic] ?? 0) + 1;
          }
        }
      }
    }
  }

  const oneOptionBypassReviews = allReviews.filter((r) => r.bypassedPick).length;
  const multiOptionPickReviews = allReviews.length - oneOptionBypassReviews;
  const multiOptionWithZeroRealChoice = allReviews.filter(
    (r) => !r.bypassedPick && r.distinctCanonicalChoices <= 1,
  ).length;
  const reviewsWithNoOpOption = allReviews.filter((r) => r.hasNoOpOption).length;
  const reviewsSelectingNoOp = allReviews.filter((r) => r.selectedIsNoOp).length;
  const reviewsWithDuplicateCanonicalOptions = allReviews.filter((r) => r.hasDuplicateCanonical).length;

  const neverOfferedTactics = ALL_TACTICS.filter((t) => !tacticsOffered[t]);
  const neverSelectedTactics = ALL_TACTICS.filter((t) => !tacticsSelected[t]);
  const neverUsedMethods = ALL_METHODS.filter((m) => !acceptedMethods[m]);

  // Same tactic name producing different canonical order bundles across reviews
  const sameNameDifferentBundleExamples: RepertoireStudyReport['witnesses']['sameNameDifferentBundleExamples'] =
    [];
  const seenByTactic = new Map<
    Tactic,
    { board: string; seed: number; seat: ArmyId; tick: number; key: string }
  >();
  for (const r of allReviews) {
    if (r.bypassedPick) continue;
    for (const opt of r.options) {
      if (opt.isNoOp) continue;
      const prev = seenByTactic.get(opt.tactic);
      if (!prev) {
        seenByTactic.set(opt.tactic, {
          board: r.board,
          seed: r.seed,
          seat: r.seat,
          tick: r.tick,
          key: opt.canonicalKey,
        });
      } else if (
        prev.key !== opt.canonicalKey &&
        !sameNameDifferentBundleExamples.some((x) => x.tactic === opt.tactic)
      ) {
        sameNameDifferentBundleExamples.push({
          tactic: opt.tactic,
          board: r.board,
          seed: r.seed,
          seat: r.seat,
          tickA: prev.tick,
          keyA: prev.key,
          tickB: r.tick,
          keyB: opt.canonicalKey,
        });
      }
    }
  }

  // Select 4+ representative single-review substitutions (at least 1 per board, including mixed-unit Ridge)
  const subRequests: SubstitutionRequest[] = [];
  for (const board of boards) {
    const ep = episodes.find((e) => e.board === board && e.multiCaptures.some((m) => m.options.length >= 2));
    if (!ep) continue;
    // Prefer a review with >= 3 options (e.g. combine/spread/drive/near) and mixed units if available
    const sorted = [...ep.multiCaptures].sort((a, b) => {
      const aMixed = new Set(a.units.map((u) => u.role)).size;
      const bMixed = new Set(b.units.map((u) => u.role)).size;
      return bMixed - aMixed || b.options.length - a.options.length || a.tick - b.tick;
    });
    const pick = sorted[0];
    if (!pick) continue;
    // Pick a non-noop alternate if available, otherwise runnerUpIndex
    const altIdx =
      pick.options.findIndex((o, idx) => idx !== pick.selectedIndex && o.orders.length > 0) >= 0
        ? pick.options.findIndex((o, idx) => idx !== pick.selectedIndex && o.orders.length > 0)
        : pick.runnerUpIndex;
    subRequests.push({
      board: ep.board,
      seed: ep.seed,
      seat: ep.seat,
      targetTick: pick.tick,
      targetSlot: pick.slot,
      altIndex: altIdx,
      label: `${board}: ${pick.options[pick.selectedIndex].id} -> ${pick.options[altIdx].id} (tick ${pick.tick}, slot ${pick.slot})`,
    });
  }

  // Also add an explicit no-op substitution if one exists (active tactic -> continue, or continue -> active)
  for (const ep of episodes) {
    const noopCap = ep.multiCaptures.find((m) => {
      const selNoop = m.options[m.selectedIndex].orders.length === 0;
      return m.options.some((o, i) => i !== m.selectedIndex && (o.orders.length === 0) !== selNoop);
    });
    if (noopCap) {
      const selNoop = noopCap.options[noopCap.selectedIndex].orders.length === 0;
      const altIdx = noopCap.options.findIndex(
        (o, i) => i !== noopCap.selectedIndex && (o.orders.length === 0) !== selNoop,
      );
      const already = subRequests.some(
        (r) =>
          r.board === ep.board &&
          r.seed === ep.seed &&
          r.seat === ep.seat &&
          r.targetTick === noopCap.tick &&
          r.targetSlot === noopCap.slot,
      );
      if (!already && altIdx >= 0) {
        subRequests.push({
          board: ep.board,
          seed: ep.seed,
          seat: ep.seat,
          targetTick: noopCap.tick,
          targetSlot: noopCap.slot,
          altIndex: altIdx,
          label: `noop-contrast (${ep.board}): ${noopCap.options[noopCap.selectedIndex].id} -> ${noopCap.options[altIdx].id} (tick ${noopCap.tick}, slot ${noopCap.slot})`,
        });
        break;
      }
    }
  }

  const substitutions = subRequests.map((req) => runControlledSubstitution(req));

  return {
    boards,
    seeds,
    seats,
    totals: {
      runs: episodes.length,
      commanderReviewsTotal: allReviews.length,
      oneOptionBypassReviews,
      bypassBreakdown: {
        empty: allReviews.filter((r) => r.bypassedPick && !r.memberCount).length,
        occupiedKeep: allReviews.filter((r) => r.bypassedPick && r.memberCount && r.selectedIsNoOp).length,
        occupiedOrders: allReviews.filter((r) => r.bypassedPick && r.memberCount && !r.selectedIsNoOp).length,
      },
      multiOptionPickReviews,
      multiOptionWithZeroRealChoice,
      reviewsWithNoOpOption,
      reviewsSelectingNoOp,
      reviewsWithDuplicateCanonicalOptions,
      acceptedRecipientOrdersTotal,
      acceptedPeopleTotal,
      tacticsOffered,
      tacticsSelected,
      neverOfferedTactics,
      neverSelectedTactics,
      acceptedTasks,
      acceptedMethods,
      neverUsedMethods,
      alternateOptionPairDiffs: pairStats,
      byRole: mapToRecord(byRole),
      byDrill: mapToRecord(byDrill),
      byEquipment: mapToRecord(byEquipment),
    },
    witnesses: {
      noOpChoiceExamples: allReviews.filter((r) => r.hasNoOpOption && !r.bypassedPick).slice(0, 5),
      oneOptionBypassExamples: allReviews.filter((r) => r.bypassedPick).slice(0, 5),
      duplicateCanonicalExamples: allReviews.filter((r) => r.hasDuplicateCanonical).slice(0, 5),
      sameNameDifferentBundleExamples: sameNameDifferentBundleExamples.slice(0, 5),
    },
    substitutions,
  };
}
