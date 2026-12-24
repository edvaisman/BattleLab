import {
  PRIORITY_RANK,
  type ArbiterConfig,
  type CrossingState,
  type Direction,
  type TheaterEvent,
  type UnitState,
} from './types.js';

export interface ArbiterCounters {
  opposingMouthConflicts: number;
  waveSwitches: number;
  starvationSwitches: number;
  deadlocksDetected: number;
  deadlocksResolved: number;
  headOnDeadlockTicks: number;
  fordDiversions: number;
}

export function createArbiterCounters(): ArbiterCounters {
  return {
    opposingMouthConflicts: 0,
    waveSwitches: 0,
    starvationSwitches: 0,
    deadlocksDetected: 0,
    deadlocksResolved: 0,
    headOnDeadlockTicks: 0,
    fordDiversions: 0,
  };
}

function comparePriority(a: UnitState, b: UnitState): number {
  const rankDiff = PRIORITY_RANK[a.priorityClass] - PRIORITY_RANK[b.priorityClass];
  if (rankDiff !== 0) return rankDiff;
  const waitA = a.waitingSinceTick ?? 0;
  const waitB = b.waitingSinceTick ?? 0;
  if (waitA !== waitB) return waitA - waitB;
  return a.id.localeCompare(b.id);
}

/**
 * Naive uncoordinated crossing logic (baseline):
 * Both opposing mouths attempt to push their lead unit into the bridge
 * simultaneously when empty, locking both columns face-to-face in a head-on
 * deadlock with no alternation or ford diversion.
 */
export function stepNaiveCrossing(
  crossing: CrossingState,
  waitingEast: UnitState[],
  waitingWest: UnitState[],
  tick: number,
  counters: ArbiterCounters,
  events: TheaterEvent[],
): void {
  if (crossing.status !== 'open' && crossing.status !== 'cleared') {
    return;
  }

  const hasBoth = waitingEast.length > 0 && waitingWest.length > 0;
  if (hasBoth) {
    counters.opposingMouthConflicts++;
    crossing.deadlockTicks++;
    if (!crossing.inDeadlock) {
      crossing.inDeadlock = true;
      counters.deadlocksDetected++;
      events.push({
        tick,
        type: 'deadlock_detected',
        crossingId: crossing.id,
        detail: `Head-on deadlock between ${waitingEast[0].id} and ${waitingWest[0].id}`,
      });
    }
    counters.headOnDeadlockTicks++;
    for (const u of waitingEast) u.inDeadlock = true;
    for (const u of waitingWest) u.inDeadlock = true;
    return;
  }

  // Single-direction traffic can enter when empty
  const solo = waitingEast.length > 0 ? waitingEast : waitingWest;
  if (solo.length > 0 && crossing.occupantIds.length < crossing.capacity) {
    const unit = solo[0];
    unit.status = 'crossing';
    unit.inDeadlock = false;
    unit.crossingStartTick = tick;
    unit.crossingTicksRemaining = crossing.traversalTicks;
    crossing.occupantIds.push(unit.id);
    crossing.activeDirection = unit.direction;
    crossing.lastEntryTick = tick;
  }
}

/**
 * Combined-ops bidirectional bridge alternation arbiter (D63 + D67):
 * - Enforces single-direction active waves across narrow bridges.
 * - Grants multi-file headway-spaced waves up to `multiFileMaxWave`.
 * - Prevents starvation via `maxHoldTicks` with `minWaveTicks` hysteresis.
 * - Detects and deterministically resolves head-on deadlocks.
 * - Automatically diverts lower-priority waiting units to open alternate bridges/fords.
 */
export function stepCoordinatedCrossing(
  crossing: CrossingState,
  allCrossings: CrossingState[],
  waitingEast: UnitState[],
  waitingWest: UnitState[],
  tick: number,
  config: ArbiterConfig,
  counters: ArbiterCounters,
  events: TheaterEvent[],
): void {
  const isPassable = crossing.status === 'open' || crossing.status === 'cleared';
  if (!isPassable) {
    // Divert any waiting units to the best open alternate crossing.
    const allWaiting = [...waitingEast, ...waitingWest].sort(comparePriority);
    for (const u of allWaiting) {
      const alt = pickAlternateCrossing(crossing.id, allCrossings, u.kind);
      if (alt) {
        u.assignedCrossingId = alt.id;
        u.status = 'rerouting';
        u.wasDiverted = true;
        u.rerouteTransitRemaining = alt.kind === 'ford' ? 6 : 5;
        counters.fordDiversions++;
        events.push({
          tick,
          type: 'ford_diversion',
          crossingId: crossing.id,
          unitId: u.id,
          detail: `Diverted from closed ${crossing.id} to open ${alt.id}`,
        });
      }
    }
    return;
  }

  waitingEast.sort(comparePriority);
  waitingWest.sort(comparePriority);

  // Check if either mouth has units waiting too long while another crossing is open.
  const openAlternate = allCrossings.find(
    (c) => c.id !== crossing.id && (c.status === 'open' || c.status === 'cleared') && c.occupantIds.length < c.capacity,
  );
  if (openAlternate && waitingEast.length > 0 && waitingWest.length > 0) {
    const eastLead = waitingEast[0];
    const westLead = waitingWest[0];
    const loserList = comparePriority(eastLead, westLead) <= 0 ? waitingWest : waitingEast;
    for (let i = loserList.length - 1; i >= 0; i--) {
      const candidate = loserList[i];
      const waited = candidate.waitingSinceTick !== null ? tick - candidate.waitingSinceTick : 0;
      if (waited >= config.fordDispatchWaitThreshold && candidate.priorityClass !== 'retreating_wounded') {
        loserList.splice(i, 1);
        candidate.assignedCrossingId = openAlternate.id;
        candidate.status = 'rerouting';
        candidate.wasDiverted = true;
        candidate.rerouteTransitRemaining = openAlternate.kind === 'ford' ? 6 : 5;
        counters.fordDiversions++;
        events.push({
          tick,
          type: 'ford_diversion',
          crossingId: crossing.id,
          unitId: candidate.id,
          detail: `Congestion diversion after ${waited} ticks wait to ${openAlternate.id}`,
        });
      }
    }
  }

  const hasEast = waitingEast.length > 0;
  const hasWest = waitingWest.length > 0;

  if (!hasEast && !hasWest) {
    if (crossing.occupantIds.length === 0) {
      crossing.activeDirection = null;
      crossing.waveEntriesCount = 0;
      crossing.inDeadlock = false;
      crossing.deadlockTicks = 0;
    }
    return;
  }

  // If crossing is currently occupied, hold opposing mouth until clear.
  if (crossing.occupantIds.length > 0) {
    const activeDir = crossing.activeDirection;
    const sameQueue = activeDir === 'eastbound' ? waitingEast : waitingWest;
    const oppQueue = activeDir === 'eastbound' ? waitingWest : waitingEast;
    if (oppQueue.length > 0) {
      counters.opposingMouthConflicts++;
    }
    // Same-direction multi-file wave entry with headway spacing (D63 contract)
    if (
      activeDir !== null &&
      sameQueue.length > 0 &&
      crossing.occupantIds.length < crossing.capacity &&
      crossing.waveEntriesCount < config.multiFileMaxWave &&
      tick - crossing.lastEntryTick >= config.multiFileHeadwayTicks
    ) {
      const oppStarving =
        oppQueue.length > 0 && tick - crossing.waveStartTick >= config.maxHoldTicks;
      if (!oppStarving) {
        const nextUnit = sameQueue[0];
        admitUnitToCrossing(crossing, nextUnit, tick);
      }
    }
    return;
  }

  // Crossing is empty — choose active wave direction deterministically.
  let chosenDir: Direction;
  const waveElapsed = tick - crossing.waveStartTick;
  const prevDir = crossing.activeDirection;

  if (hasEast && !hasWest) {
    chosenDir = 'eastbound';
  } else if (hasWest && !hasEast) {
    chosenDir = 'westbound';
  } else {
    // Both mouths occupied: apply starvation prevention, hysteresis, and priority.
    const eastLead = waitingEast[0];
    const westLead = waitingWest[0];
    const eastWait = eastLead.waitingSinceTick !== null ? tick - eastLead.waitingSinceTick : 0;
    const westWait = westLead.waitingSinceTick !== null ? tick - westLead.waitingSinceTick : 0;

    if (prevDir !== null && waveElapsed >= config.maxHoldTicks) {
      chosenDir = prevDir === 'eastbound' ? 'westbound' : 'eastbound';
      counters.starvationSwitches++;
      counters.waveSwitches++;
      events.push({
        tick,
        type: 'starvation_switch',
        crossingId: crossing.id,
        detail: `Starvation switch from ${prevDir} to ${chosenDir} after ${waveElapsed} ticks`,
      });
    } else if (prevDir !== null && waveElapsed < config.minWaveTicks) {
      // Hysteresis: keep previous direction briefly to avoid thrashing
      chosenDir = prevDir;
    } else if (comparePriority(eastLead, westLead) !== 0) {
      chosenDir = comparePriority(eastLead, westLead) < 0 ? 'eastbound' : 'westbound';
      if (prevDir !== null && chosenDir !== prevDir) {
        counters.waveSwitches++;
        events.push({
          tick,
          type: 'wave_switch',
          crossingId: crossing.id,
          detail: `Priority wave switch from ${prevDir} to ${chosenDir}`,
        });
      }
    } else {
      chosenDir = eastWait >= westWait ? 'eastbound' : 'westbound';
      if (prevDir !== null && chosenDir !== prevDir) {
        counters.waveSwitches++;
        events.push({
          tick,
          type: 'wave_switch',
          crossingId: crossing.id,
          detail: `Wait-time wave switch from ${prevDir} to ${chosenDir}`,
        });
      }
    }
  }

  // Begin new wave if direction changed, crossing was idle, or prior wave completed maxWave while empty.
  if (crossing.activeDirection !== chosenDir || crossing.waveEntriesCount >= config.multiFileMaxWave) {
    crossing.activeDirection = chosenDir;
    crossing.waveStartTick = tick;
    crossing.waveEntriesCount = 0;
  }

  const chosenQueue = chosenDir === 'eastbound' ? waitingEast : waitingWest;
  const admitCount = Math.min(
    chosenQueue.length,
    crossing.capacity - crossing.occupantIds.length,
    config.multiFileMaxWave - crossing.waveEntriesCount,
  );
  if (admitCount > 0) {
    // Only admit lead unit this tick; subsequent units enter via headway spacing.
    admitUnitToCrossing(crossing, chosenQueue[0], tick);
  }
  if (crossing.inDeadlock) {
    crossing.inDeadlock = false;
    crossing.deadlockTicks = 0;
    counters.deadlocksResolved++;
    events.push({
      tick,
      type: 'deadlock_resolved',
      crossingId: crossing.id,
      detail: `Deadlock resolved via wave grant to ${chosenDir}`,
    });
  }
}

function admitUnitToCrossing(crossing: CrossingState, unit: UnitState, tick: number): void {
  unit.status = 'crossing';
  unit.inDeadlock = false;
  unit.crossingStartTick = tick;
  unit.crossingTicksRemaining = crossing.traversalTicks;
  crossing.occupantIds.push(unit.id);
  crossing.lastEntryTick = tick;
  crossing.waveEntriesCount++;
}

export function pickAlternateCrossing(
  excludedId: string,
  allCrossings: CrossingState[],
  _unitKind: UnitState['kind'],
): CrossingState | null {
  const candidates = allCrossings.filter(
    (c) => c.id !== excludedId && (c.status === 'open' || c.status === 'cleared'),
  );
  if (candidates.length === 0) return null;
  // Prefer open bridges over fords, then lowest occupancy.
  candidates.sort((a, b) => {
    const kindDiff = (a.kind === 'bridge' ? 0 : 1) - (b.kind === 'bridge' ? 0 : 1);
    if (kindDiff !== 0) return kindDiff;
    return a.occupantIds.length - b.occupantIds.length || a.id.localeCompare(b.id);
  });
  return candidates[0];
}
