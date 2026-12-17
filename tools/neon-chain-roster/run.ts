/**
 * Offline CLI runner for PR #117 (Command 2: Stress-test ad hoc groups and handoffs after losses).
 * Runs recorded split/join/reassignment, zero-eligible commander, and corruption demonstrations,
 * plus live replays across v3_district and neon_salt_plain_standard (both seats of 15900000-15900003).
 */
import { runFullRosterStudy } from './study.js';

const report = runFullRosterStudy();
console.log(JSON.stringify(report, null, 2));
