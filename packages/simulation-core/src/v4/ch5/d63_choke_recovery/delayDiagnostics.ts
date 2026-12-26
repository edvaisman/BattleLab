import {
  createEmptyDelayBreakdown,
  type D63UnitState,
  type DelayEvent,
  type DelayEventKind,
  type UnitDelayReport,
} from './types.js';

const CAUSE_LABELS: Record<DelayEventKind, string> = {
  stoppage: 'full stoppages',
  bridge_wait: 'bridge traffic hold',
  congestion: 'crowding/congestion',
  convoy_reroute: 'detour around blockage',
  road_cut: 'blocked road cut',
  mud: 'mud footing',
  woodland: 'woodland slowdown',
  gradient: 'steep gradient',
  constriction: 'narrow choke/bridge',
  fatigue: 'high fatigue',
  regroup_wait: 'waiting at regroup point',
  column_transition: 'column-to-line reforming',
  ford_dispatch: 'alternate ford dispatch',
  engineer_recovery: 'engineer convoy recovery',
};

export function recordDelayEvent(
  events: DelayEvent[],
  evt: DelayEvent,
  maxEvents = 512,
): void {
  if (evt.delayTicks <= 0) return;
  if (events.length < maxEvents) {
    events.push(evt);
  }
}

export function diagnoseUnitDelay(
  unit: D63UnitState,
  allEvents: readonly DelayEvent[],
  maxTicks: number,
  totals?: Record<DelayEventKind, number>,
): UnitDelayReport {
  const unitEvents = allEvents.filter((e) => e.unitId === unit.id);
  const breakdown = totals ? { ...totals } : createEmptyDelayBreakdown();
  if (!totals) {
    for (const e of unitEvents) {
      breakdown[e.kind] += e.delayTicks;
    }
  }

  let topCause: DelayEventKind | 'none' = 'none';
  let topTicks = 0;
  for (const [k, v] of Object.entries(breakdown) as [DelayEventKind, number][]) {
    if (v > topTicks) {
      topTicks = v;
      topCause = k;
    }
  }

  const effectiveArrival = unit.arrived && unit.arrivalTick !== null ? unit.arrivalTick : maxTicks;
  const lateByTicks = Math.max(0, effectiveArrival - unit.scheduledEtaTicks);

  let summary: string;
  if (!unit.arrived) {
    const causeText = topCause === 'none' ? 'unknown stall' : `${CAUSE_LABELS[topCause]} (${topTicks} ticks)`;
    summary = `${unit.id} (${unit.kind}) did not arrive within ${maxTicks} ticks (ETA ${unit.scheduledEtaTicks}); primary cause: ${causeText}.`;
  } else if (lateByTicks <= 0) {
    summary = `${unit.id} (${unit.kind}) arrived on time at tick ${unit.arrivalTick} (ETA ${unit.scheduledEtaTicks}).`;
  } else {
    const causeText = topCause === 'none' ? 'cumulative march friction' : `${CAUSE_LABELS[topCause]} (${topTicks} ticks)`;
    summary = `${unit.id} (${unit.kind}) arrived ${lateByTicks} ticks late (tick ${unit.arrivalTick} vs ETA ${unit.scheduledEtaTicks}); primary cause: ${causeText}.`;
  }

  return {
    unitId: unit.id,
    kind: unit.kind,
    scheduledEtaTicks: unit.scheduledEtaTicks,
    actualArrivalTick: unit.arrivalTick,
    arrived: unit.arrived,
    lateByTicks,
    topCause,
    breakdown,
    events: unitEvents,
    summary,
  };
}
