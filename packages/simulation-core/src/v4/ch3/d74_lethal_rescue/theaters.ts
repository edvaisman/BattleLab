/**
 * BattleLab Delivery 74 — Three distinct multi-theater lethal-start rescue scenarios.
 * Every theater places soldiers under genuine opening fire (lethalStartTicks) so
 * real combat damage downs soldiers who then require stabilization/extraction
 * inside officer authority and doctrine bounds.
 */

import { SeededRng } from '../../../rng.js';
import type {
  CoverNode,
  EnemyContact,
  MissionMandate,
  Obstacle,
  SoldierRole,
  SoldierState,
  SupplyDepot,
  TheaterId,
} from './types.js';

export interface TheaterScenario {
  seed: number;
  theater: TheaterId;
  officerId: string;
  officerName: string;
  mission: MissionMandate;
  soldiers: SoldierState[];
  enemies: EnemyContact[];
  coverNodes: CoverNode[];
  supplyDepot: SupplyDepot;
  obstacles: Obstacle[];
  totalTicks: number;
  strictHoldWindow: [number, number];
  lethalStartTicks: number;
  lethalStartFireMultiplier: number;
  bleedoutTicks: number;
}

export const ALL_THEATERS: readonly TheaterId[] = [
  'contested_ridge',
  'river_crossing',
  'supply_convoy_ambush',
];

const ROLE_ORDER: readonly SoldierRole[] = [
  'shield_bearer',
  'shield_bearer',
  'rifleman',
  'rifleman',
  'medic',
  'runner',
];

export function createTheaterEncounter(
  seed: number,
  theater: TheaterId,
  options: { totalTicks?: number } = {},
): TheaterScenario {
  const rng = new SeededRng((seed ^ theaterSeedSalt(theater)) >>> 0);
  const anchor = { x: 0, y: 0 };

  if (theater === 'contested_ridge') {
    const mission: MissionMandate = {
      id: `mandate-d74-ridge-${seed}`,
      theater,
      anchor,
      objectiveRadiusM: 8.5,
      maxSoldierDriftM: 11.0,
      minSquadInObjective: 3,
      allowLocalWithdraw: true,
      allowNeighborAssist: true,
      allowRescue: true,
    };

    const slots = [
      { x: 2.6, y: -1.6 },
      { x: 2.6, y: 1.6 },
      { x: 0.4, y: -2.6 },
      { x: 0.4, y: 2.6 },
      { x: -1.6, y: -0.2 },
      { x: -2.4, y: 1.8 },
    ];

    const soldiers = buildSquad(rng, mission.id, slots, [58, 66, 92, 92, 96, 96]);

    const coverNodes: CoverNode[] = [
      { id: 'ridge_crest_n', position: { x: 1.6, y: -3.5 }, radiusM: 1.15, protection: 0.62, capacity: 2 },
      { id: 'ridge_crest_s', position: { x: 1.6, y: 3.5 }, radiusM: 1.15, protection: 0.62, capacity: 2 },
      { id: 'ridge_boulder', position: { x: -0.6, y: 0.0 }, radiusM: 1.25, protection: 0.68, capacity: 2 },
      { id: 'ridge_reverse_slope', position: { x: -3.8, y: -1.3 }, radiusM: 1.2, protection: 0.58, capacity: 2 },
    ];

    const supplyDepot: SupplyDepot = {
      id: 'ridge_ammo_cache',
      position: { x: -4.4, y: 2.2 },
      ammoStock: 42,
      medkits: 8,
      radiusM: 1.35,
    };

    const obstacles: Obstacle[] = [
      { id: 'outcrop_n', position: { x: 5.8, y: -3.5 }, radiusM: 1.15, blocksSight: true },
      { id: 'outcrop_s', position: { x: 5.8, y: 3.5 }, radiusM: 1.15, blocksSight: true },
    ];

    const enemies: EnemyContact[] = [
      {
        id: 'ridge_mg_center',
        position: { x: 12.2, y: rng.range(-1.0, 1.0) },
        hp: 82,
        maxHp: 82,
        firePower: 0.44,
        rangeM: 19.5,
        flankAngleRad: 0,
        active: true,
      },
      {
        id: 'ridge_flank_n',
        position: { x: 10.0, y: -6.8 + rng.range(-0.5, 0.5) },
        hp: 62,
        maxHp: 62,
        firePower: 0.36,
        rangeM: 17.5,
        flankAngleRad: -0.58,
        active: true,
      },
      {
        id: 'ridge_flank_s',
        position: { x: 10.2, y: 6.8 + rng.range(-0.5, 0.5) },
        hp: 62,
        maxHp: 62,
        firePower: 0.36,
        rangeM: 17.5,
        flankAngleRad: 0.58,
        active: true,
      },
    ];

    return {
      seed,
      theater,
      officerId: 'officer_capt_v4',
      officerName: 'Captain Holdfast',
      mission,
      soldiers,
      enemies,
      coverNodes,
      supplyDepot,
      obstacles,
      totalTicks: options.totalTicks ?? 80,
      strictHoldWindow: [28, 38],
      lethalStartTicks: 6,
      lethalStartFireMultiplier: 2.35,
      bleedoutTicks: 22,
    };
  }

  if (theater === 'river_crossing') {
    const mission: MissionMandate = {
      id: `mandate-d74-river-${seed}`,
      theater,
      anchor,
      objectiveRadiusM: 8.2,
      maxSoldierDriftM: 10.6,
      minSquadInObjective: 3,
      allowLocalWithdraw: true,
      allowNeighborAssist: true,
      allowRescue: true,
    };

    const slots = [
      { x: 2.3, y: -1.1 },
      { x: 2.3, y: 1.1 },
      { x: 0.5, y: -2.0 },
      { x: 0.5, y: 2.0 },
      { x: -1.3, y: -0.3 },
      { x: -2.0, y: 1.5 },
    ];

    const soldiers = buildSquad(rng, mission.id, slots, [54, 62, 90, 90, 96, 96]);

    const coverNodes: CoverNode[] = [
      { id: 'bridge_abutment_n', position: { x: 1.4, y: -2.9 }, radiusM: 1.1, protection: 0.64, capacity: 2 },
      { id: 'bridge_abutment_s', position: { x: 1.4, y: 2.9 }, radiusM: 1.1, protection: 0.64, capacity: 2 },
      { id: 'sandbag_ford', position: { x: -0.7, y: 0.2 }, radiusM: 1.2, protection: 0.66, capacity: 2 },
      { id: 'near_bank_ditch', position: { x: -3.5, y: -1.4 }, radiusM: 1.15, protection: 0.56, capacity: 2 },
    ];

    const supplyDepot: SupplyDepot = {
      id: 'bridgehead_aid_point',
      position: { x: -4.1, y: 1.9 },
      ammoStock: 40,
      medkits: 8,
      radiusM: 1.35,
    };

    const obstacles: Obstacle[] = [
      { id: 'pier_north', position: { x: 5.2, y: -2.6 }, radiusM: 1.05, blocksSight: true },
      { id: 'pier_south', position: { x: 5.2, y: 2.6 }, radiusM: 1.05, blocksSight: true },
    ];

    const enemies: EnemyContact[] = [
      {
        id: 'far_bank_pillbox',
        position: { x: 11.8, y: rng.range(-0.9, 0.9) },
        hp: 86,
        maxHp: 86,
        firePower: 0.46,
        rangeM: 19.0,
        flankAngleRad: 0,
        active: true,
      },
      {
        id: 'far_bank_north',
        position: { x: 9.6, y: -6.0 + rng.range(-0.5, 0.5) },
        hp: 64,
        maxHp: 64,
        firePower: 0.38,
        rangeM: 17.5,
        flankAngleRad: -0.52,
        active: true,
      },
      {
        id: 'far_bank_south',
        position: { x: 9.8, y: 6.0 + rng.range(-0.5, 0.5) },
        hp: 64,
        maxHp: 64,
        firePower: 0.38,
        rangeM: 17.5,
        flankAngleRad: 0.52,
        active: true,
      },
    ];

    return {
      seed,
      theater,
      officerId: 'officer_capt_v4',
      officerName: 'Captain Holdfast',
      mission,
      soldiers,
      enemies,
      coverNodes,
      supplyDepot,
      obstacles,
      totalTicks: options.totalTicks ?? 80,
      strictHoldWindow: [24, 36],
      lethalStartTicks: 6,
      lethalStartFireMultiplier: 2.45,
      bleedoutTicks: 20,
    };
  }

  // supply_convoy_ambush
  const mission: MissionMandate = {
    id: `mandate-d74-convoy-${seed}`,
    theater: 'supply_convoy_ambush',
    anchor,
    objectiveRadiusM: 8.8,
    maxSoldierDriftM: 11.2,
    minSquadInObjective: 3,
    allowLocalWithdraw: true,
    allowNeighborAssist: true,
    allowRescue: true,
  };

  const slots = [
    { x: 2.4, y: -1.8 },
    { x: 2.4, y: 1.8 },
    { x: 0.0, y: -2.8 },
    { x: 0.0, y: 2.8 },
    { x: -1.8, y: -0.4 },
    { x: -2.5, y: 1.9 },
  ];

  const soldiers = buildSquad(rng, mission.id, slots, [52, 60, 88, 88, 95, 95]);

  const coverNodes: CoverNode[] = [
    { id: 'wagon_lead', position: { x: 1.9, y: -3.2 }, radiusM: 1.2, protection: 0.60, capacity: 2 },
    { id: 'wagon_mid', position: { x: -0.3, y: 0.0 }, radiusM: 1.25, protection: 0.66, capacity: 2 },
    { id: 'wagon_tail', position: { x: 1.9, y: 3.2 }, radiusM: 1.2, protection: 0.60, capacity: 2 },
    { id: 'culvert_rear', position: { x: -3.9, y: -1.2 }, radiusM: 1.15, protection: 0.56, capacity: 2 },
  ];

  const supplyDepot: SupplyDepot = {
    id: 'convoy_med_pallet',
    position: { x: -4.2, y: 2.1 },
    ammoStock: 48,
    medkits: 9,
    radiusM: 1.4,
  };

  const obstacles: Obstacle[] = [
    { id: 'stalled_truck_n', position: { x: 5.4, y: -3.8 }, radiusM: 1.15, blocksSight: true },
    { id: 'stalled_truck_s', position: { x: 5.4, y: 3.8 }, radiusM: 1.15, blocksSight: true },
  ];

  const enemies: EnemyContact[] = [
    {
      id: 'ambush_roadblock',
      position: { x: 11.4, y: rng.range(-1.2, 1.2) },
      hp: 78,
      maxHp: 78,
      firePower: 0.45,
      rangeM: 19.0,
      flankAngleRad: 0,
      active: true,
    },
    {
      id: 'ambush_berm_n',
      position: { x: 9.2, y: -7.2 + rng.range(-0.6, 0.6) },
      hp: 60,
      maxHp: 60,
      firePower: 0.40,
      rangeM: 17.5,
      flankAngleRad: -0.62,
      active: true,
    },
    {
      id: 'ambush_berm_s',
      position: { x: 9.2, y: 7.2 + rng.range(-0.6, 0.6) },
      hp: 60,
      maxHp: 60,
      firePower: 0.40,
      rangeM: 17.5,
      flankAngleRad: 0.62,
      active: true,
    },
  ];

  return {
    seed,
    theater: 'supply_convoy_ambush',
    officerId: 'officer_capt_v4',
    officerName: 'Captain Holdfast',
    mission,
    soldiers,
    enemies,
    coverNodes,
    supplyDepot,
    obstacles,
    totalTicks: options.totalTicks ?? 80,
    strictHoldWindow: [30, 40],
    lethalStartTicks: 7,
    lethalStartFireMultiplier: 2.55,
    bleedoutTicks: 20,
  };
}

function buildSquad(
  rng: SeededRng,
  missionId: string,
  slots: readonly { x: number; y: number }[],
  initialHp: readonly number[],
): SoldierState[] {
  return ROLE_ORDER.map((role, idx) => {
    const slot = slots[idx]!;
    const hp = initialHp[idx] ?? 95;
    return {
      id: `s${idx + 1}_${role}`,
      role,
      position: { x: slot.x + rng.range(-0.18, 0.18), y: slot.y + rng.range(-0.18, 0.18) },
      velocity: { x: 0, y: 0 },
      facingRad: 0,
      radiusM: 0.45,
      hp,
      maxHp: 100,
      wounded: hp < 60,
      down: false,
      kia: false,
      bleedoutTicksRemaining: 0,
      timesDowned: 0,
      timesRescued: 0,
      suppression: idx < 2 ? rng.range(0.45, 0.62) : rng.range(0.12, 0.28),
      stamina: role === 'shield_bearer' ? 0.68 : rng.range(0.80, 0.96),
      maxStamina: 1.0,
      ammo: role === 'rifleman' ? 6 : 10,
      maxAmmo: 14,
      inCoverId: null,
      sightRangeM: 18.0,
      radioRangeM: 12.0,
      assignedSlot: { ...slot },
      missionId,
      assistedCount: 0,
      rescuedCount: 0,
      resuppliedCount: 0,
      rotatedCount: 0,
      withdrawCount: 0,
    };
  });
}

function theaterSeedSalt(theater: TheaterId): number {
  switch (theater) {
    case 'contested_ridge':
      return 0x11a23b;
    case 'river_crossing':
      return 0x22b34c;
    case 'supply_convoy_ambush':
      return 0x33c45d;
  }
}
