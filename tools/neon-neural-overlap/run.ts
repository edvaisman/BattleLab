/**
 * CLI runner for PR #113 — Stable Crowd-Separation Overlap Key Counterfactual.
 *
 * Usage:
 *   node --import tsx tools/neon-neural-overlap/run.ts
 *   node --import tsx tools/neon-neural-overlap/run.ts --seeds 15500001
 *   node --import tsx tools/neon-neural-overlap/run.ts --seeds 15500000,15500002 --skip-controls
 */
import assert from 'node:assert/strict';
import type { ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation as CurrentBattleSimulation } from '@battlelab/simulation-core';
import {
  getOverlapWeightsSha256,
  loadCounterfactualEngine,
  runPairedComparison,
  runThresholdRegressions,
} from './study.js';

function parseArgs(argv: string[]) {
  let seeds = [15_500_001, 15_500_000, 15_500_002];
  let skipControls = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--seeds' && argv[i + 1]) {
      seeds = argv[++i].split(',').map((s) => Number(s.trim()));
    } else if (a === '--skip-controls') {
      skipControls = true;
    } else throw new Error('Unknown or incomplete argument ' + a);
  }
  assert(
    seeds.every((s) => Number.isSafeInteger(s) && s >= 15_500_000 && s <= 15_500_005) &&
      new Set(seeds).size === seeds.length,
    'Expected distinct #110 seeds',
  );
  return { seeds, skipControls };
}

const args = parseArgs(process.argv.slice(2));
const weightsSha256 = getOverlapWeightsSha256();
const handle = await loadCounterfactualEngine();

try {
  const regressions = args.skipControls ? null : runThresholdRegressions(handle.BattleSimulation);

  // Duplicate and no-overlap negative control on Salt Plain 15500000 seat 0.
  const noOverlapNegativeControl = args.skipControls
    ? null
    : (() => {
        const cur = runPairedComparison(
          CurrentBattleSimulation,
          'current',
          'neon_salt_plain_standard',
          15_500_000,
          0,
        );
        const cf = runPairedComparison(
          handle.BattleSimulation,
          'counterfactual',
          'neon_salt_plain_standard',
          15_500_000,
          0,
        );
        const dup = runPairedComparison(
          handle.BattleSimulation,
          'counterfactual',
          'neon_salt_plain_standard',
          15_500_000,
          0,
        );
        assert.equal(cur.normal.rawDigest, cf.normal.rawDigest);
        assert.equal(cf.normal.rawDigest, dup.normal.rawDigest);
        assert.equal(cf.swapped.rawDigest, dup.swapped.rawDigest);
        return {
          normalBitwisePreserved: cur.normal.rawDigest === cf.normal.rawDigest,
          duplicateMatches:
            cf.normal.rawDigest === dup.normal.rawDigest && cf.swapped.rawDigest === dup.swapped.rawDigest,
          overlapTriggersNormal: cf.normal.overlapTriggerCount,
          overlapTriggersSwapped: cf.swapped.overlapTriggerCount,
          current: cur,
          counterfactual: cf,
        };
      })();

  const cases = [];
  for (const seed of args.seeds) {
    for (const seat of [0, 1] as ArmyId[]) {
      const cur = runPairedComparison(CurrentBattleSimulation, 'current', 'v3_district', seed, seat);
      const cf = runPairedComparison(handle.BattleSimulation, 'counterfactual', 'v3_district', seed, seat);
      const normalBitwisePreserved =
        cur.normal.rawDigest === cf.normal.rawDigest &&
        cur.normal.ordersDigest === cf.normal.ordersDigest &&
        cur.normal.winner === cf.normal.winner &&
        cur.normal.endTick === cf.normal.endTick &&
        cur.normal.reason === cf.normal.reason &&
        JSON.stringify(cur.normal.points) === JSON.stringify(cf.normal.points);
      assert(normalBitwisePreserved, `Normal listing not bitwise preserved for ${seed} s${seat}`);
      cases.push({
        seed,
        seat,
        normalBitwisePreserved,
        current: cur,
        counterfactual: cf,
      });
    }
  }

  console.log(
    JSON.stringify(
      {
        weightsSha256,
        engineSourceSha256: handle.sourceSha256,
        regressions,
        noOverlapNegativeControl,
        cases,
      },
      null,
      2,
    ),
  );
} finally {
  handle.cleanup();
}
