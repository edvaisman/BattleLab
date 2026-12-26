/**
 * Recurrent memory recovery and browser-vs-training observation parity verifiers
 * for Neon #164 Delivery 53 ("Reliable learning").
 *
 * Uses the real BattleLab v3 chain policy, board builder, feature extractor,
 * and checkpoint compatibility validator without modifying any existing file.
 */

import { BattleSimulation } from '../../../BattleSimulation.js';
import type { ScenarioV1 } from '@battlelab/scenario-schema';
import { fairGeneralView } from '../../../v3/generalView.js';
import { chainBoard, belongs, postFor } from '../../../v3/chain/board.js';
import { compatibleCommand } from '../../../v3/chain/checkpoint.js';
import { policyFor } from '../../../v3/chain/controller.js';
import { CONTEXT, GROUP, PLAN, observe } from '../../../v3/chain/features.js';
import { directivesFor } from '../../../v3/chain/general.js';
import { tacticsFor } from '../../../v3/chain/commander.js';
import { planCommand } from '../../../v3/chain/review.js';
import { width } from '../../../v3/chain/network.js';
import type { SideGeneralMemory } from '../../../v3/armyGeneral.js';
import type { CommandMode, CommandState } from '../../../v3/chain/types.js';
import { assertSeedInRange, type MemoryRecoveryCheck, type ObservationParityCheck } from './types.js';

function maxAbsDiff(a: readonly number[], b: readonly number[]): number {
  if (a.length !== b.length) return Number.POSITIVE_INFINITY;
  let max = 0;
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i] - b[i]);
    if (d > max) max = d;
  }
  return max;
}

function makeScenarioForSeed(seed: number, mode: CommandMode = 'neural-v2'): ScenarioV1 {
  return {
    id: `d53-mem-parity-${seed}`,
    name: `D53 Reliable Learning ${seed}`,
    description: 'Minimal deterministic skirmish scenario for D53 memory and parity verification',
    seed,
    map: {
      width: 600,
      height: 400,
      features: [],
    },
    armies: [
      {
        id: 0,
        name: 'North',
        color: '#2b6cb0',
        general: mode,
        groups: [
          {
            id: 'n-inf-1',
            name: 'North Center',
            unitType: 'infantry',
            count: 24,
            x: 240,
            z: 200,
            facing: 0,
            formation: 'line',
          },
          {
            id: 'n-cav-1',
            name: 'North Flank',
            unitType: 'cavalry',
            count: 12,
            x: 180,
            z: 140,
            facing: 0,
            formation: 'wedge',
          },
        ],
      },
      {
        id: 1,
        name: 'South',
        color: '#c53030',
        general: mode,
        groups: [
          {
            id: 's-inf-1',
            name: 'South Center',
            unitType: 'infantry',
            count: 24,
            x: 360,
            z: 200,
            facing: Math.PI,
            formation: 'line',
          },
          {
            id: 's-cav-1',
            name: 'South Flank',
            unitType: 'cavalry',
            count: 12,
            x: 420,
            z: 260,
            facing: Math.PI,
            formation: 'wedge',
          },
        ],
      },
    ],
    rules: {
      maxTicks: 1800,
      victoryType: 'elimination',
    },
  } as unknown as ScenarioV1;
}

/**
 * Verifies that recurrent hidden state (general + commanders) survives JSON
 * save/load round-trip identically and produces the exact same next decision,
 * AND that corrupted / stale-fingerprint / wrong-width states are rejected.
 */
export function verifyRecurrentMemoryRecovery(
  seed: number,
  mode: CommandMode = 'neural-v2',
  baseScenario?: ScenarioV1,
): MemoryRecoveryCheck {
  assertSeedInRange(seed, 'dev');
  const scenario = baseScenario ?? makeScenarioForSeed(seed, mode);
  const policy = policyFor(mode);

  const world = BattleSimulation.forV4(scenario, false);
  while (world.tick < 20) world.step();
  const reviewTickBefore = world.tick;

  const view0 = fairGeneralView(world, 0);
  const board0 = chainBoard(world, world.mission!.current, view0);
  const { chain: chainBefore } = planCommand(board0, undefined, policy);

  // Simulate save/load boundary via JSON round-trip.
  const serialized = JSON.stringify(chainBefore);
  const restored = JSON.parse(serialized) as CommandState;

  let maxMemoryDiff = 0;
  if (chainBefore.memory && restored.memory) {
    maxMemoryDiff = Math.max(maxMemoryDiff, maxAbsDiff(chainBefore.memory, restored.memory));
  }
  for (let i = 0; i < chainBefore.commanders.length; i++) {
    const a = chainBefore.commanders[i].memory;
    const b = restored.commanders[i].memory;
    if (a && b) {
      maxMemoryDiff = Math.max(maxMemoryDiff, maxAbsDiff(a, b));
    }
  }

  // Advance simulation to next review tick and compare continuous vs restored decisions.
  while (world.tick < 120) world.step();
  const reviewTickAfter = world.tick;
  const view1 = fairGeneralView(world, 0);
  const board1 = chainBoard(world, world.mission!.current, view1, chainBefore);

  const cont = planCommand(board1, chainBefore, policy);
  const load = planCommand(board1, restored, policy);

  const maxLogitDiff = Math.max(
    Math.abs(cont.chain.score - load.chain.score),
    Math.abs(cont.chain.runnerUp - load.chain.runnerUp),
    ...cont.chain.commanders.map((c, idx) =>
      Math.max(
        Math.abs(c.score - load.chain.commanders[idx].score),
        Math.abs(c.runnerUp - load.chain.commanders[idx].runnerUp),
      ),
    ),
  );
  const nextActionIndexExact =
    cont.chain.directive === load.chain.directive &&
    cont.chain.commanders.every((c, idx) => c.tactic === load.chain.commanders[idx].tactic);

  // Validate checkpoint rejection rules on corrupted hidden state, stale fingerprint, wrong width.
  const ownIndices = world.formations.filter((f) => f.armyId === 0).map((f) => f.index);

  const baseMem: SideGeneralMemory = {
    mode,
    vision: 'fair-reports',
    planId: chainBefore.directive,
    goal: chainBefore.goal,
    reason: 'd53-check',
    changedSummary: 'd53-check',
    lastWorkUnits: 1,
    lastReviewTick: reviewTickBefore,
    lastChangeTick: 0,
    reviewCount: 1,
    replanCount: 0,
    stayedCount: 1,
    expectedClaims: 0,
    runnerUp: chainBefore.alternative,
    runnerUpScore: chainBefore.runnerUp,
    chosenScore: chainBefore.score,
    recipients: [],
    chain: structuredClone(chainBefore),
  };

  // Corrupted: NaN / out-of-bounds value in hidden state
  const corruptedMem = structuredClone(baseMem);
  if (corruptedMem.chain?.memory) {
    corruptedMem.chain.memory[0] = 2.5;
  }
  const corruptedStateRejected = !compatibleCommand(
    mode,
    corruptedMem,
    ownIndices,
    world.mission!.current,
    reviewTickBefore,
    world.formations,
  );

  // Stale fingerprint
  const staleMem = structuredClone(baseMem);
  if (staleMem.chain) {
    staleMem.chain.fingerprint = 'stale-dev-fingerprint-000';
  }
  const staleFingerprintRejected = !compatibleCommand(
    mode,
    staleMem,
    ownIndices,
    world.mission!.current,
    reviewTickBefore,
    world.formations,
  );

  // Wrong width
  const wrongWidthMem = structuredClone(baseMem);
  if (wrongWidthMem.chain?.memory) {
    wrongWidthMem.chain.memory = wrongWidthMem.chain.memory.slice(0, -1);
  }
  const wrongWidthRejected = !compatibleCommand(
    mode,
    wrongWidthMem,
    ownIndices,
    world.mission!.current,
    reviewTickBefore,
    world.formations,
  );

  return {
    seed,
    mode,
    reviewTickBefore,
    reviewTickAfter,
    slotsChecked: 1 + chainBefore.commanders.length,
    generalMemoryWidth: width(-1),
    commanderMemoryWidth: width(0),
    roundTripStateExact: maxMemoryDiff === 0,
    maxMemoryDiff,
    nextDecisionLogitsExact: maxLogitDiff === 0,
    maxLogitDiff,
    nextActionIndexExact,
    corruptedStateRejected,
    staleFingerprintRejected,
    wrongWidthRejected,
  };
}

/**
 * Verifies exact parity between the training-path observation (direct in-memory
 * board) and the browser-path observation (JSON-serialized detached fair view
 * crossing the worker->UI message boundary).
 */
export function verifyObservationParity(
  seed: number,
  mode: CommandMode = 'neural-v2',
  baseScenario?: ScenarioV1,
): ObservationParityCheck {
  assertSeedInRange(seed, 'dev');
  const scenario = baseScenario ?? makeScenarioForSeed(seed, mode);
  const policy = policyFor(mode);

  const world = BattleSimulation.forV4(scenario, false);
  while (world.tick < 20) world.step();

  // Training path: direct in-memory view & board
  const trainView = fairGeneralView(world, 0);
  const trainBoard = chainBoard(world, world.mission!.current, trainView);

  // Browser path: detached JSON round-trip mimicking worker -> main-thread postMessage
  const browserView = JSON.parse(JSON.stringify(trainView));
  const browserBoard = chainBoard(world, world.mission!.current, browserView);

  let maxFeatureDiff = 0;
  let allFinite = true;
  let slotsChecked = 0;

  const checkObs = (slot: number, duty: 'continue' | 'deploy' | 'press' | 'protect' | 'reinforce' | 'regroup' | 'search', tUnits: typeof trainBoard.units, bUnits: typeof browserBoard.units, tOpts: ReturnType<typeof directivesFor> | ReturnType<typeof tacticsFor>, bOpts: ReturnType<typeof directivesFor> | ReturnType<typeof tacticsFor>) => {
    const oTrain = observe(trainBoard, slot, duty, tUnits, tOpts);
    const oBrowser = observe(browserBoard, slot, duty, bUnits, bOpts);

    if (
      oTrain.context.length !== CONTEXT ||
      oTrain.groups.some((g) => g.length !== GROUP) ||
      oTrain.plans.some((p) => p.length !== PLAN)
    ) {
      allFinite = false;
    }
    if (
      !oTrain.context.every(Number.isFinite) ||
      !oBrowser.context.every(Number.isFinite) ||
      !oTrain.groups.every((g) => g.every(Number.isFinite)) ||
      !oBrowser.groups.every((g) => g.every(Number.isFinite)) ||
      !oTrain.plans.every((p) => p.every(Number.isFinite)) ||
      !oBrowser.plans.every((p) => p.every(Number.isFinite))
    ) {
      allFinite = false;
    }

    maxFeatureDiff = Math.max(maxFeatureDiff, maxAbsDiff(oTrain.context, oBrowser.context));
    for (let i = 0; i < oTrain.groups.length; i++) {
      maxFeatureDiff = Math.max(maxFeatureDiff, maxAbsDiff(oTrain.groups[i], oBrowser.groups[i]));
    }
    for (let i = 0; i < oTrain.plans.length; i++) {
      maxFeatureDiff = Math.max(maxFeatureDiff, maxAbsDiff(oTrain.plans[i], oBrowser.plans[i]));
    }
    slotsChecked++;
  };

  // Check General slot (-1)
  checkObs(-1, 'continue', trainBoard.units, browserBoard.units, directivesFor(trainBoard), directivesFor(browserBoard));

  // Check each Commander slot
  const emptyChanges = new Map<number, number>();
  const emptyIncoming = new Set<number>();
  for (let slot = 0; slot < trainBoard.sectors; slot++) {
    const tUnits = trainBoard.units.filter((u) => belongs(u, slot, emptyChanges));
    const bUnits = browserBoard.units.filter((u) => belongs(u, slot, emptyChanges));
    checkObs(
      slot,
      'continue',
      tUnits,
      bUnits,
      tacticsFor(trainBoard, slot, 'continue', tUnits, emptyIncoming),
      tacticsFor(browserBoard, slot, 'continue', bUnits, emptyIncoming),
    );
    void postFor(trainBoard, slot);
  }

  // Compare full policy inference outputs between paths
  const tOut = planCommand(trainBoard, undefined, policy);
  const bOut = planCommand(browserBoard, undefined, policy);
  const maxLogitDiff = Math.max(
    Math.abs(tOut.chain.score - bOut.chain.score),
    Math.abs(tOut.chain.runnerUp - bOut.chain.runnerUp),
    ...tOut.chain.commanders.map((c, idx) =>
      Math.max(
        Math.abs(c.score - bOut.chain.commanders[idx].score),
        Math.abs(c.runnerUp - bOut.chain.commanders[idx].runnerUp),
      ),
    ),
  );
  let maxMemoryDiff = 0;
  if (tOut.chain.memory && bOut.chain.memory) {
    maxMemoryDiff = Math.max(maxMemoryDiff, maxAbsDiff(tOut.chain.memory, bOut.chain.memory));
  }
  const actionIndexMatch =
    tOut.chain.directive === bOut.chain.directive &&
    tOut.chain.commanders.every((c, idx) => c.tactic === bOut.chain.commanders[idx].tactic);

  // Verify no absolute seed or raw unspotted enemy keys appear in fairGeneralView payload
  const serializedView = JSON.stringify(browserView);
  const forbiddenFieldLeakFree =
    !serializedView.includes(`"seed":${seed}`) && !serializedView.includes('"hiddenByFog":true');
  const hiddenEnemyLeakFree = browserView.groups.every(
    (g: { relation: string }) => g.relation === 'own' || g.relation === 'other' || g.relation === 'enemy' || g.relation === 'spotted',
  );

  return {
    seed,
    slotsChecked,
    contextDim: CONTEXT,
    groupDim: GROUP,
    planDim: PLAN,
    allFinite,
    maxFeatureDiff,
    maxLogitDiff,
    maxMemoryDiff,
    actionIndexMatch,
    observationParityOk: allFinite && maxFeatureDiff === 0 && maxLogitDiff === 0 && maxMemoryDiff === 0 && actionIndexMatch,
    hiddenEnemyLeakFree,
    forbiddenFieldLeakFree,
  };
}
