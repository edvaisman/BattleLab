/** Adaptation of Neon's V4-T6 two-stratum idea. Timed supply uses the real
 * scoring rule. Do not turn an offline score into a different game winner.
 * Pass a directory containing the five packed experiments from learning.py.
 * Each arm gets exactly the same maps, seeds, supported menu and Balanced opponent.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { star } from '../../packages/simulation-core/src/v3/chain/star.js';
import type { Council } from '../../packages/simulation-core/src/v3/chain/review.js';
import { playTrial, models } from './league.js';

const pins = {
  clean48_both: '575574c9edfe6f17',
  clean118_both: '1e08dba712799df7',
  clean360_both: 'eb5a9b1ab2e4e92b',
  clean118_general: '2531841a476e5640',
  clean118_commander: '0213bbdcb63e1301',
};
const maps = [
  'v4_supply_lines',
  'v4_river_valley',
  'v4_wooded_ridge_hidden',
  'v4_compact_town',
  'v4_paired_ridge',
  'v4_paired_crossing',
  'v4_paired_steppe',
  'v4_paired_valley',
];
const candidates = [
  'neural-v2',
  'neon-45-v1',
  'clean48_both',
  'clean118_both',
  'clean360_both',
  'specialist_pair',
] as const;
export function scheduleSizes() {
  const jobs = [];
  for (let repeat = 0; repeat < 2; repeat++)
    for (const [i, board] of maps.entries()) {
      const seed = 68300000 + repeat * maps.length + i;
      for (const candidate of candidates)
        for (const seat of [0, 1] as const)
          jobs.push({ series: 'capacity', board, seed, candidate, rival: 'balanced-v1' as const, seat });
    }
  return jobs;
}
export function loadTrials(directory: string) {
  function load(name: keyof typeof pins) {
    const data = JSON.parse(readFileSync(join(directory, name + '.json'), 'utf8'));
    return star(data, pins[name]).council;
  }
  const general = load('clean118_general'),
    commander = load('clean118_commander');
  const pair: Council = {
    fingerprint: 'pair-' + pins.clean118_general + '-' + pins.clean118_commander,
    pick(...args) {
      return (args[1] < 0 ? general : commander).pick(...args);
    },
  };
  return {
    'neural-v2': models.baseline_neural_v2,
    'neon-45-v1': models.distilled_from_233k_46k,
    clean48_both: load('clean48_both'),
    clean118_both: load('clean118_both'),
    clean360_both: load('clean360_both'),
    specialist_pair: pair,
  };
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const models = loadTrials(process.argv[2]);
  const jobs = scheduleSizes();
  const start = Number(process.argv[3] ?? 0),
    stride = Number(process.argv[4] ?? 1),
    end = Number(process.argv[5] ?? jobs.length);
  assert(
    [start, stride, end].every(Number.isSafeInteger) &&
      start >= 0 &&
      start < stride &&
      stride >= 1 &&
      end > start &&
      end <= jobs.length,
  );
  for (let i = 0; i < end; i++) {
    // Assign adjacent seat pairs together. No arm is tied to a worker.
    if (((i >> 1) + Math.floor(i / 12)) % stride !== start % stride) continue;
    const job = jobs[i];
    // A layout correction can be replayed on just the affected field.
    if(process.argv[6] && job.board!==process.argv[6])continue;
    const { p95ms, ...result } = playTrial({ ...job, council: models[job.candidate] });
    console.log(JSON.stringify({ i, ...result }));
  }
}
