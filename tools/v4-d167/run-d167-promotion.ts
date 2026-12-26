import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  aggregateD167Report,
  buildD167Schedule,
  D167_BOOTSTRAP_SEED,
  D167_DEFAULT_BOOTSTRAP_REPLICATES,
  D167_DEFAULT_DECISION_INTERVAL_TICKS,
  D167_DEFAULT_MAX_TICKS,
  D167_SEEDS,
  runD167Match,
  type D167MatchResult,
  type D167PromotionReport,
} from '../../packages/simulation-core/src/v4/d167_pure_24seed_router_v4v3_promote/index.js';

function getArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx >= 0 && idx + 1 < args.length) return args[idx + 1];
  return undefined;
}

function writeJson(filePath: string, data: unknown): void {
  const abs = resolve(filePath);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
}

function printSummary(report: D167PromotionReport): void {
  const o = report.overall;
  const cb = report.clusterBootstrap;
  console.log(
    `[D167 PURE 24-SEED] routerV4V3=${report.routerV4V3Digest} digest=${report.reportDigest} matches=${report.matchCount} seeds=${report.seeds.length}`,
  );
  console.log(
    `[D167] v3Parity=${report.v3Parity.digest} (expected=${report.v3Parity.expected}, pass=${report.v3Parity.pass}) violations=${JSON.stringify(report.violations)}`,
  );
  console.log(
    `[D167] Overall H2H (theater_meta_router_v4_v3 vs rules_baseline): ${o.wins}-${o.draws}-${o.losses} scoreRate=${(o.scoreRate * 100).toFixed(2)}% decisiveWR=${(o.decisiveWinRate * 100).toFixed(2)}% p=${o.exactBinomialP.toFixed(6)}`,
  );
  console.log(
    `[D167] Wilson 95% CI (scoreRate): [${(o.wilson95ScoreRate[0] * 100).toFixed(2)}%, ${(o.wilson95ScoreRate[1] * 100).toFixed(2)}%]`,
  );
  console.log(
    `[D167] Pure 24-Seed Cluster Bootstrap (replicates=${cb.replicates}, hybrid=${cb.hybridApproximationUsed}):`,
  );
  console.log(
    `  WinRate CI95: [${(cb.overallWinRateCi95.lower * 100).toFixed(2)}%, ${(cb.overallWinRateCi95.upper * 100).toFixed(2)}%] (mean=${(cb.overallWinRateCi95.mean * 100).toFixed(2)}%)`,
  );
  console.log(
    `  EloDiff CI95: ${o.eloDiffVsRules.toFixed(2)} [${cb.overallEloDiffCi95.lower.toFixed(2)}, ${cb.overallEloDiffCi95.upper.toFixed(2)}]`,
  );
  console.log(
    `  Rules1500 Elo CI95: ${o.eloRulesAnchored.toFixed(2)} [${cb.overallRules1500EloCi95.lower.toFixed(2)}, ${cb.overallRules1500EloCi95.upper.toFixed(2)}]`,
  );
  console.log(
    `  seat0Bias CI95: ${o.seat0Bias.toFixed(4)} [${cb.overallSeat0BiasCi95.lower.toFixed(4)}, ${cb.overallSeat0BiasCi95.upper.toFixed(4)}]`,
  );
  console.log('[D167] By Arena:');
  for (const [arena, row] of Object.entries(report.byArena)) {
    console.log(
      `  ${arena}: ${row.wins}-${row.draws}-${row.losses} (${(row.scoreRate * 100).toFixed(2)}%, boot=[${(row.clusterBootstrap.winRateCi95.lower * 100).toFixed(2)}%, ${(row.clusterBootstrap.winRateCi95.upper * 100).toFixed(2)}%]) eloDiff=${row.eloDiffVsRules.toFixed(2)} p=${row.exactBinomialP.toFixed(6)} seat0Bias=${row.seat0Bias.toFixed(4)} (S0=${row.seat0Wins}, S1=${row.seat1Wins})`,
    );
  }
  console.log(
    `[D167] Promotion Gate: verdict=${report.promotionGate.verdict} gates=${report.promotionGate.gatesCleared}/${report.promotionGate.totalAstraGates} promoted=${report.promotionGate.promotedCommander ?? 'none'}`,
  );
  for (const c of report.promotionGate.checks) {
    console.log(`  ${c.name}: ${c.pass ? 'PASS' : 'FAIL'} (${c.value}; threshold: ${c.threshold})`);
  }
  const gp = report.secondaryPooled48Seed;
  console.log(
    `[D167 SECONDARY POOLED 48-SEED (D158+D165+D167, n=${gp.totalH2HMatches})]: ${gp.wins}-${gp.draws}-${gp.losses} scoreRate=${(gp.scoreRate * 100).toFixed(2)}% elo=${gp.eloRulesAnchored.toFixed(2)} (${gp.eloDiffVsRules >= 0 ? '+' : ''}${gp.eloDiffVsRules.toFixed(2)}) wilson95=[${(gp.wilson95ScoreRate[0] * 100).toFixed(2)}%, ${(gp.wilson95ScoreRate[1] * 100).toFixed(2)}%] p=${gp.exactBinomialP.toFixed(6)}`,
  );
}

function main(): void {
  const args = process.argv.slice(2);
  const outPath = getArg(args, '--out') ?? 'artifacts/d167-router-v4v3-report.json';
  const mergeArg = getArg(args, '--merge');
  const maxTicks = Number(getArg(args, '--max-ticks') ?? D167_DEFAULT_MAX_TICKS);
  const decisionIntervalTicks = Number(
    getArg(args, '--decision-interval') ?? D167_DEFAULT_DECISION_INTERVAL_TICKS,
  );
  const bootstrapReplicates = Number(
    getArg(args, '--bootstrap') ?? D167_DEFAULT_BOOTSTRAP_REPLICATES,
  );
  const bootstrapSeed = Number(getArg(args, '--bootstrap-seed') ?? D167_BOOTSTRAP_SEED);

  if (mergeArg) {
    const files = mergeArg
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const matches: D167MatchResult[] = [];
    for (const f of files) {
      const parsed = JSON.parse(readFileSync(resolve(f), 'utf8')) as {
        matches?: D167MatchResult[];
      };
      if (!Array.isArray(parsed.matches)) {
        throw new Error(`Shard file ${f} is missing matches[]`);
      }
      matches.push(...parsed.matches);
    }
    const report = aggregateD167Report({
      matches,
      seeds: D167_SEEDS,
      maxTicks,
      decisionIntervalTicks,
      bootstrapReplicates,
      bootstrapSeed,
    });
    writeJson(outPath, report);
    printSummary(report);
    return;
  }

  const shardRaw = getArg(args, '--shard');
  const shardsRaw = getArg(args, '--shards');
  const seeds =
    shardRaw !== undefined && shardsRaw !== undefined
      ? (() => {
          const shard = Number(shardRaw);
          const shards = Number(shardsRaw);
          if (
            !Number.isInteger(shard) ||
            !Number.isInteger(shards) ||
            shards <= 0 ||
            shard < 0 ||
            shard >= shards
          ) {
            throw new RangeError(`Invalid shard args: --shard ${shardRaw} --shards ${shardsRaw}`);
          }
          return D167_SEEDS.filter((_, idx) => idx % shards === shard);
        })()
      : [...D167_SEEDS];

  const schedule = buildD167Schedule({ seeds });
  const t0 = Date.now();
  const matches: D167MatchResult[] = [];
  for (let i = 0; i < schedule.length; i += 1) {
    const res = runD167Match(
      {
        ...schedule[i],
        maxTicks,
        decisionIntervalTicks,
      },
      i,
    );
    matches.push(res);
    if ((i + 1) % 12 === 0 || i + 1 === schedule.length) {
      const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
      console.log(
        `[D167 shard=${shardRaw ?? 'all'}] ${i + 1}/${schedule.length} matches done (${elapsedSec}s)`,
      );
    }
  }

  if (shardRaw !== undefined && shardsRaw !== undefined) {
    writeJson(outPath, {
      shard: Number(shardRaw),
      shards: Number(shardsRaw),
      seeds,
      matchCount: matches.length,
      matches,
    });
    return;
  }

  const report = aggregateD167Report({
    matches,
    seeds,
    maxTicks,
    decisionIntervalTicks,
    bootstrapReplicates,
    bootstrapSeed,
  });
  writeJson(outPath, report);
  printSummary(report);
}

main();
