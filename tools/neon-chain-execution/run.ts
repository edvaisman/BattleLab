/**
 * Offline CLI runner for PR #118 (Command 3: Trace whether commander orders reach the ground).
 * Compares Fair and Neural v1 in both seats on v3_district and neon_salt_plain_standard
 * across 16000000-16000003, cross-checks against tools/neural/match.ts, and runs null controls.
 */
import { runFullExecutionStudy } from "./study.js";

const report = runFullExecutionStudy();
console.log(JSON.stringify(report, null, 2));
