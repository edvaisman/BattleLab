/** Player launches for the first seed on each corrected hold field.
 * Use the browser's ordinary link format and verify each restored game.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { PROFILE_RULES, RALLY_FIELD, serializeScenario } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { missionLink, readLaunch } from '../../apps/web/src/missionLinks.js';
import { checked } from '../v3-panel/command-fixture.js';
import { fieldSetup } from '../command-chain/field.js';

async function links() {
  const base = 'https://battlelab.invalid/matchups.html';
  const seed = 31000000;
  const field = process.argv.includes('--rally') ? RALLY_FIELD : PROFILE_RULES;
  for (const board of ['peer', 'challenge', 'mixed']) {
    for (const seat of [0, 1] as const) {
      const s = fieldSetup(board, seed, 'command-rules');
      s.mission!.commandRules = field;
      s.mission!.generals = seat === 0 ? ['neural-v2', 'fair'] : ['fair', 'neural-v2'];
      const url = new URL(await missionLink(base, s));
      url.searchParams.set('view', 'map');
      url.searchParams.set('group', s.formations.find((f) => f.armyId === seat)!.id);
      assert(!url.hash && url.href.startsWith(base + '?field=' + field + '&'));
      const game = await readLaunch(url);
      assert(game?.mission);
      const serialized = serializeScenario(s);
      assert.deepEqual(checked(game), checked(s));
      const w = new BattleSimulation(game, false);
      while (w.winnerArmyId < 0 && w.tick < game.mission.seconds * 20) w.step();
      assert(w.winnerArmyId >= 0);
      console.log(
        JSON.stringify({
          board,
          seed,
          seat,
          ...(field === RALLY_FIELD ? { field } : {}),
          starts: game.formations[0].armyId,
          suffix: url.search,
          sha256: createHash('sha256').update(serialized).digest('hex'),
          result: { tick: w.tick, winner: w.winnerArmyId, digest: w.getStateDigest() },
        }),
      );
    }
  }
}
void links();
