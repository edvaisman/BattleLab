import type { BattleSimulation } from '@battlelab/simulation-core';
import type { Observation } from '../packages/simulation-core/src/v3/policy.js';

export function mockObservation(
  sim: BattleSimulation,
  idx: number,
  overrides: Partial<Observation> = {},
): Observation {
  const f = sim.formations[idx];
  const g = sim.mission!.current.groups[idx];
  return {
    tick: sim.tick,
    profile: g.profile,
    current: g.intent,
    since: g.since,
    readyAt: g.readyAt,
    people: f.aliveCount,
    fraction: f.aliveCount / Math.max(1, f.initialCount),
    cohesion: 0.9,
    slotError: 0,
    energy: f.avgStamina,
    strain: 0.1,
    reserve: !g.released,
    atGoal: false,
    contestable: true,
    gap: 18,
    hasTokens: g.tokens > 0,
    markerAvailable: false,
    exhaustedRole: false,
    blocked: false,
    pressured: false,
    warned: false,
    defending: false,
    canRide: g.riding,
    aggression: 50,
    discipline: 50,
    drift: 0,
    ...overrides,
  };
}
