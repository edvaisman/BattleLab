import fs from 'node:fs';
import path from 'node:path';
import { contestedRidge } from '../../packages/scenario-schema/src/contested.js';
import { BattleSimulation } from '../../packages/simulation-core/src/BattleSimulation.js';
import { runD127MetaAnalysis } from '../../packages/simulation-core/src/v4/d127_pooled_meta_analysis/index.js';

const EXPECTED_V3_DIGEST = '261fe2f9743dce02';

function computeV3ParityDigest(): string {
  const scenario = contestedRidge(133000010);
  const sim = new BattleSimulation(scenario);
  for (let i = 0; i < 200; i++) sim.step();
  return sim.getStateDigest();
}

function main(): void {
  const v3Digest = computeV3ParityDigest();
  if (v3Digest !== EXPECTED_V3_DIGEST) {
    throw new Error(`V3 parity mismatch: expected ${EXPECTED_V3_DIGEST}, got ${v3Digest}`);
  }

  const report = runD127MetaAnalysis(v3Digest);
  const outDir = path.resolve(process.cwd(), 'evidence');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'd127-meta-analysis-report.json');
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');

  console.log(`=== D127 12-Seed Pooled Meta-Analysis ===`);
  console.log(`Report Digest: ${report.reportDigest}`);
  console.log(`V3 Parity Digest: ${report.v3ParityDigest} (EXACT MATCH)`);
  console.log(`Seed Disjoint From Astra: ${report.seedDisjointFromAstra}`);
  console.log(`Violations: ${JSON.stringify(report.totalViolations)}`);
  console.log(
    `Pooled 4-Commander (${report.pooled4Commander.totalMatches} matches, ${report.pooled4Commander.totalSeeds} seeds):`,
  );
  for (const r of report.pooled4Commander.ladder) {
    console.log(
      `  #${r.rank} ${r.commanderId}: Elo ${r.eloMle.toFixed(2)} [${r.eloCi95.low.toFixed(2)}, ${r.eloCi95.high.toFixed(2)}] WDL ${r.wins}-${r.draws}-${r.losses} WR ${(r.winRate * 100).toFixed(1)}% Seeds ${r.seedsWon}/${r.seedsTop2} Med ${r.latencyMedianMs.toFixed(4)}ms`,
    );
  }
  console.log(`Pooled 5-Commander (${report.pooled5Commander.totalMatches} matches):`);
  for (const r of report.pooled5Commander.ladder) {
    console.log(
      `  #${r.rank} ${r.commanderId}: Elo ${r.eloMle.toFixed(2)} [${r.eloCi95.low.toFixed(2)}, ${r.eloCi95.high.toFixed(2)}] WDL ${r.wins}-${r.draws}-${r.losses} WR ${(r.winRate * 100).toFixed(1)}%`,
    );
  }
  console.log(`Promotion Gate:`);
  for (const g of report.promotionGate) {
    console.log(`  ${g.commanderId}: ${g.verdict} — ${g.rationale}`);
  }
  console.log(`Saved: ${outPath}`);
}

main();
