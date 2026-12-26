import { formatReviewClock } from './normalize.js';
import type {
  NormalizedReviewModel,
  ReviewComparison,
  ReviewGroupInfo,
  ReviewGroupState,
  ReviewSampleLookup,
  ReviewScoreState,
} from './types.js';

function bracket(model: NormalizedReviewModel, tick: number): number {
  const frames = model.frames;
  let lo = 0;
  let hi = frames.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].tick > tick) hi = mid;
    else lo = mid + 1;
  }
  return Math.max(0, lo - 1);
}

export function resolveGroupById(
  model: NormalizedReviewModel,
  groupId: string,
): ReviewGroupInfo | undefined {
  const idx = model.groupIndexById[groupId];
  return idx !== undefined ? model.groups[idx] : undefined;
}

export function stepSampleIndex(
  model: NormalizedReviewModel,
  currentTick: number,
  delta: -1 | 1,
): number {
  if (!model.frames.length) return 0;
  const idx = bracket(model, currentTick);
  const exact = model.frames[idx].tick === currentTick;
  if (delta === -1) {
    if (!exact) return idx;
    return Math.max(0, idx - 1);
  }
  return Math.min(model.frames.length - 1, idx + 1);
}

export function readSampleAtTick(
  model: NormalizedReviewModel,
  requestedTick: number,
): ReviewSampleLookup {
  const frames = model.frames;
  if (!frames.length) {
    return {
      requestedTick,
      exactSample: false,
      sampleIndex: -1,
      sampleTick: model.start,
      nextSampleIndex: null,
      nextSampleTick: null,
      inGap: false,
      truncated: model.integrity.truncatedTail,
      statusLabel: 'No valid recorded samples available.',
    };
  }
  const clamped = Math.max(frames[0].tick, Math.min(frames[frames.length - 1].tick, requestedTick));
  const idx = bracket(model, clamped);
  const cur = frames[idx];
  const next = idx + 1 < frames.length ? frames[idx + 1] : null;
  const exactSample = cur.tick === requestedTick && Math.abs(requestedTick - clamped) < 1e-6;
  const inGap = Boolean(next && next.tick - cur.tick > model.interval);
  const truncated = model.integrity.truncatedTail && requestedTick > cur.tick;
  const sampleLabel = `sample ${idx + 1}/${frames.length}`;

  let statusLabel: string;
  if (exactSample) {
    statusLabel = cur.bufferValid
      ? `Recorded ${sampleLabel} · Tick ${cur.tick} (${formatReviewClock(cur.tick, model.rate)})`
      : `Recorded ${sampleLabel} · Tick ${cur.tick} (${formatReviewClock(cur.tick, model.rate)}) · sample data missing`;
  } else if (next) {
    const gapTag = inGap ? ' [sample gap]' : '';
    statusLabel = `Between samples${gapTag} · Tick ${Math.round(requestedTick)} (${formatReviewClock(requestedTick, model.rate)}) · metrics shown from recorded tick ${cur.tick} (not interpolated)`;
  } else if (truncated) {
    statusLabel = `After truncated tail · Last recorded ${sampleLabel} is tick ${cur.tick} (${formatReviewClock(cur.tick, model.rate)})`;
  } else {
    statusLabel = `Recorded ${sampleLabel} · Tick ${cur.tick} (${formatReviewClock(cur.tick, model.rate)})`;
  }

  return {
    requestedTick,
    exactSample,
    sampleIndex: idx,
    sampleTick: cur.tick,
    nextSampleIndex: next ? idx + 1 : null,
    nextSampleTick: next ? next.tick : null,
    inGap,
    truncated,
    statusLabel,
  };
}

export function readGroupStateAtFrame(
  model: NormalizedReviewModel,
  frameIndex: number,
  groupId: string,
): ReviewGroupState {
  const group = resolveGroupById(model, groupId);
  const frame = frameIndex >= 0 && frameIndex < model.frames.length ? model.frames[frameIndex] : undefined;
  if (!group || !frame || !frame.bufferValid) {
    return {
      groupId: group?.id ?? groupId,
      groupIndex: group?.index ?? -1,
      name: group?.name ?? groupId,
      side: group?.side ?? 0,
      sideName: group?.sideName ?? 'Unknown',
      role: group?.role ?? 'group',
      tick: frame?.tick ?? model.start,
      frameIndex,
      dataMissing: true,
      x: 0,
      z: 0,
      facingRad: 0,
      alive: 0,
      initial: group?.initial ?? 0,
      cohesionPct: 0,
      energyPct: 0,
      tokens: 0,
      intent: 'Missing sample data',
      goalX: 0,
      goalZ: 0,
      slotError: 0,
      precedingIndex: -1,
      precedingName: null,
      strainPct: 0,
      spent: 0,
      withdrawn: 0,
      seenIndex: -1,
      seenName: null,
      width: 0,
      riding: false,
    };
  }

  const k = group.index * model.groupStride;
  const b = frame.buffer;
  const alive = b[k + 3] ?? 0;
  const withdrawn = b[k + 14] ?? 0;
  const intentIdx = b[k + 7] ?? -1;
  const intent =
    alive > 0
      ? (model.intents[intentIdx] ?? `Intent ${intentIdx}`)
      : withdrawn > 0
        ? 'Withdrew'
        : 'Out of play';
  const precedingIndex = b[k + 11] ?? -1;
  const seenIndex = b[k + 15] ?? -1;

  return {
    groupId: group.id,
    groupIndex: group.index,
    name: group.name,
    side: group.side,
    sideName: group.sideName,
    role: group.role,
    tick: frame.tick,
    frameIndex,
    dataMissing: false,
    x: (b[k] ?? 0) / 16,
    z: (b[k + 1] ?? 0) / 16,
    facingRad: (b[k + 2] ?? 0) / 10000,
    alive,
    initial: group.initial,
    cohesionPct: Math.round((b[k + 4] ?? 0) / 10),
    energyPct: Math.round((b[k + 5] ?? 0) / 10),
    tokens: b[k + 6] ?? 0,
    intent,
    goalX: (b[k + 8] ?? 0) / 16,
    goalZ: (b[k + 9] ?? 0) / 16,
    slotError: (b[k + 10] ?? 0) / 16,
    precedingIndex,
    precedingName: precedingIndex >= 0 ? (model.groups[precedingIndex]?.name ?? null) : null,
    strainPct: Math.round((b[k + 12] ?? 0) / 10),
    spent: b[k + 13] ?? 0,
    withdrawn,
    seenIndex,
    seenName: seenIndex >= 0 ? (model.groups[seenIndex]?.name ?? null) : null,
    width: (b[k + 16] ?? 0) / 16,
    riding: Boolean(b[k + 17]),
  };
}

export function readScoreAtFrame(
  model: NormalizedReviewModel,
  frameIndex: number,
): ReviewScoreState {
  const frame = frameIndex >= 0 && frameIndex < model.frames.length ? model.frames[frameIndex] : undefined;
  if (!frame) {
    return {
      tick: model.start,
      frameIndex,
      kind: model.kind,
      scoring: model.scoring,
      scoreUnit: model.scoreUnit,
      primaryValues: [0, 0],
      primaryLabel: `0–0 ${model.scoreUnit}`,
      present: [0, 0],
      points: null,
      leader: -1,
      heldSec: 0,
      claims: [0, 0],
      winner: -1,
      result: '',
      summary: 'No score sample available',
    };
  }
  const primaryValues: [number, number] =
    model.scoring === 'cumulative' && frame.points
      ? [frame.points[0], frame.points[1]]
      : model.kind === 'deathmatch'
        ? [frame.present[0], frame.present[1]]
        : model.kind === 'occupation' || model.kind === 'plazas'
          ? [frame.claims[0], frame.claims[1]]
          : model.kind === 'withdraw'
            ? [frame.withdrawn[0], frame.withdrawn[1]]
            : model.kind === 'passage'
              ? [frame.arrived[0], frame.arrived[1]]
              : [frame.inside[0], frame.inside[1]];
  const heldSec = Number((frame.held / model.rate).toFixed(1));
  const primaryLabel = `${primaryValues[0]}–${primaryValues[1]} ${model.scoreUnit}`;
  const leaderLabel =
    frame.winner === 2
      ? 'Draw'
      : frame.winner === 0 || frame.winner === 1
        ? `${model.armies[frame.winner]?.name ?? `Side ${frame.winner}`} won`
        : frame.leader === 0 || frame.leader === 1
          ? `${model.armies[frame.leader]?.name ?? `Side ${frame.leader}`} ahead`
          : 'Tied / contested';
  return {
    tick: frame.tick,
    frameIndex,
    kind: model.kind,
    scoring: model.scoring,
    scoreUnit: model.scoreUnit,
    primaryValues,
    primaryLabel,
    present: [frame.present[0], frame.present[1]],
    points: frame.points ? [frame.points[0], frame.points[1]] : null,
    leader: frame.leader,
    heldSec,
    claims: [frame.claims[0], frame.claims[1]],
    winner: frame.winner,
    result: frame.result,
    summary: `${primaryLabel} · ${leaderLabel}`,
  };
}

export function resolveBeforeAfterFrames(
  model: NormalizedReviewModel,
  anchorTick: number,
): { beforeFrameIndex: number | null; afterFrameIndex: number | null } {
  const frames = model.frames;
  if (!frames.length) return { beforeFrameIndex: null, afterFrameIndex: null };
  if (frames.length === 1) return { beforeFrameIndex: 0, afterFrameIndex: 0 };
  const idx = bracket(model, anchorTick);
  const exact = frames[idx].tick === anchorTick;
  if (exact) {
    if (idx === 0) return { beforeFrameIndex: 0, afterFrameIndex: 1 };
    if (idx === frames.length - 1) return { beforeFrameIndex: idx - 1, afterFrameIndex: idx };
    return { beforeFrameIndex: idx - 1, afterFrameIndex: idx };
  }
  const afterIdx = Math.min(frames.length - 1, idx + 1);
  return { beforeFrameIndex: idx, afterFrameIndex: afterIdx };
}

export function compareSamples(
  model: NormalizedReviewModel,
  groupId: string,
  beforeFrameIndex: number,
  afterFrameIndex: number,
): ReviewComparison {
  const bState = readGroupStateAtFrame(model, beforeFrameIndex, groupId);
  const aState = readGroupStateAtFrame(model, afterFrameIndex, groupId);
  const bScore = readScoreAtFrame(model, beforeFrameIndex);
  const aScore = readScoreAtFrame(model, afterFrameIndex);

  const lowTick = Math.min(bState.tick, aState.tick);
  const highTick = Math.max(bState.tick, aState.tick);
  const gapHits = model.integrity.gaps.filter((g) => g.fromTick >= lowTick && g.toTick <= highTick);
  const spansGap = gapHits.length > 0;
  const gapNotice = spansGap
    ? `Comparison spans ${gapHits.length} sample gap(s): ${gapHits.map((g) => `${g.fromTick}→${g.toTick}`).join(', ')}. Intermediate ticks were not recorded.`
    : null;

  const usable = !bState.dataMissing && !aState.dataMissing;
  const displacementM = usable
    ? Number(Math.hypot(aState.x - bState.x, aState.z - bState.z).toFixed(2))
    : null;

  const scoreChanged =
    bScore.primaryValues[0] !== aScore.primaryValues[0] ||
    bScore.primaryValues[1] !== aScore.primaryValues[1] ||
    bScore.leader !== aScore.leader ||
    bScore.winner !== aScore.winner;

  const d0 = aScore.primaryValues[0] - bScore.primaryValues[0];
  const d1 = aScore.primaryValues[1] - bScore.primaryValues[1];
  const signed = (n: number) => (n >= 0 ? `+${n}` : `${n}`);
  const scoreDeltaSummary = `${bScore.primaryValues[0]}–${bScore.primaryValues[1]} → ${aScore.primaryValues[0]}–${aScore.primaryValues[1]} ${model.scoreUnit} (${signed(d0)} / ${signed(d1)})`;

  return {
    groupId: bState.groupId,
    groupName: bState.name,
    sideName: bState.sideName,
    beforeTick: bState.tick,
    afterTick: aState.tick,
    beforeClock: formatReviewClock(bState.tick, model.rate),
    afterClock: formatReviewClock(aState.tick, model.rate),
    deltaSec: Number(((aState.tick - bState.tick) / model.rate).toFixed(2)),
    beforeFrameIndex,
    afterFrameIndex,
    spansGap,
    gapNotice,
    beforeGroup: bState,
    afterGroup: aState,
    displacementM,
    deltaAlive: usable ? aState.alive - bState.alive : null,
    deltaCohesionPct: usable ? aState.cohesionPct - bState.cohesionPct : null,
    deltaEnergyPct: usable ? aState.energyPct - bState.energyPct : null,
    deltaSlotError: usable ? Number((aState.slotError - bState.slotError).toFixed(2)) : null,
    deltaWithdrawn: usable ? aState.withdrawn - bState.withdrawn : null,
    deltaTokens: usable ? aState.tokens - bState.tokens : null,
    intentChanged: usable && bState.intent !== aState.intent,
    beforeScore: bScore,
    afterScore: aScore,
    scoreChanged,
    scoreDeltaSummary,
  };
}
