/**
 * PR #103 — Neural General Policy Input & Observation Boundary Audit.
 *
 * Audits what actually reaches the recurrent policy across:
 *   - report delivery (absent, in-transit, delivered, exact expiry boundary 119 vs 120)
 *   - dispatch staleness (in-transit, delivered, expired >180, locked source, reassigned source, other-side)
 *   - hidden enemy movement away from authorized observers
 *   - both seats (side 0 and side 1) on an 80-person game (Salt Plain) and Market District
 *   - controls: same-world duplicate, positive delivered report, intentionally leaky offline observer
 *   - boundary parity after checkpoint recovery and portable replay
 *
 * Diagnostic-only: never modifies production simulation files or frozen weights.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  BattleSimulation,
  digestState,
  unpackFormationIdx,
  type Situation,
} from '@battlelab/simulation-core';
import { MAX_DISPATCH_AGE } from '../../packages/simulation-core/src/v3/fieldState.js';
import type { ArmyId, ScenarioV1 } from '@battlelab/scenario-schema';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { generalView } from '../../packages/simulation-core/src/v3/generalView.js';
import { MEMORY_TICKS } from '../../packages/simulation-core/src/v3/knowledge.js';
import assert from 'node:assert/strict';
import { parseScenarioJson, serializeScenario } from '@battlelab/scenario-schema';
import {
  GENERAL_INITIAL_REVIEW,
  GENERAL_REVIEW_INTERVAL,
} from '../../packages/simulation-core/src/v3/armyGeneral.js';
import {
  greedy,
  parseModel,
  type Observation,
  type Sampler,
} from '../../packages/simulation-core/src/v3/neural/network.js';
import weights from '../../packages/simulation-core/src/v3/neural/weights.json';

const model = parseModel(weights);
const WEIGHTS_PATH = fileURLToPath(
  new URL('../../packages/simulation-core/src/v3/neural/weights.json', import.meta.url),
);

export const AUDIT_BOARDS = [
  { id: 'neon_salt_plain_standard', label: 'Salt Plain (80-person)' },
  { id: 'v3_district', label: 'Market District' },
] as const;

export type AuditBoardId = (typeof AUDIT_BOARDS)[number]['id'];

export interface PolicyRecord {
  side: ArmyId;
  tick: number;
  plans: string[];
  groupRowCount: number;
  planRowCount: number;
  featuresDigest: string;
  contextDigest: string;
  groupsDigest: string;
  plansDigest: string;
  memoryInDigest: string;
  memoryOutDigest: string;
  logitsDigest: string;
  chosenIndex: number;
  chosenPlanId: string;
  chosenScore: number;
  acceptedRecipients: string[];
  acceptedOrders: [string, string, number, number, number, string][];
  executedPlan: string;
}

export function getWeightsSha256(): string {
  return createHash('sha256').update(readFileSync(WEIGHTS_PATH)).digest('hex');
}

export function buildSetup(boardId: AuditBoardId, side: ArmyId, seed = 15000000): ScenarioV1 {
  const setup = loadGame(boardId);
  if (!setup || !setup.mission) {
    throw new Error(`Unknown board or missing mission: ${boardId}`);
  }
  setup.seed = seed;
  setup.mission.generals = side === 0 ? ['neural-v1', 'fair'] : ['fair', 'neural-v1'];
  return setup;
}

function makeRecorder(targetSide: ArmyId) {
  const records: PolicyRecord[] = [];
  let pendingIndex: number | null = null;

  const sampler: Sampler = (side, tick, input, memory, plans) => {
    const selected = greedy(model, input, memory);
    if (side === targetSide) {
      records.push({
        side,
        tick,
        plans: [...plans],
        groupRowCount: input.groups.length,
        planRowCount: input.plans.length,
        featuresDigest: digestState(input),
        contextDigest: digestState(input.context),
        groupsDigest: digestState(input.groups),
        plansDigest: digestState(input.plans),
        memoryInDigest: digestState(memory),
        memoryOutDigest: digestState(selected.memory),
        logitsDigest: digestState(selected.logits),
        chosenIndex: selected.index,
        chosenPlanId: plans[selected.index] ?? '',
        chosenScore: Number(selected.logits[selected.index]?.toFixed(6) ?? 0),
        acceptedRecipients: [],
        acceptedOrders: [],
        executedPlan: '',
      });
      pendingIndex = records.length - 1;
    }
    return selected;
  };

  const finalizeTick = (world: BattleSimulation) => {
    if (pendingIndex === null) return;
    const rec = records[pendingIndex];
    pendingIndex = null;
    const state = world.mission!.current;
    const decision = state.generalDecision!.sides[targetSide];
    assert.equal(decision.lastReviewTick, rec.tick);
    assert.equal(decision.neuralFallback, false);
    assert.equal(decision.neuralProposal?.count, rec.planRowCount);
    assert.equal(rec.memoryOutDigest, digestState(decision.neuralMemory));
    rec.executedPlan = decision.planId;
    for (const r of decision.recipients) {
      if (!r.accepted) continue;
      const g = state.groups[r.groupIndex];
      assert.equal(world.formations[r.groupIndex].id, r.groupId);
      assert.equal(g.lock, null);
      rec.acceptedRecipients.push(r.groupId);
      rec.acceptedOrders.push([
        r.groupId,
        r.task,
        r.post,
        g.goalX,
        g.goalZ,
        world.formations[g.field!.order.partner]?.id ?? '',
      ]);
    }
  };

  return { records, sampler, finalizeTick };
}

function stepTo(
  world: BattleSimulation,
  targetTick: number,
  finalizeTick: (w: BattleSimulation) => void,
): void {
  while (world.tick < targetTick && world.winnerArmyId < 0) {
    world.step();
    finalizeTick(world);
  }
}

function findFirstReviewTick(boardId: AuditBoardId, side: ArmyId, seed: number): number {
  const setup = buildSetup(boardId, side, seed);
  const { records, sampler, finalizeTick } = makeRecorder(side);
  const world = new BattleSimulation(setup, false, undefined, sampler);
  while (world.tick < 200 && world.winnerArmyId === -1 && records.length === 0) {
    world.step();
    finalizeTick(world);
  }
  if (records.length === 0) {
    throw new Error(`No neural review observed within 200 ticks for ${boardId} side ${side}`);
  }
  return records[0].tick;
}

function ownFormationIndex(world: BattleSimulation, side: ArmyId): number {
  const f = world.formations.find(
    (form) =>
      form.armyId === side &&
      form.aliveCount > 0 &&
      !form.isRouting &&
      world.mission!.current.groups[form.index].released,
  );
  if (f) return f.index;
  const fallback = world.formations.find((form) => form.armyId === side && form.aliveCount > 0);
  if (!fallback) throw new Error(`No own formation for side ${side}`);
  return fallback.index;
}

function shiftHiddenEnemyFormation(
  world: BattleSimulation,
  side: ArmyId,
): {
  movedFormationId: string;
  dx: number;
  dz: number;
  minFriendlyDistance: number;
} {
  const ownForms = world.formations.filter((f) => f.armyId === side && f.aliveCount > 0);
  const enemyForms = world.formations.filter((f) => f.armyId !== side && f.aliveCount > 0);
  assert(ownForms.length && enemyForms.length);
  const poses = world.kinematicsA;
  const eyes: [number, number][] = [];
  for (const f of ownForms) {
    eyes.push([f.centroidX, f.centroidZ]);
    for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++)
      eyes.push([poses[i * 4], poses[i * 4 + 1]]);
  }
  // Pick the most remote banner, then check every member against each eye.
  const distance = (x: number, z: number) =>
    ownForms.reduce((best, f) => Math.min(best, Math.hypot(f.centroidX - x, f.centroidZ - z)), Infinity);
  const bestEnemy = enemyForms.sort(
    (x, y) => distance(y.centroidX, y.centroidZ) - distance(x.centroidX, x.centroidZ),
  )[0];
  const dx = bestEnemy.centroidX > 0 ? -4 : 4;
  const dz = bestEnemy.centroidZ > 0 ? -2 : 2;
  let closest = Infinity;
  for (let i = bestEnemy.startAgentIdx; i < bestEnemy.startAgentIdx + bestEnemy.initialCount; i++) {
    for (const [ex, ez] of eyes)
      for (const moved of [0, 1]) {
        const x = poses[i * 4] + moved * dx - ex,
          z = poses[i * 4 + 1] + moved * dz - ez;
        closest = Math.min(closest, x * x + z * z);
      }
  }
  const bestMinDist = Math.sqrt(closest);
  assert(bestMinDist > 70, 'Hidden probe must remain out of sight before and after moving');
  bestEnemy.centroidX += dx;
  bestEnemy.centroidZ += dz;
  const a = world.kinematicsA;
  for (let i = 0; i < world.agentCount; i++) {
    if (unpackFormationIdx(world.identityPacked[i]) === bestEnemy.index) {
      a[4 * i] += dx;
      a[4 * i + 1] += dz;
    }
  }
  world.grid.rebuild(world.kinematicsA, world.identityPacked, world.agentCount, world.mission?.carried);

  return {
    movedFormationId: bestEnemy.id,
    dx,
    dz,
    minFriendlyDistance: Number(bestMinDist.toFixed(2)),
  };
}

// Both probes fork a common, unmodified prefix two ticks before a real
// inference. After a reserve release the first such review can be past 500.
function read(w: BattleSimulation) {
  const parsed = parseScenarioJson(serializeScenario(w.scenario));
  assert(parsed.ok && parsed.value, parsed.errors.join(', '));
  return parsed.value;
}
// A portable scenario contains the setup and order tape, never synthetic
// injections. Fork those only after playing back the identical prefix.
function replayStart(setup: ScenarioV1) {
  const parsed = parseScenarioJson(serializeScenario(setup));
  assert(parsed.ok && parsed.value, parsed.errors.join(', '));
  return new BattleSimulation(parsed.value);
}
function boundaryChoice(w: BattleSimulation, side: ArmyId, tick: number) {
  assert.equal(w.tick, tick - 1);
  const resumed = new BattleSimulation(read(w));
  resumed.resumeMission(w.captureSnapshot());
  const direct = decisionAt(w, side);
  const recovered = decisionAt(resumed, side);
  assert.deepEqual(recovered, direct, 'Input, state or accepted orders changed on recovery');
  return direct;
}

type Snapshot = ReturnType<BattleSimulation['captureSnapshot']>;
const boundaries = new Map<string, { tick: number; snap: Snapshot }>();
function laterChoice(id: AuditBoardId, side: ArmyId, seed: number) {
  const key = JSON.stringify([id, side, seed]);
  const cached = boundaries.get(key);
  if (cached) return cached;
  const w = new BattleSimulation(buildSetup(id, side, seed), false);
  for (
    let tick = GENERAL_INITIAL_REVIEW;
    tick <= 2020 && w.winnerArmyId < 0;
    tick += GENERAL_REVIEW_INTERVAL
  ) {
    stepTo(w, tick - 2, () => {});
    const snap = w.captureSnapshot();
    stepTo(w, tick, () => {});
    const d = w.mission!.current.generalDecision?.sides[side];
    if (
      tick > Math.max(MEMORY_TICKS, MAX_DISPATCH_AGE) &&
      d?.lastReviewTick === tick &&
      d.neuralProposal &&
      !d.neuralFallback
    ) {
      const replay = replayStart(buildSetup(id, side, seed));
      stepTo(replay, tick - 2, () => {});
      assert.equal(digestState(replay.captureSnapshot()), digestState(snap), 'Portable prefix changed');
      const result = { tick, snap: replay.captureSnapshot() };
      if (boundaries.size >= 4) boundaries.clear();
      boundaries.set(key, result);
      return result;
    }
  }
  throw new Error('No later choice available on ' + key);
}

export interface ReportLifecycleResult {
  boardId: AuditBoardId;
  side: ArmyId;
  firstReviewTick: number;
  expiryReviewTick: number;
  cleanMatchesInTransit: boolean;
  deliveredChangesFeatures: boolean;
  deliveredChangesLogits: boolean;
  deliveredChangesMemory: boolean;
  expiredMatchesCleanAtBoundary: boolean;
  almostExpiredStillDelivered: boolean;
  clean: PolicyRecord;
  inTransit: PolicyRecord;
  delivered: PolicyRecord;
}

export function auditReportLifecycle(
  boardId: AuditBoardId,
  side: ArmyId,
  seed = 15000000,
): ReportLifecycleResult {
  const reviewTick = findFirstReviewTick(boardId, side, seed);

  const runWithPending = (pendingTick: number | null, received: number | null, stopTick: number) => {
    const setup = buildSetup(boardId, side, seed);
    const world = replayStart(setup);
    const source = ownFormationIndex(world, side);
    if (pendingTick !== null && received !== null) {
      world.mission!.current.pendingReports[side] = {
        army: side,
        source,
        post: 0,
        tick: pendingTick,
        received,
        x: 4,
        z: 8,
        front: { x: 4, z: 8, span: 15, facing: 0, engaged: false },
      };
    }
    stepTo(world, stopTick - 1, () => {});
    return boundaryChoice(world, side, stopTick);
  };

  const clean = runWithPending(null, null, reviewTick);
  const inTransit = runWithPending(0, reviewTick + 1, reviewTick);
  const delivered = runWithPending(0, reviewTick, reviewTick);

  const { tick: expiryTick, snap } = laterChoice(boardId, side, seed);
  // Run up to expiryTick - 1 cleanly, then inject reports right before expiryTick
  // so no earlier reviews are perturbed and we isolate the exact expiry boundary.
  const runAtExpiry = (obsTick: number | null) => {
    const setup = buildSetup(boardId, side, seed);
    const world = replayStart(setup);
    world.resumeMission(snap);
    stepTo(world, expiryTick - 1, () => {});
    // Clear any organically generated reports right before the boundary test.
    world.mission!.current.reports[side] = null;
    world.mission!.current.pendingReports[side] = null;
    if (obsTick !== null) {
      world.mission!.current.pendingReports[side] = {
        army: side,
        source: ownFormationIndex(world, side),
        post: 0,
        tick: obsTick,
        received: expiryTick,
        x: 4,
        z: 8,
        front: { x: 4, z: 8, span: 15, facing: 0, engaged: false },
      };
    }
    return boundaryChoice(world, side, expiryTick);
  };

  const cleanAtExpiry = runAtExpiry(null);
  const expiredAtBoundary = runAtExpiry(expiryTick - MEMORY_TICKS); // age === 120 -> expired
  const freshBeforeBoundary = runAtExpiry(expiryTick - (MEMORY_TICKS - 1)); // age === 119 -> delivered

  return {
    boardId,
    side,
    firstReviewTick: reviewTick,
    expiryReviewTick: expiryTick,
    cleanMatchesInTransit: digestState(clean) === digestState(inTransit),
    deliveredChangesFeatures: clean.featuresDigest !== delivered.featuresDigest,
    deliveredChangesLogits: clean.logitsDigest !== delivered.logitsDigest,
    deliveredChangesMemory: clean.memoryOutDigest !== delivered.memoryOutDigest,
    expiredMatchesCleanAtBoundary: digestState(cleanAtExpiry) === digestState(expiredAtBoundary),
    almostExpiredStillDelivered: cleanAtExpiry.featuresDigest !== freshBeforeBoundary.featuresDigest,
    clean,
    inTransit,
    delivered,
  };
}

export interface DispatchStalenessResult {
  boardId: AuditBoardId;
  side: ArmyId;
  reviewTick: number;
  inTransitMatchesClean: boolean;
  deliveredChangesFeatures: boolean;
  atLimitChangesFeatures: boolean;
  expiredMatchesClean: boolean;
  staleAfterLockMatchesLockedClean: boolean;
  staleAfterReassignmentMatchesClean: boolean;
  otherSideDispatchMatchesClean: boolean;
}

export function auditDispatchStaleness(
  boardId: AuditBoardId,
  side: ArmyId,
  seed = 15000000,
): DispatchStalenessResult {
  const { tick: reviewTick, snap } = laterChoice(boardId, side, seed);
  const makeDispatch = (source: number, post: number, observed: number, arrives: number): Situation => ({
    source,
    post,
    cause: 'pressure',
    observed,
    arrives,
    x: 2,
    z: 2,
    strength: 12,
    losses: 0,
    eventTick: observed,
  });

  const runCase = (
    mode:
      | 'clean'
      | 'in-transit'
      | 'delivered'
      | 'at-limit'
      | 'expired'
      | 'locked-clean'
      | 'stale-lock'
      | 'reassigned-clean'
      | 'stale-reassigned'
      | 'other-side',
  ) => {
    const setup = buildSetup(boardId, side, seed);
    const world = replayStart(setup);
    world.resumeMission(snap);

    const state = world.mission!.current;
    const cmd = state.command!;
    const ownForms = world.formations.filter((f) => f.armyId === side && f.aliveCount > 0 && !f.isRouting);
    const source = ownForms.find(
      (f) =>
        !state.groups[f.index].lock &&
        state.groups[f.index].field!.order.tick <= reviewTick - (MAX_DISPATCH_AGE + 1),
    );
    assert(source, 'Need a current assignment old enough to test dispatch age alone');
    const ownIdx = source.index;
    const anchorIdx = ownForms.find((f) => f.index !== ownIdx)?.index ?? ownIdx;
    const ownGroup = state.groups[ownIdx];
    const anchorGroup = state.groups[anchorIdx];
    const otherIdx = ownFormationIndex(world, (1 - side) as ArmyId);
    const observed = Math.max(ownGroup.field!.order.tick, reviewTick - 10);

    if (mode === 'locked-clean' || mode === 'stale-lock') {
      assert(world.mission!.queue(world, ownIdx, 'hold'));
    }

    stepTo(world, reviewTick - 1, () => {});
    if (mode === 'locked-clean' || mode === 'stale-lock') assert.equal(ownGroup.lock, 'hold');
    cmd.dispatches = [];
    if (anchorIdx !== ownIdx) {
      const anchorObs = Math.max(anchorGroup.field!.order.tick, reviewTick - 10);
      cmd.dispatches.push(makeDispatch(anchorIdx, anchorGroup.post, anchorObs, reviewTick));
    }

    if (mode === 'in-transit') {
      cmd.dispatches.push(makeDispatch(ownIdx, ownGroup.post, observed, reviewTick + 1));
    } else if (mode === 'delivered') {
      cmd.dispatches.push(makeDispatch(ownIdx, ownGroup.post, observed, reviewTick));
    } else if (mode === 'at-limit') {
      cmd.dispatches.push(makeDispatch(ownIdx, ownGroup.post, reviewTick - MAX_DISPATCH_AGE, reviewTick));
    } else if (mode === 'expired') {
      cmd.dispatches.push(
        makeDispatch(ownIdx, ownGroup.post, reviewTick - (MAX_DISPATCH_AGE + 1), reviewTick),
      );
    } else if (mode === 'stale-lock') {
      cmd.dispatches.push(makeDispatch(ownIdx, ownGroup.post, observed, reviewTick));
    } else if (mode === 'reassigned-clean') {
      ownGroup.field!.order.tick = observed + 1;
    } else if (mode === 'stale-reassigned') {
      ownGroup.field!.order.tick = observed + 1;
      cmd.dispatches.push(makeDispatch(ownIdx, ownGroup.post, observed, reviewTick));
    } else if (mode === 'other-side') {
      const otherGroup = state.groups[otherIdx];
      cmd.dispatches.push(makeDispatch(otherIdx, otherGroup.post, reviewTick - 5, reviewTick));
    }

    return boundaryChoice(world, side, reviewTick);
  };

  const clean = runCase('clean');
  const inTransit = runCase('in-transit');
  const delivered = runCase('delivered');
  const atLimit = runCase('at-limit');
  const expired = runCase('expired');
  const lockedClean = runCase('locked-clean');
  const staleLock = runCase('stale-lock');
  const reassignedClean = runCase('reassigned-clean');
  const staleReassigned = runCase('stale-reassigned');
  const otherSide = runCase('other-side');

  return {
    boardId,
    side,
    reviewTick,
    inTransitMatchesClean: digestState(clean) === digestState(inTransit),
    deliveredChangesFeatures: clean.featuresDigest !== delivered.featuresDigest,
    atLimitChangesFeatures: clean.featuresDigest !== atLimit.featuresDigest,
    expiredMatchesClean: digestState(clean) === digestState(expired),
    staleAfterLockMatchesLockedClean: digestState(lockedClean) === digestState(staleLock),
    staleAfterReassignmentMatchesClean: digestState(reassignedClean) === digestState(staleReassigned),
    otherSideDispatchMatchesClean: digestState(clean) === digestState(otherSide),
  };
}

export interface HiddenEnemyMovementResult {
  boardId: AuditBoardId;
  side: ArmyId;
  reviewTick: number;
  movedFormationId: string;
  minFriendlyDistance: number;
  policyInvariant: boolean;
  leakyObserverCaughtLeak: boolean;
  baselineDigest: string;
  perturbedDigest: string;
}

export function auditHiddenEnemyMovement(
  boardId: AuditBoardId,
  side: ArmyId,
  seed = 15000000,
): HiddenEnemyMovementResult {
  const reviewTick = findFirstReviewTick(boardId, side, seed);

  const run = (perturb: boolean) => {
    const setup = buildSetup(boardId, side, seed);
    const { records, sampler, finalizeTick } = makeRecorder(side);
    let leakyFeaturesDigest = '';
    let worldRef: BattleSimulation | null = null;

    const wrappedSampler: Sampler = (s, t, input, memory, plans) => {
      if (s === side && worldRef) {
        // Intentionally leaky offline observer: reads full-board generalView (unauthorized live enemy coords)
        // and computes a feature vector that includes enemy centroid coordinates directly.
        const full = generalView(worldRef, s);
        const hiddenEnemies = full.groups
          .filter((g) => g.relation === 'other')
          .map((g) => [g.id, Number(g.x.toFixed(3)), Number(g.z.toFixed(3)), g.people]);
        const leakyObs: Observation = {
          context: [...input.context, full.other.present],
          groups: input.groups,
          plans: input.plans,
        };
        leakyFeaturesDigest = digestState({ leakyObs, hiddenEnemies });
      }
      return sampler(s, t, input, memory, plans);
    };

    const world = new BattleSimulation(setup, false, undefined, wrappedSampler);
    worldRef = world;
    stepTo(world, reviewTick - 1, finalizeTick);
    let moveInfo = { movedFormationId: '', dx: 0, dz: 0, minFriendlyDistance: 0 };
    if (perturb) {
      moveInfo = shiftHiddenEnemyFormation(world, side);
    }
    stepTo(world, reviewTick, finalizeTick);
    const rec = records.find((r) => r.tick === reviewTick);
    if (!rec) throw new Error(`Missing review at tick ${reviewTick}`);
    return { rec, leakyFeaturesDigest, moveInfo };
  };

  const baseline = run(false);
  const perturbed = run(true);

  return {
    boardId,
    side,
    reviewTick,
    movedFormationId: perturbed.moveInfo.movedFormationId,
    minFriendlyDistance: perturbed.moveInfo.minFriendlyDistance,
    policyInvariant: digestState(baseline.rec) === digestState(perturbed.rec),
    leakyObserverCaughtLeak: baseline.leakyFeaturesDigest !== perturbed.leakyFeaturesDigest,
    baselineDigest: digestState(baseline.rec),
    perturbedDigest: digestState(perturbed.rec),
  };
}

// Compare the deployed controller to a separate, one-tick offline reproduction.
// The runtime forbids samplers on a recorded game. Its fingerprint necessarily
// differs from 'offline', so compare every other decision field individually.
function decisionAt(w: BattleSimulation, side: ArmyId) {
  const snap = w.captureSnapshot();
  w.step();
  const d = w.mission!.current.generalDecision!.sides[side];
  assert.equal(d.lastReviewTick, w.tick);
  assert.equal(d.neuralFallback, false);
  assert(d.neuralProposal, 'Expected a genuine decision');
  const rec = makeRecorder(side);
  const shadow = new BattleSimulation(w.scenario, false, undefined, rec.sampler);
  shadow.restoreSnapshot(snap);
  shadow.step();
  rec.finalizeTick(shadow);
  const observed = shadow.mission!.current.generalDecision!.sides[side];
  assert.equal(observed.neuralFingerprint, 'offline');
  assert(d.neuralFingerprint && d.neuralFingerprint !== 'offline');
  assert.deepEqual({ ...observed, neuralFingerprint: d.neuralFingerprint }, d);
  assert.equal(rec.records.length, 1);
  return rec.records[0];
}

export function auditRecoveryAndReplayBoundaries(boardId: AuditBoardId, side: ArmyId, seed = 15000000) {
  const checkpointTick = 100;
  const setup = () => buildSetup(boardId, side, seed);
  // At the first review all observers are far away. Fail if this condition,
  // the movement or the decision is missing. No comparison of two empty logs.
  const early = new BattleSimulation(setup());
  stepTo(early, GENERAL_INITIAL_REVIEW - 1, () => {});
  const initial = early.captureSnapshot();
  const hidden = (shift: boolean) => {
    const w = new BattleSimulation(read(early));
    w.resumeMission(initial);
    const move = shift ? shiftHiddenEnemyFormation(w, side) : undefined;
    const choice = decisionAt(w, side);
    return { move, choice };
  };
  const clean = hidden(false);
  const changed = hidden(true);
  assert(changed.move);
  const postRecoveryHiddenMoveInvariant = digestState(clean.choice) === digestState(changed.choice);

  // Reproduce a real interactive order (including delivery) before persisting
  // a nonempty GRU state. Check both a replay from tick 0 and an in-place seek.
  function withLock() {
    const w = new BattleSimulation(setup());
    stepTo(w, 50, () => {});
    const i = ownFormationIndex(w, side);
    assert(w.mission!.queue(w, i, 'hold'));
    stepTo(w, checkpointTick, () => {});
    assert.equal(w.tick, checkpointTick);
    assert.equal(w.mission!.current.groups[i].lock, 'hold');
    assert(w.mission!.current.generalDecision!.sides[side].neuralMemory?.length);
    return w;
  }
  const live = withLock();
  const snap = live.captureSnapshot();
  const checkpoint = live.getStateDigest();
  const liveRead = read(live);
  // Determine the next choice from actual play with the hold in place.
  const dup = withLock();
  assert.equal(dup.getStateDigest(), checkpoint);
  let choiceTick = 0;
  while (dup.tick < 2020 && dup.winnerArmyId < 0) {
    dup.step();
    const d = dup.mission!.current.generalDecision!.sides[side];
    if (d.lastReviewTick === dup.tick && d.neuralProposal) {
      choiceTick = dup.tick;
      break;
    }
  }
  assert(choiceTick > checkpointTick, 'No post-checkpoint choice before tick 2021');
  const endTick = choiceTick + 20;
  stepTo(dup, endTick, () => {});
  function finish(w: BattleSimulation) {
    assert.equal(w.getStateDigest(), checkpoint, 'Checkpoint mismatch');
    stepTo(w, choiceTick - 1, () => {});
    const choice = decisionAt(w, side);
    stepTo(w, endTick, () => {});
    assert.equal(w.tick, endTick);
    return { choice, final: w.getStateDigest() };
  }
  const direct = finish(live);
  const recovered = new BattleSimulation(liveRead);
  recovered.resumeMission(snap);
  const restarted = finish(recovered);
  const playback = new BattleSimulation(read(live));
  stepTo(playback, GENERAL_INITIAL_REVIEW - 1, () => {});
  const first = decisionAt(playback, side);
  assert.deepEqual(first, clean.choice);
  stepTo(playback, checkpointTick, () => {});
  const replay = finish(playback);
  live.seek(checkpointTick);
  live.branchHere();
  const rewound = finish(live);
  const parity = (record: typeof direct) => digestState(record) === digestState(direct);
  return {
    boardId,
    side,
    checkpointTick,
    endTick,
    choiceTick,
    reviewCount: live.mission!.current.generalDecision!.sides[side].reviewCount,
    postRecoveryHiddenMoveTick: changed.choice.tick,
    hidden: changed.move,
    firstAfterLock: direct.choice,
    duplicateControlIdentical: dup.getStateDigest() === direct.final,
    checkpointRecoveryIdentical: parity(restarted),
    portableReplayIdentical: parity(replay),
    rewindIdentical: parity(rewound),
    postRecoveryHiddenMoveInvariant,
    finalStateDigest: direct.final,
    finalStateDigestMatch: [restarted, replay, rewound].every((r) => r.final === direct.final),
  };
}
type RecoveryReplayBoundaryResult = ReturnType<typeof auditRecoveryAndReplayBoundaries>;

export function runFullObservationAudit(seed = 15000000) {
  assert(Number.isSafeInteger(seed) && seed >= 15000000 && seed < 16000000, 'Use a development seed');
  const weightsSha256 = getWeightsSha256();
  const reportLifecycle: ReportLifecycleResult[] = [];
  const dispatchStaleness: DispatchStalenessResult[] = [];
  const hiddenEnemyMovement: HiddenEnemyMovementResult[] = [];
  const recoveryAndReplay: RecoveryReplayBoundaryResult[] = [];
  const boardPeople: Record<string, number> = {};

  for (const board of AUDIT_BOARDS) {
    const probe = new BattleSimulation(buildSetup(board.id, 0, seed));
    boardPeople[board.id] = probe.agentCount;
    for (const side of [0, 1] as const) {
      reportLifecycle.push(auditReportLifecycle(board.id, side, seed));
      dispatchStaleness.push(auditDispatchStaleness(board.id, side, seed));
      hiddenEnemyMovement.push(auditHiddenEnemyMovement(board.id, side, seed));
      recoveryAndReplay.push(auditRecoveryAndReplayBoundaries(board.id, side, seed));
    }
  }

  return {
    weightsSha256,
    seed,
    boardPeople,
    reportLifecycle,
    dispatchStaleness,
    hiddenEnemyMovement,
    recoveryAndReplay,
  };
}
