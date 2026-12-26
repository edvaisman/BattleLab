import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { hashStringHex } from '../../packages/simulation-core/src/v4/d113_attention_memory_v3/index.js';
import {
  aggregateD158FreshReport,
  aggregateD158PooledReport,
  buildD158Schedule,
  D158_CONFIRMATION_SEEDS,
  D158_DEFAULT_BOOTSTRAP_REPLICATES,
  D158_DEFAULT_DECISION_INTERVAL_TICKS,
  D158_DEFAULT_MAX_TICKS,
  runD158Match,
  type D158ConfirmationReport,
  type D158MatchResult,
} from '../../packages/simulation-core/src/v4/d158_24seed_router_v4_confirmation/index.js';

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

function printSummary(report: D158ConfirmationReport): void {
  const f = report.fresh12Seed;
  const p = report.pooled24Seed;
  console.log(
    `[D158 FRESH 12-SEED] routerV4=${f.routerV4Digest} routerV4V3=${f.routerV4V3Digest} digest=${f.reportDigest} matches=${f.matchCount} verdict=${f.promotionGate.verdict} promoted=${f.promotionGate.promotedCommander ?? 'none'}`,
  );
  console.log(
    `[D158 FRESH] v3Parity=${f.v3Parity.digest} (pass=${f.v3Parity.pass}) violations=${JSON.stringify(f.violations)}`,
  );
  for (const s of f.standings) {
    console.log(
      `  ${s.commander}: rulesElo=${s.eloRulesAnchored} [${s.eloRulesAnchoredCi95[0]}, ${s.eloRulesAnchoredCi95[1]}] meanElo=${s.eloMeanAnchored} [${s.eloMeanAnchoredCi95[0]}, ${s.eloMeanAnchoredCi95[1]}] WR=${(s.winRate * 100).toFixed(2)}% (${s.wins}-${s.draws}-${s.losses}) seat0Bias=${s.seat0Bias}`,
    );
  }
  console.log('[D158 FRESH] Arena seat0Bias:');
  for (const [arena, row] of Object.entries(f.arenaSeatBias)) {
    console.log(
      `  ${arena}: S0=${row.seat0Wins} D=${row.draws} S1=${row.seat1Wins} seat0Bias=${row.seat0Bias}`,
    );
  }
  console.log('[D158 FRESH] Head-to-Head:');
  for (const h of f.headToHead) {
    console.log(
      `  ${h.commanderA} vs ${h.commanderB}: ${h.winsA}-${h.draws}-${h.winsB} (${(h.scoreRateA * 100).toFixed(2)}%) p=${h.exactBinomialP}`,
    );
  }
  console.log('[D158 FRESH] Promotion Gate Candidates:');
  for (const c of f.promotionGate.candidates) {
    const h2h = c.checks.find((ch) => ch.name === 'gate3_h2h_vs_rules_binomial_p_lt_005');
    console.log(
      `  ${c.commander}: verdict=${c.verdict} gates=${c.gatesCleared}/${c.totalAstraGates} gate1Rules=${c.gate1EloCiSeparatedRulesAnchored} gate1Mean=${c.gate1EloCiSeparatedMeanAnchored} h2h=${h2h?.value ?? 'n/a'}`,
    );
  }

  console.log(
    `[D158 POOLED 24-SEED D155+D158] digest=${p.reportDigest} totalLiveMatches=${p.totalLiveMatchesAcrossBothDeliveries} sharedPairMatches=${p.sharedPairMatchCount} verdict=${p.promotionGate.verdict} promoted=${p.promotionGate.promotedCommander ?? 'none'}`,
  );
  console.log(
    `[D158 POOLED] bootstrapMethod=${p.bootstrapMethod} violations=${JSON.stringify(p.violations)}`,
  );
  for (const s of p.standings) {
    console.log(
      `  ${s.commander}: rulesElo=${s.eloRulesAnchored} [${s.eloRulesAnchoredCi95[0]}, ${s.eloRulesAnchoredCi95[1]}] meanElo=${s.eloMeanAnchored} [${s.eloMeanAnchoredCi95[0]}, ${s.eloMeanAnchoredCi95[1]}] WR=${(s.winRate * 100).toFixed(2)}% (${s.wins}-${s.draws}-${s.losses}) seat0Bias=${s.seat0Bias}`,
    );
  }
  console.log('[D158 POOLED] Head-to-Head (144 matches per shared pair):');
  for (const h of p.headToHead) {
    console.log(
      `  ${h.commanderA} vs ${h.commanderB}: ${h.winsA}-${h.draws}-${h.winsB} (${(h.scoreRateA * 100).toFixed(2)}%) p=${h.exactBinomialP}`,
    );
  }
  console.log('[D158 POOLED] Arena seat0Bias (all 864 matches):');
  for (const [arena, row] of Object.entries(p.arenaSeatBiasAllGames)) {
    console.log(
      `  ${arena}: S0=${row.seat0Wins} D=${row.draws} S1=${row.seat1Wins} seat0Bias=${row.seat0Bias}`,
    );
  }
  console.log('[D158 POOLED] Promotion Gate Candidates:');
  for (const c of p.promotionGate.candidates) {
    const h2h = c.checks.find((ch) => ch.name === 'gate3_h2h_vs_rules_binomial_p_lt_005');
    console.log(
      `  ${c.commander}: verdict=${c.verdict} gates=${c.gatesCleared}/${c.totalAstraGates} gate1Rules=${c.gate1EloCiSeparatedRulesAnchored} gate1Mean=${c.gate1EloCiSeparatedMeanAnchored} h2h=${h2h?.value ?? 'n/a'}`,
    );
  }
}

function main(): void {
  const args = process.argv.slice(2);
  const outPath = getArg(args, '--out') ?? 'artifacts/d158-confirmation-report.json';
  const mergeArg = getArg(args, '--merge');
  const maxTicks = Number(getArg(args, '--max-ticks') ?? D158_DEFAULT_MAX_TICKS);
  const decisionIntervalTicks = Number(
    getArg(args, '--decision-interval') ?? D158_DEFAULT_DECISION_INTERVAL_TICKS,
  );
  const bootstrapReplicates = Number(
    getArg(args, '--bootstrap') ?? D158_DEFAULT_BOOTSTRAP_REPLICATES,
  );

  if (mergeArg) {
    const files = mergeArg
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const matches: D158MatchResult[] = [];
    for (const f of files) {
      const parsed = JSON.parse(readFileSync(resolve(f), 'utf8')) as {
        matches?: D158MatchResult[];
      };
      if (!Array.isArray(parsed.matches)) {
        throw new Error(`Shard file ${f} is missing matches[]`);
      }
      matches.push(...parsed.matches);
    }
    const fresh12Seed = aggregateD158FreshReport({
      matches,
      seeds: D158_CONFIRMATION_SEEDS,
      maxTicks,
      decisionIntervalTicks,
      bootstrapReplicates,
    });
    const pooled24Seed = aggregateD158PooledReport({
      d158Matches: matches,
      d158Seeds: D158_CONFIRMATION_SEEDS,
      bootstrapReplicates,
    });
    const report: D158ConfirmationReport = {
      delivery: 'D158',
      fresh12Seed,
      pooled24Seed,
      reportDigest: hashStringHex(
        JSON.stringify({
          delivery: 'D158',
          freshDigest: fresh12Seed.reportDigest,
          pooledDigest: pooled24Seed.reportDigest,
        }),
      ),
    };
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
          return D158_CONFIRMATION_SEEDS.filter((_, idx) => idx % shards === shard);
        })()
      : [...D158_CONFIRMATION_SEEDS];

  const schedule = buildD158Schedule({ seeds });
  const t0 = Date.now();
  const matches: D158MatchResult[] = [];
  for (let i = 0; i < schedule.length; i += 1) {
    const res = runD158Match({
      ...schedule[i],
      maxTicks,
      decisionIntervalTicks,
    });
    matches.push(res);
    if ((i + 1) % 36 === 0 || i + 1 === schedule.length) {
      const elapsedSec = ((Date.now() - t0) / 1000).toFixed(1);
      console.log(
        `[D158 shard=${shardRaw ?? 'all'}] ${i + 1}/${schedule.length} matches done (${elapsedSec}s)`,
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

  const fresh12Seed = aggregateD158FreshReport({
    matches,
    seeds,
    maxTicks,
    decisionIntervalTicks,
    bootstrapReplicates,
  });
  const pooled24Seed = aggregateD158PooledReport({
    d158Matches: matches,
    d158Seeds: seeds,
    bootstrapReplicates,
  });
  const report: D158ConfirmationReport = {
    delivery: 'D158',
    fresh12Seed,
    pooled24Seed,
    reportDigest: hashStringHex(
      JSON.stringify({
        delivery: 'D158',
        freshDigest: fresh12Seed.reportDigest,
        pooledDigest: pooled24Seed.reportDigest,
      }),
    ),
  };
  writeJson(outPath, report);
  printSummary(report);
}

main();
