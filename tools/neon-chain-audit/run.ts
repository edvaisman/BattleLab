/**
 * Offline CLI runner for PR #120 (Command 4: Try to break real commander authority during a handoff).
 * Audits #119's `command-rules` controller across Salt Plain, Market District, and Ridge
 * on seeds 16200000-16200003 and both seats.
 */
import { runFullAuditStudy } from './study.js';

const report = runFullAuditStudy();
console.log(JSON.stringify(report, null, 2));
