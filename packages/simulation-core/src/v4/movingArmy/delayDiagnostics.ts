import {
  createEmptyDelayBreakdown,
  type DelayEvent,
  type DelayEventKind,
  type MovingArmyUnitState,
  type UnitDelayReport,
} from './types.js';

const DELAY_LABELS: Record<DelayEventKind, string> = {
  stoppage: 'full stoppages',
  bridge_wait: 'bridge traffic hold',
  congestion: 'crowding/congestion',
  convoy_reroute: 'reroute around stopped convoy',
  road_cut: 'blocked road cut',
  mud: 'mud footing drag',
  woodland: 'woodland slowdown',
  gradient: 'steep gradient climb',
  constriction: 'choke constriction',
  fatigue: 'exhaustion/fatigue',
  regroup_wait: 'waiting at regroup point',
  column_transition: 'column-to-line transition',
};

/**
 * Append a delay event to the unit's bounded diagnostic journal.
 */
export function recordDelayEvent(
  events: DelayEvent[],
  event: DelayEvent,
  maxEvents = 256,
): void {
  if (event.delayTicks <= 0) return;
  if (events.length < maxEvents) {
    events.push(event);
  }
}

/**
 * Build an explainable "why a unit is late" report directly from recorded
 * stoppage, terrain, bridge, reroute, and congestion events.
 */
export function diagnoseUnitDelay(
  unit: MovingArmyUnitState,
  allEvents: readonly DelayEvent[],
  maxTicks: number,
  exactBreakdown?: Record<DelayEventKind, number>,
): UnitDelayReport {
  const unitEvents = allEvents.filter((e) => e.unitId === unit.id);
  const breakdown = exactBreakdown ? { ...exactBreakdown } : createEmptyDelayBreakdown();
  if (!exactBreakdown) {
    for (const e of unitEvents) {
      breakdown[e.kind] += e.delayTicks;
    }
  }

  let topCause: DelayEventKind | 'none' = 'none';
  let topVal = 0;
  for (const [k, v] of Object.entries(breakdown) as [DelayEventKind, number][]) {
    if (v > topVal) {
      topVal = v;
      topCause = k;
    }
  }

  const endTick = unit.arrived && unit.arrivalTick !== null ? unit.arrivalTick : maxTicks;
  const lateByTicks = Math.max(0, endTick - unit.scheduledEtaTicks);

  let summary: string;
  if (unit.arrived && lateByTicks === 0) {
    summary = `${unit.id} (${unit.kind}) arrived on time at tick ${unit.arrivalTick} (ETA ${unit.scheduledEtaTicks}).`;
  } else if (unit.arrived) {
    const causeText = topCause === 'none' ? 'minor pacing variance' : `${DELAY_LABELS[topCause]} (${topVal} ticks)`;
    summary = `${unit.id} (${unit.kind}) arrived ${lateByTicks} ticks late (tick ${unit.arrivalTick} vs ETA ${unit.scheduledEtaTicks}); primary cause: ${causeText}.`;
  } else {
    const causeText = topCause === 'none' ? 'route unresolved' : `${DELAY_LABELS[topCause]} (${topVal} ticks)`;
    summary = `${unit.id} (${unit.kind}) did not arrive within ${maxTicks} ticks (ETA ${unit.scheduledEtaTicks}); primary cause: ${causeText}.`;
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
