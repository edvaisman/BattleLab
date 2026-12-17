/**
 * Offline CLI runner for PR #121 (Command 5: Probe what a General and each commander can actually observe).
 */
import { runFullSightStudy } from "./study.js";

const report = runFullSightStudy();
console.log(JSON.stringify(report, null, 2));
