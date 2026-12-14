import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runBattle, PIN } from './behavior-harness.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = resolve(root, 'results', 'integration');
mkdirSync(output, { recursive: true });
const patch = { mg_harcher: { skirm: true, range: 70 }, mg_lightcav: { skirm: true, range: 70 } };
const cases = [
  { name: 'mongol-vs-eastern-stock', layout: 'era', era0: 'mongol', era1: 'rome', seed: 7, seconds: 90 },
  { name: 'mongol-vs-eastern-patched', layout: 'era', era0: 'mongol', era1: 'rome', seed: 7, seconds: 90, overrides: patch },
  { name: 'mounted-archer-order-sequence', type: 'mg_harcher', seed: 7, seconds: 120,
    overrides: patch, orders: [
      { time: 20, kind: 'move', x: -65, z: -50, facing: 0 },
      { time: 45, kind: 'hold' }, { time: 60, kind: 'charge' },
      { time: 90, kind: 'move', x: 60, z: -50, facing: 0 },
    ],
  },
  { name: 'heavy-cavalry-order-sequence', type: 'cata', seed: 7, seconds: 120,
    orders: [
      { time: 20, kind: 'move', x: -65, z: -50, facing: 0 },
      { time: 45, kind: 'hold' }, { time: 60, kind: 'charge' },
      { time: 90, kind: 'move', x: 60, z: -50, facing: 0 },
    ],
  },
];
const completed = [];
for (const config of cases) {
  const result = runBattle(config);
  const file = config.name + '.json';
  writeFileSync(resolve(output, file), JSON.stringify(result, null, 2) + '\n');
  const row = { name: config.name, file, ...result.summary, measuredWallSeconds: result.measuredWallSeconds };
  completed.push(row); console.log(JSON.stringify(row));
  writeFileSync(resolve(output, 'index.json'), JSON.stringify({ pin: PIN, cases: completed }, null, 2) + '\n');
}

const replays = [];
for (const name of ['base-horse-archer', 'mongol-horse-archer-patched', 'heavy-cavalry']) {
  const original = JSON.parse(readFileSync(resolve(root, 'results', 'behavior', `${name}-seed-7.json`)));
  const repeat = runBattle(original.config);
  const checkpointEquality = original.hashes.length === repeat.hashes.length &&
    original.hashes.every((h, i) => h.time === repeat.hashes[i].time && h.sha256 === repeat.hashes[i].sha256);
  const shotsEquality = JSON.stringify(original.shots) === JSON.stringify(repeat.shots);
  const stateChangesEquality = JSON.stringify(original.transitions) === JSON.stringify(repeat.transitions);
  const record = { name, seed: 7, seconds: original.config.seconds, checkpointEquality, shotsEquality,
    stateChangesEquality, checkpointCount: original.hashes.length,
    originalFinalHash: original.summary.finalStateHash, repeatedFinalHash: repeat.summary.finalStateHash };
  replays.push(record); console.log(JSON.stringify({ replay: record }));
  writeFileSync(resolve(output, `${name}-replay.json`), JSON.stringify(repeat, null, 2) + '\n');
}
const config = cases.find(c => c.name === 'mounted-archer-order-sequence');
const original = JSON.parse(readFileSync(resolve(output, config.name + '.json')));
const repeat = runBattle(config);
replays.push({ name: config.name, seed: config.seed, seconds: config.seconds,
  checkpointEquality: JSON.stringify(original.hashes) === JSON.stringify(repeat.hashes),
  shotsEquality: JSON.stringify(original.shots) === JSON.stringify(repeat.shots),
  stateChangesEquality: JSON.stringify(original.transitions) === JSON.stringify(repeat.transitions),
  checkpointCount: original.hashes.length, originalFinalHash: original.summary.finalStateHash,
  repeatedFinalHash: repeat.summary.finalStateHash,
});
writeFileSync(resolve(output, 'replays.json'), JSON.stringify({ pin: PIN, scope: 'Same-host fixed-step re-simulation from seed and scheduled commands; not save/load or cross-platform replay.', replays }, null, 2) + '\n');
for (const r of replays) assert(r.checkpointEquality && r.shotsEquality && r.stateChangesEquality, `Replay differs: ${r.name}`);
console.log(`PASS: ${replays.length} exact same-host replay comparisons (selected state + projectile buffers).`);

