import { BattleSimulation } from '../../../BattleSimulation.js';
import { FIXED_DT, type SimSnapshot } from '../../../types.js';
import { assertD73Seed, makeD73TheaterScenario } from './soakHarness.js';
import type {
  D73WorkerFrame,
  D73WorkerParityOptions,
  D73WorkerParityResult,
} from './types.js';

const FLOATS_PER_AGENT_PACKET = 4; // [posX, posZ, velX, velZ]

type WorkerCmd =
  | { type: 'init'; scenario: ReturnType<typeof makeD73TheaterScenario>; resume?: SimSnapshot }
  | { type: 'step'; serial: number }
  | { type: 'recycle'; buffer: ArrayBuffer }
  | { type: 'snapshot' };

/**
 * Simulates the structured-clone Web Worker protocol boundary:
 * - Commands cross main -> worker via structuredClone().
 * - Frame payloads (Float32Array backed by ArrayBuffer) cross worker -> main
 *   with simulated transfer semantics and recycle pool backpressure bounds.
 * - Proves bit-exact digest and stateHash parity vs direct in-process stepping,
 *   including mid-run structured-clone snapshot restore round-trip.
 */
export function runD73WorkerParity(options: D73WorkerParityOptions): D73WorkerParityResult {
  const seedSplit = assertD73Seed(options.seed);
  const maxInFlight = Math.max(1, options.maxInFlightFrames ?? 2);
  const digestInterval = Math.max(1, options.digestInterval ?? 25);

  const scenario = makeD73TheaterScenario(options.theater, options.agents, options.seed);

  // Direct in-process reference simulation
  const direct = BattleSimulation.forV4(scenario, false);

  // Worker-side simulation initialized via structuredClone(cmd)
  const initCmd: WorkerCmd = structuredClone({ type: 'init', scenario });
  if (initCmd.type !== 'init') throw new Error('Unexpected init command type');
  let worker = BattleSimulation.forV4(initCmd.scenario, false);

  const recyclePool: ArrayBuffer[] = [];
  const inFlightQueue: D73WorkerFrame[] = [];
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

  const emitWorkerFrame = (serial: number): D73WorkerFrame => {
    // Enforce bounded in-flight backpressure queue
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

    const frame: D73WorkerFrame = {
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
      dropped: framesDroppedBackpressure,
      inFlight: inFlightQueue.length + 1,
    };

    // Simulate postMessage structuredClone with transferable ArrayBuffer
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

  const consumeMainFrame = (): D73WorkerFrame | undefined => {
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

    const stepCmd: WorkerCmd = structuredClone({ type: 'step', serial: t });
    if (stepCmd.type === 'step') {
      worker.step(FIXED_DT, false);
    }

    const frame = emitWorkerFrame(t);

    // Periodically leave a frame buffered to exercise backpressure queue, then drain
    if (t % 3 !== 0) {
      consumeMainFrame();
    } else if (inFlightQueue.length >= maxInFlight) {
      consumeMainFrame();
    }

    if (t % digestInterval === 0 || t === options.ticks) {
      perIntervalDigestsChecked++;
      const dDigest = direct.getStateDigest();
      const dHash = direct.getStateHash();
      if (frame.digest !== dDigest || frame.stateHash !== dHash) {
        perIntervalMismatches++;
      }
    }

    if (t === options.checkpointTick) {
      const tSnap0 = performance.now();
      const snap = worker.captureSnapshot();
      const clonedSnap = structuredClone(snap);
      snapshotCloneMs = Number((performance.now() - tSnap0).toFixed(3));
      snapshotCloneBytes = countSnapshotBytes(clonedSnap);

      const reinitCmd: WorkerCmd = structuredClone({
        type: 'init',
        scenario,
        resume: clonedSnap,
      });
      if (reinitCmd.type === 'init' && reinitCmd.resume) {
        const restored = BattleSimulation.forV4(reinitCmd.scenario, false);
        restored.restoreSnapshot(reinitCmd.resume);
        checkpointRestoreDigestMatch =
          restored.getStateDigest() === direct.getStateDigest() &&
          restored.getStateHash() === direct.getStateHash();
        worker = restored;
      }
    }
  }

  // Drain any remaining in-flight frames
  while (inFlightQueue.length > 0) {
    consumeMainFrame();
  }

  const directFinalDigest = direct.getStateDigest();
  const workerFinalDigest = worker.getStateDigest();
  const directFinalHash = direct.getStateHash();
  const workerFinalHash = worker.getStateHash();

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
    directFinalDigest,
    workerFinalDigest,
    directFinalHash,
    workerFinalHash,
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
