import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runD89Benchmark } from '../../packages/simulation-core/src/v4/d89_campaign_neural_nemesis/index.js';

const outDir = process.argv[2] ?? 'evidence';
mkdirSync(outDir, { recursive: true });

const report = runD89Benchmark();

writeFileSync(
  join(outDir, 'd89-benchmark-report.json'),
  JSON.stringify(report, null, 2) + '\n',
  'utf8',
);

writeFileSync(
  join(outDir, 'd89-matrix-summary.json'),
  JSON.stringify(
    {
      delivery: report.delivery,
      baseCommit: report.baseCommit,
      seedRange: report.seedRange,
      nemesisModel: report.nemesisModel,
      nemesisParams: report.nemesisParams,
      nemesisWeightDigest: report.nemesisWeightDigest,
      gateModel: report.gateModel,
      gateParams: report.gateParams,
      gateThreshold: report.gateThreshold,
      gateCheckpointSha256: report.gateCheckpointSha256,
      totalCampaigns: report.totalCampaigns,
      totalDaysSimulated: report.totalDaysSimulated,
      maxConservationDrift: report.maxConservationDrift,
      totalFogLeaks: report.totalFogLeaks,
      determinismVerified: report.determinismVerified,
      devDeterminismDigest: report.devDeterminismDigest,
      sealedDeterminismDigest: report.sealedDeterminismDigest,
      matrix: report.matrix,
    },
    null,
    2,
  ) + '\n',
  'utf8',
);

writeFileSync(
  join(outDir, 'd89-dev-report.json'),
  JSON.stringify(
    {
      split: 'dev',
      seeds: report.devSeeds,
      matrix: report.matrix.filter((m) => m.split === 'dev'),
      runs: report.runs.filter((r) => r.split === 'dev'),
    },
    null,
    2,
  ) + '\n',
  'utf8',
);

writeFileSync(
  join(outDir, 'd89-sealed-report.json'),
  JSON.stringify(
    {
      split: 'sealed',
      seeds: report.sealedSeeds,
      matrix: report.matrix.filter((m) => m.split === 'sealed'),
      runs: report.runs.filter((r) => r.split === 'sealed'),
    },
    null,
    2,
  ) + '\n',
  'utf8',
);

console.log('D89 Benchmark complete:');
console.log(
  `  campaigns=${report.totalCampaigns} days=${report.totalDaysSimulated} maxDrift=${report.maxConservationDrift} fogLeaks=${report.totalFogLeaks} determinism=${report.determinismVerified}`,
);
console.log(
  `  gateSha256=${report.gateCheckpointSha256} nemesisDigest=${report.nemesisWeightDigest}`,
);
for (const c of report.matrix) {
  console.log(
    `  [${c.split}] ${c.opponentMode} x ${c.gateMode}: WR=${(c.victoryRate * 100).toFixed(1)}% VetSurv=${(c.veteranSurvivalRate * 100).toFixed(1)}% F1=${c.refusalF1.toFixed(4)} Prevented=${c.totalSuicidalLossesPrevented} Drift=${c.maxConservationDrift} Fog=${c.totalFogLeaks}`,
  );
}
