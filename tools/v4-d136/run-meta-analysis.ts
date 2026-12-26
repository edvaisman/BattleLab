import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { contestedRidge } from '../../packages/scenario-schema/src/contested.js';
import { BattleSimulation } from '../../packages/simulation-core/src/BattleSimulation.js';
import {
  D136_EXPECTED_V3_PARITY_DIGEST,
  runD136MetaAnalysis,
} from '../../packages/simulation-core/src/v4/d136_18seed_meta_analysis/index.js';

function main(): void {
  const outArg = process.argv[2] ?? 'evidence/d136-meta-analysis-report.json';
  const outPath = resolve(outArg);

  // Verify live V3 parity digest against base 4597e50
  const sim = new BattleSimulation(contestedRidge(133000010));
  for (let t = 0; t < 200; t += 1) sim.step();
  const v3Digest = sim.getStateDigest();
  if (v3Digest !== D136_EXPECTED_V3_PARITY_DIGEST) {
    throw new Error(
      `V3 parity mismatch: expected ${D136_EXPECTED_V3_PARITY_DIGEST}, got ${v3Digest}`,
    );
  }

  const report = runD136MetaAnalysis();
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

  console.log('=== D136 18-Seed Grand Pooled Meta-Analysis & BT-Seat Scorecard ===');
  console.log(`Report Digest: ${report.reportDigest}`);
  console.log(`V3 Parity Digest: ${v3Digest} (EXACT MATCH)`);
  console.log(`Total Seeds: ${report.totalSeeds} | Total Matches: ${report.totalMatches} (${report.totalDecisiveMatches} decisive, ${report.totalDrawMatches} draws) | Decisions: ${report.totalDecisions}`);
  console.log(`Seed Disjoint From Astra: ${report.seedDisjointFromAstra}`);
  console.log(`Violations: ${JSON.stringify(report.totalViolations)}`);
  console.log(
    `BT-Seat Spread De-attenuation: ${report.seatAdjustmentDeattenuation.pooledSpreadElo.toFixed(2)} -> ${report.seatAdjustmentDeattenuation.btSeatSpreadElo.toFixed(2)} Elo (+${report.seatAdjustmentDeattenuation.spreadChangePct.toFixed(1)}%)`,
  );
  console.log('\n6-Commander Pooled BT vs BT-Seat Ladder (936 matches, 18 seeds):');
  for (const r of report.pooled6Ladder) {
    console.log(
      `  #${r.rank} ${r.commanderId.padEnd(26)} WDL=${String(r.wins).padStart(3)}-${String(r.draws).padStart(2)}-${String(r.losses).padStart(3)} (${String(r.matches).padStart(3)}) WR=${(r.winRate * 100).toFixed(1).padStart(5)}% | Pooled=${r.eloMle.toFixed(2)} [${r.eloCi95[0].toFixed(2)}, ${r.eloCi95[1].toFixed(2)}] | BT-Seat=${r.btSeatElo.toFixed(2)} [${r.btSeatCi95[0].toFixed(2)}, ${r.btSeatCi95[1].toFixed(2)}] (${r.btSeatShift >= 0 ? '+' : ''}${r.btSeatShift.toFixed(2)}) | Seeds ${r.seedsWon}/${r.seedsTop2} (${r.seedsPresent})`,
    );
  }
  console.log('\n3-Commander Core Subset (324 matches, 18 seeds):');
  for (const r of report.core3Ladder) {
    console.log(
      `  #${r.rank} ${r.commanderId.padEnd(26)} WDL=${String(r.wins).padStart(3)}-${String(r.draws).padStart(2)}-${String(r.losses).padStart(3)} (${r.matches}) WR=${(r.winRate * 100).toFixed(1)}% | Elo=${r.eloMle.toFixed(2)} [${r.eloCi95[0].toFixed(2)}, ${r.eloCi95[1].toFixed(2)}]`,
    );
  }
  console.log('\nPer-Theater Seat-Effect Equivalents (312 matches/theater):');
  for (const t of report.perTheaterSeatEffects) {
    console.log(
      `  ${t.theater.padEnd(20)} W0-W1-D=${t.seat0Wins}-${t.seat1Wins}-${t.draws} bias=${t.weightedSeat0Bias >= 0 ? '+' : ''}${t.weightedSeat0Bias.toFixed(4)} gamma=${t.gammaLogOdds >= 0 ? '+' : ''}${t.gammaLogOdds.toFixed(4)} EloEq=${t.eloEquivalent >= 0 ? '+' : ''}${t.eloEquivalent.toFixed(2)} [${t.eloEquivalentCi95[0].toFixed(1)}, ${t.eloEquivalentCi95[1].toFixed(1)}]`,
    );
  }
  console.log('\nSample-Size Power Curve (alpha=0.05 two-sided, 80% power):');
  for (const p of report.powerAnalysis.curve) {
    console.log(
      `  +${String(p.effectElo).padStart(2)} Elo: N(core3Mean)=${String(p.requiredSeedsCore3Mean).padStart(3)} | N(vsRules)=${String(p.requiredSeedsVsRules).padStart(3)} | N(v2vsV3)=${String(p.requiredSeedsV2VsV3).padStart(3)} | power@18(vsRules)=${(p.powerAt18SeedsVsRules * 100).toFixed(1)}%`,
    );
  }
  console.log('\nAstra Promotion-Gate Scorecard:');
  for (const g of report.promotionGate) {
    console.log(`  ${g.commanderId.padEnd(26)} ${g.verdict.padEnd(7)} ${g.rationale}`);
  }
  console.log(`\nSaved: ${outPath}`);
}

main();
