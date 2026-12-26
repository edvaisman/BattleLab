import { fnv1aHex } from './challenge.js';
import type { FogSnapshot, ReplayFrame, ReplayHudState, UnitMarker } from './types.js';

export const MAX_REPLAY_FRAMES = 240;

function cloneUnitMarker(u: UnitMarker): UnitMarker {
  return {
    index: u.index,
    id: u.id,
    name: u.name,
    side: u.side,
    unitType: u.unitType,
    x: u.x,
    z: u.z,
    facing: u.facing,
    width: u.width,
    depth: u.depth,
    alive: u.alive,
    initial: u.initial,
    routing: u.routing,
    engaged: u.engaged,
    morale: u.morale,
    sightRadius: u.sightRadius,
    visible: u.visible,
    isGhost: u.isGhost,
    selected: u.selected,
    ...(u.inReserve !== undefined ? { inReserve: u.inReserve, fieldOrder: u.fieldOrder, waitingOrder: u.waitingOrder } : {}),
  };
}

export function cloneFogSnapshot(snapshot: FogSnapshot): FogSnapshot {
  return {
    mode: snapshot.mode,
    tick: snapshot.tick,
    simTime: snapshot.simTime,
    ...(snapshot.field ? { field: { ...snapshot.field, score: [...snapshot.field.score] as [number, number],
      crossings: snapshot.field.crossings?.map(c => ({ ...c })) } } : {}),
    worldHalfW: snapshot.worldHalfW,
    worldHalfD: snapshot.worldHalfD,
    activeSide: snapshot.activeSide,
    spectator: snapshot.spectator,
    fogActive: snapshot.fogActive,
    bridgeState: snapshot.bridgeState,
    routeLinks: snapshot.routeLinks ? snapshot.routeLinks.map((r) => ({ ...r })) : undefined,
    units: snapshot.units.map(cloneUnitMarker),
    objectives: snapshot.objectives.map((o) => ({ ...o })),
    waypoints: snapshot.waypoints.map((w) => ({ ...w })),
  };
}

export function computeFogSnapshotHash(snapshot: FogSnapshot): string {
  const canonical = JSON.stringify({
    mode: snapshot.mode,
    tick: snapshot.tick,
    activeSide: snapshot.activeSide,
    fogActive: snapshot.fogActive,
    bridgeState: snapshot.bridgeState ?? null,
    ...(snapshot.field ? { field: snapshot.field } : {}),
    units: snapshot.units
      .map((u) => ({
        i: u.index,
        s: u.side,
        x: Math.round(u.x * 100) / 100,
        z: Math.round(u.z * 100) / 100,
        f: Math.round(u.facing * 1000) / 1000,
        a: u.alive,
        r: u.routing,
        e: u.engaged,
        m: u.morale,
        sr: Math.round(u.sightRadius * 10) / 10,
        v: u.visible,
        g: u.isGhost,
        ...(u.inReserve !== undefined ? { reserve: u.inReserve, order: u.fieldOrder, pending: u.waitingOrder } : {}),
      }))
      .sort((a, b) => a.i - b.i),
  });
  return fnv1aHex(canonical);
}

export function createReplayFrame(
  index: number,
  fogSnapshot: FogSnapshot,
  spectatorSnapshot: FogSnapshot | null = null,
  note?: string,
): ReplayFrame {
  const clonedFog = cloneFogSnapshot(fogSnapshot);
  const safeFog: FogSnapshot = {
    ...clonedFog,
    spectator: false,
    fogActive: true,
    units: clonedFog.units.filter((u) => u.side === clonedFog.activeSide || u.visible || u.isGhost),
  };
  const safeSpec = spectatorSnapshot
    ? {
        ...cloneFogSnapshot(spectatorSnapshot),
        spectator: true,
        fogActive: false,
      }
    : null;
  return {
    index,
    tick: safeFog.tick,
    simTime: safeFog.simTime,
    fogSnapshot: safeFog,
    spectatorSnapshot: safeSpec,
    fogFrameHash: computeFogSnapshotHash(safeFog),
    ...(note ? { note } : {}),
  };
}

export function getReplayFrameSnapshot(frame: ReplayFrame, spectator: boolean): FogSnapshot {
  if (spectator && frame.spectatorSnapshot) {
    return cloneFogSnapshot(frame.spectatorSnapshot);
  }
  const cloned = cloneFogSnapshot(frame.fogSnapshot);
  return {
    ...cloned,
    spectator: false,
    fogActive: true,
    units: cloned.units.filter((u) => u.side === cloned.activeSide || u.visible || u.isGhost),
  };
}

export function appendReplayFrame(
  frames: ReplayFrame[],
  fogSnapshot: FogSnapshot,
  spectatorSnapshot: FogSnapshot | null = null,
  note?: string,
  maxFrames: number = MAX_REPLAY_FRAMES,
): ReplayFrame {
  const last = frames[frames.length - 1];
  if (last && last.tick === fogSnapshot.tick) {
    const updated = createReplayFrame(last.index, fogSnapshot, spectatorSnapshot, note ?? last.note);
    frames[frames.length - 1] = updated;
    return updated;
  }

  const next = createReplayFrame(frames.length, fogSnapshot, spectatorSnapshot, note);
  frames.push(next);

  const safeMax = Math.max(4, maxFrames);
  if (frames.length > safeMax) {
    // Always preserve frame 0 (opening snapshot) and drop the oldest intermediate frame.
    frames.splice(1, 1);
    for (let i = 0; i < frames.length; i++) {
      frames[i] = { ...frames[i], index: i };
    }
    return frames[frames.length - 1];
  }
  return next;
}

export function clampReplayIndex(index: number, frameCount: number): number {
  if (frameCount <= 0) return 0;
  if (!Number.isFinite(index)) return frameCount - 1;
  return Math.max(0, Math.min(frameCount - 1, Math.round(index)));
}

export function buildReplayHudState(
  frames: readonly ReplayFrame[],
  currentIndex: number | null,
  latestTick: number,
  spectator: boolean,
): ReplayHudState {
  const scrubbing = currentIndex !== null && frames.length > 0;
  const activeFrame =
    scrubbing ? frames[clampReplayIndex(currentIndex, frames.length)] : frames[frames.length - 1];
  return {
    frameCount: frames.length,
    currentIndex: scrubbing ? activeFrame.index : null,
    scrubbing,
    currentTick: activeFrame ? activeFrame.tick : latestTick,
    latestTick,
    currentNote: activeFrame?.note ?? null,
    fogSafe: !spectator,
  };
}
