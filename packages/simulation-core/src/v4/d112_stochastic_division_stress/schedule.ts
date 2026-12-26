import {
  D112_BASE_CAMPAIGN_DAYS,
  type D112DaySchedule,
  type D112DaySpec,
  type D112SeedSchedule,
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

/**
 * Generates a deterministic, genuinely seed-driven schedule of ambush timings/intensities,
 * bridge demolition/repair windows, downed-soldier targets, bleedout limits, and supply
 * convoy intervals strictly from the campaign seed.
 */
export function generateD112SeedSchedule(seed: number): D112SeedSchedule {
  const rng = createMulberry32(seed);

  const demolitionDay1Tick = randInt(rng, 10, 26);
  const bridgeRepairTarget = randInt(rng, 18, 34);
  const engineerInterruptOffset = randInt(rng, 4, 10);
  const waveSwitchInterval = randInt(rng, 8, 14);
  const baselineDeadlockCadenceDemolished = randInt(rng, 2, 4);
  const baselineDeadlockCadenceIntact = randInt(rng, 4, 8);

  const convoyDispatchInterval = randInt(rng, 8, 12);
  const convoyArrivalInterval = randInt(rng, 12, 18);
  const dispatchScaleMultiplier = randFloat(rng, 0.85, 1.25, 3);

  const bleedoutLimitTicks = randInt(rng, 14, 22);
  const evacModulus = randInt(rng, 4, 6);

  const decisionIntervals = [12, 15, 18];

  const day1: D112DaySchedule = {
    dayNumber: 1,
    dailyAmbushTick: randInt(rng, 9, 22),
    ambushDownTarget: randInt(rng, 40, 95),
    ambushSupplyLossFrac: randFloat(rng, 0.02, 0.08, 4),
    dailyDemolitionTick: demolitionDay1Tick,
    decisionIntervalTicks: decisionIntervals[randInt(rng, 0, decisionIntervals.length - 1)],
    staminaMinOffset: randFloat(rng, -0.05, 0.04, 3),
    staminaMaxOffset: randFloat(rng, -0.04, 0.05, 3),
    cohesionOffset: randFloat(rng, -0.06, 0.05, 3),
    moraleOffset: randInt(rng, -4, 3),
    crossingPressureOffset: randFloat(rng, -0.05, 0.06, 3),
  };

  const day2: D112DaySchedule = {
    dayNumber: 2,
    dailyAmbushTick: randInt(rng, 12, 26),
    ambushDownTarget: randInt(rng, 10, 45),
    ambushSupplyLossFrac: randFloat(rng, 0.02, 0.09, 4),
    dailyDemolitionTick: null,
    decisionIntervalTicks: decisionIntervals[randInt(rng, 0, decisionIntervals.length - 1)],
    staminaMinOffset: randFloat(rng, -0.04, 0.05, 3),
    staminaMaxOffset: randFloat(rng, -0.04, 0.05, 3),
    cohesionOffset: randFloat(rng, -0.05, 0.06, 3),
    moraleOffset: randInt(rng, -3, 4),
    crossingPressureOffset: randFloat(rng, -0.04, 0.06, 3),
  };

  const day3: D112DaySchedule = {
    dayNumber: 3,
    dailyAmbushTick: randInt(rng, 8, 20),
    ambushDownTarget: randInt(rng, 85, 175),
    ambushSupplyLossFrac: randFloat(rng, 0.03, 0.09, 4),
    dailyDemolitionTick: null,
    decisionIntervalTicks: decisionIntervals[randInt(rng, 0, decisionIntervals.length - 1)],
    staminaMinOffset: randFloat(rng, -0.06, 0.03, 3),
    staminaMaxOffset: randFloat(rng, -0.05, 0.04, 3),
    cohesionOffset: randFloat(rng, -0.07, 0.04, 3),
    moraleOffset: randInt(rng, -5, 2),
    crossingPressureOffset: randFloat(rng, -0.04, 0.07, 3),
  };

  const day4: D112DaySchedule = {
    dayNumber: 4,
    dailyAmbushTick: randInt(rng, 10, 22),
    ambushDownTarget: randInt(rng, 55, 130),
    ambushSupplyLossFrac: randFloat(rng, 0.02, 0.08, 4),
    dailyDemolitionTick: null,
    decisionIntervalTicks: decisionIntervals[randInt(rng, 0, decisionIntervals.length - 1)],
    staminaMinOffset: randFloat(rng, -0.05, 0.04, 3),
    staminaMaxOffset: randFloat(rng, -0.04, 0.05, 3),
    cohesionOffset: randFloat(rng, -0.06, 0.05, 3),
    moraleOffset: randInt(rng, -4, 3),
    crossingPressureOffset: randFloat(rng, -0.05, 0.06, 3),
  };

  const days: readonly [D112DaySchedule, D112DaySchedule, D112DaySchedule, D112DaySchedule] = [
    day1,
    day2,
    day3,
    day4,
  ];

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

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function buildScheduledDays(schedule: D112SeedSchedule): D112DaySpec[] {
  return D112_BASE_CAMPAIGN_DAYS.map((base, idx) => {
    const s = schedule.days[idx];
    const minStam = clamp(base.baseStaminaMin + s.staminaMinOffset, 0.12, 0.55);
    const maxStam = clamp(base.baseStaminaMax + s.staminaMaxOffset, minStam + 0.08, 0.72);
    return {
      ...base,
      decisionIntervalTicks: s.decisionIntervalTicks,
      baseStaminaMin: Number(minStam.toFixed(3)),
      baseStaminaMax: Number(maxStam.toFixed(3)),
      baseCohesion: Number(clamp(base.baseCohesion + s.cohesionOffset, 0.25, 0.8).toFixed(3)),
      baseMorale: clamp(base.baseMorale + s.moraleOffset, -20, 10),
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
