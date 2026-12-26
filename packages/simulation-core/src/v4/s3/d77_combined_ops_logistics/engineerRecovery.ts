import type {
  ArbiterConfig,
  CrossingState,
  TheaterEvent,
  UnitState,
} from './types.js';

export interface DemolitionSchedule {
  crossingId: string;
  demolitionTick: number;
  threatWindowStart: number;
  threatWindowEnd: number;
  interruptStart: number;
  interruptEnd: number;
}

/**
 * Triggers bridge demolition mid-crossing, halting any unit currently on the
 * span and marking it disrupted for recovery tracking.
 */
export function triggerBridgeDemolition(
  crossing: CrossingState,
  units: UnitState[],
  tick: number,
  config: ArbiterConfig,
  events: TheaterEvent[],
  isCoordinated: boolean,
): UnitState[] {
  crossing.status = 'demolished';
  crossing.demolishedAtTick = tick;
  crossing.repairProgress = 0;
  crossing.repairRequiredWork = config.engineerRequiredWork;
  crossing.permanentlyCleared = false;
  crossing.activeDirection = null;
  crossing.waveEntriesCount = 0;
  crossing.inDeadlock = false;

  const halted: UnitState[] = [];
  for (const unit of units) {
    if (unit.assignedCrossingId === crossing.id && unit.status === 'crossing') {
      unit.status = 'halted_demolition';
      unit.wasDisrupted = true;
      unit.crossingStartTick = null;
      unit.crossingTicksRemaining = 0;
      halted.push(unit);
    } else if (unit.assignedCrossingId === crossing.id && unit.status === 'waiting_mouth') {
      unit.wasDisrupted = true;
    }
  }
  crossing.occupantIds = [];

  events.push({
    tick,
    type: 'demolition',
    crossingId: crossing.id,
    detail: `${crossing.id} demolished mid-crossing; ${halted.length} unit(s) halted`,
  });

  if (isCoordinated) {
    events.push({
      tick,
      type: 'engineer_assigned',
      crossingId: crossing.id,
      detail: `Engineer team dispatched to repair ${crossing.id} (${config.engineerRequiredWork} work units)`,
    });
  }

  return halted;
}

/**
 * Advances live interruptible engineer repair on a demolished/repairing/interrupted crossing.
 * Exact partial progress is strictly preserved across interruptions (D63 & v4/s3/maneuver contract).
 */
export function stepEngineerBridgeRepair(
  crossing: CrossingState,
  schedule: DemolitionSchedule,
  tick: number,
  config: ArbiterConfig,
  events: TheaterEvent[],
): { workTick: number; threatTick: number; interrupted: boolean; repaired: boolean } {
  if (crossing.permanentlyCleared || crossing.status === 'open' || crossing.status === 'cleared') {
    return { workTick: 0, threatTick: 0, interrupted: false, repaired: false };
  }

  const underInterrupt = tick >= schedule.interruptStart && tick < schedule.interruptEnd;
  const underThreat = tick >= schedule.threatWindowStart && tick < schedule.threatWindowEnd;

  if (underInterrupt) {
    if (crossing.status !== 'interrupted') {
      crossing.status = 'interrupted';
      crossing.interruptCount++;
      crossing.lastInterruptReason = 'direct_hostile_fire';
      events.push({
        tick,
        type: 'engineer_interrupted',
        crossingId: crossing.id,
        detail: `Repair interrupted at ${crossing.repairProgress.toFixed(1)}/${crossing.repairRequiredWork} (progress preserved)`,
      });
    }
    return { workTick: 0, threatTick: 0, interrupted: true, repaired: false };
  }

  if (crossing.status === 'interrupted') {
    crossing.status = 'repairing';
    events.push({
      tick,
      type: 'engineer_resumed',
      crossingId: crossing.id,
      detail: `Repair resumed from preserved ${crossing.repairProgress.toFixed(1)}/${crossing.repairRequiredWork}`,
    });
  } else if (crossing.status === 'demolished') {
    crossing.status = 'repairing';
  }

  const workDelta = underThreat ? config.underThreatWorkMultiplier : 1.0;
  crossing.repairProgress = Math.min(crossing.repairRequiredWork, crossing.repairProgress + workDelta);
  crossing.workTicks++;

  if (underThreat) {
    crossing.threatTicks++;
    if (tick === schedule.threatWindowStart) {
      events.push({
        tick,
        type: 'engineer_threat',
        crossingId: crossing.id,
        detail: `Repair slowed to ${config.underThreatWorkMultiplier}x under hostile fire`,
      });
    }
  }

  if (crossing.repairProgress >= crossing.repairRequiredWork) {
    crossing.status = 'cleared';
    crossing.permanentlyCleared = true;
    crossing.repairedAtTick = tick;
    events.push({
      tick,
      type: 'bridge_repaired',
      crossingId: crossing.id,
      detail: `${crossing.id} permanently cleared at tick ${tick} (${crossing.workTicks} work ticks, ${crossing.interruptCount} interrupts)`,
    });
    return {
      workTick: 1,
      threatTick: underThreat ? 1 : 0,
      interrupted: false,
      repaired: true,
    };
  }

  return {
    workTick: 1,
    threatTick: underThreat ? 1 : 0,
    interrupted: false,
    repaired: false,
  };
}
