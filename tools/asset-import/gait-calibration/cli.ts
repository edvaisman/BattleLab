import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { calibrateInfantryPack } from './analyzer.js';
import { compareCalibrationTables } from './compare.js';
import { writeDiagnosticsBundle } from './diagnostics.js';
import type { GaitCalibrationTable } from './types.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '../../..');
const DEFAULT_TABLE_PATH = resolve(HERE, 'gait-calibration.v1.json');
const DEFAULT_DIAGNOSTICS_DIR = resolve(REPO_ROOT, 'test-results/gait-calibration');

function parseArgs(argv: string[]) {
  const command = argv[0] ?? 'report';
  const flags: Record<string, string | boolean> = {};
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        flags[arg.slice(2)] = next;
        i++;
      } else {
        flags[arg.slice(2)] = true;
      }
    }
  }
  return { command, flags };
}

function formatTableSummary(table: GaitCalibrationTable): string {
  const lines: string[] = [];
  const gs = table.globalSummary;
  lines.push('BattleLab Infantry Gait Calibration Summary');
  lines.push(
    `Baseline stride: ${gs.baselineStrideMetres} m | Global OLS fit: ${gs.globalFittedStrideMetres} m | LOD0 per-kit range: ${gs.perKitLod0StrideRangeMetres[0]}..${gs.perKitLod0StrideRangeMetres[1]} m`,
  );
  lines.push(
    `Mean slip RMS (30 kit-tiers): baseline=${gs.meanBaselineSlipRmsCm} cm | global-fit=${gs.meanGlobalFitSlipRmsCm} cm | per-kit-fit=${gs.meanPerKitFitSlipRmsCm} cm`,
  );
  lines.push('');
  lines.push(
    'Kit           Tier  Sole(L/R) Excl  Fit(m)  BaseRMS  FitRMS  BasePeak FitPeak  LatDrf  SeamY  I->M_Drf',
  );
  for (const e of table.entries) {
    const row = [
      e.kit.padEnd(13),
      e.tier.padEnd(5),
      `${e.footMapping.left.soleVertexCount}/${e.footMapping.right.soleVertexCount}`.padEnd(9),
      String(e.footMapping.excludedClothingLowVertices + e.footMapping.excludedAccessoryLowVertices).padEnd(5),
      (e.fittedStrideMetres?.toFixed(3) ?? 'n/a').padEnd(7),
      `${e.combinedBaselineSlipRmsCm.toFixed(2)}cm`.padEnd(8),
      `${e.combinedPerKitFitSlipRmsCm.toFixed(2)}cm`.padEnd(7),
      `${e.combinedBaselineSlipPeakCm.toFixed(2)}cm`.padEnd(8),
      `${e.combinedPerKitFitSlipPeakCm.toFixed(2)}cm`.padEnd(8),
      `${Math.max(e.left.lateralDriftPeakCm, e.right.lateralDriftPeakCm).toFixed(2)}cm`.padEnd(7),
      `${Math.max(e.left.seamHeightJumpCm, e.right.seamHeightJumpCm).toFixed(1)}cm`.padEnd(6),
      `${Math.max(e.blends.idleToMarch.leftPlantedDriftPeakCm, e.blends.idleToMarch.rightPlantedDriftPeakCm).toFixed(1)}cm`,
    ].join(' ');
    lines.push(row);
  }
  lines.push('');
  lines.push('Top 3 error sources:');
  for (const s of gs.topErrorSources) {
    lines.push(
      `  ${s.rank}. ${s.source} (${s.magnitudeCm} cm, fixableByScalarStride=${s.fixableByScalarStride})`,
    );
  }
  lines.push('');
  lines.push(`Verdict: ${gs.verdict}`);
  return lines.join('\n');
}

function main() {
  const { command, flags } = parseArgs(process.argv.slice(2));
  const t0 = performance.now();
  const { table, contexts } = calibrateInfantryPack(REPO_ROOT);
  const elapsedMs = Math.round(performance.now() - t0);

  if (command === 'generate') {
    const outPath = typeof flags.out === 'string' ? resolve(flags.out) : DEFAULT_TABLE_PATH;
    writeFileSync(outPath, `${JSON.stringify(table, null, 2)}\n`, 'utf-8');
    console.log(`Wrote ${outPath} (${table.entries.length} entries) in ${elapsedMs} ms.`);
    if (flags.diagnostics) {
      const diagDir =
        typeof flags.diagnostics === 'string' ? resolve(flags.diagnostics) : DEFAULT_DIAGNOSTICS_DIR;
      const files = writeDiagnosticsBundle(diagDir, contexts, table.entries, ['LOD0', 'LOD1', 'LOD2']);
      console.log(`Wrote ${files.length} SVG diagnostics to ${diagDir}.`);
    }
    return;
  }

  if (command === 'compare') {
    const savedPath = typeof flags.saved === 'string' ? resolve(flags.saved) : DEFAULT_TABLE_PATH;
    const saved = JSON.parse(readFileSync(savedPath, 'utf-8')) as GaitCalibrationTable;
    const result = compareCalibrationTables(saved, table);
    console.log(
      `Compared ${result.checkedEntries} entries against ${savedPath} in ${elapsedMs} ms: ${result.passed ? 'PASS' : 'FAIL'} (${result.issues.length} issue(s)).`,
    );
    for (const issue of result.issues) {
      console.log(`  [${issue.severity.toUpperCase()}] ${issue.kit}:${issue.tier} ${issue.code} — ${issue.message}`);
    }
    if (!result.passed) process.exitCode = 1;
    return;
  }

  if (command === 'report') {
    console.log(formatTableSummary(table));
    console.log(`\nMeasured 30 kit-tiers in ${elapsedMs} ms.`);
    if (flags.diagnostics) {
      const diagDir =
        typeof flags.diagnostics === 'string' ? resolve(flags.diagnostics) : DEFAULT_DIAGNOSTICS_DIR;
      const files = writeDiagnosticsBundle(diagDir, contexts, table.entries, ['LOD0', 'LOD2']);
      console.log(`Wrote ${files.length} SVG diagnostics to ${diagDir}.`);
    }
    return;
  }

  console.error(`Unknown command "${command}". Expected: generate | compare | report`);
  process.exitCode = 2;
}

main();
