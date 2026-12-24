import {
  D132_BASE_CAMPAIGN_DAYS,
  type D132DayNumber,
  type D132DaySchedule,
  type D132DaySpec,
  type D132SeedSchedule,
} from './types.js';

function fnv1aHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x84222325;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

function createMulberry32(seed: number): () => number {
  let state = (seed ^ 0x6d2b79f5) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function randFloat(rng: () => number, min: number, max: number, decimals = 4): number {
  const val = min + rng() * (max - min);
  return Number(val.toFixed(decimals));
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Generates a deterministic seed-driven 4-day division-scale (400 ticks/day) Ashford Valley
 * schedule strictly from the campaign seed.
 */
export function generateD132SeedSchedule(seed: number): D132SeedSchedule {
  const rng = createMulberry32(seed);

  const demolitionDay1Tick = randInt(rng, 80, 180);
  const bridgeRepairTarget = randInt(rng, 140, 220);
  const engineerInterruptOffset = randInt(rng, 25, 55);
  const waveSwitchInterval = randInt(rng, 60, 100);
  const baselineDeadlockCadenceDemolished = randInt(rng, 8, 16);
  const baselineDeadlockCadenceIntact = randInt(rng, 24, 48);

  const convoyDispatchInterval = randInt(rng, 50, 75);
  const convoyArrivalInterval = randInt(rng, 70, 100);
  const dispatchScaleMultiplier = randFloat(rng, 0.85, 1.2, 3);

  const bleedoutLimitTicks = randInt(rng, 18, 30);
  const evacModulus = randInt(rng, 4, 6);

  const decisionIntervals = [16, 20, 24];

  const days: D132DaySchedule[] = D132_BASE_CAMPAIGN_DAYS.map((base) => {
    const isRidge = base.terrainPreset === 'rolling_hills';
    const isPlains = base.terrainPreset === 'open_plains';
    const isRiver = base.terrainPreset === 'river_crossing';
    const dailyAmbushTick = isRidge
      ? randInt(rng, 120, 260)
      : isPlains
        ? randInt(rng, 160, 320)
        : randInt(rng, 110, 250);
    const ambushDownTarget = isRidge
      ? randInt(rng, 150, 300)
      : isPlains
        ? randInt(rng, 67, 150)
        : isRiver
          ? randInt(rng, 100, 200)
          : randInt(rng, 117, 233);
    const ambushSupplyLossFrac = isRidge
      ? randFloat(rng, 0.03, 0.08, 4)
      : randFloat(rng, 0.02, 0.07, 4);
    const dailyDemolitionTick = base.dayNumber === 1 ? demolitionDay1Tick : null;
    const decisionIntervalTicks = decisionIntervals[randInt(rng, 0, decisionIntervals.length - 1)];

    return {
      dayNumber: base.dayNumber as D132DayNumber,
      dailyAmbushTick,
      ambushDownTarget,
      ambushSupplyLossFrac,
      dailyDemolitionTick,
      decisionIntervalTicks,
      staminaMinOffset: randFloat(rng, isRidge ? -0.05 : -0.04, isPlains ? 0.05 : 0.04, 3),
      staminaMaxOffset: randFloat(rng, -0.04, 0.05, 3),
      cohesionOffset: randFloat(rng, isRidge ? -0.06 : -0.05, isPlains ? 0.05 : 0.04, 3),
      moraleOffset: randInt(rng, isRidge ? -4 : -3, isPlains ? 4 : 3),
      crossingPressureOffset: randFloat(rng, -0.04, 0.06, 3),
    };
  });

  const scheduleDigest = fnv1aHex(
    [
      seed,
      demolitionDay1Tick,
      bridgeRepairTarget,
      engineerInterruptOffset,
      waveSwitchInterval,
      baselineDeadlockCadenceDemolished,
      baselineDeadlockCadenceIntact,
      convoyDispatchInterval,
      convoyArrivalInterval,
      dispatchScaleMultiplier,
      bleedoutLimitTicks,
      evacModulus,
      ...days.map((d) =>
        [
          d.dayNumber,
          d.dailyAmbushTick,
          d.ambushDownTarget,
          d.ambushSupplyLossFrac,
          d.dailyDemolitionTick ?? 'none',
          d.decisionIntervalTicks,
          d.staminaMinOffset,
          d.staminaMaxOffset,
          d.cohesionOffset,
          d.moraleOffset,
          d.crossingPressureOffset,
        ].join(','),
      ),
    ].join('|'),
  );

  return {
    seed,
    demolitionDay1Tick,
    bridgeRepairTarget,
    engineerInterruptOffset,
    waveSwitchInterval,
    baselineDeadlockCadenceDemolished,
    baselineDeadlockCadenceIntact,
    convoyDispatchInterval,
    convoyArrivalInterval,
    dispatchScaleMultiplier,
    bleedoutLimitTicks,
    evacModulus,
    days,
    scheduleDigest,
  };
}

export function buildScheduledDays(schedule: D132SeedSchedule): D132DaySpec[] {
  return D132_BASE_CAMPAIGN_DAYS.map((base, idx) => {
    const s = schedule.days[idx];
    const minStam = clamp(base.baseStaminaMin + s.staminaMinOffset, 0.14, 0.55);
    const maxStam = clamp(base.baseStaminaMax + s.staminaMaxOffset, minStam + 0.08, 0.72);
    return {
      ...base,
      decisionIntervalTicks: s.decisionIntervalTicks,
      baseStaminaMin: Number(minStam.toFixed(3)),
      baseStaminaMax: Number(maxStam.toFixed(3)),
      baseCohesion: Number(clamp(base.baseCohesion + s.cohesionOffset, 0.28, 0.8).toFixed(3)),
      baseMorale: clamp(base.baseMorale + s.moraleOffset, -18, 10),
      crossingPressureBonus: Number(
        clamp(base.crossingPressureBonus + s.crossingPressureOffset, 0.1, 0.45).toFixed(3),
      ),
      dailyDemolitionTick: s.dailyDemolitionTick,
      dailyAmbushTick: s.dailyAmbushTick,
      ambushDownTarget: s.ambushDownTarget,
      ambushSupplyLossFrac: s.ambushSupplyLossFrac,
    };
  });
}
