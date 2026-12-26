import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  aggregateD154Championship,
  buildD154Schedule,
  D154_CHAMPIONSHIP_SEEDS,
  D154_DEFAULT_BOOTSTRAP_REPLICATES,
  D154_DEFAULT_DECISION_INTERVAL_TICKS,
  D154_DEFAULT_MAX_TICKS,
  runD154Match,
  type D154MatchResult,
} from '../../packages/simulation-core/src/v4/d154_replication_and_router_v3_plus/index.js';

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

function printSummary(report: ReturnType<typeof aggregateD154Championship>): void {
  console.log(
    `[D154] routerDigest=${report.routerDigest} hybridDigest=${report.hybridRouterDigest} digest=${report.reportDigest} matches=${report.matchCount} verdict=${report.promotionGate.verdict} promoted=${report.promotionGate.promotedCommander ?? 'none'}`,
  );
  console.log(
    `[D154] v3Parity=${report.v3Parity.digest} (pass=${report.v3Parity.pass}) violations=${JSON.stringify(report.violations)}`,
  );
  for (const s of report.standings) {
    console.log(
      `  ${s.commander}: rulesElo=${s.eloRulesAnchored} [${s.eloRulesAnchoredCi95[0]}, ${s.eloRulesAnchoredCi95[1]}] meanElo=${s.eloMeanAnchored} [${s.eloMeanAnchoredCi95[0]}, ${s.eloMeanAnchoredCi95[1]}] WR=${(s.winRate * 100).toFixed(2)}% (${s.wins}-${s.draws}-${s.losses}) seat0Bias=${s.seat0Bias}`,
    );
  }
  console.log('[D154] Arena seat0Bias:');
  for (const [arena, row] of Object.entries(report.arenaSeatBias)) {
    console.log(
      `  ${arena}: S0=${row.seat0Wins} D=${row.draws} S1=${row.seat1Wins} seat0Bias=${row.seat0Bias}`,
    );
  }
  console.log(
    `[D154] Supply seat0Bias: beforeD149=${report.supplySeat0BiasBeforeD149} afterD149=${report.arenaSeatBias.v4_true_symmetric_supply.seat0Bias} delta=${report.supplySeat0BiasDeltaVsD151}`,
  );
  console.log('[D154] Promotion Gate Candidates:');
  for (const c of report.promotionGate.candidates) {
    const h2h = c.checks.find((ch) => ch.name === 'gate3_h2h_vs_rules_binomial_p_lt_005');
    console.log(
      `  ${c.commander}: verdict=${c.verdict} gates=${c.gatesCleared}/${c.totalAstraGates} h2h=${h2h?.value ?? 'n/a'}`,
    );
  }
  console.log('[D154] Head-to-Head:');
  for (const h of report.headToHead) {
    console.log(
      `  ${h.commanderA} vs ${h.commanderB}: ${h.winsA}-${h.draws}-${h.winsB} (${(h.scoreRateA * 100).toFixed(2)}%) p=${h.exactBinomialP}`,
    );
  }
}

function main(): void {
  const args = process.argv.slice(2);
  const outPath = getArg(args, '--out') ?? 'artifacts/d154-championship-report.json';
  const mergeArg = getArg(args, '--merge');
  const maxTicks = Number(getArg(args, '--max-ticks') ?? D154_DEFAULT_MAX_TICKS);
  const decisionIntervalTicks = Number(
    getArg(args, '--decision-interval') ?? D154_DEFAULT_DECISION_INTERVAL_TICKS,
  );
  const bootstrapReplicates = Number(
    getArg(args, '--bootstrap') ?? D154_DEFAULT_BOOTSTRAP_REPLICATES,
  );

  if (mergeArg) {
    const files = mergeArg
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const matches: D154MatchResult[] = [];
    for (const f of files) {
      const parsed = JSON.parse(readFileSync(resolve(f), 'utf8')) as {
        matches?: D154MatchResult[];
      };
      if (!Array.isArray(parsed.matches)) {
        throw new Error(`Shard file ${f} is missing matches[]`);
      }
      matches.push(...parsed.matches);
    }
    const report = aggregateD154Championship({
      matches,
      seeds: D154_CHAMPIONSHIP_SEEDS,
      maxTicks,
      decisionIntervalTicks,
      bootstrapReplicates,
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
          return D154_CHAMPIONSHIP_SEEDS.filter((_, idx) => idx % shards === shard);
        })()
      : [...D154_CHAMPIONSHIP_SEEDS];

  const schedule = buildD154Schedule({ seeds });
  const t0 = Date.now();
  const matches: D154MatchResult[] = [];
  for (let i = 0; i < schedule.length; i += 1) {
    const res = runD154Match({
      ...schedule[i],
      maxTicks,
      decisionIntervalTicks,
    });
    matches.push(res);
    if ((i + 1) % 36 === 0 || i + 1 === schedule.length) {
      const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
      console.log(
        `[D154 shard=${shardRaw ?? 'all'}] ${i + 1}/${schedule.length} matches done (${elapsedSec}s)`,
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

  const report = aggregateD154Championship({
    matches,
    seeds,
    maxTicks,
    decisionIntervalTicks,
    bootstrapReplicates,
  });
  writeJson(outPath, report);
  printSummary(report);
}

main();
