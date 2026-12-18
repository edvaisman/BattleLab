/** Use the same share and launch paths as a player. Each packaged map
 * needs to identify a real playable start including its controllers. */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { parseScenarioJson } from '@battlelab/scenario-schema';
import { missionLink, readLaunch } from '../../../apps/web/src/missionLinks.js';

async function links() {
  const [root] = process.argv.slice(2);
  assert(root);
  const start = 'https://battlelab.invalid/command.html';
  const output: Record<string, { suffix: string; sha256: string; final: string }> = {};
  for (const id of [
    'live-district',
    'live-peer',
    'live-challenge',
    'live-mixed',
    'rules-district',
    'rules-peer',
  ]) {
    const clip = JSON.parse(readFileSync(join(root, 'maps', id + '.json'), 'utf8'));
    const original = parseScenarioJson(clip.scenario);
    assert(original.ok && original.value);
    const link = await missionLink(start, original.value);
    assert(link.startsWith(start + '?') || link.startsWith(start + '#battle='));
    const restored = await readLaunch(new URL(link));
    assert(restored);
    assert.deepEqual(restored, original.value);
    assert.deepEqual(restored.mission?.generals, clip.controllers);
    assert.equal(restored.seed, clip.seed);
    assert.equal(digestState(restored), digestState(JSON.parse(clip.scenario)));
    const hash = createHash('sha256').update(clip.scenario).digest('hex');
    assert.equal(hash, clip.sha256);
    const w = new BattleSimulation(restored, false);
    while (w.tick < clip.tick && w.winnerArmyId < 0) w.step();
    assert.equal(w.tick, clip.tick, id);
    assert.equal(w.winnerArmyId, clip.winner, id);
    assert.equal(w.getStateDigest(), clip.digest, id);
    output[id] = { suffix: link.slice(start.length), sha256: hash, final: clip.digest };
    console.log(id, clip.seed, w.tick, w.winnerArmyId, clip.digest);
  }
  writeFileSync(join(root, 'replay-links.json'), JSON.stringify(output, null, 2) + '\n');
}
void links();
