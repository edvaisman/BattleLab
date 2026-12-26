import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  aggregateD145Tournament,
  D145_DEFAULT_BOOTSTRAP_REPLICATES,
  D145_DEFAULT_DECISION_INTERVAL_TICKS,
  D145_DEFAULT_MAX_TICKS,
  D145_TOURNAMENT_SEEDS,
  type D145MatchResult,
} from '../../packages/simulation-core/src/v4/d145_12seed_trilogy_championship/index.js';

function parseArg(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : fallback;
}

const shardDir = parseArg('shard-dir', 'evidence/shards');
const outPath = parseArg('out', 'evidence/d145-tournament-report.json');
const maxTicks = Number(parseArg('max-ticks', String(D145_DEFAULT_MAX_TICKS)));
const decisionIntervalTicks = Number(
  parseArg('decision-interval', String(D145_DEFAULT_DECISION_INTERVAL_TICKS)),
);
const replicates = Number(
  parseArg('replicates', String(D145_DEFAULT_BOOTSTRAP_REPLICATES)),
);

const allMatches: D145MatchResult[] = [];
for (const seed of D145_TOURNAMENT_SEEDS) {
  const p = resolve(shardDir, `d145-seed-${seed}.json`);
  const parsed = JSON.parse(readFileSync(p, 'utf8')) as { matches: D145MatchResult[] };
  allMatches.push(...parsed.matches);
}

const report = aggregateD145Tournament({
  matches: allMatches,
  seeds: D145_TOURNAMENT_SEEDS,
  maxTicks,
  decisionIntervalTicks,
  bootstrapReplicates: replicates,
});

mkdirSync(dirname(resolve(outPath)), { recursive: true });
writeFileSync(resolve(outPath), JSON.stringify(report, null, 2) + '\n', 'utf8');

console.log('=== BattleLab D145 12-Seed 4-Commander True-Symmetric Trilogy Championship ===');
console.log(`Matches       : ${report.matchCount}`);
console.log(`SymmetricExec : ${report.symmetricExecution}`);
console.log(`Bootstrap     : ${report.bootstrapMethod} (${report.bootstrapReplicates} replicates)`);
console.log(`Report Digest : ${report.reportDigest}`);
console.log(`V3 Parity     : ${report.v3Parity.digest} -> ${report.v3Parity.pass ? 'PASS' : 'FAIL'}`);
console.log(
  `Violations    : cons=${report.violations.conservation} td=${report.violations.trueDead} fog=${report.violations.fogLeak} nan=${report.violations.nan}`,
);
console.log('--- Standings (Rules-1500 & Mean-1500 Anchored BT Elo, 95% Cluster-Bootstrap CI) ---');
for (const s of report.standings) {
  console.log(
    `${s.commander.padEnd(24)} | RulesElo=${s.eloRulesAnchored.toFixed(2)} [${s.eloRulesAnchoredCi95[0].toFixed(2)}, ${s.eloRulesAnchoredCi95[1].toFixed(2)}] | MeanElo=${s.eloMeanAnchored.toFixed(2)} [${s.eloMeanAnchoredCi95[0].toFixed(2)}, ${s.eloMeanAnchoredCi95[1].toFixed(2)}] | WR=${(s.winRate * 100).toFixed(2)}% | W-D-L=${s.wins}-${s.draws}-${s.losses} | seat0Bias=${s.seat0Bias.toFixed(4)}`,
  );
}
console.log('--- Arena Seat Bias ---');
for (const [arena, b] of Object.entries(report.arenaSeatBias)) {
  console.log(
    `${arena.padEnd(28)} | n=${b.games} S0-D-S1=${b.seat0Wins}-${b.draws}-${b.seat1Wins} | seat0Bias=${b.seat0Bias.toFixed(4)}`,
  );
}
console.log('--- Per-Arena Win Rates ---');
for (const arena of report.arenas) {
  const rows = report.byArena.filter((r) => r.arena === arena);
  console.log(`  ${arena}:`);
  for (const r of rows) {
    console.log(
      `    ${r.commander.padEnd(24)} | WR=${(r.winRate * 100).toFixed(2)}% | W-D-L=${r.wins}-${r.draws}-${r.losses} | seat0Bias=${r.seat0Bias.toFixed(4)}`,
    );
  }
}
console.log('--- H2H vs rules_baseline ---');
for (const h of report.headToHead.filter((x) => x.b === 'rules_baseline')) {
  console.log(
    `${h.a.padEnd(24)} vs rules_baseline | ${h.aWins}-${h.draws}-${h.bWins} (${(h.aScoreRate * 100).toFixed(2)}%) | p=${h.exactBinomialP.toFixed(6)} | ciSep(rules)=${h.ciSeparatedRulesAnchored} | ciSep(mean)=${h.ciSeparatedMeanAnchored}`,
  );
}
console.log('--- Astra Promotion Gate ---');
console.log(
  `OVERALL VERDICT: ${report.promotionGate.verdict} (promoted=${report.promotionGate.promotedCommander ?? 'none'}, safetyPass=${report.promotionGate.safetyPass})`,
);
for (const c of report.promotionGate.candidates) {
  console.log(
    `  ${c.commander.padEnd(24)} | verdict=${c.verdict} | gates=${c.gatesCleared}/${c.totalAstraGates} | G1_rules=${c.gate1EloCiSeparatedRulesAnchored} G1_mean=${c.gate1EloCiSeparatedMeanAnchored} G2_wr=${c.gate2WinRateGt50} G3_h2h=${c.gate3H2HBinomialPLt005}`,
  );
}
console.log(`Saved report  : ${resolve(outPath)}`);
