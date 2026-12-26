import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  aggregateD146Championship,
  buildD146Schedule,
  D146_CHAMPIONSHIP_SEEDS,
  D146_DEFAULT_BOOTSTRAP_REPLICATES,
  D146_DEFAULT_DECISION_INTERVAL_TICKS,
  D146_DEFAULT_MAX_TICKS,
  runD146Match,
  type D146MatchResult,
} from '../../packages/simulation-core/src/v4/d146_gold_standard_championship/index.js';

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

function printSummary(report: ReturnType<typeof aggregateD146Championship>): void {
  console.log(
    `[D146] digest=${report.reportDigest} matches=${report.matchCount} verdict=${report.promotionGate.verdict} promoted=${report.promotionGate.promotedCommander ?? 'none'}`,
  );
  console.log(
    `[D146] v3Parity=${report.v3Parity.digest} (pass=${report.v3Parity.pass}) violations=${JSON.stringify(report.violations)}`,
  );
  for (const s of report.standings) {
    console.log(
      `  ${s.commander}: rulesElo=${s.eloRulesAnchored} [${s.eloRulesAnchoredCi95[0]}, ${s.eloRulesAnchoredCi95[1]}] meanElo=${s.eloMeanAnchored} [${s.eloMeanAnchoredCi95[0]}, ${s.eloMeanAnchoredCi95[1]}] WR=${(s.winRate * 100).toFixed(2)}% (${s.wins}-${s.draws}-${s.losses}) seat0Bias=${s.seat0Bias}`,
    );
  }
  console.log('[D146] D145 vs D146 Arena seat0Bias:');
  for (const row of report.d145VsD146ArenaBias) {
    console.log(
      `  ${row.arena}: D145=${row.d145Seat0Bias} -> D146=${row.d146Seat0Bias} (delta=${row.deltaSeat0Bias}, |bias| reduction=${row.absBiasReduction})`,
    );
  }
}

function main(): void {
  const args = process.argv.slice(2);
  const outPath = getArg(args, '--out') ?? 'artifacts/d146-championship-report.json';
  const mergeArg = getArg(args, '--merge');
  const maxTicks = Number(getArg(args, '--max-ticks') ?? D146_DEFAULT_MAX_TICKS);
  const decisionIntervalTicks = Number(
    getArg(args, '--decision-interval') ?? D146_DEFAULT_DECISION_INTERVAL_TICKS,
  );
  const bootstrapReplicates = Number(
    getArg(args, '--bootstrap') ?? D146_DEFAULT_BOOTSTRAP_REPLICATES,
  );

  if (mergeArg) {
    const files = mergeArg
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const matches: D146MatchResult[] = [];
    for (const f of files) {
      const parsed = JSON.parse(readFileSync(resolve(f), 'utf8')) as {
        matches?: D146MatchResult[];
      };
      if (!Array.isArray(parsed.matches)) {
        throw new Error(`Shard file ${f} is missing matches[]`);
      }
      matches.push(...parsed.matches);
    }
    const report = aggregateD146Championship({
      matches,
      seeds: D146_CHAMPIONSHIP_SEEDS,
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
          if (!Number.isInteger(shard) || !Number.isInteger(shards) || shards <= 0 || shard < 0 || shard >= shards) {
            throw new RangeError(`Invalid shard args: --shard ${shardRaw} --shards ${shardsRaw}`);
          }
          return D146_CHAMPIONSHIP_SEEDS.filter((_, idx) => idx % shards === shard);
        })()
      : [...D146_CHAMPIONSHIP_SEEDS];

  const schedule = buildD146Schedule({ seeds });
  const t0 = Date.now();
  const matches: D146MatchResult[] = [];
  for (let i = 0; i < schedule.length; i += 1) {
    const res = runD146Match({
      ...schedule[i],
      maxTicks,
      decisionIntervalTicks,
    });
    matches.push(res);
    if ((i + 1) % 36 === 0 || i + 1 === schedule.length) {
      const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
      console.log(
        `[D146 shard=${shardRaw ?? 'all'}] ${i + 1}/${schedule.length} matches done (${elapsedSec}s)`,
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

  const report = aggregateD146Championship({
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
