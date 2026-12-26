import type {
  NormalizedReviewFrame,
  NormalizedReviewModel,
  ReviewMoment,
  ReviewMomentFilterKind,
} from './types.js';
import { formatReviewClock } from './normalize.js';

export const MAX_REVIEW_MOMENTS = 256;

const DECISION_EVENT_KINDS = new Set([
  'order',
  'reject',
  'reserve',
  'gate',
  'mobility',
  'recovered',
]);

function bracketFrame(frames: readonly NormalizedReviewFrame[], tick: number): number {
  let lo = 0;
  let hi = frames.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].tick > tick) hi = mid;
    else lo = mid + 1;
  }
  return Math.max(0, lo - 1);
}

function primaryValuesFor(
  frame: NormalizedReviewFrame,
  kind: string,
  scoring: string,
): [number, number] {
  if (scoring === 'cumulative' && frame.points) return [frame.points[0], frame.points[1]];
  if (kind === 'deathmatch') return [frame.present[0], frame.present[1]];
  if (kind === 'occupation' || kind === 'plazas') return [frame.claims[0], frame.claims[1]];
  if (kind === 'withdraw') return [frame.withdrawn[0], frame.withdrawn[1]];
  if (kind === 'passage') return [frame.arrived[0], frame.arrived[1]];
  return [frame.inside[0], frame.inside[1]];
}

function arraysDiffer(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return true;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return true;
  return false;
}

export function extractReviewMoments(
  core: Omit<NormalizedReviewModel, 'moments'>,
): ReviewMoment[] {
  const { frames, events, groups, armies, kind, scoring, scoreUnit, rate, interval, groupStride, intents } = core;
  const raw: ReviewMoment[] = [];
  const loggedGroupEventRanges = new Map<number, number[]>();

  // 1. Authoritative recorded events (never synthesize ticks)
  events.forEach((ev, idx) => {
    if (ev.tick < core.start || ev.tick > core.end) return;
    if (!frames.length) return;
    const isResult = ev.kind === 'result';
    if (!isResult && !DECISION_EVENT_KINDS.has(ev.kind)) return;

    const sampleIdx = bracketFrame(frames, ev.tick);
    const exactSample = frames[sampleIdx]?.tick === ev.tick;
    const beforeIdx = exactSample ? (sampleIdx > 0 ? sampleIdx - 1 : null) : sampleIdx;
    const afterIdx = sampleIdx + 1 < frames.length ? sampleIdx + 1 : null;
    const g = ev.group >= 0 && ev.group < groups.length ? groups[ev.group] : undefined;

    if (g && !isResult) {
      const list = loggedGroupEventRanges.get(g.index) ?? [];
      list.push(ev.tick);
      loggedGroupEventRanges.set(g.index, list);
    }

    const label = isResult
      ? 'Result'
      : ev.kind === 'reject'
        ? 'Order rejected'
        : ev.kind === 'reserve'
          ? 'Reserve decision'
          : ev.kind === 'gate'
            ? 'Gate event'
            : ev.kind === 'mobility'
              ? 'Mobility change'
              : ev.kind === 'recovered'
                ? 'Recovered'
                : 'Decision';

    raw.push({
      id: `ev-${idx}-${ev.tick}`,
      tick: ev.tick,
      timeLabel: formatReviewClock(ev.tick, rate),
      kind: isResult ? 'result' : 'decision',
      source: 'recorded-event',
      groupId: g ? g.id : null,
      groupIndex: g ? g.index : -1,
      side: g ? g.side : -1,
      label,
      detail: g ? `${g.name} · ${ev.text}` : ev.text,
      exactSample,
      beforeFrameIndex: beforeIdx,
      sampleFrameIndex: sampleIdx,
      afterFrameIndex: afterIdx,
    });
  });

  // 2. Discrete score changes and unlogged intent shifts strictly from consecutive recorded samples
  for (let i = 1; i < frames.length; i++) {
    const prev = frames[i - 1];
    const cur = frames[i];
    const spansGap = cur.tick - prev.tick > interval;
    const gapNote = spansGap ? ` (across sample gap tick ${prev.tick}→${cur.tick})` : '';
    const afterIdx = i + 1 < frames.length ? i + 1 : null;

    const prevVals = primaryValuesFor(prev, kind, scoring);
    const curVals = primaryValuesFor(cur, kind, scoring);
    const pointsChanged = Boolean(prev.points && cur.points && arraysDiffer(prev.points, cur.points));
    const valsChanged = scoring === 'cumulative' ? pointsChanged : arraysDiffer(prevVals, curVals);
    const leaderChanged = prev.leader !== cur.leader;
    const claimsChanged = arraysDiffer(prev.claims, cur.claims);
    const zoneLeadChanged = arraysDiffer(prev.zoneLead, cur.zoneLead);
    const gateChanged = prev.open.length !== cur.open.length;
    const winnerTransition = prev.winner < 0 && cur.winner >= 0;

    if (winnerTransition) {
      const winnerLabel =
        cur.winner === 2
          ? 'Draw'
          : `${armies[cur.winner]?.name ?? `Side ${cur.winner}`} won`;
      raw.push({
        id: `win-${cur.tick}-${i}`,
        tick: cur.tick,
        timeLabel: formatReviewClock(cur.tick, rate),
        kind: 'result',
        source: 'recorded-sample',
        groupId: null,
        groupIndex: -1,
        side: cur.winner === 0 || cur.winner === 1 ? cur.winner : -1,
        label: 'Match outcome',
        detail: `${winnerLabel}${cur.result ? ` · ${cur.result}` : ''}${gapNote}`,
        exactSample: true,
        beforeFrameIndex: i - 1,
        sampleFrameIndex: i,
        afterFrameIndex: afterIdx,
      });
    } else if (leaderChanged || claimsChanged || zoneLeadChanged || gateChanged || valsChanged) {
      const parts: string[] = [];
      if (pointsChanged && cur.points && prev.points) {
        parts.push(
          `${prev.points[0]}–${prev.points[1]} → ${cur.points[0]}–${cur.points[1]} ${scoreUnit}`,
        );
      } else if (valsChanged && (kind === 'withdraw' || kind === 'passage' || kind === 'plazas' || kind === 'occupation')) {
        parts.push(`${prevVals[0]}–${prevVals[1]} → ${curVals[0]}–${curVals[1]} ${scoreUnit}`);
      } else if (valsChanged && scoring !== 'cumulative') {
        parts.push(`${prevVals[0]}–${prevVals[1]} → ${curVals[0]}–${curVals[1]} ${scoreUnit}`);
      }
      if (leaderChanged) {
        parts.push(
          cur.leader >= 0
            ? `Lead: ${armies[cur.leader]?.name ?? `Side ${cur.leader}`}`
            : 'Contested / tied',
        );
      }
      if (claimsChanged && !parts.some((p) => p.includes(scoreUnit))) {
        parts.push(`Claims ${prev.claims.join('–')} → ${cur.claims.join('–')}`);
      }
      if (zoneLeadChanged && !parts.length) {
        parts.push(`Zone control changed`);
      }
      if (gateChanged) {
        parts.push(`Breach/gate opened (${cur.open.length})`);
      }

      if (parts.length) {
        raw.push({
          id: `score-${cur.tick}-${i}`,
          tick: cur.tick,
          timeLabel: formatReviewClock(cur.tick, rate),
          kind: 'score-change',
          source: 'recorded-sample',
          groupId: null,
          groupIndex: -1,
          side: cur.leader === 0 || cur.leader === 1 ? cur.leader : -1,
          label: 'Score change',
          detail: `${parts.join(' · ')}${gapNote}`,
          exactSample: true,
          beforeFrameIndex: i - 1,
          sampleFrameIndex: i,
          afterFrameIndex: afterIdx,
        });
      }
    }

    if (prev.bufferValid && cur.bufferValid) {
      for (const g of groups) {
        const k = g.index * groupStride;
        if (k + 7 >= prev.buffer.length || k + 7 >= cur.buffer.length) continue;
        const prevAlive = prev.buffer[k + 3] ?? 0;
        const curAlive = cur.buffer[k + 3] ?? 0;
        if (!prevAlive || !curAlive) continue;
        const prevIntentIdx = prev.buffer[k + 7];
        const curIntentIdx = cur.buffer[k + 7];
        if (prevIntentIdx === curIntentIdx) continue;

        const loggedTicks = loggedGroupEventRanges.get(g.index);
        const alreadyLogged = loggedTicks?.some((t) => t > prev.tick && t <= cur.tick) ?? false;
        if (alreadyLogged) continue;

        const prevLabel = intents[prevIntentIdx] ?? `intent ${prevIntentIdx}`;
        const curLabel = intents[curIntentIdx] ?? `intent ${curIntentIdx}`;
        raw.push({
          id: `intent-${cur.tick}-${g.id}`,
          tick: cur.tick,
          timeLabel: formatReviewClock(cur.tick, rate),
          kind: 'intent-change',
          source: 'observed-between-samples',
          groupId: g.id,
          groupIndex: g.index,
          side: g.side,
          label: 'Sampled intent change',
          detail: `${g.name} · Observed intent change between tick ${prev.tick} and tick ${cur.tick}: ${prevLabel} → ${curLabel} (exact tick unrecorded)`,
          exactSample: true,
          beforeFrameIndex: i - 1,
          sampleFrameIndex: i,
          afterFrameIndex: afterIdx,
        });
      }
    }
  }

  raw.sort((a, b) => a.tick - b.tick || a.id.localeCompare(b.id));
  if (raw.length <= MAX_REVIEW_MOMENTS) return raw;

  // Deterministic bounded subset keeping result + decisions + strided score/intent moments
  const priority = raw.filter((m) => m.kind === 'result' || m.kind === 'decision');
  const keep = new Set(priority.slice(-MAX_REVIEW_MOMENTS).map((m) => m.id));
  const rest = raw.filter((m) => !keep.has(m.id));
  const budget = Math.max(0, MAX_REVIEW_MOMENTS - keep.size);
  if (budget > 0 && rest.length > 0) {
    const stride = Math.max(1, Math.ceil(rest.length / budget));
    for (let i = 0; i < rest.length && keep.size < MAX_REVIEW_MOMENTS; i += stride) {
      keep.add(rest[i].id);
    }
    keep.add(rest[rest.length - 1].id);
  }
  return raw.filter((m) => keep.has(m.id));
}

export function filterReviewMoments(
  moments: readonly ReviewMoment[],
  filter: { kind?: ReviewMomentFilterKind; groupId?: string | 'all' },
): ReviewMoment[] {
  const kindFilter = filter.kind ?? 'all';
  const groupFilter = filter.groupId ?? 'all';
  return moments.filter((m) => {
    if (kindFilter === 'decision' && m.kind !== 'decision' && m.kind !== 'intent-change') {
      return false;
    }
    if (kindFilter === 'score-change' && m.kind !== 'score-change' && m.kind !== 'result') {
      return false;
    }
    if (groupFilter !== 'all') {
      if (m.groupId === null) {
        return m.kind === 'score-change' || m.kind === 'result';
      }
      if (m.groupId !== groupFilter) return false;
    }
    return true;
  });
}

export function findAdjacentMoment(
  moments: readonly ReviewMoment[],
  currentTick: number,
  direction: -1 | 1,
  filter: { kind?: ReviewMomentFilterKind; groupId?: string | 'all' } = {},
): ReviewMoment | null {
  const filtered = filterReviewMoments(moments, filter);
  if (!filtered.length) return null;
  if (direction === -1) {
    for (let i = filtered.length - 1; i >= 0; i--) {
      if (filtered[i].tick < currentTick) return filtered[i];
    }
    return null;
  }
  for (let i = 0; i < filtered.length; i++) {
    if (filtered[i].tick > currentTick) return filtered[i];
  }
  return null;
}
