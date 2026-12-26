// Routine headless CLI for verifying the complete rally-return lifecycle (#96).
// Usage:
//   Routine 4-case suite: node --import tsx tools/neon-rally-return/cli.ts [--json] [--out <file>]
//   Single-case rerun:    node --import tsx tools/neon-rally-return/cli.ts --board <id> --mode <authored|deathmatch> [--seed <n>] [--player-group <id>] [--player-order <directive>] [--player-tick <t>] [--checkpoint-tick <t>] [--max-ticks <n>] [--json] [--out <file>]
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import type { Directive } from '@battlelab/scenario-schema';
import type { GameMode } from '../../apps/web/src/battleSetup.js';
import { runCheckpointControl, runRallyAudit } from './audit.js';
import { buildBoardSetup, runRoutineSuite } from './cases.js';
import type { RallyAuditReport, RoutineSuiteReport } from './types.js';

function formatReportLines(r: RallyAuditReport): string[] {
  const d = r.denominators;
  const lines = [
    `[${r.label}] ${r.boardId} (${r.mode}, seed=${r.seed}, agents=${r.agents}, tick=${r.tick}, winner=${r.winner}, ${r.elapsedMs}ms)`,
    `  Rule: ${r.missionRule.summary}`,
    `  Digest: ${r.digest} | rallyCountsMatch=${r.rallyCountsMatchObserved} | resurrectedIds=${r.totalResurrectedIds}`,
    `  Cycles: ${d.totalBreakCycles} breaks (${d.formationsThatBroke}/${d.totalFormations} groups) -> ${d.permittedRecoveryCycles} recover -> ${d.regroupedCycles} reform -> ${d.commandEligibleCycles} eligible -> ${d.acceptedAssignmentCycles} assigned -> ${d.sustainedContributionCycles} contributed`,
    `  Unique members: ${d.uniqueBrokenMembers} broken / ${d.uniqueReturnedMembers} returned / ${d.uniqueContributedMembers} contributed (of ${d.totalInitialPeople} total)`,
    `  Outcomes: permanentExit=${d.permanentExitCycles} secondBreak=${d.secondBreakCycles} superseded=${d.supersededCycles} noValidDest=${d.noValidDestinationCycles} deadline=${d.deadlineCycles} playerCtrl=${d.playerControlledCycles} resumed=${d.resumedMatchCycles} returnedNoContrib=${d.returnedWithoutContributionCycles} rightCensored=${d.rightCensoredCycles} anomalies=${d.anomaliesCount}`,
    `  Windows: sustained=${r.windows.sustainedContributionTicks}t minContrib=${r.windows.minContributionWindowTicks}t stall=${r.windows.stallWindowTicks}t border=${r.windows.borderMarginM}m rightCensoredTailTicks=[${r.windows.rightCensoredTailTicks.join(',')}]`,
  ];
  if (r.playerIntervention) {
    const p = r.playerIntervention;
    lines.push(
      `  PlayerQueue: roster=${p.rosterId} tick=${p.queuedTick} order=${p.directive} accepted=${p.accepted} rejectedDuringRecovery=${p.recoveryRejectionObserved}@${p.recoveryRejectionTick} lockAfter=${p.lockedAfter}`,
    );
  }
  if (r.anomalies.length) {
    lines.push(`  Anomalies (${r.anomalies.length}):`);
    for (const a of r.anomalies.slice(0, 6)) {
      lines.push(`    - ${a.kind} t=${a.tick} ${a.rosterId}: ${a.detail}`);
    }
  }
  if (r.counterexamples.length) {
    lines.push(`  Counterexamples (${r.counterexamples.length}):`);
    for (const c of r.counterexamples) {
      lines.push(`    - [${c.category}] ${c.rosterId} firstTick=${c.firstFailedTick}: ${c.summary}`);
      lines.push(`      rerun: ${c.smallestRerun}`);
    }
  }
  return lines;
}

function formatSuite(suite: RoutineSuiteReport): string {
  const cp = suite.checkpointControlSaltPlain;
  const lines = [
    `=== BattleLab Rally-Return Routine Audit (#96) · ${suite.totalElapsedMs}ms ===`,
    ...formatReportLines(suite.handsOffBellstone),
    '',
    ...formatReportLines(suite.playerInterventionBellstone),
    '',
    `[checkpoint_control] ${cp.boardId} (${cp.mode}, seed=${cp.seed}) captured=${cp.captured} checkpointTick=${cp.checkpointTick} digestMatch=${cp.digestMatch} winnerMatch=${cp.winnerMatch} tickMatch=${cp.tickMatch} rallyCountsMatch=${cp.rallyCountsMatch} postCyclesMatch=${cp.postCheckpointCyclesMatch} anomalies=${cp.anomalies.length}`,
    ...formatReportLines(cp.control),
    ...(cp.resumed ? ['', ...formatReportLines(cp.resumed)] : []),
    '',
    ...formatReportLines(suite.secondMapStonebridge),
    '',
    `=== Unique categories captured: ${suite.allCounterexamples.map((c) => c.category).join(', ')} ===`,
  ];
  return lines.join('\n') + '\n';
}

const { values } = parseArgs({
  options: {
    board: { type: 'string' },
    mode: { type: 'string', default: 'authored' },
    seed: { type: 'string' },
    'max-ticks': { type: 'string' },
    'player-group': { type: 'string' },
    'player-order': { type: 'string' },
    'player-tick': { type: 'string' },
    'checkpoint-tick': { type: 'string' },
    json: { type: 'boolean', default: false },
    out: { type: 'string' },
  },
});

if (!values.board) {
  const suite = runRoutineSuite();
  const payload = values.json || values.out ? JSON.stringify(suite, null, 2) + '\n' : '';
  if (values.out) writeFileSync(values.out, payload, 'utf8');
  if (values.json) process.stdout.write(payload);
  else process.stdout.write(formatSuite(suite));
  if (!suite.checkpointControlSaltPlain.digestMatch) process.exitCode = 1;
} else {
  const mode = (values.mode === 'deathmatch' ? 'deathmatch' : 'authored') as GameMode;
  const seed = values.seed !== undefined ? Number(values.seed) : undefined;
  const maxTicks = values['max-ticks'] !== undefined ? Number(values['max-ticks']) : undefined;
  const setup = buildBoardSetup(values.board, mode, seed);
  const playerIntervention =
    values['player-order'] && values['player-tick'] !== undefined
      ? {
          mode: 'scheduled' as const,
          rosterId: values['player-group'],
          directive: values['player-order'] as Directive,
          tick: Number(values['player-tick']),
          verifyRecoveryRejection: true,
        }
      : undefined;

  if (values['checkpoint-tick'] !== undefined) {
    const cmp = runCheckpointControl(setup, {
      boardId: values.board,
      mode,
      maxTicks,
      playerIntervention,
      captureCheckpointAt: Number(values['checkpoint-tick']),
    });
    const payload = JSON.stringify(cmp, null, 2) + '\n';
    if (values.out) writeFileSync(values.out, payload, 'utf8');
    if (values.json) process.stdout.write(payload);
    else {
      process.stdout.write(
        [
          `[checkpoint_control] ${cmp.boardId} (${cmp.mode}, seed=${cmp.seed}) captured=${cmp.captured} checkpointTick=${cmp.checkpointTick} digestMatch=${cmp.digestMatch} winnerMatch=${cmp.winnerMatch} tickMatch=${cmp.tickMatch} rallyCountsMatch=${cmp.rallyCountsMatch} postCyclesMatch=${cmp.postCheckpointCyclesMatch}`,
          ...formatReportLines(cmp.control),
          ...(cmp.resumed ? ['', ...formatReportLines(cmp.resumed)] : []),
        ].join('\n') + '\n',
      );
    }
    if (!cmp.digestMatch) process.exitCode = 1;
  } else {
    const report = runRallyAudit(setup, {
      boardId: values.board,
      mode,
      maxTicks,
      playerIntervention,
    });
    const payload = JSON.stringify(report, null, 2) + '\n';
    if (values.out) writeFileSync(values.out, payload, 'utf8');
    if (values.json) process.stdout.write(payload);
    else process.stdout.write(formatReportLines(report).join('\n') + '\n');
  }
}
