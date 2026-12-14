import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runBattle, PIN } from './behavior-harness.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pilot = process.argv.includes('--pilot');
const outputDir = resolve(root, 'results', pilot ? 'pilot' : 'behavior');
mkdirSync(outputDir, { recursive: true });
const cases = [
  { name: 'base-horse-archer', type: 'hcav' },
  { name: 'mongol-horse-archer', type: 'mg_harcher' },
  { name: 'mongol-horse-archer-flag-only', type: 'mg_harcher', overrides: { mg_harcher: { skirm: true } } },
  { name: 'mongol-horse-archer-patched', type: 'mg_harcher', overrides: { mg_harcher: { skirm: true, range: 70 } } },
  { name: 'mongol-light-horse-archer', type: 'mg_lightcav' },
  { name: 'mongol-light-horse-archer-patched', type: 'mg_lightcav', overrides: { mg_lightcav: { skirm: true, range: 70 } } },
  { name: 'heavy-cavalry', type: 'cata' },
];
const seeds = pilot ? [7] : [7, 19, 41];
const completed = [];
for (const seed of seeds) for (const c of cases) {
  const config = { ...c, seed, seconds: pilot ? 30 : 90 };
  const result = runBattle(config);
  const file = `${c.name}-seed-${seed}.json`;
  writeFileSync(resolve(outputDir, file), JSON.stringify(result, null, 2) + '\n');
  const row = { name: c.name, seed, seconds: config.seconds, file, ...result.summary,
    measuredWallSeconds: result.measuredWallSeconds };
  completed.push(row);
  console.log(JSON.stringify(row));
  writeFileSync(resolve(outputDir, 'index.json'), JSON.stringify({ pin: PIN, pilot, cases: completed }, null, 2) + '\n');
}

