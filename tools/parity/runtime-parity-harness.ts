import {
  parseScenarioJson,
  serializeScenario,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import {
  Playback,
  applyFrame,
  type Command,
  type Frame,
} from '../../apps/web/src/playback.js';

export interface ParityOrderAction {
  atTick: number;
  groupIndex: number;
  order: string;
}

export interface ParityRunReport {
  scenarioId: string;
  seed: number;
  targetTick: number;
  workerDigest: string;
  localDigest: string;
  replayDigest: string;
  workerOrdersCount: number;
  localOrdersCount: number;
  replayOrdersCount: number;
  firstMismatchTick: number | null;
  orphanFramesDropped: number;
  observerMutatedState: boolean;
  unsupportedInNode: Array<{ check: string; status: 'unsupported-in-node'; reason: string }>;
  passed: boolean;
}


function computeParityDigest(sim: BattleSimulation): string {
  const formations = sim.formations.map((f) => ({
    id: f.id,
    alive: f.aliveCount,
    routing: f.routingCount,
  }));
  const sampleStep = Math.max(1, Math.floor(sim.agentCount / 128));
  const positions: number[] = [];
  for (let i = 0; i < sim.agentCount; i += sampleStep) {
    positions.push(
      Math.round(sim.kinematicsA[i * 4] * 100),
      Math.round(sim.kinematicsA[i * 4 + 1] * 100),
    );
  }
  return digestState({
    tick: sim.tick,
    winner: sim.winnerArmyId,
    formations,
    score: sim.mission?.current.score ?? null,
    orders: sim.mission?.spec.orders ?? [],
    positions,
  });
}

function runPlaybackPath(
  scenario: ScenarioV1,
  targetTick: number,
  orders: readonly ParityOrderAction[],
  simulateWorkerWire: boolean,
  scrubCheckTick?: number,
): {
  view: BattleSimulation;
  lastFrame: Frame;
  digestsByTick: Map<number, string>;
  orphanFramesDropped: number;
  observerMutatedState: boolean;
} {
  const view = new BattleSimulation(structuredClone(scenario), false);
  const digestsByTick = new Map<number, string>();
  let lastFrame!: Frame;
  let orphanFramesDropped = 0;
  const activeGeneration = 1;
  let seq = 1;

  const pb = new Playback((rawFrame) => {
    // Simulate Worker structuredClone + transferable ArrayBuffer boundary
    const frame: Frame = simulateWorkerWire
      ? {
          ...structuredClone({ ...rawFrame, buffer: undefined }),
          buffer: rawFrame.buffer.slice(0),
        }
      : rawFrame;

    if (frame.generation !== activeGeneration) {
      orphanFramesDropped++;
      return;
    }
    applyFrame(view, frame, true);
    lastFrame = frame;
    digestsByTick.set(view.tick, computeParityDigest(view));
    pb.command({ type: 'recycle', buffer: rawFrame.buffer });
  });

  pb.command({
    type: 'init',
    scenario: structuredClone(scenario),
    generation: activeGeneration,
    budget: 64 * 1024 * 1024,
  });

  const orderMap = new Map<number, ParityOrderAction[]>();
  for (const o of orders) {
    const arr = orderMap.get(o.atTick) ?? [];
    arr.push(o);
    orderMap.set(o.atTick, arr);
  }

  for (let t = 0; t < targetTick; t++) {
    const due = orderMap.get(t);
    if (due) {
      for (const act of due) {
        pb.command({
          type: 'order',
          index: act.groupIndex,
          order: act.order as never,
          sequence: seq++,
        });
      }
    }
    pb.command({ type: 'step', sequence: seq++ });
  }

  // Verify stale sequence numbers are ignored cleanly
  pb.command({ type: 'step', sequence: 1 });

  // Observation-only seek check (must return to exact same digest at targetTick)
  let observerMutatedState = false;
  if (scrubCheckTick !== undefined && scrubCheckTick < targetTick && scenario.mission) {
    const digestBeforeScrub = computeParityDigest(view);
    pb.command({ type: 'seek', tick: scrubCheckTick, sequence: seq++ });
    pb.command({ type: 'seek', tick: targetTick, sequence: seq++ });
    if (computeParityDigest(view) !== digestBeforeScrub) {
      observerMutatedState = true;
    }
  }

  pb.dispose();
  return { view, lastFrame, digestsByTick, orphanFramesDropped, observerMutatedState };
}

/** Run the exact same scenario + order schedule across Worker-wire Playback,
 * forced Local Fallback Playback, and portable JSON Replay from tick 0. */
export function runRuntimeParityCase(
  scenario: ScenarioV1,
  targetTick: number,
  orders: readonly ParityOrderAction[] = [],
  scrubCheckTick?: number,
): ParityRunReport {
  const workerRun = runPlaybackPath(scenario, targetTick, orders, true, scrubCheckTick);
  const localRun = runPlaybackPath(scenario, targetTick, orders, false, scrubCheckTick);

  // Portable JSON replay from tick 0 using the saved order tape from the Worker run
  const exportedScenario: ScenarioV1 = {
    ...structuredClone(workerRun.view.scenario),
    ...(workerRun.view.mission ? { mission: structuredClone(workerRun.view.mission.spec) } : {}),
  };
  const parsed = parseScenarioJson(serializeScenario(exportedScenario));
  if (!parsed.ok || !parsed.value) {
    throw new Error('Failed to parse exported scenario during parity replay: ' + parsed.errors.join('; '));
  }
  const replaySim = new BattleSimulation(parsed.value, false);
  for (let t = 0; t < targetTick; t++) {
    if (replaySim.winnerArmyId >= 0) break;
    replaySim.step(0.05);
  }

  let firstMismatchTick: number | null = null;
  for (const [tick, wDigest] of workerRun.digestsByTick.entries()) {
    const lDigest = localRun.digestsByTick.get(tick);
    if (lDigest !== undefined && lDigest !== wDigest) {
      firstMismatchTick = tick;
      break;
    }
  }

  const workerDigest = computeParityDigest(workerRun.view);
  const localDigest = computeParityDigest(localRun.view);
  const replayDigest = computeParityDigest(replaySim);
  const workerOrdersCount = workerRun.view.mission?.spec.orders.length ?? 0;
  const localOrdersCount = localRun.view.mission?.spec.orders.length ?? 0;
  const replayOrdersCount = replaySim.mission?.spec.orders.length ?? 0;

  const passed =
    firstMismatchTick === null &&
    workerDigest === localDigest &&
    workerDigest === replayDigest &&
    workerOrdersCount === localOrdersCount &&
    workerOrdersCount === replayOrdersCount &&
    !workerRun.observerMutatedState &&
    !localRun.observerMutatedState;

  return {
    scenarioId: scenario.id,
    seed: scenario.seed,
    targetTick,
    workerDigest,
    localDigest,
    replayDigest,
    workerOrdersCount,
    localOrdersCount,
    replayOrdersCount,
    firstMismatchTick,
    orphanFramesDropped: workerRun.orphanFramesDropped + localRun.orphanFramesDropped,
    observerMutatedState: workerRun.observerMutatedState || localRun.observerMutatedState,
    unsupportedInNode: [
      {
        check: 'webgl-context-lost-and-restore',
        status: 'unsupported-in-node',
        reason: 'Requires live WebGL2 browser canvas context; run in Chromium/WebKit browser harness.',
      },
      {
        check: 'physical-mobile-touch-cancel',
        status: 'unsupported-in-node',
        reason: 'Requires physical phone or browser PointerEvent touch harness.',
      },
      {
        check: 'browser-indexeddb-interruption',
        status: 'unsupported-in-node',
        reason: 'IndexedDB transaction interruption requires browser storage engine.',
      },
    ],
    passed,
  };
}

export type { Command };
