/**
 * Neon Delivery 66 — Master Unified #164 Integration Manifest & Barrel
 *
 * Unifies all BattleLab v4 #164 deliveries against clean base commit `4597e50`:
 *   Base integration (D61): 44a + 45 + 46 + 47 + 48 + 60 + 61
 *   Added wave patches:     49 + 50 + 51 + 52 + 53 + 54 + 55 + 56 + 57 + 58 + 59 + 62 + 63
 *
 * Seed Range (D66 ONLY): 134,000,000–134,999,999
 *   Dev:    134,000,000–134,849,999
 *   Sealed: 134,850,000–134,999,999
 * Zero `process.env` flags.
 */

export const D66_MANIFEST_VERSION = 'neon-d66-master-unified-v1';
export const D66_BASE_COMMIT = '4597e50fd4ec96760b9542f9d4e8843af0b31740';

export const D66_SEED_MIN = 134_000_000;
export const D66_SEED_DEV_MAX = 134_849_999;
export const D66_SEED_SEALED_MIN = 134_850_000;
export const D66_SEED_MAX = 134_999_999;

export const D66_INCLUDED_DELIVERIES = [
  '44a',
  '45',
  '46',
  '47',
  '48',
  '49',
  '50',
  '51',
  '52',
  '53',
  '54',
  '55',
  '56',
  '57',
  '58',
  '59',
  '60',
  '61',
  '62',
  '63',
  '66',
] as const;

export type D66IncludedDelivery = (typeof D66_INCLUDED_DELIVERIES)[number];

export function assertD66Seed(seed: number, split: 'any' | 'dev' | 'sealed' = 'any'): void {
  if (!Number.isInteger(seed) || seed < D66_SEED_MIN || seed > D66_SEED_MAX) {
    throw new Error(`D66 seed ${seed} outside range [${D66_SEED_MIN}, ${D66_SEED_MAX}]`);
  }
  if (split === 'dev' && seed > D66_SEED_DEV_MAX) {
    throw new Error(`D66 seed ${seed} outside dev range [${D66_SEED_MIN}, ${D66_SEED_DEV_MAX}]`);
  }
  if (split === 'sealed' && seed < D66_SEED_SEALED_MIN) {
    throw new Error(`D66 seed ${seed} outside sealed range [${D66_SEED_SEALED_MIN}, ${D66_SEED_MAX}]`);
  }
}

// Chapter 1 & S4 integration base
export * as d46ReliefChoice from '../../reliefChoice/index.js';
export * as d47Succession from '../../s4/succession/index.js';
export * as d48MovingArmy from '../../movingArmy/index.js';

// Chapter 2
export * as d49Victory from '../../ch2/d49_victory/index.js';
export * as d50Logistics from '../../ch2Logistics/index.js';
export * as d51ThinkingOpponent from '../../ch2/thinkingOpponent/index.js';
export * as d52SeasonCampaign from '../../seasonCampaign/index.js';

// Chapter 3
export * as d53ReliableLearning from '../../ch3/d53_reliable_learning/index.js';
export * as d54CommanderSchool from '../../ch3/d54_commander_school/index.js';
export * as d55MemoryForesight from '../../ch3/d55_memory_foresight/index.js';
export * as d56ModelScaling from '../../ch3/d56_model_scaling/index.js';
export * as d57LocalInitiative from '../../ch3/d57_local_initiative/index.js';

// Chapter 4
export * as d58SurpriseSearch from '../../ch4/d58_surprise_search/index.js';
export * as d59CommandRoom from '../../ch4/d59_command_room/index.js';
export * as d60BreakRepair from '../../ch4/d60_break_repair/index.js';
export * as d61Integration from '../../ch4/d61_integration/index.js';

// Chapter 5
export * as d62MarathonSoak from '../d62_marathon_soak/index.js';
export * as d63ChokeRecovery from '../d63_choke_recovery/index.js';
