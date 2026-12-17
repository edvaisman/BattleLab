import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints, digestState } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEIGHTS_PATH = path.resolve(HERE, '../../packages/simulation-core/src/v3/neural/weights.json');

export function getWeightsFingerprint(): {
  sha256: string;
  bytes: number;
  path: string;
} {
  const buf = fs.readFileSync(WEIGHTS_PATH);
  return {
    sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    bytes: buf.byteLength,
    path: 'packages/simulation-core/src/v3/neural/weights.json',
  };
}

export function assertDevelopmentSeed(seed: number): void {
  assert(
    Number.isInteger(seed) && seed >= 15_000_000 && seed <= 15_999_999,
    'Use a development seed in 15000000-15999999 (leave 20000000+ test split untouched)',
  );
}

// Orders with identical tasks and posts can still move to different places.
type AcceptedOrder = [group: string, task: string, post: number, x: number, z: number, partner: string];

function acceptedOrders(w: BattleSimulation, side: ArmyId): AcceptedOrder[] {
  const current = w.mission!.current;
  return current
    .generalDecision!.sides[side].recipients.filter((r) => r.accepted)
    .map((r) => {
      const g = current.groups[r.groupIndex];
      const partner = w.formations[g.field!.order.partner]?.id ?? '';
      return [r.groupId, r.task, r.post, g.goalX, g.goalZ, partner];
    });
}

export interface SideSnapshotSummary {
  side: ArmyId;
  mode: string;
  vision: string;
  tick: number;
  lastReviewTick: number;
  memory: string | null;
  memoryLength: number;
  neuralFallback: boolean;
  plan: string;
  logit: number;
  runnerUp: string;
  runnerUpScore: number;
  replanCount: number;
  orders: AcceptedOrder[];
}

export interface MatchedTickReport {
  tick: number;
  stateDigest: string;
  winner: number;
  controlTicks: [number, number] | null;
  points: [number, number] | null;
  setupDigest: string;
  tape: { tick: number; group: string; order: string }[];
  side0: SideSnapshotSummary;
  side1: SideSnapshotSummary;
}

export interface ErasedMemoryControlReport {
  cutTick: number;
  scannedUntilTick: number;
  reviewsCompared: number;
  firstMemoryChange: {
    tick: number;
    liveMemory: string | null;
    erasedMemory: string | null;
  } | null;
  firstScoreChange: {
    tick: number;
    liveScore: number;
    erasedScore: number;
    livePlan: string;
    erasedPlan: string;
    ordersIdentical: boolean;
  } | null;
  firstPlanChange: {
    tick: number;
    livePlan: string;
    erasedPlan: string;
  } | null;
  firstOrderChange: {
    tick: number;
    liveOrders: AcceptedOrder[];
    erasedOrders: AcceptedOrder[];
  } | null;
  scoreChangedWithoutOrderChangeTicks: number[];
  scoreChangedWithoutOrderChange: boolean;
}

function summarizeSide(w: BattleSimulation, side: ArmyId): SideSnapshotSummary {
  const d = w.mission!.current.generalDecision!.sides[side];
  return {
    side,
    mode: d.mode,
    vision: d.vision,
    tick: w.tick,
    lastReviewTick: d.lastReviewTick,
    memory: d.neuralMemory ? digestState(d.neuralMemory) : null,
    memoryLength: d.neuralMemory?.length ?? 0,
    neuralFallback: Boolean(d.neuralFallback),
    plan: d.planId,
    logit: d.chosenScore,
    runnerUp: d.runnerUp,
    runnerUpScore: d.runnerUpScore,
    replanCount: d.replanCount,
    orders: acceptedOrders(w, side),
  };
}

function summarizeWorld(w: BattleSimulation): MatchedTickReport {
  const score = w.mission!.current.score;
  const ct = score.controlTicks ? ([score.controlTicks[0], score.controlTicks[1]] as [number, number]) : null;
  const pts = ct ? (controlPoints(ct) as [number, number]) : null;
  return {
    tick: w.tick,
    stateDigest: w.getStateDigest(),
    winner: w.winnerArmyId,
    controlTicks: ct,
    points: pts,
    setupDigest: digestState(w.scenario),
    tape: (w.scenario.mission?.orders ?? []).map((o) => ({
      tick: o.tick,
      group: o.group,
      order: o.order,
    })),
    side0: summarizeSide(w, 0),
    side1: summarizeSide(w, 1),
  };
}

/** Compare the *next* recurrent update. The negative control erases only
 * the neural memory in a separate in-memory copy. Never modify a real save. */
export function checkContinuation(id: string, seed: number) {
  const game = loadGame(id);
  assert(game?.mission?.engine === 'command-v1');
  assertDevelopmentSeed(seed);
  game.seed = seed;
  game.mission.generals = ['neural-v1', 'fair'];
  const weights = getWeightsFingerprint();
  const live = new BattleSimulation(game);
  const read = (w: BattleSimulation) => w.mission!.current.generalDecision?.sides[0];
  while (live.winnerArmyId < 0 && live.tick < 1200 && !read(live)?.neuralMemory) live.step();
  const snap = live.captureSnapshot();
  const prior = read(live)?.neuralMemory;
  assert(prior, 'No recurrent choice before cut');
  const erased = structuredClone(snap);
  delete erased.mission!.generalDecision!.sides[0].neuralMemory;
  const restored = new BattleSimulation(game),
    negative = new BattleSimulation(game);
  restored.resumeMission(snap);
  assert.throws(() => negative.resumeMission(erased), /Incompatible neural/);
  erased.mission!.generalDecision!.sides[0].neuralMemory = prior.map(() => 0);
  negative.resumeMission(erased);
  while (live.tick < snap.tick + 2400 && live.winnerArmyId < 0) {
    live.step();
    restored.step();
    negative.step();
    if (read(live)?.neuralMemory === prior) continue;
    const summarize = (w: BattleSimulation) => {
      const d = read(w)!;
      return {
        tick: w.tick,
        memory: digestState(d.neuralMemory),
        plan: d.planId,
        logit: d.chosenScore,
        orders: acceptedOrders(w, 0),
      };
    };
    assert.equal(live.getStateDigest(), restored.getStateDigest(), 'Resume diverged');
    return {
      id,
      seed,
      weightsHash: weights.sha256,
      cut: snap.tick,
      live: summarize(live),
      restored: summarize(restored),
      erased: summarize(negative),
    };
  }
  throw Error('No second choice in the observation window');
}

/** Full continuity verification across command lock, real checkpoint recovery,
 * hand-back, next nontrivial learned decision, rewind, portable replay,
 * Fair opponent preservation, and separate offline erased-memory control. */
export function checkFullContinuity(id: string, seed: number, through: 'review' | 'order' = 'order') {
  const baseGame = loadGame(id);
  assert(baseGame?.mission?.engine === 'command-v1', `Expected command-v1 scenario, got ${id}`);
  assertDevelopmentSeed(seed);
  baseGame.seed = seed;
  baseGame.mission.generals = ['neural-v1', 'fair'];
  const weights = getWeightsFingerprint();

  const live = new BattleSimulation(structuredClone(baseGame), true);
  const read0 = (w: BattleSimulation) => w.mission!.current.generalDecision?.sides[0];

  // 1. Advance to the first learned choice (GRU hidden state populated).
  while (live.winnerArmyId < 0 && live.tick < 1200 && !read0(live)?.neuralMemory) live.step();
  const firstChoiceTick = live.tick;
  assert(read0(live)?.neuralMemory, 'No initial recurrent choice observed');

  // 2. Apply a real player command lock on an active side-0 group.
  const lockGroupIdx = live.formations.findIndex(
    (f, i) => f.armyId === 0 && f.aliveCount > 0 && !f.isRouting && !live.mission!.current.groups[i].lock,
  );
  assert(lockGroupIdx >= 0, 'No eligible side-0 group to lock');
  const lockGroupId = live.formations[lockGroupIdx].id;
  assert(live.mission!.queue(live, lockGroupIdx, 'hold'), 'Failed to queue hold command lock');
  live.step();
  const lockTick = live.tick;
  assert.equal(live.mission!.current.groups[lockGroupIdx].lock, 'hold', 'Command lock not applied');

  // 3. Capture real checkpoint after first learned choice + command lock.
  const snap = live.captureSnapshot();
  const cutTick = snap.tick;
  const priorMemoryDigest = digestState(read0(live)!.neuralMemory);
  const priorReplanCount = read0(live)!.replanCount;

  // 4. Create restored world from real checkpoint, and disposable erased-memory copy.
  const restored = new BattleSimulation(structuredClone(live.scenario), true);
  restored.resumeMission(snap);
  assert.equal(restored.getStateDigest(), live.getStateDigest(), 'Immediate resume diverged at cut');

  const erasedSnap = structuredClone(snap);
  // Zero an independent, correctly shaped copy. Missing memory is rejected
  // on a real checkpoint with a known inference, as checked above.
  erasedSnap.mission!.generalDecision!.sides[0].neuralMemory!.fill(0);
  const negative = new BattleSimulation(structuredClone(live.scenario), true);
  negative.resumeMission(erasedSnap);

  // 5. Step 2 ticks, then hand back control ('release') on live, restored and negative.
  for (let k = 0; k < 2; k++) {
    live.step();
    restored.step();
    negative.step();
  }
  assert(live.mission!.queue(live, lockGroupIdx, 'release'), 'Failed to queue hand-back on live');
  assert(restored.mission!.queue(restored, lockGroupIdx, 'release'), 'Failed to queue hand-back on restored');
  assert(negative.mission!.queue(negative, lockGroupIdx, 'release'), 'Failed to queue hand-back on negative');
  live.step();
  restored.step();
  negative.step();
  const handBackTick = live.tick;
  assert.equal(live.mission!.current.groups[lockGroupIdx].lock, null, 'Hand-back did not clear lock on live');
  assert.equal(
    restored.mission!.current.groups[lockGroupIdx].lock,
    null,
    'Hand-back did not clear lock on restored',
  );
  assert.equal(restored.getStateDigest(), live.getStateDigest(), 'Diverged immediately after hand-back');

  // 6. Cross the next nontrivial learned choice (plan change or accepted order after hand-back,
  //    falling back to the next GRU update if no replan occurs within window) while scanning
  //    the separate offline erased-memory control.
  let targetTick = -1;
  let targetKind: 'nontrivial-order-or-replan' | 'gru-update' | 'first-review' = 'gru-update';
  let firstUpdateTick = -1;

  const control: ErasedMemoryControlReport = {
    cutTick,
    scannedUntilTick: handBackTick,
    reviewsCompared: 0,
    firstMemoryChange: null,
    firstScoreChange: null,
    firstPlanChange: null,
    firstOrderChange: null,
    scoreChangedWithoutOrderChangeTicks: [],
    scoreChangedWithoutOrderChange: false,
  };

  const maxTick = Math.min(baseGame.mission.seconds * 20, cutTick + 2400);
  while (live.winnerArmyId < 0 && live.tick < maxTick) {
    live.step();
    restored.step();
    if (negative.winnerArmyId < 0) negative.step();
    control.scannedUntilTick = live.tick;

    const dLive = read0(live)!;
    const dRest = read0(restored)!;
    const dNeg = read0(negative)!;

    if (dLive.lastReviewTick === live.tick) {
      assert.equal(
        restored.getStateDigest(),
        live.getStateDigest(),
        `Restored diverged at review tick ${live.tick}`,
      );
      assert.equal(
        digestState(dRest.neuralMemory),
        digestState(dLive.neuralMemory),
        `Neural memory diverged at tick ${live.tick}`,
      );

      // Record separate offline erased-memory control findings
      control.reviewsCompared++;
      const liveMem = digestState(dLive.neuralMemory);
      const negMem = dNeg.neuralMemory ? digestState(dNeg.neuralMemory) : null;
      const liveOrders = acceptedOrders(live, 0);
      const negOrders = acceptedOrders(negative, 0);
      const ordersIdentical = JSON.stringify(liveOrders) === JSON.stringify(negOrders);

      if (!control.firstMemoryChange && liveMem !== negMem) {
        control.firstMemoryChange = {
          tick: live.tick,
          liveMemory: liveMem,
          erasedMemory: negMem,
        };
      }
      if (dLive.chosenScore !== dNeg.chosenScore) {
        if (!control.firstScoreChange) {
          control.firstScoreChange = {
            tick: live.tick,
            liveScore: dLive.chosenScore,
            erasedScore: dNeg.chosenScore,
            livePlan: dLive.planId,
            erasedPlan: dNeg.planId,
            ordersIdentical,
          };
        }
        if (ordersIdentical) {
          control.scoreChangedWithoutOrderChangeTicks.push(live.tick);
          control.scoreChangedWithoutOrderChange = true;
        }
      }
      if (!control.firstPlanChange && dLive.planId !== dNeg.planId) {
        control.firstPlanChange = {
          tick: live.tick,
          livePlan: dLive.planId,
          erasedPlan: dNeg.planId,
        };
      }
      if (!control.firstOrderChange && !ordersIdentical) {
        control.firstOrderChange = {
          tick: live.tick,
          liveOrders,
          erasedOrders: negOrders,
        };
      }

      if (through === 'review') {
        targetTick = live.tick;
        targetKind = 'first-review';
        break;
      }
      if (firstUpdateTick < 0 && liveMem !== priorMemoryDigest) firstUpdateTick = live.tick;

      const isNontrivial = dLive.replanCount > priorReplanCount || liveOrders.length > 0;
      if (targetTick < 0 && isNontrivial && liveMem !== priorMemoryDigest) {
        targetTick = live.tick;
        targetKind = 'nontrivial-order-or-replan';
        break;
      }
    }
  }

  if (targetTick < 0) {
    assert(firstUpdateTick > cutTick, 'No neural update observed after hand-back');
    targetTick = firstUpdateTick;
    targetKind = 'gru-update';
    // A later scan with no replan must still report the selected tick.
    live.seek(targetTick);
    restored.seek(targetTick);
  }

  // Capture matched-tick summaries for live and restored at targetTick
  assert.equal(live.tick, targetTick);
  const liveAtTarget = summarizeWorld(live);
  const restoredAtTarget = summarizeWorld(restored);
  assert.deepEqual(
    restoredAtTarget,
    liveAtTarget,
    'Restored world summary did not match live at target tick',
  );

  // 7. Rewind live to an earlier tick (handBackTick), check non-destructive return,
  //    then branch and re-simulate forward to targetTick.
  live.seek(handBackTick);
  assert.equal(live.tick, handBackTick, 'Rewind did not land on handBackTick');
  live.seek(targetTick);
  assert.equal(live.getStateDigest(), liveAtTarget.stateDigest, 'Non-destructive rewind-return diverged');
  live.seek(handBackTick);
  live.branchHere();
  while (live.tick < targetTick && live.winnerArmyId < 0) live.step();
  const rewoundAtTarget = summarizeWorld(live);
  assert.deepEqual(rewoundAtTarget, liveAtTarget, 'Rewound playback diverged from live at target tick');

  // 8. Portable replay: export scenario + dated orders tape and replay from tick 0.
  const portableScenario = structuredClone(live.scenario);
  const portable = new BattleSimulation(portableScenario, true);
  while (portable.tick < targetTick && portable.winnerArmyId < 0) portable.step();
  const portableAtTarget = summarizeWorld(portable);
  assert.deepEqual(portableAtTarget, liveAtTarget, 'Portable replay diverged from live at target tick');

  return {
    id,
    seed,
    weights,
    timeline: {
      firstChoiceTick,
      lockGroupId,
      lockTick,
      cutTick,
      handBackTick,
      targetTick,
      targetKind,
    },
    parity: {
      allMatched:
        liveAtTarget.stateDigest === restoredAtTarget.stateDigest &&
        liveAtTarget.stateDigest === rewoundAtTarget.stateDigest &&
        liveAtTarget.stateDigest === portableAtTarget.stateDigest,
      fairOpponentPreserved:
        JSON.stringify(liveAtTarget.side1) === JSON.stringify(restoredAtTarget.side1) &&
        JSON.stringify(liveAtTarget.side1) === JSON.stringify(rewoundAtTarget.side1) &&
        JSON.stringify(liveAtTarget.side1) === JSON.stringify(portableAtTarget.side1),
      live: liveAtTarget,
      restored: restoredAtTarget,
      rewound: rewoundAtTarget,
      portable: portableAtTarget,
    },
    erasedMemoryControl: control,
  };
}
