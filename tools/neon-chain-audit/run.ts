/** Gemini Neon starter on the actual command branch, with no training required. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../../apps/web/src/battleSetup.js';

const game = loadGame('neon_salt_plain_standard')!;
game.seed = 16200000;
game.mission!.generals = ['command-rules', 'command-rules'];
const w = new BattleSimulation(game, false);
while (w.tick < 520 && w.winnerArmyId === -1) {
  w.step();
  if (w.tick % 100 !== 20) continue;
  const s = w.mission!.current;
  for (const [seat, m] of s.generalDecision!.sides.entries()) {
    const c = m.chain!;
    assert(c && c.fingerprint === 'command-rules-1');
    console.log(
      JSON.stringify({
        tick: w.tick,
        seat,
        directive: c.directive,
        transfers: c.transfers,
        rosters: c.commanders.map((r) => ({ slot: r.slot, members: r.members, tactic: r.tactic })),
        assigned: m.recipients
          .filter((r) => r.accepted)
          .map((r) => ({
            id: r.groupId,
            issuer: s.groups[r.groupIndex].field!.order.issuer,
            method: s.groups[r.groupIndex].field!.order.method,
          })),
      }),
    );
  }
}
