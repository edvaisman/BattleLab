/** Export the game setups and optional offline study. No deployment or requests.
 * pnpm v3:bellstone --out /tmp/bellstone [--base http://localhost:4173/] */
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { ladderSizes, RULES_REVISION, serializeScenario, type ScenarioV1 } from '@battlelab/scenario-schema';
import { LifecycleState, unpackLifecycle, type BattleSimulation } from '@battlelab/simulation-core';
import { missionLink, readLaunch } from '../../apps/web/src/missionLinks.js';
import { bellstone, referenceCases } from './bellstone-fixture.js';
import { runBellstone } from './bellstone-run.js';

const {
  values: { out, base, study },
} = parseArgs({
  options: {
    out: { type: 'string' },
    base: { type: 'string' },
    study: { type: 'boolean' },
  },
});
if (!out) throw Error('Give an output directory with --out');
if (base) {
  const url = new URL(base);
  const local = url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !local) || url.username || url.password || url.search || url.hash)
    throw Error('Use the clean HTTPS site root or a local test URL');
}
mkdirSync(out, { recursive: true });
const folder = join(out, 'scenarios');
mkdirSync(folder, { recursive: true });
const save = (s: ScenarioV1) =>
  writeFileSync(join(folder, s.id + '.battlelab.json'), serializeScenario(s) + '\n');
const extra = [];
for (const size of ladderSizes) {
  if (size === 1000) continue;
  const town = bellstone(size),
    open = bellstone(size, 'open');
  save(town);
  save(open);
  extra.push({ size, town: await link(town), open: await link(open) });
}

async function link(s: ScenarioV1) {
  if (!base) return;
  const href = await missionLink(base, s);
  assert.deepEqual(await readLaunch(new URL(href), true), s);
  return href;
}

// A read-only one-second sample of active individuals. Store a quarter-board
// unit per step, two unsigned 16-bit coordinates per person. No interpolation.
function frame(w: BattleSimulation) {
  const q = w.mission!.current;
  function positions(first: number, last: number) {
    const a = Buffer.alloc((last - first) * 4);
    let end = 0;
    for (let i = first; i < last; i++) {
      if (unpackLifecycle(w.identityPacked[i]) !== LifecycleState.ALIVE || w.mission!.carried[i]) continue;
      a.writeUInt16LE(2048 + Math.round(4 * w.kinematicsA[i * 4]), end);
      a.writeUInt16LE(2048 + Math.round(4 * w.kinematicsA[i * 4 + 1]), end + 2);
      end += 4;
    }
    return a.subarray(0, end).toString('base64');
  }
  const home = w.formations.filter((f) => f.armyId === 1);
  const firstAway = w.formations.find((f) => f.armyId === 0)!.startAgentIdx;
  assert.equal(firstAway, 40);
  const points = home.map((f) => positions(f.startAgentIdx, f.startAgentIdx + f.initialCount));
  points.push(positions(firstAway, w.agentCount));
  return { tick: w.tick, points, spent: home.map((f) => q.groups[f.index].stats.spent) };
}

const cards = [];
const results = [];
for (const [count, variant] of referenceCases) {
  const s = bellstone(count, variant);
  save(s);
  if (!study && !base) continue;
  const frames: ReturnType<typeof frame>[] = [];
  let blocks: number[][] = [],
    trees: number[][] = [];
  const sample = (w: BattleSimulation) => {
    if (!w.tick) {
      blocks = w.terrain.blocks.map((b) => [b.x, b.z, b.halfX, b.halfZ]);
      trees = w.terrain.trees.map((t) => [Math.round(t.x), Math.round(t.z)]);
    }
    frames.push(frame(w));
  };
  const main = runBellstone(s, base ? sample : undefined);
  results.push(main);
  if (study) {
    for (const delta of [1, 2]) results.push(runBellstone({ ...s, seed: s.seed + delta }));
  }
  if (base) cards.push({ s, href: await link(s), main, frames, blocks, trees });
  console.log(s.id, main.tick, main.reason, main.digest);
}
if (results.length) {
  const data = { rules: RULES_REVISION, node: process.version, runs: results };
  writeFileSync(join(out, 'observations.json'), JSON.stringify(data, null, 2) + '\n');
}
if (base) {
  const page = readFileSync(new URL('./bellstone.html', import.meta.url), 'utf8');
  const json = JSON.stringify({ cards, extra, rules: RULES_REVISION }).replaceAll('<', '\\u003c');
  writeFileSync(
    join(out, 'Bellstone-Watch.html'),
    page.replace('<!--CARDS-->', () => json),
  );
}
