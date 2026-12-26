import { CREW_FIELDS, GROUP_FIELDS, scoreUnitFor } from '../recording.js';
import { extractReviewMoments } from './moments.js';
import type {
  NormalizedReviewEvent,
  NormalizedReviewFrame,
  NormalizedReviewModel,
  RecordingLike,
  ReviewGap,
  ReviewGroupInfo,
  ReviewIntegrityReport,
} from './types.js';

export function formatReviewClock(tick: number, rate = 20): string {
  const safeRate = rate > 0 ? rate : 20;
  const totalSec = Math.max(0, tick) / safeRate;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${secs.toFixed(1).padStart(4, '0')}`;
}

export function formatShortClock(tick: number, rate = 20): string {
  const safeRate = rate > 0 ? rate : 20;
  const totalSec = Math.max(0, Math.floor(tick / safeRate));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function asPair(input: unknown, fallback: [number, number] = [0, 0]): [number, number] {
  if (Array.isArray(input) && input.length >= 2) {
    const a = Number(input[0]);
    const b = Number(input[1]);
    return [Number.isFinite(a) ? a : fallback[0], Number.isFinite(b) ? b : fallback[1]];
  }
  return [fallback[0], fallback[1]];
}

function isSafeIntArrayLike(buf: unknown, expectedLen: number): buf is ArrayLike<number> {
  if (!buf || typeof (buf as ArrayLike<number>).length !== 'number') return false;
  if ((buf as ArrayLike<number>).length < expectedLen) return false;
  for (let i = 0; i < expectedLen; i++) {
    if (!Number.isFinite(Number((buf as ArrayLike<number>)[i]))) return false;
  }
  return true;
}

export function normalizeRecordingForReview(raw: RecordingLike): NormalizedReviewModel {
  const missingFields: string[] = [];
  const notices: string[] = [];
  let isLegacyFormat = false;

  const rate = typeof raw.rate === 'number' && Number.isFinite(raw.rate) && raw.rate > 0 ? raw.rate : 20;
  const interval =
    typeof raw.interval === 'number' && Number.isFinite(raw.interval) && raw.interval > 0
      ? raw.interval
      : 10;
  const start =
    typeof raw.start === 'number' && Number.isFinite(raw.start) && raw.start >= 0
      ? Math.floor(raw.start)
      : 0;
  const declaredEnd =
    typeof raw.end === 'number' && Number.isFinite(raw.end) && raw.end >= start
      ? Math.floor(raw.end)
      : start;

  const groupStride =
    typeof raw.groupStride === 'number' && raw.groupStride > 0 ? raw.groupStride : GROUP_FIELDS;
  const crewStride =
    typeof raw.crewStride === 'number' && raw.crewStride >= 0 ? raw.crewStride : CREW_FIELDS;

  const armiesRaw = Array.isArray(raw.armies) ? raw.armies : [];
  const armies = [0, 1].map((i) => ({
    name: typeof armiesRaw[i]?.name === 'string' && armiesRaw[i].name!.length ? armiesRaw[i].name! : `Side ${i === 0 ? 'A' : 'B'}`,
    color:
      typeof armiesRaw[i]?.color === 'string' && /^#[a-f0-9]{6}$/i.test(armiesRaw[i].color!)
        ? armiesRaw[i].color!
        : i === 0
          ? '#49a6ff'
          : '#f3746f',
  }));
  if (!Array.isArray(raw.armies) || raw.armies.length < 2) missingFields.push('armies');

  const rawGroups = Array.isArray(raw.groups) ? raw.groups : [];
  const usedIds = new Set<string>();
  const groupIndexById: Record<string, number> = {};
  let missingGroupIdCount = 0;
  const groups: ReviewGroupInfo[] = rawGroups.map((g, index) => {
    const side: 0 | 1 = g.side === 1 ? 1 : 0;
    const hasId = typeof g.id === 'string' && g.id.length > 0;
    let id = hasId ? g.id! : `group-${index}`;
    let syntheticId = !hasId;
    if (!hasId) missingGroupIdCount++;
    if (usedIds.has(id)) {
      id = `${id}-${index}`;
      syntheticId = true;
    }
    usedIds.add(id);
    groupIndexById[id] = index;
    return {
      index,
      id,
      syntheticId,
      name: typeof g.name === 'string' && g.name.length ? g.name : `Group ${index + 1}`,
      side,
      sideName: armies[side].name,
      initial: typeof g.initial === 'number' && Number.isFinite(g.initial) ? g.initial : 0,
      crews: typeof g.crews === 'number' && Number.isFinite(g.crews) ? Math.max(0, g.crews) : 0,
      role: typeof g.role === 'string' && g.role.length ? g.role : 'group',
    };
  });

  if (missingGroupIdCount > 0) {
    isLegacyFormat = true;
    missingFields.push('groups[].id');
    notices.push(
      `Older recording format: ${missingGroupIdCount} group(s) lacked stable IDs; assigned deterministic fallback IDs (group-0…).`,
    );
  }

  const kind = typeof raw.kind === 'string' && raw.kind.length ? raw.kind : 'control';
  let scoring = raw.scoring;
  if (!scoring) {
    isLegacyFormat = true;
    missingFields.push('scoring');
    const hasPoints = Array.isArray(raw.frames) && raw.frames.some((f) => Array.isArray(f?.points));
    scoring = hasPoints ? 'cumulative' : kind === 'deathmatch' ? 'elimination' : 'objective';
  }
  let scoreUnit = raw.scoreUnit;
  if (!scoreUnit) {
    isLegacyFormat = true;
    missingFields.push('scoreUnit');
    scoreUnit = scoreUnitFor(kind, scoring === 'cumulative' ? 'cumulative' : undefined);
  }

  const expectedBufferLen = groups.reduce((sum, g) => sum + groupStride + crewStride * g.crews, 0);
  const rawFrames = Array.isArray(raw.frames) ? raw.frames : [];
  if (!Array.isArray(raw.frames)) missingFields.push('frames');

  const frames: NormalizedReviewFrame[] = [];
  let corruptFrameCount = 0;
  let lastAcceptedTick = -1;
  for (const rf of rawFrames) {
    if (!rf || typeof rf.tick !== 'number' || !Number.isFinite(rf.tick) || rf.tick < 0) {
      corruptFrameCount++;
      continue;
    }
    const tick = Math.floor(rf.tick);
    if (tick <= lastAcceptedTick) {
      corruptFrameCount++;
      continue;
    }
    const bufferValid = isSafeIntArrayLike(rf.buffer, expectedBufferLen);
    if (!bufferValid) corruptFrameCount++;
    const buffer = bufferValid
      ? Array.from({ length: expectedBufferLen }, (_, idx) => Number(rf.buffer![idx]))
      : [];

    lastAcceptedTick = tick;
    frames.push({
      tick,
      present: asPair(rf.present),
      inside: asPair(rf.inside),
      arrived: asPair(rf.arrived),
      withdrawn: asPair(rf.withdrawn),
      leader: typeof rf.leader === 'number' && Number.isFinite(rf.leader) ? rf.leader : -1,
      held: typeof rf.held === 'number' && Number.isFinite(rf.held) ? rf.held : 0,
      points: Array.isArray(rf.points) && rf.points.length >= 2 ? asPair(rf.points) : null,
      claims: asPair(rf.claims),
      zoneLead: Array.isArray(rf.zoneLead) ? rf.zoneLead.map((v) => (Number.isFinite(Number(v)) ? Number(v) : -1)) : [],
      wards: Array.isArray(rf.wards) ? rf.wards : null,
      open: Array.isArray(rf.open)
        ? rf.open.filter((id): id is number | string => typeof id === 'number' || typeof id === 'string')
        : [],
      winner: typeof rf.winner === 'number' && Number.isFinite(rf.winner) ? rf.winner : -1,
      result: typeof rf.result === 'string' ? rf.result : '',
      buffer,
      bufferValid,
    });
  }

  const gaps: ReviewGap[] = [];
  for (let i = 1; i < frames.length; i++) {
    const dt = frames[i].tick - frames[i - 1].tick;
    if (dt > interval) {
      gaps.push({
        fromTick: frames[i - 1].tick,
        toTick: frames[i].tick,
        expectedInterval: interval,
        missingTicks: dt - interval,
      });
    }
  }

  const lastValidTick = frames.length ? frames[frames.length - 1].tick : null;
  const omittedBeforeStart = Boolean(raw.provenance?.omittedBeforeStart) || start > 0;
  const omittedStartTicks = start > 0 ? start : 0;
  const truncatedTail = lastValidTick === null || lastValidTick < declaredEnd;
  const effectiveEnd = lastValidTick !== null ? Math.max(start, lastValidTick) : declaredEnd;

  const droppedEvents =
    typeof raw.provenance?.droppedEvents === 'number' && raw.provenance.droppedEvents > 0
      ? raw.provenance.droppedEvents
      : 0;
  const decimations =
    typeof raw.provenance?.decimations === 'number' && raw.provenance.decimations > 0
      ? raw.provenance.decimations
      : 0;
  const initialInterval =
    typeof raw.provenance?.initialInterval === 'number' && raw.provenance.initialInterval > 0
      ? raw.provenance.initialInterval
      : interval;

  if (!raw.provenance) {
    isLegacyFormat = true;
    missingFields.push('provenance');
  }
  if (omittedBeforeStart) {
    notices.push(
      `Omitted history: recording begins at tick ${start} (${formatReviewClock(start, rate)}); earlier ticks are unavailable.`,
    );
  }
  if (gaps.length > 0) {
    const summary = gaps
      .slice(0, 3)
      .map((g) => `tick ${g.fromTick}→${g.toTick}`)
      .join(', ');
    notices.push(
      `Sample gap(s) detected (${gaps.length}): ${summary}${gaps.length > 3 ? '…' : ''}. Missing decisions are never interpolated.`,
    );
  }
  if (truncatedTail) {
    notices.push(
      lastValidTick === null
        ? `Truncated recording: no valid samples found (declared end tick ${declaredEnd}).`
        : `Truncated sample tail: last valid sample is tick ${lastValidTick} (${formatReviewClock(lastValidTick, rate)}) before declared end tick ${declaredEnd}.`,
    );
  }
  if (corruptFrameCount > 0) {
    notices.push(
      `Missing or damaged sample data in ${corruptFrameCount} frame(s); affected metrics are labeled unavailable rather than estimated.`,
    );
  }
  if (droppedEvents > 0) {
    notices.push(
      `Event log limit reached: ${droppedEvents} older event(s) were omitted before export.`,
    );
  }
  if (decimations > 0) {
    notices.push(
      `Sample interval doubled ${decimations}× (from ${initialInterval / rate}s to ${interval / rate}s) to stay within the recording budget.`,
    );
  }

  const rawEvents = Array.isArray(raw.events) ? raw.events : [];
  if (!Array.isArray(raw.events)) missingFields.push('events');
  const events: NormalizedReviewEvent[] = [];
  for (const e of rawEvents) {
    if (!e || typeof e.tick !== 'number' || !Number.isFinite(e.tick)) continue;
    if (e.tick < start || e.tick > Math.max(declaredEnd, effectiveEnd)) continue;
    const gIdx = typeof e.group === 'number' && Number.isInteger(e.group) ? e.group : -1;
    const gInfo = gIdx >= 0 && gIdx < groups.length ? groups[gIdx] : undefined;
    events.push({
      tick: Math.floor(e.tick),
      group: gInfo ? gInfo.index : -1,
      groupId: gInfo ? gInfo.id : null,
      kind: typeof e.kind === 'string' && e.kind.length ? e.kind : 'order',
      text: typeof e.text === 'string' ? e.text : '',
    });
  }

  const roster = asPair(
    raw.roster,
    [
      groups.filter((g) => g.side === 0).reduce((s, g) => s + g.initial, 0),
      groups.filter((g) => g.side === 1).reduce((s, g) => s + g.initial, 0),
    ],
  );

  const integrity: ReviewIntegrityReport = {
    isLegacyFormat,
    omittedBeforeStart,
    omittedStartTicks,
    gaps,
    truncatedTail,
    declaredEnd,
    lastValidTick,
    corruptFrameCount,
    droppedEvents,
    decimations,
    initialInterval,
    missingFields,
    notices,
  };

  const core: Omit<NormalizedReviewModel, 'moments'> = {
    name: typeof raw.name === 'string' && raw.name.length ? raw.name : 'BattleLab recording',
    seed: typeof raw.seed === 'number' && Number.isFinite(raw.seed) ? raw.seed : 0,
    objective: typeof raw.objective === 'string' && raw.objective.length ? raw.objective : kind,
    kind,
    scoring,
    scoreUnit,
    rate,
    interval,
    start,
    end: effectiveEnd,
    durationSec:
      typeof raw.duration === 'number' && Number.isFinite(raw.duration) && raw.duration >= 0
        ? raw.duration
        : Math.max(0, effectiveEnd - start) / rate,
    sustain: typeof raw.sustain === 'number' && Number.isFinite(raw.sustain) ? raw.sustain : 0,
    groupStride,
    crewStride,
    roster,
    armies,
    groups,
    groupIndexById,
    frames,
    events,
    intents: Array.isArray(raw.intents) ? raw.intents.map(String) : [],
    integrity,
  };

  return {
    ...core,
    moments: extractReviewMoments(core),
  };
}
