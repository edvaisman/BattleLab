import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { profileGame } from '@battlelab/scenario-schema';
import {
  BattleSimulation,
  detectTurnBack,
  evaluateReliefChoice,
  recoverFromTurnBack,
  runReliefStudyGame,
  verifyPhysicalReplacement,
} from '@battlelab/simulation-core';

const SEEDS = [11400001, 11400002, 11400003] as const;
const SEATS: readonly (0 | 1)[] = [0, 1];
const EQUAL_TIME_TICK = 2400; // 120s at 20 TPS

function makeWorld(seed: number) {
  const cfg = profileGame('v3_contested_ridge', seed)!;
  cfg.mission!.commandRules = 'profiles-v4';
  return { world: new BattleSimulation(cfg, false), maxTicks: cfg.mission!.seconds * 20 };
}

function main() {
  const rows: Record<string, unknown>[] = [];
  for (const seed of SEEDS) {
    for (const seat of SEATS) {
      for (const mode of ['baseline', 'control_noop', 'relief_choice'] as const) {
        const { world, maxTicks } = makeWorld(seed);
        const report = runReliefStudyGame(world, seat, mode, EQUAL_TIME_TICK, maxTicks);
        rows.push({
          seed,
          seat,
          mode,
          equalTime: report.equalTime,
          finish: {
            tick: report.finishTick,
            winnerArmyId: report.winnerArmyId,
            digest: report.finishDigest,
            army0Alive: report.finishArmy0Alive,
            army1Alive: report.finishArmy1Alive,
            army0Stamina: report.finishArmy0Stamina,
            army1Stamina: report.finishArmy1Stamina,
            army0HeldTicks: report.finishArmy0HeldTicks,
            army1HeldTicks: report.finishArmy1HeldTicks,
          },
          metrics: report.metrics,
          sampleDecision: report.decisions[0] ?? null,
          recoveriesCount: report.recoveries.length,
        });
        console.log(
          `seed=${seed} seat=${seat} mode=${mode} eqTick=${report.equalTime?.tick} ` +
            `finTick=${report.finishTick} winner=${report.winnerArmyId} ` +
            `eval=${report.metrics.decisionsEvaluated} disp=${report.metrics.dispatchesIssued} ` +
            `handovers=${report.metrics.completedHandovers} blockedHalf=${report.metrics.blockedHalfInside} ` +
            `earlyAbandon=${report.metrics.earlyAbandonments} recov=${report.metrics.turnBackRecoveries} ` +
            `digest=${report.finishDigest}`,
        );
      }
    }
  }

  // Diagnostic failure case checks on fresh 114M seeds
  const diagHalf = makeWorld(11400001).world;
  const ds = diagHalf.mission!.current;
  diagHalf.formations[1].centroidX = 0;
  diagHalf.formations[1].centroidZ = 2;
  ds.groups[1].field!.inside = 36;
  diagHalf.formations[8].centroidX = 4;
  diagHalf.formations[8].centroidZ = 6;
  diagHalf.formations[8].avgStamina = 0.85;
  diagHalf.formations[8].cohesion = 0.9;
  ds.groups[8].released = true;
  ds.groups[8].post = 0;
  ds.groups[8].field!.inside = 5;
  const halfInsideResult = verifyPhysicalReplacement(diagHalf, ds, 1, 8);

  const diagTurnBack = makeWorld(11400002).world;
  const ts = diagTurnBack.mission!.current;
  diagTurnBack.formations[1].centroidX = 0;
  diagTurnBack.formations[1].centroidZ = 4;
  diagTurnBack.formations[1].avgStamina = 0.35;
  ts.groups[1].released = true;
  ts.groups[1].post = 0;
  ts.groups[1].field!.inside = 28;
  ts.groups[8].lock = 'hold';
  const tbReason = detectTurnBack(diagTurnBack, ts, 1, 8);
  const tbRecovery = recoverFromTurnBack(diagTurnBack, ts, 1, 8, tbReason!, 1800);

  // Sample multi-factor decision breakdown
  const diagSelect = makeWorld(11400003).world;
  const ss = diagSelect.mission!.current;
  diagSelect.formations[1].centroidX = 0;
  diagSelect.formations[1].centroidZ = 6;
  diagSelect.formations[1].avgStamina = 0.24;
  ss.groups[1].field!.inside = 30;
  ss.groups[1].field!.stress = 0.3;
  diagSelect.formations[8].centroidX = 8;
  diagSelect.formations[8].centroidZ = 22;
  diagSelect.formations[8].avgStamina = 0.9;
  ss.groups[8].released = false;
  const sampleSelector = evaluateReliefChoice(diagSelect, ss, {
    tick: 600,
    armyId: 0,
    incumbentIndex: 1,
    incumbentPost: 0,
    arrivalWindowTicks: 2400,
    tomorrowReserveWeight: 1.0,
    incumbentPressured: true,
  });

  const out = {
    delivery: '46-neon-v4-ch1-relief-choice-4597e50',
    baseCommit: '4597e50fd4ec96760b9542f9d4e8843af0b31740',
    scenario: 'v3_contested_ridge',
    commandRules: 'profiles-v4',
    seedRange: '114,000,000-114,849,999 (dev/selection; sealed 114,850,000-114,999,999 untouched)',
    seedsUsed: [...SEEDS],
    equalTimeTick: EQUAL_TIME_TICK,
    pairedRuns: rows,
    diagnostics: {
      halfInsideBlocked: halfInsideResult,
      turnBackDetected: tbReason,
      turnBackRecovery: tbRecovery,
      sampleSelectorReason: sampleSelector.reason,
      sampleTop3Candidates: sampleSelector.candidates.slice(0, 3),
    },
  };

  const outPath = '/tmp/neon_d46/RESULTS.json';
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n', 'utf8');
  console.log(`Wrote ${outPath}`);
}

main();
