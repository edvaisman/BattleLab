/**
 * CLI runner for PR #116 — Unit Capability & Order Availability Audit.
 *
 * Usage:
 *   node --import tsx tools/neon-chain-roles/run.ts
 */
import {
  inventoryBoardRoles,
  ROLE_SEEDS,
  runPairedCapabilityTrials,
} from './study.js';

const inventory = inventoryBoardRoles(ROLE_SEEDS[0]);
const trials = ROLE_SEEDS.flatMap((seed) =>
  ([0, 1] as const).flatMap((side) => runPairedCapabilityTrials(seed, side)),
);

console.log(JSON.stringify({ inventory, trialCount: trials.length, trials }, null, 2));
