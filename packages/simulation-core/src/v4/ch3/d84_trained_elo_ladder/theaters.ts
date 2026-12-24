import type { D84TheaterConfig, D84TheaterId } from './types';

export const D84_THEATER_IDS: readonly D84TheaterId[] = [
  'contested_ridge',
  'river_crossing',
  'supply_lines',
];

export const D84_THEATERS: Record<D84TheaterId, D84TheaterConfig> = {
  contested_ridge: {
    id: 'contested_ridge',
    label: 'Contested Ridge',
    maxTicks: 480,
    tickStep: 40,
    initialForcePerSide: 1000,
    centerDefenseBonus: 0.24,
    flankMultiplier: 1.18,
    crossingPenalty: 0.0,
    supplyDrainPerTick: 0.022,
    interdictSupplyPenalty: 0.055,
    reportStalenessMax: 120,
    reportNoiseScale: 0.075,
    objectiveWeightForce: 0.42,
    objectiveWeightControl: 0.44,
    objectiveWeightSupply: 0.14,
  },
  river_crossing: {
    id: 'river_crossing',
    label: 'River Crossing',
    maxTicks: 520,
    tickStep: 40,
    initialForcePerSide: 1000,
    centerDefenseBonus: 0.30,
    flankMultiplier: 1.12,
    crossingPenalty: 0.16,
    supplyDrainPerTick: 0.025,
    interdictSupplyPenalty: 0.06,
    reportStalenessMax: 150,
    reportNoiseScale: 0.095,
    objectiveWeightForce: 0.46,
    objectiveWeightControl: 0.40,
    objectiveWeightSupply: 0.14,
  },
  supply_lines: {
    id: 'supply_lines',
    label: 'Supply Lines',
    maxTicks: 560,
    tickStep: 40,
    initialForcePerSide: 1000,
    centerDefenseBonus: 0.10,
    flankMultiplier: 1.32,
    crossingPenalty: 0.04,
    supplyDrainPerTick: 0.036,
    interdictSupplyPenalty: 0.11,
    reportStalenessMax: 160,
    reportNoiseScale: 0.11,
    objectiveWeightForce: 0.36,
    objectiveWeightControl: 0.30,
    objectiveWeightSupply: 0.34,
  },
};

export function getTheaterConfig(id: D84TheaterId): D84TheaterConfig {
  return D84_THEATERS[id];
}
