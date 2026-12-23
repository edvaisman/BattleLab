/**
 * V4 Build III · Team 9 — The Counterplay Hunt to Terminal Outcomes
 *
 * Strictly uses Team 9 seed partition: 101,000,000–101,999,999
 *   dev:    101,000,000–101,849,999
 *   sealed: 101,850,000–101,999,999
 *
 * Usage:
 *   node --import tsx tools/v4-s3-t9/run_counterplay_hunt.ts [outDir]
 *
 * Zero process.env flags. Ordinary legal player directives only.
 */
import fs from 'node:fs';
import path from 'node:path';
import { profileGame } from '@battlelab/scenario-schema';
import { BattleSimulation, controlPoints } from '@battlelab/simulation-core';
import {
  DEV_CANDIDATE_RECIPES,
  evaluateCounterplayRecipe,
  FROZEN_CLICKABLE_RECIPES,
  summarizeEvaluations,
  T9_DEV_SEED_MAX,
  T9_DEV_SEED_MIN,
  T9_SEALED_SEED_MAX,
  T9_SEALED_SEED_MIN,
  type CounterplayEvaluation,
} from '../../packages/simulation-core/src/v4/s3/counterplay/index.js';

const EXPECTED_V3_RIDGE_DIGEST_2400 = '6d99502717273b48';
const SEALED_FRESH_SEED = 101_850_001;
const SEALED_SWAP_SEED = 101_850_002;
const SEALED_ADAPTIVE_SEED = 101_850_003;

function verifyV3ContestedRidge(): {
  tick: number;
  winner: number;
  points: [number, number];
  digest: string;
  matchesExpected: boolean;
} {
  const setup = profileGame('v3_contested_ridge');
  if (!setup) throw new Error('v3_contested_ridge missing');
  const sim = new BattleSimulation(setup, false);
  while (sim.winnerArmyId < 0 && sim.tick < 2400) {
    sim.step();
  }
  const ct = sim.mission?.current.score.controlTicks ?? [0, 0];
  const pts = controlPoints(ct);
  const digest = sim.getStateDigest();
  return {
    tick: sim.tick,
    winner: sim.winnerArmyId,
    points: [pts[0], pts[1]],
    digest,
    matchesExpected: digest === EXPECTED_V3_RIDGE_DIGEST_2400,
  };
}

function formatEvalLine(e: CounterplayEvaluation): string {
  return [
    `${e.recipeId} [${e.split}${e.roleSwapped ? ',swap' : ''},seed=${e.seed},side=${e.side},${e.generals.join(' vs ')}]`,
    `midΔ=${e.midpointMarginDelta}`,
    `endΔ=${e.terminalMarginDelta}`,
    `vsCheapΔ=${e.vsCheaperTerminalDelta}`,
    `rev=${e.midpointToTerminalReversed}`,
    `flip=${e.winnerFlippedVsBaseline}`,
    `refused=${e.candidate.refusedCount}`,
    `ok=${e.succeeded}`,
  ].join(' | ');
}

function buildFailureMarkdown(all: CounterplayEvaluation[], sealed: CounterplayEvaluation[]): string {
  const failures = all.filter((e) => !e.succeeded);
  const reversals = all.filter((e) => e.midpointToTerminalReversed);
  const lines: string[] = [
    '# Team 9 Failure & Reversal Cases',
    '',
    `Total evaluations: **${all.length}** (sealed: **${sealed.length}**).`,
    `Failures / non-beating runs kept in denominator: **${failures.length}**.`,
    `Midpoint (tick 1,800) → Terminal reversals: **${reversals.length}**.`,
    `Refusals (order rejected by mission.queue): **${all.filter((e) => e.hadRefusal).length}**.`,
    '',
    '## Midpoint-to-Terminal Reversals',
    '',
  ];
  if (reversals.length === 0) {
    lines.push('_None observed in this run._', '');
  } else {
    lines.push(
      '| Recipe | Split | Seed | Side | Midpoint Δ (1800) | Terminal Δ | Cheaper Δ | Winner (Base→Cand) | Key Unit Alive (Base→Cand) |',
      '|---|---|---:|---:|---:|---:|---:|---|---|',
    );
    for (const r of reversals) {
      lines.push(
        `| \`${r.recipeId}\` | ${r.split}${r.roleSwapped ? ' (swap)' : ''} | ${r.seed} | ${r.side} | ${r.midpointMarginDelta} | ${r.terminalMarginDelta} | ${r.vsCheaperTerminalDelta} | ${r.baseline.terminal.winner}→${r.candidate.terminal.winner} | ${r.baseline.keyUnitAliveAtEnd}→${r.candidate.keyUnitAliveAtEnd} |`,
      );
    }
    lines.push('');
  }

  lines.push('## All Failures Kept in Denominator', '');
  lines.push(
    '| Recipe | Archetype | Split | Seed | Side | Opponents | Mid Δ | End Δ | vs Cheap Δ | Refused | Why Failed |',
    '|---|---|---|---:|---:|---|---:|---:|---:|---:|---|',
  );
  for (const f of failures) {
    const reasons: string[] = [];
    if (f.hadRefusal) reasons.push(`order-refused(${f.candidate.refusedCount})`);
    if (!f.reachedTerminal) reasons.push('non-terminal');
    if (f.terminalMarginDelta <= 0) reasons.push('lost-to-baseline');
    if (f.vsCheaperTerminalDelta <= 0) reasons.push('lost-to-cheaper-explanation');
    lines.push(
      `| \`${f.recipeId}\` | ${f.archetype} | ${f.split}${f.roleSwapped ? ' (swap)' : ''} | ${f.seed} | ${f.side} | ${f.generals.join(' vs ')} | ${f.midpointMarginDelta} | ${f.terminalMarginDelta} | ${f.vsCheaperTerminalDelta} | ${f.candidate.refusedCount} | ${reasons.join(', ')} |`,
    );
  }
  lines.push('');
  return lines.join('\n');
}

function main() {
  const outDir = path.resolve(process.argv[2] ?? 'out/v4-s3-t9');
  fs.mkdirSync(outDir, { recursive: true });

  console.log('=== V4 Build III Team 9 Counterplay Hunt ===');
  console.log(
    `Seed partition: dev=${T9_DEV_SEED_MIN}..${T9_DEV_SEED_MAX}, sealed=${T9_SEALED_SEED_MIN}..${T9_SEALED_SEED_MAX}`,
  );

  const devEvaluations: CounterplayEvaluation[] = [];
  for (const recipe of DEV_CANDIDATE_RECIPES) {
    const ev = evaluateCounterplayRecipe(recipe, { enforceSplit: 'dev' });
    devEvaluations.push(ev);
    console.log('[DEV]    ' + formatEvalLine(ev));
  }

  const sealedFresh: CounterplayEvaluation[] = [];
  for (const recipe of FROZEN_CLICKABLE_RECIPES) {
    const ev = evaluateCounterplayRecipe(recipe, {
      seed: SEALED_FRESH_SEED,
      enforceSplit: 'sealed',
    });
    sealedFresh.push(ev);
    console.log('[FRESH]  ' + formatEvalLine(ev));
  }

  const sealedRoleSwaps: CounterplayEvaluation[] = [];
  for (const recipe of FROZEN_CLICKABLE_RECIPES) {
    const swappedSide = (1 - recipe.side) as 0 | 1;
    const ev = evaluateCounterplayRecipe(recipe, {
      seed: SEALED_SWAP_SEED,
      side: swappedSide,
      enforceSplit: 'sealed',
    });
    sealedRoleSwaps.push(ev);
    console.log('[SWAP]   ' + formatEvalLine(ev));
  }

  const sealedAdaptive: CounterplayEvaluation[] = [];
  for (const recipe of FROZEN_CLICKABLE_RECIPES) {
    const ev = evaluateCounterplayRecipe(recipe, {
      seed: SEALED_ADAPTIVE_SEED,
      generals: ['balanced-v1', 'disciplined-v1'],
      enforceSplit: 'sealed',
    });
    sealedAdaptive.push(ev);
    console.log('[ADAPT]  ' + formatEvalLine(ev));
  }

  const allEvaluations = [...devEvaluations, ...sealedFresh, ...sealedRoleSwaps, ...sealedAdaptive];
  const sealedEvaluations = [...sealedFresh, ...sealedRoleSwaps, ...sealedAdaptive];

  console.log('Checking v3_contested_ridge preservation at tick 2400...');
  const v3Preservation = verifyV3ContestedRidge();
  console.log('[V3]     ', JSON.stringify(v3Preservation));

  const results = {
    team: 'V4 Build III · Team 9 (Counterplay Hunt)',
    baseCommit: '1c587ced27ea657899011214b81c74894fd81dfc',
    generatedAt: new Date().toISOString(),
    seedPartition: {
      dev: [T9_DEV_SEED_MIN, T9_DEV_SEED_MAX],
      sealed: [T9_SEALED_SEED_MIN, T9_SEALED_SEED_MAX],
    },
    frozenRecipes: FROZEN_CLICKABLE_RECIPES,
    summaryAll: summarizeEvaluations(allEvaluations),
    summaryDev: summarizeEvaluations(devEvaluations),
    summarySealed: summarizeEvaluations(sealedEvaluations),
    v3Preservation,
    allLeakageAuditsPassed: allEvaluations.every(
      (e) =>
        e.leakageAudit.preDecisionDigestMatched &&
        e.leakageAudit.allOrdersLegalDirectives &&
        e.leakageAudit.noCouncilInjection &&
        e.leakageAudit.ownSideOnlyTargets &&
        e.leakageAudit.fogViewVerified,
    ),
    devEvaluations,
    sealedFresh,
    sealedRoleSwaps,
    sealedAdaptive,
  };

  const resultsPath = path.join(outDir, 'RESULTS.json');
  const failurePath = path.join(outDir, 'FAILURE_CASES.md');
  fs.writeFileSync(resultsPath, JSON.stringify(results, null, 2) + '\n', 'utf8');
  fs.writeFileSync(failurePath, buildFailureMarkdown(allEvaluations, sealedEvaluations), 'utf8');

  console.log(`Wrote ${resultsPath}`);
  console.log(`Wrote ${failurePath}`);
  console.log('Summary (All):', JSON.stringify(results.summaryAll));
  console.log('Summary (Sealed):', JSON.stringify(results.summarySealed));
  if (!v3Preservation.matchesExpected) {
    process.exitCode = 1;
  }
}

main();
