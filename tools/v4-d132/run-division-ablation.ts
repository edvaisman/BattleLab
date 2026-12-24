import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  D132_ABLATION_CONFIGS,
  D132_DAYS_PER_CAMPAIGN,
  D132_PAIRED_SEEDS,
  D132_TICKS_PER_DAY,
  buildD132AblationReport,
  type D132AblationConfigId,
  type D132SeedConfigRecord,
} from '../../packages/simulation-core/src/v4/d132_division_ablation/index.js';

function parseOutDir(argv: string[]): string {
  const idx = argv.indexOf('--out-dir');
  if (idx >= 0 && idx + 1 < argv.length) {
    return argv[idx + 1];
  }
  return 'evidence';
}

interface WorkerTask {
  seed: number;
  configId: D132AblationConfigId;
  outFile: string;
}

const workerScript = fileURLToPath(new URL('./worker.ts', import.meta.url));

function runWorker(task: WorkerTask): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', workerScript, String(task.seed), task.configId, task.outFile],
      { stdio: ['ignore', 'inherit', 'inherit'] },
    );
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Worker exited with code ${code} for ${task.configId}/${task.seed}`));
    });
  });
}

async function runPool(tasks: WorkerTask[], concurrency: number): Promise<void> {
  let cursor = 0;
  const runners = Array.from(
    { length: Math.max(1, Math.min(concurrency, tasks.length)) },
    async () => {
      while (cursor < tasks.length) {
        const idx = cursor++;
        await runWorker(tasks[idx]);
      }
    },
  );
  await Promise.all(runners);
}

async function main(): Promise<void> {
  const outDir = parseOutDir(process.argv.slice(2));
  mkdirSync(outDir, { recursive: true });
  const tempDir = mkdtempSync(join(tmpdir(), 'd132-workers-'));
  const concurrency = Math.max(1, cpus().length);

  const configOrder = D132_ABLATION_CONFIGS.map((c) => c.id);
  const totalDays = configOrder.length * D132_PAIRED_SEEDS.length * D132_DAYS_PER_CAMPAIGN;
  const totalTicks = totalDays * D132_TICKS_PER_DAY;
  console.log(
    `[D132] Bicentennial 10,000-Soldier Division-Scale Combined-Ops Ablation vs attention_memory_v3: ${configOrder.length} configs x ${D132_PAIRED_SEEDS.length} seeds x ${D132_DAYS_PER_CAMPAIGN} days x ${D132_TICKS_PER_DAY} ticks = ${totalDays} battle days (${totalTicks} live ticks) on ${concurrency} worker(s)...`,
  );

  const tasks: WorkerTask[] = [];
  for (const configId of configOrder) {
    for (const seed of D132_PAIRED_SEEDS) {
      tasks.push({
        seed,
        configId,
        outFile: join(tempDir, `${configId}-${seed}.json`),
      });
    }
  }

  const t0 = performance.now();
  try {
    await runPool(tasks, concurrency);
    const elapsedMs = performance.now() - t0;

    const records: D132SeedConfigRecord[] = [];
    const dayBreakdown: Array<{ configId: string; seed: number; days: unknown[] }> = [];
    for (const task of tasks) {
      const parsed = JSON.parse(readFileSync(task.outFile, 'utf8')) as {
        record: D132SeedConfigRecord;
        daySummaries: unknown[];
      };
      records.push(parsed.record);
      dayBreakdown.push({
        configId: task.configId,
        seed: task.seed,
        days: parsed.daySummaries,
      });
    }

    const report = buildD132AblationReport(records, D132_PAIRED_SEEDS, configOrder, elapsedMs);
    const fullPath = join(outDir, 'd132-division-ablation-report.json');
    const summaryPath = join(outDir, 'd132-division-ablation-summary.json');
    const daysPath = join(outDir, 'd132-day-breakdown.json');

    writeFileSync(fullPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    writeFileSync(
      summaryPath,
      `${JSON.stringify(
        {
          delivery: report.delivery,
          title: report.title,
          nemesis: report.nemesis,
          scale: report.scale,
          configs: report.configs,
          marginalLifts: report.marginalLifts,
          synergyResidual: report.synergyResidual,
          totals: report.totals,
        },
        null,
        2,
      )}\n`,
      'utf8',
    );
    writeFileSync(daysPath, `${JSON.stringify(dayBreakdown, null, 2)}\n`, 'utf8');

    console.log('\n=== D132 5-Config Ablation Summary (Mean across seeds 200000001–200000002) ===');
    for (const c of report.configs) {
      console.log(
        `${c.configId}: survival=${c.survivalPct.mean.toFixed(2)}% | losses=${c.totalPermanentLosses.mean.toFixed(2)} (kia=${c.permanentKia.mean.toFixed(2)}, bleed=${c.bleedoutDeaths.mean.toFixed(2)}, nonEvac=${c.nonEvacuatedWounded.mean.toFixed(2)}) | rescues=${c.rescuesCompleted.mean.toFixed(2)} | refusals=${c.refusalsTriggered.mean.toFixed(2)} | deadlocks=${c.bridgeDeadlocks.mean.toFixed(2)} | supply=${c.supplyDeliveryRatio.mean.toFixed(4)} | redKIA=${c.enemyKia.mean.toFixed(2)} | exch=${c.exchangeRatio.mean.toFixed(4)} | viol=${c.totalViolations}`,
      );
    }
    console.log('\n=== Marginal Lifts (full_combined_ops - ablate_X) ===');
    for (const m of report.marginalLifts) {
      console.log(
        `${m.subsystem}: survivalLift=${m.survivalPctLift >= 0 ? '+' : ''}${m.survivalPctLift.toFixed(2)}pp | lossesDelta=${m.totalLossesDelta.toFixed(2)} | kiaDelta=${m.permanentKiaDelta.toFixed(2)} | bleedDelta=${m.bleedoutDeathsDelta.toFixed(2)} | rescuesDelta=${m.rescuesCompletedDelta.toFixed(2)} | deadlocksDelta=${m.bridgeDeadlocksDelta.toFixed(2)} | supplyLift=${m.supplyDeliveryRatioLift.toFixed(4)} | exchLift=${m.exchangeRatioLift.toFixed(4)}`,
      );
    }
    console.log(
      `\nSynergy Residual (survivalPct): ${report.synergyResidual.residual.survivalPct.toFixed(2)}pp | Total Lift (full-base): ${report.synergyResidual.totalLiftFullMinusBaseline.survivalPct.toFixed(2)}pp | Sum Marginals: ${report.synergyResidual.sumOfMarginals.survivalPct.toFixed(2)}pp`,
    );
    console.log(
      `Totals: liveTicks=${report.totals.totalLiveSimTicks}, violations=${report.totals.totalViolations}, peakRss=${report.totals.peakRssMb} MB, elapsed=${report.totals.elapsedMs} ms`,
    );
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
