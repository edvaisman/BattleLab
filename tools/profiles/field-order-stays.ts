/** Replay the 40 corrected Relay starts with Fair controlling the riders.
 * A repeated starting assignment can still put people in the objective. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BattleSimulation } from "@battlelab/simulation-core";
import { fieldSetup } from "../command-chain/field.js";

interface Game {
  board: string;
  seed: number;
  version: string;
  seat: number;
  orders: number[];
  reviews: number;
  result: { tick: number; winner: number; digest: string }[];
}

function check(game: Game) {
  const s = fieldSetup("challenge", game.seed, "command-rules");
  assert.equal(s.formations[0].armyId, 1);
  s.mission!.generals = ["fair", "neural-v2"];
  s.mission!.commandRules = "profiles-v4";
  assert.equal(game.version, s.mission!.commandRules);
  const w = new BattleSimulation(s, false);
  const riders = w.formations.filter((f) => f.armyId === 0);
  assert.equal(
    riders.reduce((n, f) => n + f.initialCount, 0),
    250,
  );
  let firstEntry = -1,
    mostInside = 0,
    replies = 0;
  const reasons: Record<string, number> = {};
  while (w.winnerArmyId < 0 && w.tick < s.mission!.seconds * 20) {
    w.step();
    const m = w.mission!.current;
    const inside = riders.reduce(
      (n, f) => n + m.groups[f.index].field!.inside,
      0,
    );
    if (inside > 0 && firstEntry < 0) firstEntry = w.tick;
    mostInside = Math.max(mostInside, inside);
    if (w.tick % 100 === 20) {
      const [a, b] = m.generalDecision!.sides;
      assert.equal(a.mode, "fair");
      assert.equal(a.lastReviewTick, w.tick);
      assert.equal(a.planId, "keep");
      assert(!a.recipients.some((r) => r.accepted));
      replies += b.recipients.filter((r) => r.accepted).length;
      reasons[a.reason] = (reasons[a.reason] ?? 0) + 1;
    }
  }
  assert.deepEqual(game.orders, [0, replies]);
  assert.equal(
    Object.values(reasons).reduce((x, y) => x + y, 0),
    game.reviews,
  );
  const result = {
    tick: w.tick,
    winner: w.winnerArmyId,
    digest: w.getStateDigest(),
  };
  assert.deepEqual(result, game.result[1]);
  return { seed: game.seed, reasons, replies, firstEntry, mostInside, result };
}

const rows: Game[] = JSON.parse(readFileSync(process.argv[2], "utf8")).matches;
const sample = rows
  .filter((g) => g.board === "challenge" && g.seat === 1)
  .sort((x, y) => x.seed - y.seed);
assert.equal(sample.length, 40);
sample.forEach((item, i) => {
  assert.equal(item.seed, 31000000 + i);
  console.log(JSON.stringify(check(item)));
});
