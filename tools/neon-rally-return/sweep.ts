// Separate multi-map, multi-seed long sweep for rally-return lifecycle auditing (#96).
// Kept separate from cli.ts so routine verification stays fast.
// Usage: node --import tsx tools/neon-rally-return/sweep.ts [--seeds 3] [--include-large] [--max-ticks 12000] [--json] [--out <file>]
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { runLongSweep } from './cases.js';

const { values } = parseArgs({
  options: {
    seeds: { type: 'string', default: '2' },
    'include-large': { type: 'boolean', default: false },
    'max-ticks': { type: 'string' },
    json: { type: 'boolean', default: false },
    out: { type: 'string' },
  },
});

const report = runLongSweep({
  seedsPerBoard: Number(values.seeds),
  includeLarge: values['include-large'],
  maxTicks: values['max-ticks'] !== undefined ? Number(values['max-ticks']) : undefined,
});

const payload = JSON.stringify(report, null, 2) + '\n';
if (values.out) writeFileSync(values.out, payload, 'utf8');
if (values.json) {
  process.stdout.write(payload);
} else {
  const t = report.totals;
  const lines = [
    `=== BattleLab Rally-Return Long Sweep (#96) · ${t.runs} runs · ${t.elapsedMs}ms ===`,
    ...report.runs.map(
      (r) =>
        `  ${r.boardId} (${r.mode}, seed=${r.seed}, ${r.agents}p, t=${r.tick}, w=${r.winner}): breaks=${r.denominators.totalBreakCycles} eligible=${r.denominators.commandEligibleCycles} contrib=${r.denominators.sustainedContributionCycles} exit=${r.denominators.permanentExitCycles} 2nd=${r.denominators.secondBreakCycles} super=${r.denominators.supersededCycles} dead=${r.denominators.deadlineCycles} noC=${r.denominators.returnedWithoutContributionCycles} anom=${r.anomaliesCount} res=${r.totalResurrectedIds} ok=${r.rallyCountsMatchObserved} (${r.elapsedMs}ms)`,
    ),
    `Totals: breaks=${t.breakCycles} eligible=${t.returnedCycles} contrib=${t.sustainedContributionCycles} exit=${t.permanentExitCycles} 2nd=${t.secondBreakCycles} super=${t.supersededCycles} noDest=${t.noValidDestinationCycles} deadline=${t.deadlineCycles} returnedNoContrib=${t.returnedWithoutContributionCycles} anomalies=${t.anomaliesCount} resurrected=${t.resurrectedIds} rallyCountMismatches=${t.rallyCountMismatches}`,
  ];
  if (report.counterexamples.length) {
    lines.push('Counterexamples:');
    for (const c of report.counterexamples) {
      lines.push(`  - [${c.category}] ${c.rosterId} t=${c.firstFailedTick}: ${c.summary}`);
      lines.push(`    rerun: ${c.smallestRerun}`);
    }
  }
  process.stdout.write(lines.join('\n') + '\n');
}
