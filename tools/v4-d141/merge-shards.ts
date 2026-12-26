import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  aggregateD141Tournament,
  computeD141V3ParityDigest,
  D141_DEFAULT_BOOTSTRAP_RESAMPLES,
  D141_DEFAULT_DECISION_INTERVAL_TICKS,
  D141_DEFAULT_MAX_TICKS,
  D141_SEALED_SEEDS,
  type D141MatchResult,
} from '../../packages/simulation-core/src/v4/d141_true_symmetric_tournament/index.js';

function getArg(name: string, fallback?: string): string | undefined {
  const idx = process.argv.indexOf(name);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  return fallback;
}

const shardsDir = resolve(getArg('--shards-dir', 'tmp/d141-shards')!);
const outPath = resolve(getArg('--out', 'tmp/d141-tournament-report.json')!);
const bootstrapResamples = Number(
  getArg('--bootstrap-resamples', String(D141_DEFAULT_BOOTSTRAP_RESAMPLES)),
);

const files = readdirSync(shardsDir)
  .filter((f) => f.endsWith('.json'))
  .sort();

const matches: D141MatchResult[] = [];
const seeds: number[] = [];
for (const file of files) {
  const raw = JSON.parse(readFileSync(join(shardsDir, file), 'utf8')) as {
    seed: number;
    matches: D141MatchResult[];
  };
  seeds.push(raw.seed);
  matches.push(...raw.matches);
}
seeds.sort((a, b) => a - b);

const v3ParityDigest = computeD141V3ParityDigest();
const report = aggregateD141Tournament({
  matches,
  seeds: seeds.length > 0 ? seeds : D141_SEALED_SEEDS,
  maxTicks: D141_DEFAULT_MAX_TICKS,
  decisionIntervalTicks: D141_DEFAULT_DECISION_INTERVAL_TICKS,
  bootstrapResamples,
  symmetricExecution: true,
  v3ParityDigest,
});

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');

console.log(`[d141-merge] reportDigest=${report.reportDigest} v3Parity=${report.v3ParityDigest}`);
console.log(
  `[d141-merge] matches=${report.totalMatches} decisive=${report.decisiveMatches} decisions=${report.totalDecisions} overallSeat0Bias=${report.overallSeat0Bias} (D137=${report.d137OverallSeat0Bias})`,
);
console.log(
  `[d141-merge] violations=${JSON.stringify(report.violations)} verdict=${report.promotionGateVerdict}`,
);
console.log('--- LADDER ---');
for (const e of report.ladder) {
  console.log(
    `#${e.rank} ${e.commander}: Elo=${e.btElo.toFixed(2)} [${e.ciLow.toFixed(2)}, ${e.ciHigh.toFixed(2)}] W-D-L=${e.wins}-${e.draws}-${e.losses} WR=${(e.winRate * 100).toFixed(1)}% score=${(e.scoreRate * 100).toFixed(1)}% medMs=${e.medianLatencyMs.toFixed(4)} p95Ms=${e.p95LatencyMs.toFixed(4)}`,
  );
}
console.log('--- H2H VS RULES ---');
for (const h of report.h2hVsRules) {
  console.log(
    `${h.challenger}: W-D-L=${h.wins}-${h.draws}-${h.losses} WR=${(h.winRate * 100).toFixed(1)}% eloDiff=${h.eloDiff >= 0 ? '+' : ''}${h.eloDiff.toFixed(2)} binomialP=${h.binomialP.toFixed(6)} ciSeparated=${h.ciSeparated}`,
  );
}
console.log('--- PER ARENA ---');
for (const a of report.perArena) {
  console.log(
    `${a.arena}: decisive=${a.decisiveMatches}/${a.matches} S0=${a.seat0Wins} S1=${a.seat1Wins} D=${a.draws} seat0Bias=${a.seat0Bias.toFixed(4)} (D137=${a.d137Seat0Bias.toFixed(4)}) | rules=${(a.byCommander.rules_baseline.winRate * 100).toFixed(1)}% v2=${(a.byCommander.attention_memory_v2.winRate * 100).toFixed(1)}% v3=${(a.byCommander.attention_memory_v3.winRate * 100).toFixed(1)}% router_v2=${(a.byCommander.theater_meta_router_v2.winRate * 100).toFixed(1)}%`,
  );
}
console.log('--- GATE REASONS ---');
for (const r of report.promotionGateReasons) {
  console.log(`- ${r}`);
}
