import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  aggregateD157DeepDive,
  buildD157Schedule,
  D157_DEEP_DIVE_SEEDS,
  D157_DEFAULT_BOOTSTRAP_REPLICATES,
  D157_DEFAULT_DECISION_INTERVAL_TICKS,
  D157_DEFAULT_MAX_TICKS,
  runD157Match,
  type D157MatchResult,
} from '../../packages/simulation-core/src/v4/d157_24seed_ridge_deep_dive/index.js';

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

function formatP(p: number): string {
  if (p < 1e-4) return p.toExponential(3);
  return p.toFixed(6);
}

function printSummary(report: ReturnType<typeof aggregateD157DeepDive>): void {
  console.log(
    `[D157] arena=${report.arena} routerV2Digest=${report.routerV2Digest} reportDigest=${report.reportDigest} matches=${report.matchCount}`,
  );
  console.log(
    `[D157] v3Parity=${report.v3Parity.digest} (pass=${report.v3Parity.pass}) violations=${JSON.stringify(report.violations)}`,
  );
  console.log(
    `[D157] overallSeatBias: S0=${report.overallSeatBias.seat0Wins} D=${report.overallSeatBias.draws} S1=${report.overallSeatBias.seat1Wins} seat0Bias=${report.overallSeatBias.seat0Bias}`,
  );
  console.log('[D157] Standings (Dual-Anchored BT Elo + 1000-resample seed-cluster bootstrap 95% CI):');
  for (const s of report.standings) {
    console.log(
      `  ${s.commander}: rulesElo=${s.eloRulesAnchored} [${s.eloRulesAnchoredCi95[0]}, ${s.eloRulesAnchoredCi95[1]}] meanElo=${s.eloMeanAnchored} [${s.eloMeanAnchoredCi95[0]}, ${s.eloMeanAnchoredCi95[1]}] WR=${(s.winRate * 100).toFixed(2)}% [${(s.winRateCi95[0] * 100).toFixed(2)}%, ${(s.winRateCi95[1] * 100).toFixed(2)}%] (${s.wins}-${s.draws}-${s.losses}) seat0Bias=${s.seat0Bias}`,
    );
  }
  console.log('[D157] Head-to-Head:');
  for (const h of report.headToHead) {
    console.log(
      `  ${h.commanderA} vs ${h.commanderB}: ${h.winsA}-${h.draws}-${h.winsB} score=${(h.scoreRateA * 100).toFixed(2)}% decisiveWR=${(h.decisiveWinRateA * 100).toFixed(2)}% p=${formatP(h.exactBinomialP)} eloDiff=${h.eloDiffRulesAnchored} ciSepRules=${h.ciSeparatedRulesAnchored} ciSepMean=${h.ciSeparatedMeanAnchored}`,
    );
  }
}

function main(): void {
  const args = process.argv.slice(2);
  const outPath = getArg(args, '--out') ?? 'artifacts/d157-ridge-deep-dive-report.json';
  const mergeArg = getArg(args, '--merge');
  const maxTicks = Number(getArg(args, '--max-ticks') ?? D157_DEFAULT_MAX_TICKS);
  const decisionIntervalTicks = Number(
    getArg(args, '--decision-interval') ?? D157_DEFAULT_DECISION_INTERVAL_TICKS,
  );
  const bootstrapReplicates = Number(
    getArg(args, '--bootstrap') ?? D157_DEFAULT_BOOTSTRAP_REPLICATES,
  );

  if (mergeArg) {
    const files = mergeArg
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const matches: D157MatchResult[] = [];
    for (const f of files) {
      const parsed = JSON.parse(readFileSync(resolve(f), 'utf8')) as {
        matches?: D157MatchResult[];
      };
      if (!Array.isArray(parsed.matches)) {
        throw new Error(`Shard file ${f} is missing matches[]`);
      }
      matches.push(...parsed.matches);
    }
    const report = aggregateD157DeepDive({
      matches,
      seeds: D157_DEEP_DIVE_SEEDS,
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
          return D157_DEEP_DIVE_SEEDS.filter((_, idx) => idx % shards === shard);
        })()
      : [...D157_DEEP_DIVE_SEEDS];

  const schedule = buildD157Schedule({ seeds });
  const t0 = Date.now();
  const matches: D157MatchResult[] = [];
  for (let i = 0; i < schedule.length; i += 1) {
    const res = runD157Match({
      ...schedule[i],
      maxTicks,
      decisionIntervalTicks,
    });
    matches.push(res);
    if ((i + 1) % 24 === 0 || i + 1 === schedule.length) {
      const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
      console.log(
        `[D157 shard=${shardRaw ?? 'all'}] ${i + 1}/${schedule.length} matches done (${elapsedSec}s)`,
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

  const report = aggregateD157DeepDive({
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
