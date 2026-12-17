/**
 * PR #106 — Four Bells Missing Commands & Legal First-Move Alternatives Audit.
 *
 * Explains where command opportunities disappear on Four Bells (standard & mirrored),
 * distinguishes policy preference vs proposal generator vs execution/lock limits,
 * and tests forcing each legal tick-20 alternative separately (preserving the
 * ordinary recurrent transition and returning to greedy policy thereafter).
 *
 * Diagnostic-only: never modifies production simulation files or frozen weights.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints, zoneQuorum } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { digestState } from '../../packages/simulation-core/src/digest.js';
import { GENERAL_INITIAL_REVIEW } from '../../packages/simulation-core/src/v3/armyGeneral.js';
import { fairGeneralView } from '../../packages/simulation-core/src/v3/generalView.js';
import { allocationOptions } from '../../packages/simulation-core/src/v3/neural/options.js';
import { greedy, parseModel, type Sampler } from '../../packages/simulation-core/src/v3/neural/network.js';
import rawWeights from '../../packages/simulation-core/src/v3/neural/weights.json';

const actor = parseModel(rawWeights);
const WEIGHTS_PATH = fileURLToPath(
  new URL('../../packages/simulation-core/src/v3/neural/weights.json', import.meta.url),
);

export const BELLS_LAYOUTS = ['neon_four_bells_standard', 'neon_four_bells_mirrored'] as const;
export type BellsLayout = (typeof BELLS_LAYOUTS)[number];

export interface OpeningOptionDetail {
  optionIndex: number;
  id: string;
  key: string;
  goal: string;
  logit: number;
  assignments: Array<{
    groupId: string;
    post: number;
    x: number;
    z: number;
    task: string;
    locked: boolean;
  }>;
}

export interface BellsRunResult {
  layout: BellsLayout;
  seed: number;
  seat: ArmyId;
  forcedOptionIndex: number | null;
  forcedOptionKey: string;
  openingOptions: OpeningOptionDetail[];
  zoneCount: number;
  heldBackReservesAtStart: number;
  digest: string;
  comparisonDigest: string;
  reviewDigest: string;
  reviewTicks: number[];
  openingLocks: string[];
  openingMemory: string | null;
  choices: {
    tick: number;
    plans: readonly string[];
    logits: number[];
    greedy: number;
    selected: number;
    memory: string;
  }[];
  declined: { tick: number; group: string; reason: string }[];
  reviews: number;
  keepSoleOption: number;
  keepOverAlternatives: number;
  nonKeepChosen: number;
  proposalsDeclined: number;
  ordersAccepted: number;
  firstAcceptedTick: number | null;
  acceptedOrdersDigest: string;
  acceptedOrders: Array<{
    tick: number;
    groupId: string;
    task: string;
    post: number;
    x: number;
    z: number;
    movedMeters: number;
  }>;
  arrived: number;
  scoring: number;
  firstSustainedPresenceTick: number | null;
  endTick: number;
  winner: number;
  outcome: 'win' | 'draw' | 'loss';
  points: [number, number] | null;
  ownPoints: number;
  otherPoints: number;
  margin: number;
  reason: string;
}

export function getBellsWeightsSha256(): string {
  return createHash('sha256').update(readFileSync(WEIGHTS_PATH)).digest('hex');
}

function optionKeyFromGoal(id: string, goal: string, optionIndex: number): string {
  if (id === 'keep') return 'keep';
  if (id === 'align' && goal.toLowerCase().includes('near')) return 'align-near';
  if (id === 'align' && goal.toLowerCase().includes('far')) return 'align-far';
  if (id === 'concentrate') return 'concentrate';
  return `${id}-${optionIndex}`;
}

/** Run one Four Bells match, optionally forcing a specific option index at tick 20.
 *  When `useSampler` is false, runs the exact unmodified deployed greedy path. */
export function runBellsMatch(
  layout: BellsLayout,
  seed: number,
  seat: ArmyId,
  forcedOptionIndex: number | null = null,
  options?: { useSampler?: boolean; lockFormationIndices?: number[] },
): BellsRunResult {
  const useSampler = options?.useSampler ?? true;
  const game = loadGame(layout);
  assert(game?.mission?.engine === 'command-v1', `Unknown layout: ${layout}`);
  game.seed = seed;
  game.mission.generals = ['fair', 'fair'];
  game.mission.generals[seat] = 'neural-v1';

  let worldRef: BattleSimulation | null = null;
  const openingOptions: OpeningOptionDetail[] = [];
  let forcedOptionKey = forcedOptionIndex === null ? 'greedy' : `index-${forcedOptionIndex}`;
  let reviews = 0;
  let keepSoleOption = 0;
  let keepOverAlternatives = 0;
  let nonKeepChosen = 0;
  let proposalsDeclined = 0;
  let ordersAccepted = 0;
  let firstAcceptedTick: number | null = null;
  let arrived = 0;
  let scoring = 0;
  let firstSustainedPresenceTick: number | null = null;

  const reviewsObserved: unknown[] = [];
  const reviewTicks: number[] = [];
  let openingLocks: string[] = [];
  let openingMemory: string | null = null;
  const choices: BellsRunResult['choices'] = [];
  const declined: BellsRunResult['declined'] = [];
  assert(useSampler || forcedOptionIndex === null, 'A deployed game cannot force a plan');
  const acceptedOrders: Array<{
    tick: number;
    groupId: string;
    groupIndex: number;
    task: string;
    post: number;
    x: number;
    z: number;
    startX: number;
    startZ: number;
    movedMeters: number;
  }> = [];

  const sampler: Sampler = (side, tick, input, previous, plans) => {
    assert.equal(side, seat);

    const decision = greedy(actor, input, previous);

    const atOpening = tick === GENERAL_INITIAL_REVIEW;
    const selected = atOpening && forcedOptionIndex !== null ? forcedOptionIndex : decision.index;
    assert(
      Number.isSafeInteger(selected) && selected >= 0 && selected < plans.length,
      'Requested opening is unavailable',
    );
    choices.push({
      tick,
      plans,
      logits: [...decision.logits],
      greedy: decision.index,
      selected,
      memory: digestState(decision.memory),
    });
    if (atOpening && worldRef) {
      const state = worldRef.mission!.current;
      const view = fairGeneralView(worldRef, side);
      const extra = allocationOptions(worldRef, state, view, true);
      // Map plans[0] = keep, plans[1..] = extra (or basic + extra).
      // Identify each option stably by its goal and assignments.
      let extraIdx = 0;
      for (let i = 0; i < plans.length; i++) {
        const pid = plans[i];
        if (pid === 'keep') {
          openingOptions.push({
            optionIndex: i,
            id: 'keep',
            key: 'keep',
            goal: 'Maintain current board allocation',
            logit: Number(decision.logits[i].toFixed(6)),
            assignments: [],
          });
        } else if (extra[extraIdx] && extra[extraIdx].id === pid) {
          const opt = extra[extraIdx++];
          openingOptions.push({
            optionIndex: i,
            id: opt.id,
            key: optionKeyFromGoal(opt.id, opt.goal, i),
            goal: opt.goal,
            logit: Number(decision.logits[i].toFixed(6)),
            assignments: opt.assignments.map((a) => ({
              groupId: a.groupId,
              post: a.post,
              x: Number(a.x.toFixed(2)),
              z: Number(a.z.toFixed(2)),
              task: a.task,
              locked: state.groups[a.groupIndex].lock !== null,
            })),
          });
        } else {
          openingOptions.push({
            optionIndex: i,
            id: pid,
            key: `${pid}-${i}`,
            goal: pid,
            logit: Number(decision.logits[i].toFixed(6)),
            assignments: [],
          });
        }
      }

      if (forcedOptionIndex !== null) {
        forcedOptionKey = openingOptions[selected].key;
        // Preserve ordinary recurrent transition (decision.memory) and logits.
        return {
          index: selected,
          memory: decision.memory,
          logits: decision.logits,
        };
      }
    }

    return decision;
  };

  const world = new BattleSimulation(game, false, undefined, useSampler ? sampler : undefined);
  worldRef = world;
  const state = world.mission!.current;
  const score = state.score;
  const zoneCount = score.zones.length;
  const heldBackReservesAtStart = world.formations.filter(
    (f) => f.armyId === seat && !state.groups[f.index].released,
  ).length;

  if (options?.lockFormationIndices?.length) {
    for (const idx of options.lockFormationIndices) {
      world.mission!.queue(world, idx, 'hold');
    }
  }

  const pending = new Map<
    number,
    { tick: number; post: number; present: number; leading: number; arrived: boolean }
  >();
  const limit = game.mission.seconds * 20;

  while (world.winnerArmyId < 0 && world.tick < limit) {
    world.step();
    const rec = state.generalDecision?.sides[seat];
    if (rec?.lastReviewTick === world.tick) {
      assert(!rec.neuralFallback, 'Unexpected neural fallback');
      reviews++;
      reviewTicks.push(world.tick);
      const { neuralFingerprint, ...review } = rec;
      assert(neuralFingerprint && (neuralFingerprint === 'offline') === useSampler);
      reviewsObserved.push(digestState(review));
      const hadChoices = Boolean(rec.neuralProposal && rec.neuralProposal.count > 1);
      if (useSampler) assert.equal(hadChoices, choices.at(-1)?.tick === world.tick);
      if (world.tick === GENERAL_INITIAL_REVIEW) {
        openingMemory = rec.neuralMemory ? digestState(rec.neuralMemory) : null;
        openingLocks = world.formations
          .filter((f) => f.armyId === seat && state.groups[f.index].lock)
          .map((f) => f.id);
        if (!hadChoices && forcedOptionIndex !== null) forcedOptionKey = 'unavailable';
      }
      if (!hadChoices) {
        keepSoleOption++;
      } else if (
        useSampler
          ? choices.at(-1)!.plans[choices.at(-1)!.selected] === 'keep'
          : rec.planId === 'keep' && rec.neuralProposal!.goal === rec.goal
      ) {
        keepOverAlternatives++;
      } else {
        nonKeepChosen++;
      }
      for (const r of rec.recipients) {
        if (!r.accepted) {
          proposalsDeclined++;
          declined.push({ tick: world.tick, group: r.groupId, reason: r.reason });
          continue;
        }
        ordersAccepted++;
        if (firstAcceptedTick === null) firstAcceptedTick = world.tick;
        const f = world.formations[r.groupIndex];
        const g = state.groups[r.groupIndex];
        acceptedOrders.push({
          tick: world.tick,
          groupId: r.groupId,
          groupIndex: r.groupIndex,
          task: r.task,
          post: r.post,
          x: g.goalX,
          z: g.goalZ,
          startX: f.centroidX,
          startZ: f.centroidZ,
          movedMeters: -1,
        });
        if (score.controlTicks && (r.task === 'secure' || r.task === 'relieve' || r.task === 'wing')) {
          if (!g.field!.inside) {
            pending.set(r.groupIndex, {
              tick: world.tick,
              post: r.post,
              present: 0,
              leading: 0,
              arrived: false,
            });
          }
        }
      }
    }

    // Track actual displacement of groups that accepted orders (measured 100 ticks after order or at end).
    for (const o of acceptedOrders) {
      if (world.tick === o.tick + 100) {
        const f = world.formations[o.groupIndex];
        o.movedMeters = Number(Math.hypot(f.centroidX - o.startX, f.centroidZ - o.startZ).toFixed(2));
      }
    }

    for (const [idx, job] of pending) {
      const f = world.formations[idx];
      const g = state.groups[idx];
      if (
        f.isRouting ||
        !f.aliveCount ||
        g.post !== job.post ||
        g.assignedAt !== job.tick ||
        g.lock ||
        (g.rally && g.rally.phase !== 'none')
      ) {
        pending.delete(idx);
        continue;
      }
      if (job.tick === world.tick) continue;
      const here = g.field!.inside >= Math.min(zoneQuorum(score), Math.ceil(f.initialCount / 5));
      job.present = here ? job.present + 1 : 0;
      job.leading = here && score.zones[job.post].leader === f.armyId ? job.leading + 1 : 0;
      if (!job.arrived && job.present >= 20) {
        arrived++;
        job.arrived = true;
        if (firstSustainedPresenceTick === null) firstSustainedPresenceTick = world.tick;
      }
      if (job.leading >= 20) {
        scoring++;
        pending.delete(idx);
      }
    }
  }

  // Finalize movedMeters for any orders issued within 100 ticks of match end.
  for (const o of acceptedOrders) {
    if (o.movedMeters < 0) {
      const f = world.formations[o.groupIndex];
      o.movedMeters = Number(Math.hypot(f.centroidX - o.startX, f.centroidZ - o.startZ).toFixed(2));
    }
  }

  assert(world.winnerArmyId >= 0, 'Expected official result by deadline');
  const pts = score.controlTicks ? (controlPoints(score.controlTicks) as [number, number]) : null;
  const ownPoints = pts ? pts[seat] : world.winnerArmyId === seat ? 1 : 0;
  const otherPoints = pts ? pts[1 - seat] : world.winnerArmyId === 1 - seat ? 1 : 0;
  const outcome: 'win' | 'draw' | 'loss' =
    world.winnerArmyId === seat ? 'win' : world.winnerArmyId === 1 - seat ? 'loss' : 'draw';

  const compactOrders = acceptedOrders.map(({ tick, groupId, task, post, x, z, movedMeters }) => ({
    tick,
    groupId,
    task,
    post,
    x,
    z,
    movedMeters,
  }));

  // The offline marker is intentionally incompatible with a playable save.
  // Only strip that tag in a copy. Compare the rest of the entire engine state.
  const snapshot = world.captureSnapshot();
  const side = snapshot.mission!.generalDecision!.sides[seat];
  assert(side.neuralFingerprint && (side.neuralFingerprint === 'offline') === useSampler);
  delete side.neuralFingerprint;
  const comparisonDigest = digestState({
    scenario: world.scenario,
    maxHp: world.maxHp,
    snapshot,
    formations: world.formations,
  });
  return {
    digest: world.getStateDigest(),
    comparisonDigest,
    reviewDigest: digestState(reviewsObserved),
    reviewTicks,
    openingLocks,
    openingMemory,
    choices,
    declined,
    layout,
    seed,
    seat,
    forcedOptionIndex,
    forcedOptionKey,
    openingOptions,
    zoneCount,
    heldBackReservesAtStart,
    reviews,
    keepSoleOption,
    keepOverAlternatives,
    nonKeepChosen,
    proposalsDeclined,
    ordersAccepted,
    firstAcceptedTick,
    acceptedOrdersDigest: digestState(
      compactOrders.map(({ tick, groupId, task, post, x, z }) => [tick, groupId, task, post, x, z]),
    ),
    acceptedOrders: compactOrders,
    arrived,
    scoring,
    firstSustainedPresenceTick,
    endTick: world.tick,
    winner: world.winnerArmyId,
    outcome,
    points: pts,
    ownPoints,
    otherPoints,
    margin: ownPoints - otherPoints,
    reason: score.reason ?? '',
  };
}

export interface BellsNegativeControlResult {
  layout: BellsLayout;
  seed: number;
  seat: ArmyId;
  lockedOneGroupId: string;
  lockedOneNeverAccepted: boolean;
  allLockedHadZeroAlternatives: boolean;
  allLockedAcceptedZeroOrders: boolean;
}

export function runBellsNegativeControl(
  layout: BellsLayout = 'neon_four_bells_standard',
  seed = 15300000,
  seat: ArmyId = 0,
): BellsNegativeControlResult {
  const probe = new BattleSimulation(loadGame(layout)!);
  const ownIndices = probe.formations.filter((f) => f.armyId === seat).map((f) => f.index);
  assert(ownIndices.length > 0);
  const lockedOneIdx = ownIndices[0];
  const lockedOneGroupId = probe.formations[lockedOneIdx].id;

  // Control A: Lock one own formation, then force align-near (index 1).
  const oneLocked = runBellsMatch(layout, seed, seat, 1, { lockFormationIndices: [lockedOneIdx] });
  assert.deepEqual(oneLocked.openingLocks, [lockedOneGroupId]);
  assert.equal(oneLocked.forcedOptionKey, 'align-near');
  assert(oneLocked.ordersAccepted > 0);
  assert(
    oneLocked.openingOptions.every((opt) => opt.assignments.every((a) => a.groupId !== lockedOneGroupId)),
  );
  const lockedOneNeverAccepted = !oneLocked.acceptedOrders.some((o) => o.groupId === lockedOneGroupId);

  // Control B: Lock ALL own formations before tick 20 -> zero legal opening alternatives exist.
  const allLocked = runBellsMatch(layout, seed, seat, 1, { lockFormationIndices: ownIndices });

  assert.equal(allLocked.openingLocks.length, ownIndices.length);
  assert.equal(allLocked.forcedOptionKey, 'unavailable');
  assert.equal(allLocked.keepSoleOption, allLocked.reviews);
  return {
    layout,
    seed,
    seat,
    lockedOneGroupId,
    lockedOneNeverAccepted,
    allLockedHadZeroAlternatives: allLocked.openingOptions.length <= 1,
    allLockedAcceptedZeroOrders: allLocked.ordersAccepted === 0,
  };
}
