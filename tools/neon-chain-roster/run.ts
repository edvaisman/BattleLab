/** Starter for Gemini Neon. This reads declared game data and real orders.
 * Keep the diagnostic offline and the v1 game unchanged. */
import assert from "node:assert/strict";
import { BattleSimulation } from "@battlelab/simulation-core";
import { loadGame } from "../../apps/web/src/battleSetup.js";
import { fairGeneralView } from "../../packages/simulation-core/src/v3/generalView.js";

const game = loadGame("v3_district");
assert(game?.mission?.engine === "command-v1");
game.seed = 15900000;
game.mission.generals = ["neural-v1", "fair"];
const world = new BattleSimulation(game, false);
for (const at of [20, 21, 121]) {
  while (world.tick < at) world.step();
  assert.equal(world.tick, at);
  const state = world.mission!.current;
  for (const seat of [0, 1] as const) {
    const view = fairGeneralView(world, seat);
    const groups = view.groups
      .filter((f) => f.relation === "own")
      .map((f) => {
        const g = state.groups[f.index];
        return {
          id: f.id,
          locked: f.locked,
          held: f.heldBack,
          phase: g.rally?.phase,
          routing: world.formations[f.index].isRouting,
          people: f.people,
        };
      });
    assert(
      groups.length && new Set(groups.map((f) => f.id)).size === groups.length,
    );
    console.log(JSON.stringify({ tick: world.tick, seat, groups }));
  }
}
