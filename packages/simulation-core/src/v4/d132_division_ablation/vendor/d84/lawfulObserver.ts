import type { D84LawfulObservation, D84LawfulReport, D84RawObservation } from './types.js';

export const FORBIDDEN_OBSERVATION_KEYS: readonly string[] = [
  'hiddenEnemyIntent',
  'trueEnemyStrength',
  'enemySupplySecret',
  'enemyQueuedAction',
  'futureTickReport',
];

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  if (v < 0) return 0;
  if (v > 1) return 1;
  return v;
}

/**
 * Strict allow-list observation sanitizer (identical contract to Drop 75):
 * - Drops all hidden/private enemy properties.
 * - Drops any report from the future (observedTick > currentTick).
 * - Computes report age and exponential confidence decay.
 */
export function sanitizeLawfulObservation(raw: D84RawObservation): D84LawfulObservation {
  const reports: D84LawfulReport[] = [];
  for (const r of raw.reports) {
    if (r.observedTick > raw.tick) continue;
    const ageTicks = Math.max(0, raw.tick - r.observedTick);
    const decay = Math.exp(-ageTicks / 155);
    reports.push({
      sector: r.sector,
      observedTick: r.observedTick,
      ageTicks,
      estimatedStrength: Math.max(0, Math.round(r.estimatedStrength)),
      rawConfidence: clamp01(r.confidence),
      decayedConfidence: clamp01(r.confidence * decay),
      pressureSignal: Math.max(-1, Math.min(1, r.pressureSignal)),
    });
  }

  return Object.freeze({
    tick: raw.tick,
    maxTicks: raw.maxTicks,
    theater: raw.theater,
    seat: raw.seat,
    own: Object.freeze({
      alive: Object.freeze({
        left: raw.own.alive.left,
        center: raw.own.alive.center,
        right: raw.own.alive.right,
      }),
      totalAlive: raw.own.totalAlive,
      deaths: raw.own.deaths,
      routing: raw.own.routing,
      supply: clamp01(raw.own.supply),
      morale: clamp01(raw.own.morale),
      objectiveControl: clamp01(raw.own.objectiveControl),
      reserveReady: raw.own.reserveReady,
    }),
    reports: Object.freeze(reports),
    objectiveDelta: raw.objectiveDelta,
    theaterPhase: raw.theaterPhase,
  });
}

/**
 * Audits a sanitized observation for any forbidden hidden/private keys or future-dated reports.
 * Returns the exact number of fog-leak violations detected (must be 0).
 */
export function countFogLeakViolations(obs: D84LawfulObservation): number {
  let violations = 0;
  const record = obs as unknown as Record<string, unknown>;
  for (const key of FORBIDDEN_OBSERVATION_KEYS) {
    if (Object.prototype.hasOwnProperty.call(record, key) && record[key] !== undefined) {
      violations += 1;
    }
  }
  for (const r of obs.reports) {
    if (r.observedTick > obs.tick) {
      violations += 1;
    }
  }
  return violations;
}
