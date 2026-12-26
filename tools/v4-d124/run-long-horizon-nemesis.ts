import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  D124_DAYS_PER_CAMPAIGN,
  D124_ENEMY_DOCTRINES,
  D124_PAIRED_SEEDS,
  D124_TICKS_PER_DAY,
  buildD124ShowdownReport,
  type D124OpponentMode,
  type D124SeedDoctrineRecord,
} from '../../packages/simulation-core/src/v4/d124_long_horizon_nemesis/index.js';

function parseOutDir(argv: string[]): string {
  const idx = argv.indexOf('--out-dir');
  if (idx >= 0 && idx + 1 < argv.length) {
    return argv[idx + 1];
  }
  return 'evidence';
}

interface WorkerTask {
  seed: number;
  doctrine: D124OpponentMode;
  outFile: string;
}

const workerScript = fileURLToPath(new URL('./worker.ts', import.meta.url));

function runWorker(task: WorkerTask): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', workerScript, String(task.seed), task.doctrine, task.outFile],
      { stdio: ['ignore', 'inherit', 'inherit'] },
    );
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Worker exited with code ${code} for ${task.doctrine}/${task.seed}`));
    });
  });
}

async function runPool(tasks: WorkerTask[], concurrency: number): Promise<void> {
  let cursor = 0;
  const runners = Array.from({ length: Math.max(1, Math.min(concurrency, tasks.length)) }, async () => {
    while (cursor < tasks.length) {
      const idx = cursor++;
      await runWorker(tasks[idx]);
    }
  });
  await Promise.all(runners);
}

async function main(): Promise<void> {
  const outDir = parseOutDir(process.argv.slice(2));
  mkdirSync(outDir, { recursive: true });
  const tempDir = mkdtempSync(join(tmpdir(), 'd124-workers-'));
  const concurrency = Math.max(1, cpus().length);

  const totalDays = D124_ENEMY_DOCTRINES.length * D124_PAIRED_SEEDS.length * D124_DAYS_PER_CAMPAIGN;
  const totalTicks = totalDays * D124_TICKS_PER_DAY;
  console.log(
    `[D124] Long-Horizon Ashford Valley Showdown: ${D124_ENEMY_DOCTRINES.length} doctrines x ${D124_PAIRED_SEEDS.length} seeds x ${D124_DAYS_PER_CAMPAIGN} days x ${D124_TICKS_PER_DAY} ticks = ${totalDays} battle days (${totalTicks} live ticks) on ${concurrency} worker(s)...`,
  );

  const tasks: WorkerTask[] = [];
  for (const doctrine of D124_ENEMY_DOCTRINES) {
    for (const seed of D124_PAIRED_SEEDS) {
      tasks.push({
        seed,
        doctrine,
        outFile: join(tempDir, `${doctrine}-${seed}.json`),
      });
    }
  }

  const t0 = performance.now();
  try {
    await runPool(tasks, concurrency);
    const elapsedMs = performance.now() - t0;

    const records: D124SeedDoctrineRecord[] = [];
    const dayBreakdown: Array<{ doctrine: string; seed: number; days: unknown[] }> = [];
    for (const task of tasks) {
      const parsed = JSON.parse(readFileSync(task.outFile, 'utf8')) as {
        record: D124SeedDoctrineRecord;
        daySummaries: unknown[];
      };
      records.push(parsed.record);
      dayBreakdown.push({
        doctrine: task.doctrine,
        seed: task.seed,
        days: parsed.daySummaries,
      });
    }

    const report = buildD124ShowdownReport(records, D124_PAIRED_SEEDS, D124_ENEMY_DOCTRINES, elapsedMs);
    const fullPath = join(outDir, 'd124-long-horizon-nemesis-report.json');
    const summaryPath = join(outDir, 'd124-long-horizon-nemesis-summary.json');
    const daysPath = join(outDir, 'd124-day-breakdown.json');

    writeFileSync(fullPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
    writeFileSync(
      summaryPath,
      `${JSON.stringify(
        {
          delivery: report.delivery,
          title: report.title,
          scale: report.scale,
          pressureFormula: report.pressureFormula,
          distinctPressureCount: report.distinctPressureCount,
          doctrinesSeparated: report.doctrinesSeparated,
          rankings: report.rankings,
          totals: report.totals,
        },
        null,
        2,
      )}\n`,
      'utf8',
    );
    writeFileSync(daysPath, `${JSON.stringify(dayBreakdown, null, 2)}\n`, 'utf8');

    console.log('\n=== D124 Rankings (by Enemy Pressure Index, descending) ===');
    for (const r of report.rankings) {
      console.log(
        `#${r.rank} ${r.doctrine} (${r.paramCount}p, ${r.weightDigest}): pressure=${r.enemyPressureIndexMean.toFixed(4)} | survival=${r.survivalPctMean.toFixed(2)}% | losses=${r.totalPermanentLossesMean.toFixed(2)} (kia=${r.permanentKiaMean.toFixed(2)}, bleed=${r.bleedoutDeathsMean.toFixed(2)}, nonEvac=${r.nonEvacuatedWoundedMean.toFixed(2)}) | rescuesReq=${r.rescuesRequiredMean.toFixed(2)} | refusals=${r.refusalsTriggeredMean.toFixed(2)} | peakEngaged=${r.peakEngagedMean.toFixed(1)} | supply=${r.supplyDeliveryRatioMean.toFixed(4)}`,
      );
    }
    console.log(
      `\nSeparated: ${report.doctrinesSeparated} (${report.distinctPressureCount}/4 distinct pressure indices)`,
    );
    console.log(
      `Totals: liveTicks=${report.totals.totalLiveSimTicks}, bridgeDeadlocks=${report.totals.bridgeDeadlocks}, violations=${report.totals.totalViolations}, peakRss=${report.totals.peakRssMb} MB, elapsed=${report.totals.elapsedMs} ms`,
    );
    console.log(`Wrote ${fullPath}, ${summaryPath}, and ${daysPath}`);
  } finally {
    rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
