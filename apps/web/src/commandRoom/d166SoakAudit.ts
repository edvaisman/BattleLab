// Deterministic 3-arena x 9-doctrine checkpoint soak & fog-of-war isolation audit for
// BattleLab Delivery 166 (Command Room v3.11, seed namespace 235M).
// Zero Node-only imports and 100% browser-safe.

import { verifyCheckpointJson } from './checkpoint.js';
import { CommandRoomSession } from './engine.js';
import {
  SEED_D166_DEFAULT,
  type AiDoctrine,
  type CommandRoomState,
  type TrueSymmetricArenaId,
} from './types.js';

export const D166_ALL_9_DOCTRINES: readonly AiDoctrine[] = [
  'scripted',
  'neural_nemesis',
  'distilled_v3',
  'attention_v2',
  'attention_memory_v3',
  'theater_meta_router_v1',
  'theater_meta_router_v2',
  'theater_meta_router_v3_hybrid',
  'theater_meta_router_v4',
] as const;

export const D166_ALL_3_ARENAS: readonly TrueSymmetricArenaId[] = [
  'v4_true_symmetric_crossing',
  'v4_true_symmetric_ridge',
  'v4_true_symmetric_supply',
] as const;

export const D166_SOAK_SEEDS: readonly number[] = [
  235_500_001,
  235_500_002,
  235_500_003,
  235_500_004,
  235_500_005,
  235_500_006,
  235_500_007,
  235_500_008,
  235_500_009,
] as const;

export const D166_CHECKPOINT_TICKS = [20, 40, 60, 80, 100] as const;

export interface D166DoctrineArenaSoakResult {
  arenaId: TrueSymmetricArenaId;
  doctrine: AiDoctrine;
  seed: number;
  checkpointsVerified: number;
  finalTick: number;
  controlStateHash: string;
  resumedStateHash: string;
  stateHashMatch: boolean;
  resolvedDoctrine: string;
  resolvedWeightDigest: string;
  routePreserved: boolean;
  conservationOk: boolean;
  nanCount: number;
  fogLeakCount: number;
  pass: boolean;
}

export interface D166ArenaSoakSummary {
  arenaId: TrueSymmetricArenaId;
  doctrinesTested: number;
  doctrinesPassed: number;
  checkpointsVerified: number;
  nanCount: number;
  fogLeaks: number;
  allBitExact: boolean;
  allConserved: boolean;
  pass: boolean;
}

export interface D166ThreeArenaSoakAuditReport {
  delivery: 'D166';
  seedNamespace: '235M';
  arenasTested: number;
  doctrinesPerArena: number;
  totalPairsTested: number;
  totalPairsPassed: number;
  totalCheckpointsVerified: number;
  totalNanCount: number;
  totalFogLeaks: number;
  allBitExact: boolean;
  allConserved: boolean;
  pass: boolean;
  byArena: D166ArenaSoakSummary[];
  results: D166DoctrineArenaSoakResult[];
}

function countNonFiniteNumbers(state: CommandRoomState): number {
  let bad = 0;
  const checkNum = (n: unknown): void => {
    if (typeof n === 'number' && !Number.isFinite(n)) bad += 1;
  };
  checkNum(state.snapshot.tick);
  checkNum(state.snapshot.simTime);
  for (const s of state.aar.sides) {
    checkNum(s.initial);
    checkNum(s.alive);
    checkNum(s.casualties);
    checkNum(s.withdrawn);
    checkNum(s.kills);
    checkNum(s.routing);
  }
  for (const u of state.snapshot.units) {
    checkNum(u.x);
    checkNum(u.z);
    checkNum(u.alive);
    checkNum(u.morale);
  }
  if (state.symmetryTelemetry) {
    checkNum(state.symmetryTelemetry.seat0ControlTicks);
    checkNum(state.symmetryTelemetry.seat1ControlTicks);
    checkNum(state.symmetryTelemetry.controlTickDelta);
    checkNum(state.symmetryTelemetry.seat0Casualties);
    checkNum(state.symmetryTelemetry.seat1Casualties);
    checkNum(state.symmetryTelemetry.casualtyDelta);
  }
  if (state.lastNeuralDecision) {
    checkNum(state.lastNeuralDecision.commitment);
    checkNum(state.lastNeuralDecision.visibleEnemyCount);
    checkNum(state.lastNeuralDecision.ghostCount);
  }
  return bad;
}

function countFogLeaks(state: CommandRoomState): number {
  let leaks = 0;
  if (state.spectator) leaks += 1;
  if (state.lastNeuralDecision && !state.lastNeuralDecision.fogSafe) leaks += 1;
  // In non-spectator fog mode, enemy units that are neither visible nor ghosts
  // must not leak zero/negative alive records into the player snapshot.
  for (const u of state.snapshot.units) {
    if (u.side !== state.activeSide && !u.isGhost && u.alive <= 0) {
      leaks += 1;
    }
  }
  return leaks;
}

function isConserved(state: CommandRoomState): boolean {
  const [s0, s1] = state.aar.sides;
  return (
    s0.alive + s0.casualties + s0.withdrawn === s0.initial &&
    s1.alive + s1.casualties + s1.withdrawn === s1.initial &&
    s0.routing <= s0.alive &&
    s1.routing <= s1.alive &&
    s0.kills <= s1.initial &&
    s1.kills <= s0.initial
  );
}

export function runD166DoctrineArenaSoakAudit(
  doctrine: AiDoctrine,
  seed: number = SEED_D166_DEFAULT,
  arenaId: TrueSymmetricArenaId = 'v4_true_symmetric_ridge',
): D166DoctrineArenaSoakResult {
  const stepSize = D166_CHECKPOINT_TICKS[0];
  const control = new CommandRoomSession({
    mode: 'standard',
    seed,
    symmetricArenaMode: true,
    symmetricArenaId: arenaId,
    aiDoctrine: doctrine,
    spectator: false,
  });

  let nanCount = 0;
  let fogLeakCount = 0;
  let active = new CommandRoomSession({
    mode: 'standard',
    seed,
    symmetricArenaMode: true,
    symmetricArenaId: arenaId,
    aiDoctrine: doctrine,
    spectator: false,
  });

  let checkpointsVerified = 0;
  let routePreserved = true;

  for (let i = 0; i < D166_CHECKPOINT_TICKS.length; i += 1) {
    control.stepTicks(stepSize);
    active.stepTicks(stepSize);

    const activeState = active.getState();
    nanCount += countNonFiniteNumbers(activeState);
    fogLeakCount += countFogLeaks(activeState);

    const raw = active.exportCheckpoint();
    const verified = verifyCheckpointJson(raw);
    if (!verified.ok) {
      throw new Error(
        `D166 checkpoint verify failed for ${arenaId}/${doctrine} at tick ${activeState.snapshot.tick}: ${verified.error}`,
      );
    }
    if (
      verified.payload.aiDoctrine !== doctrine ||
      verified.payload.resolvedDoctrine !== activeState.resolvedDoctrine ||
      verified.payload.resolvedWeightDigest !== activeState.resolvedWeightDigest
    ) {
      routePreserved = false;
    }
    checkpointsVerified += 1;

    const resumed = new CommandRoomSession({
      mode: 'standard',
      seed,
      symmetricArenaMode: true,
      symmetricArenaId: arenaId,
      aiDoctrine: doctrine,
      spectator: false,
    });
    const imported = resumed.importCheckpoint(raw);
    if (!imported.ok) {
      throw new Error(
        `D166 checkpoint import failed for ${arenaId}/${doctrine} at tick ${activeState.snapshot.tick}: ${imported.error}`,
      );
    }
    active = resumed;
  }

  const ctrlState = control.getState();
  const resState = active.getState();
  nanCount += countNonFiniteNumbers(ctrlState) + countNonFiniteNumbers(resState);
  fogLeakCount += countFogLeaks(ctrlState) + countFogLeaks(resState);

  const stateHashMatch = ctrlState.aar.stateHash === resState.aar.stateHash;
  const conservationOk = isConserved(ctrlState) && isConserved(resState);
  const routeFinalMatch =
    ctrlState.resolvedDoctrine === resState.resolvedDoctrine &&
    ctrlState.resolvedWeightDigest === resState.resolvedWeightDigest;

  const pass =
    stateHashMatch &&
    conservationOk &&
    routePreserved &&
    routeFinalMatch &&
    nanCount === 0 &&
    fogLeakCount === 0;

  return {
    arenaId,
    doctrine,
    seed,
    checkpointsVerified,
    finalTick: resState.snapshot.tick,
    controlStateHash: ctrlState.aar.stateHash,
    resumedStateHash: resState.aar.stateHash,
    stateHashMatch,
    resolvedDoctrine: resState.resolvedDoctrine ?? resState.aiDoctrine,
    resolvedWeightDigest: resState.resolvedWeightDigest ?? 'unknown',
    routePreserved: routePreserved && routeFinalMatch,
    conservationOk,
    nanCount,
    fogLeakCount,
    pass,
  };
}

export function runD166ThreeArenaNineDoctrineSoakAudit(
  arenas: readonly TrueSymmetricArenaId[] = D166_ALL_3_ARENAS,
): D166ThreeArenaSoakAuditReport {
  const results: D166DoctrineArenaSoakResult[] = [];
  const byArena: D166ArenaSoakSummary[] = [];

  for (const arenaId of arenas) {
    const arenaResults = D166_ALL_9_DOCTRINES.map((doctrine, idx) =>
      runD166DoctrineArenaSoakAudit(doctrine, D166_SOAK_SEEDS[idx], arenaId),
    );
    results.push(...arenaResults);
    const doctrinesPassed = arenaResults.filter((r) => r.pass).length;
    const checkpointsVerified = arenaResults.reduce((sum, r) => sum + r.checkpointsVerified, 0);
    const nanCount = arenaResults.reduce((sum, r) => sum + r.nanCount, 0);
    const fogLeaks = arenaResults.reduce((sum, r) => sum + r.fogLeakCount, 0);
    const allBitExact = arenaResults.every((r) => r.stateHashMatch);
    const allConserved = arenaResults.every((r) => r.conservationOk);
    byArena.push({
      arenaId,
      doctrinesTested: arenaResults.length,
      doctrinesPassed,
      checkpointsVerified,
      nanCount,
      fogLeaks,
      allBitExact,
      allConserved,
      pass:
        doctrinesPassed === D166_ALL_9_DOCTRINES.length &&
        nanCount === 0 &&
        fogLeaks === 0 &&
        allBitExact &&
        allConserved,
    });
  }

  const totalPairsTested = results.length;
  const totalPairsPassed = results.filter((r) => r.pass).length;
  const totalCheckpointsVerified = results.reduce((sum, r) => sum + r.checkpointsVerified, 0);
  const totalNanCount = results.reduce((sum, r) => sum + r.nanCount, 0);
  const totalFogLeaks = results.reduce((sum, r) => sum + r.fogLeakCount, 0);
  const allBitExact = results.every((r) => r.stateHashMatch);
  const allConserved = results.every((r) => r.conservationOk);

  return {
    delivery: 'D166',
    seedNamespace: '235M',
    arenasTested: arenas.length,
    doctrinesPerArena: D166_ALL_9_DOCTRINES.length,
    totalPairsTested,
    totalPairsPassed,
    totalCheckpointsVerified,
    totalNanCount,
    totalFogLeaks,
    allBitExact,
    allConserved,
    pass:
      totalPairsPassed === arenas.length * D166_ALL_9_DOCTRINES.length &&
      totalNanCount === 0 &&
      totalFogLeaks === 0 &&
      allBitExact &&
      allConserved,
    byArena,
    results,
  };
}
