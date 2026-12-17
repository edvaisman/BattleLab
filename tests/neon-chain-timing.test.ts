import { describe, expect, it } from 'vitest';
import {
  computeTimingEstimates,
  evaluateTimingScreen,
  runTimingEpisode,
  STAY_THRESHOLD_TICKS,
  TICKS_PER_SECOND,
} from '../tools/neon-chain-timing/study.js';

describe('neon-chain-timing study', () => {
  it('computes exact synthetic distance/time lower bounds and readiness heuristics', () => {
    // Unit at (0, 0), target zone center (100, 0) radius 20 -> edge distance = 80m.
    // Pace = 4.0 m/s -> 0.2 m/tick -> genuine lower bound = 80 / 0.2 = 400 ticks.
    const fresh = computeTimingEstimates(
      {
        x: 0,
        z: 0,
        pace: 4.0,
        energy: 1,
        stress: 0,
        cohesion: 1,
        stalled: false,
        traffic: false,
        alreadyInsideTarget: false,
      },
      { x: 100, z: 0, radius: 20, goalX: 100, goalZ: 0 },
    );
    expect(fresh.edgeDistanceM).toBe(80);
    expect(fresh.goalDistanceM).toBe(100);
    expect(fresh.pacePerTick).toBeCloseTo(4.0 / TICKS_PER_SECOND, 6);
    expect(fresh.lowerBoundEdgeTicks).toBe(400);
    expect(fresh.optimisticGoalTicks).toBe(500);
    expect(fresh.readinessFactor).toBe(1);
    expect(fresh.readinessAdjustedEdgeTicks).toBe(400);

    // Tired, stressed, stalled, crowded unit keeps the same physical lower bound
    // but gets a strictly larger readiness-adjusted heuristic.
    const degraded = computeTimingEstimates(
      {
        x: 0,
        z: 0,
        pace: 4.0,
        energy: 0.4,
        stress: 0.5,
        cohesion: 0.5,
        stalled: true,
        traffic: true,
        alreadyInsideTarget: false,
      },
      { x: 100, z: 0, radius: 20, goalX: 100, goalZ: 0 },
    );
    expect(degraded.lowerBoundEdgeTicks).toBe(400);
    expect(degraded.readinessFactor).toBeLessThan(1);
    expect(degraded.readinessAdjustedEdgeTicks).toBeGreaterThan(degraded.lowerBoundEdgeTicks);

    // Already inside target zone -> 0 edge distance and 0 lower bound ticks.
    const inside = computeTimingEstimates(
      {
        x: 90,
        z: 0,
        pace: 4.0,
        energy: 0.8,
        stress: 0.1,
        cohesion: 0.9,
        stalled: false,
        traffic: false,
        alreadyInsideTarget: true,
      },
      { x: 100, z: 0, radius: 20, goalX: 100, goalZ: 0 },
    );
    expect(inside.edgeDistanceM).toBe(0);
    expect(inside.lowerBoundEdgeTicks).toBe(0);
    expect(inside.readinessAdjustedEdgeTicks).toBe(0);
  });

  it('separates clock-only vs public score-gap screens and arrival vs 20-tick stay', () => {
    // Estimate = 200 ticks. Clock remaining = 600 ticks, but public score-gap window = 150 ticks.
    const clockScreen = evaluateTimingScreen(200, 600, STAY_THRESHOLD_TICKS);
    const scoreGapScreen = evaluateTimingScreen(200, 150, STAY_THRESHOLD_TICKS);

    expect(clockScreen.arrivalReachable).toBe(true);
    expect(clockScreen.stay20Reachable).toBe(true);
    expect(scoreGapScreen.arrivalReachable).toBe(false);
    expect(scoreGapScreen.stay20Reachable).toBe(false);
    expect(scoreGapScreen.arrivalSlackTicks).toBe(-50);

    // Edge case: enough time to touch the zone (205 >= 200) but not stay >= 20 ticks (205 < 220).
    const briefTouch = evaluateTimingScreen(200, 205, STAY_THRESHOLD_TICKS);
    expect(briefTouch.arrivalReachable).toBe(true);
    expect(briefTouch.stay20Reachable).toBe(false);
    expect(briefTouch.stay20SlackTicks).toBe(-15);
  });

  it('is strictly deterministic on repeated runs and tracks categories cleanly', () => {
    const first = runTimingEpisode('neon_lantern_relay', 17600000, 0);
    const second = runTimingEpisode('neon_lantern_relay', 17600000, 0);

    expect(first.summary).toEqual(second.summary);
    expect(first.orders).toEqual(second.orders);
    expect(first.ineligible).toEqual(second.ineligible);

    expect(first.summary.acceptedObjectiveOrders).toBeGreaterThan(0);
    for (const o of first.orders) {
      expect(o.estimate.lowerBoundEdgeTicks).toBeGreaterThanOrEqual(0);
      expect(o.estimate.readinessAdjustedEdgeTicks).toBeGreaterThanOrEqual(
        o.estimate.lowerBoundEdgeTicks,
      );
      expect(o.crossedBriefly && o.stayed20Plus).toBe(false);
      if (o.earnedCaptureCredit) {
        expect(o.totalInsideTicks).toBeGreaterThan(0);
      }
    }
  });
});
