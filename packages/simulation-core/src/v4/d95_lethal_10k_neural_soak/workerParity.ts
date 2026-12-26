import { BattleSimulation } from '../../BattleSimulation.js';
import { FIXED_DT, type SimSnapshot } from '../../types.js';
import { D95NeuralRefusalStack, assertD95Seed } from './neuralStack.js';
import { applyLethalStartConditioning, makeD95LethalScenario } from './soakHarness.js';
import {
  D95_DEFAULT_LETHAL_PROFILE,
  type D95RefusalEventRecord,
  type D95StackState,
  type D95WorkerFrame,
  type D95WorkerParityOptions,
  type D95WorkerParityResult,
} from './types.js';

const FLOATS_PER_AGENT_PACKET = 4; // [posX, posZ, velX, velZ]

type WorkerCmd =
  | {
      type: 'init';
      scenario: ReturnType<typeof makeD95LethalScenario>;
      resume?: SimSnapshot;
      stackState?: D95StackState;
    }
  | { type: 'step'; serial: number }
  | { type: 'recycle'; buffer: ArrayBuffer };

function countSnapshotBytes(value: unknown): number {
  let bytes = 0;
  const seen = new WeakSet<object>();
  const walk = (v: unknown) => {
    if (v === null || v === undefined) return;
    if (ArrayBuffer.isView(v)) {
      bytes += v.byteLength;
      return;
    }
    if (v instanceof ArrayBuffer) {
      bytes += v.byteLength;
      return;
    }
    if (typeof v === 'object') {
      if (seen.has(v as object)) return;
      seen.add(v as object);
      if (Array.isArray(v)) {
        for (const item of v) walk(item);
      } else {
        for (const key of Object.keys(v as Record<string, unknown>)) {
          walk((v as Record<string, unknown>)[key]);
        }
      }
    }
  };
  walk(value);
  return bytes;
}

function refusalEventsEqual(
  a: readonly D95RefusalEventRecord[],
  b: readonly D95RefusalEventRecord[],
): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ea = a[i];
    const eb = b[i];
    if (
      ea.tick !== eb.tick ||
      ea.armyId !== eb.armyId ||
      ea.neuralAction !== eb.neuralAction ||
      ea.gateAction !== eb.gateAction ||
      ea.refuseProb !== eb.refuseProb ||
      ea.appliedStance !== eb.appliedStance ||
      ea.pullbackAppliedMeters !== eb.pullbackAppliedMeters
    ) {
      return false;
    }
  }
  return true;
}

/**
 * Structured-clone Web Worker protocol parity under lethal-start conditioning with BOTH live:
 * - attention_memory_trained Neural Commander
 * - MlpRefusalGateV4 Refusal Gate (actively firing refusals)
 * Verifies bit-exact digest & hash parity, exact refusal-event sequence parity,
 * fog-leak cleanliness, bounded backpressure, and mid-run checkpoint round-trip.
 */
export function runD95WorkerParity(options: D95WorkerParityOptions): D95WorkerParityResult {
  const seedSplit = assertD95Seed(options.seed);
  const profile = options.lethalProfile ?? D95_DEFAULT_LETHAL_PROFILE[options.theater];
  const maxInFlight = Math.max(1, options.maxInFlightFrames ?? 2);
  const digestInterval = Math.max(1, options.digestInterval ?? 20);
  const decisionIntervalTicks = options.decisionIntervalTicks ?? 15;

  const scenario = makeD95LethalScenario(options.theater, options.agents, options.seed, profile);

  // Direct in-process reference simulation + live neural/refusal stack
  const direct = BattleSimulation.forV4(scenario, false);
  applyLethalStartConditioning(direct, options.theater, options.seed, profile);
  const directStack = new D95NeuralRefusalStack({
    seed: options.seed,
    theater: options.theater,
    maxTicks: options.ticks,
    decisionIntervalTicks,
    gateEnabled: true,
    refusalPullbackMeters: profile.refusalPullbackMeters,
    crossingPressureBonus: profile.crossingPressureBonus,
  });

  // Worker-side simulation initialized via structuredClone(cmd)
  const initCmd: WorkerCmd = structuredClone({ type: 'init', scenario });
  if (initCmd.type !== 'init') throw new Error('Unexpected init command type');
  let worker = BattleSimulation.forV4(initCmd.scenario, false);
  applyLethalStartConditioning(worker, options.theater, options.seed, profile);
  let workerStack = new D95NeuralRefusalStack({
    seed: options.seed,
    theater: options.theater,
    maxTicks: options.ticks,
    decisionIntervalTicks,
    gateEnabled: true,
    refusalPullbackMeters: profile.refusalPullbackMeters,
    crossingPressureBonus: profile.crossingPressureBonus,
  });

  const recyclePool: ArrayBuffer[] = [];
  const inFlightQueue: D95WorkerFrame[] = [];
  const packetByteLen = worker.agentCount * FLOATS_PER_AGENT_PACKET * Float32Array.BYTES_PER_ELEMENT;

  let maxInFlightObserved = 0;
  let framesSent = 0;
  let framesRecycled = 0;
  let framesDroppedBackpressure = 0;
  let maxFrameBytes = 0;
  let totalBytesTransferred = 0;

  let perIntervalDigestsChecked = 0;
  let perIntervalMismatches = 0;
  let checkpointRestoreDigestMatch = false;
  let snapshotCloneBytes = 0;
  let snapshotCloneMs = 0;

  const acquireBuffer = (): ArrayBuffer => {
    const recycled = recyclePool.pop();
    if (recycled && recycled.byteLength === packetByteLen) return recycled;
    return new ArrayBuffer(packetByteLen);
  };

  const emitWorkerFrame = (serial: number): D95WorkerFrame => {
    if (inFlightQueue.length >= maxInFlight) {
      const oldest = inFlightQueue.shift()!;
      framesDroppedBackpressure++;
      recyclePool.push(oldest.buffer);
      framesRecycled++;
    }

    const buf = acquireBuffer();
    const view = new Float32Array(buf);
    view.set(worker.kinematicsA);

    const aliveTotal = worker.formations.reduce((acc, f) => acc + f.aliveCount, 0);
    const deathsTotal = worker.formations.reduce((acc, f) => acc + f.deaths, 0);

    const frame: D95WorkerFrame = {
      serial,
      tick: worker.tick,
      agentCount: worker.agentCount,
      buffer: buf,
      bytes: buf.byteLength,
      digest: worker.getStateDigest(),
      stateHash: worker.getStateHash(),
      aliveTotal,
      deathsTotal,
      winnerArmyId: worker.winnerArmyId,
      totalDecisions: workerStack.getTotalDecisions(),
      refusalsTriggered: workerStack.getRefusalsTriggered(),
      fogLeakViolations: workerStack.getFogLeakViolationsTotal(),
      dropped: framesDroppedBackpressure,
      inFlight: inFlightQueue.length + 1,
    };

    const clonedFrame = structuredClone(frame, { transfer: [frame.buffer] });
    inFlightQueue.push(clonedFrame);
    if (inFlightQueue.length > maxInFlightObserved) {
      maxInFlightObserved = inFlightQueue.length;
    }

    framesSent++;
    if (clonedFrame.bytes > maxFrameBytes) maxFrameBytes = clonedFrame.bytes;
    totalBytesTransferred += clonedFrame.bytes;
    return clonedFrame;
  };

  const consumeMainFrame = (): D95WorkerFrame | undefined => {
    const frame = inFlightQueue.shift();
    if (!frame) return undefined;
    const recycleCmd: WorkerCmd = structuredClone(
      { type: 'recycle', buffer: frame.buffer },
      { transfer: [frame.buffer] },
    );
    if (recycleCmd.type === 'recycle') {
      recyclePool.push(recycleCmd.buffer);
      framesRecycled++;
    }
    return frame;
  };

  for (let t = 1; t <= options.ticks; t++) {
    direct.step(FIXED_DT, false);
    directStack.maybeDecideAndApply(direct);

    const stepCmd: WorkerCmd = structuredClone({ type: 'step', serial: t });
    if (stepCmd.type === 'step') {
      worker.step(FIXED_DT, false);
      workerStack.maybeDecideAndApply(worker);
    }

    const frame = emitWorkerFrame(t);

    if (t % 3 !== 0) {
      consumeMainFrame();
    } else if (inFlightQueue.length >= maxInFlight) {
      consumeMainFrame();
    }

    if (t % digestInterval === 0 || t === options.ticks) {
      perIntervalDigestsChecked++;
      const dDigest = direct.getStateDigest();
      const dHash = direct.getStateHash();
      if (
        frame.digest !== dDigest ||
        frame.stateHash !== dHash ||
        frame.totalDecisions !== directStack.getTotalDecisions() ||
        frame.refusalsTriggered !== directStack.getRefusalsTriggered()
      ) {
        perIntervalMismatches++;
      }
    }

    if (t === options.checkpointTick) {
      const tSnap0 = performance.now();
      const snap = worker.captureSnapshot();
      const stackState = workerStack.captureState();
      const clonedSnap = structuredClone(snap);
      const clonedStackState = structuredClone(stackState);
      snapshotCloneMs = Number((performance.now() - tSnap0).toFixed(3));
      snapshotCloneBytes = countSnapshotBytes(clonedSnap) + Buffer.byteLength(JSON.stringify(clonedStackState));

      const reinitCmd: WorkerCmd = structuredClone({
        type: 'init',
        scenario,
        resume: clonedSnap,
        stackState: clonedStackState,
      });
      if (reinitCmd.type === 'init' && reinitCmd.resume && reinitCmd.stackState) {
        const restored = BattleSimulation.forV4(reinitCmd.scenario, false);
        restored.restoreSnapshot(reinitCmd.resume);
        const restoredStack = new D95NeuralRefusalStack({
          seed: reinitCmd.stackState.seed,
          theater: reinitCmd.stackState.theater,
          maxTicks: reinitCmd.stackState.maxTicks,
          decisionIntervalTicks: reinitCmd.stackState.decisionIntervalTicks,
          gateEnabled: reinitCmd.stackState.gateEnabled,
          refusalPullbackMeters: reinitCmd.stackState.refusalPullbackMeters,
          crossingPressureBonus: profile.crossingPressureBonus,
        });
        restoredStack.restoreState(reinitCmd.stackState);

        checkpointRestoreDigestMatch =
          restored.getStateDigest() === direct.getStateDigest() &&
          restored.getStateHash() === direct.getStateHash() &&
          restoredStack.getTotalDecisions() === directStack.getTotalDecisions() &&
          restoredStack.getRefusalsTriggered() === directStack.getRefusalsTriggered() &&
          refusalEventsEqual(restoredStack.getRefusalEvents(), directStack.getRefusalEvents());

        worker = restored;
        workerStack = restoredStack;
      }
    }
  }

  while (inFlightQueue.length > 0) {
    consumeMainFrame();
  }

  const directFinalDigest = direct.getStateDigest();
  const workerFinalDigest = worker.getStateDigest();
  const directFinalHash = direct.getStateHash();
  const workerFinalHash = worker.getStateHash();
  const directTotalDecisions = directStack.getTotalDecisions();
  const workerTotalDecisions = workerStack.getTotalDecisions();
  const directRefusalsTriggered = directStack.getRefusalsTriggered();
  const workerRefusalsTriggered = workerStack.getRefusalsTriggered();
  const directEvents = directStack.getRefusalEvents();
  const workerEvents = workerStack.getRefusalEvents();

  return {
    theater: options.theater,
    agents: options.agents,
    seed: options.seed,
    seedSplit,
    ticks: options.ticks,
    checkpointTick: options.checkpointTick,
    bitExactDigestMatch: directFinalDigest === workerFinalDigest,
    bitExactHashMatch: directFinalHash === workerFinalHash,
    checkpointRestoreDigestMatch,
    stackDecisionParityMatch:
      directTotalDecisions === workerTotalDecisions &&
      directRefusalsTriggered === workerRefusalsTriggered,
    refusalEventParityMatch: refusalEventsEqual(directEvents, workerEvents),
    directFinalDigest,
    workerFinalDigest,
    directFinalHash,
    workerFinalHash,
    directTotalDecisions,
    workerTotalDecisions,
    directRefusalsTriggered,
    workerRefusalsTriggered,
    directRefusalEventsCount: directEvents.length,
    workerRefusalEventsCount: workerEvents.length,
    fogLeakViolationsTotal:
      directStack.getFogLeakViolationsTotal() + workerStack.getFogLeakViolationsTotal(),
    perIntervalDigestsChecked,
    perIntervalMismatches,
    transferStats: {
      maxInFlightConfigured: maxInFlight,
      maxInFlightObserved,
      framesSent,
      framesRecycled,
      framesDroppedBackpressure,
      maxFrameBytes,
      meanFrameBytes: framesSent > 0 ? Math.round(totalBytesTransferred / framesSent) : 0,
      totalBytesTransferred,
      snapshotCloneBytes,
      snapshotCloneMs,
      backpressureBounded: maxInFlightObserved <= maxInFlight,
    },
  };
}
