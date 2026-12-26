import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  D121_ENEMY_DOCTRINES,
  D121_PAIRED_SEEDS,
  runD121NemesisShowdown,
} from '../../packages/simulation-core/src/v4/d121_nemesis_doctrine_showdown/index.js';

function parseOutDir(argv: string[]): string {
  const idx = argv.indexOf('--out-dir');
  if (idx >= 0 && idx + 1 < argv.length) {
    return argv[idx + 1];
  }
  return 'evidence';
}

const outDir = parseOutDir(process.argv.slice(2));
mkdirSync(outDir, { recursive: true });

console.log(
  `[D121] Running Cross-Doctrine 8-Day Ashford Valley Nemesis Showdown: ${D121_ENEMY_DOCTRINES.length} doctrines x ${D121_PAIRED_SEEDS.length} seeds x 8 days = ${D121_ENEMY_DOCTRINES.length * D121_PAIRED_SEEDS.length * 8} campaign days (1,500 vs 1,500)...`,
);

const report = runD121NemesisShowdown(D121_PAIRED_SEEDS, D121_ENEMY_DOCTRINES);

const fullPath = join(outDir, 'd121-nemesis-showdown-report.json');
const summaryPath = join(outDir, 'd121-nemesis-showdown-summary.json');

writeFileSync(fullPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
writeFileSync(
  summaryPath,
  `${JSON.stringify(
    {
      delivery: report.delivery,
      title: report.title,
      scale: report.scale,
      pressureFormula: report.pressureFormula,
      rankings: report.rankings,
      totals: report.totals,
    },
    null,
    2,
  )}\n`,
  'utf8',
);

console.log('\n=== D121 Rankings (by Enemy Pressure Index, descending) ===');
for (const r of report.rankings) {
  console.log(
    `#${r.rank} ${r.doctrine} (${r.paramCount}p, ${r.weightDigest}): pressure=${r.enemyPressureIndexMean.toFixed(4)} | survival=${r.survivalPctMean.toFixed(2)}% | deaths=${r.permanentDeathsMean.toFixed(2)} | rescuesReq=${r.rescuesRequiredMean.toFixed(2)} | refusals=${r.refusalsTriggeredMean.toFixed(2)} | supply=${r.supplyDeliveryRatioMean.toFixed(4)}`,
  );
}
console.log(
  `\nTotals: bridgeDeadlocks=${report.totals.bridgeDeadlocks}, violations=${report.totals.totalViolations}, peakRss=${report.totals.peakRssMb} MB, elapsed=${report.totals.elapsedMs} ms`,
);
console.log(`Wrote ${fullPath} and ${summaryPath}`);
