import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  buildD168ReportFromMatches,
  buildD168Schedule,
  D168_BOOTSTRAP_SEED,
  D168_DEFAULT_BOOTSTRAP_REPLICATES,
  D168_DEFAULT_DECISION_INTERVAL_TICKS,
  D168_DEFAULT_MAX_TICKS,
  D168_SEEDS,
  runD168Match,
  type D168MatchResult,
} from '../../packages/simulation-core/src/v4/d168_48seed_ridge_crown/index.js';

function parseArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.slice(2).find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : undefined;
}

function hasFlag(name: string): boolean {
  return process.argv.slice(2).includes(`--${name}`);
}

const outDir = resolve(parseArg('outDir') ?? 'evidence-d168');
mkdirSync(outDir, { recursive: true });

const shardArg = parseArg('shard');
const isMerge = hasFlag('merge');
const reportPath = resolve(parseArg('report') ?? `${outDir}/d168-ridge-crown-report.json`);

if (isMerge) {
  const shardCount = Number.parseInt(parseArg('shards') ?? '2', 10);
  const allMatches: D168MatchResult[] = [];
  for (let i = 0; i < shardCount; i += 1) {
    const p = resolve(`${outDir}/d168-shard-${i}.json`);
    if (!existsSync(p)) {
      throw new Error(`Missing shard file: ${p}`);
    }
    const parsed = JSON.parse(readFileSync(p, 'utf8')) as { matches: D168MatchResult[] };
    allMatches.push(...parsed.matches);
  }
  const report = buildD168ReportFromMatches(allMatches, {
    bootstrapReplicates: D168_DEFAULT_BOOTSTRAP_REPLICATES,
    bootstrapSeed: D168_BOOTSTRAP_SEED,
    runParityCheck: true,
  });
  writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(`[D168 merge] Merged ${allMatches.length} matches from ${shardCount} shards.`);
  console.log(`[D168 merge] Report written to ${reportPath}`);
  console.log(`[D168 merge] Report digest: ${report.reportDigest}`);
  console.log(
    `[D168 merge] Primary 48-seed (n=${report.primaryResult.matches}): v4_v3 ${report.primaryResult.v4v3Wins}-${report.primaryResult.draws}-${report.primaryResult.v4Wins} (${(report.primaryResult.v4v3ScoreRate * 100).toFixed(2)}%, EloDiff=${report.primaryResult.eloDiffV4V3MinusV4 >= 0 ? '+' : ''}${report.primaryResult.eloDiffV4V3MinusV4.toFixed(2)}, p=${report.primaryResult.exactBinomialP}, seat0Bias=${report.primaryResult.seat0Bias})`,
  );
  console.log(
    `[D168 merge] Bootstrap CI95: WR=[${(report.clusterBootstrap.v4v3ScoreRateCi95.lower * 100).toFixed(2)}%, ${(report.clusterBootstrap.v4v3ScoreRateCi95.upper * 100).toFixed(2)}%], EloDiff=[${report.clusterBootstrap.eloDiffV4V3MinusV4Ci95.lower.toFixed(2)}, ${report.clusterBootstrap.eloDiffV4V3MinusV4Ci95.upper.toFixed(2)}]`,
  );
  console.log(
    `[D168 merge] Secondary 60-seed pooled (n=${report.secondaryPooled60Seed.combined.matches}): v4_v3 ${report.secondaryPooled60Seed.combined.v4v3Wins}-${report.secondaryPooled60Seed.combined.draws}-${report.secondaryPooled60Seed.combined.v4Wins} (${(report.secondaryPooled60Seed.combined.v4v3ScoreRate * 100).toFixed(2)}%, EloDiff=${report.secondaryPooled60Seed.combined.eloDiffV4V3MinusV4 >= 0 ? '+' : ''}${report.secondaryPooled60Seed.combined.eloDiffV4V3MinusV4.toFixed(2)}, p=${report.secondaryPooled60Seed.combined.exactBinomialP})`,
  );
  console.log(
    `[D168 merge] Violations: conservation=${report.violations.conservation} trueDead=${report.violations.trueDead} fogLeak=${report.violations.fogLeak} nan=${report.violations.nan}`,
  );
  console.log(
    `[D168 merge] V3 parity: ${report.v3Parity.digest} (expected ${report.v3Parity.expected}) pass=${report.v3Parity.pass}`,
  );
  console.log(`[D168 merge] Verdict: ${report.crownVerdict.summary}`);
} else {
  let shardIndex = 0;
  let shardCount = 1;
  if (shardArg) {
    const [idxStr, cntStr] = shardArg.split('/');
    shardIndex = Number.parseInt(idxStr, 10);
    shardCount = Number.parseInt(cntStr, 10);
  }
  const shardSeeds = D168_SEEDS.filter((_, idx) => idx % shardCount === shardIndex);
  const schedule = buildD168Schedule({
    seeds: shardSeeds,
    maxTicks: D168_DEFAULT_MAX_TICKS,
    decisionIntervalTicks: D168_DEFAULT_DECISION_INTERVAL_TICKS,
  });
  const tStart = Date.now();
  const matches: D168MatchResult[] = [];
  for (let i = 0; i < schedule.length; i += 1) {
    const m = runD168Match(schedule[i], i);
    matches.push(m);
    if ((i + 1) % 8 === 0 || i + 1 === schedule.length) {
      const elapsedSec = ((Date.now() - tStart) / 1000).toFixed(1);
      console.log(
        `[D168 shard ${shardIndex}/${shardCount}] ${i + 1}/${schedule.length} matches done (${elapsedSec}s)`,
      );
    }
  }
  const shardPath = resolve(`${outDir}/d168-shard-${shardIndex}.json`);
  writeFileSync(shardPath, `${JSON.stringify({ shardIndex, shardCount, matches }, null, 2)}\n`, 'utf8');
  console.log(`[D168 shard ${shardIndex}/${shardCount}] Wrote ${matches.length} matches to ${shardPath}`);
}
