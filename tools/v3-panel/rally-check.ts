/** Observe ordinary matches. No injected casualties, morale or commands.
 * Report each break separately. A status change, movement, and a later action
 * are three different observations. Never infer a return from an old hit. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { parseScenarioJson } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { boards, currentRulesCopy, newGame } from '../../apps/web/src/battleSetup.js';

const { values } = parseArgs({
  options: {
    board: { type: 'string', default: 'v3_bellstone' },
    file: { type: 'string' },
    out: { type: 'string' },
    authored: { type: 'boolean' },
    mirror: { type: 'boolean' },
    'current-copy': { type: 'boolean' },
  },
});
const board = boards.find((b) => b.id === values.board);
assert.ok(board, 'Choose a launcher map id');
const input = values.file
  ? parseScenarioJson(readFileSync(values.file, 'utf8')).value
  : newGame(board, ['default', 'default'], values.authored ? 'authored' : 'deathmatch');
assert.ok(input, 'Invalid setup');
const game = values['current-copy'] ? currentRulesCopy(input) : input;
if (values.mirror)
  for (const f of game.formations) {
    f.x = -f.x;
    f.facing = -f.facing;
  }
const w = new BattleSimulation(game, false);
const state = w.mission?.current;
assert.ok(state?.rallyCounts, 'Use a V3 rally setup or pass --current-copy for an explicit copy');
type Episode = {
  group: string;
  side: number;
  broke: number;
  survivors: number;
  cause: string | null;
  recovered?: number;
  reforming?: number;
  returned?: number;
  resumed?: number;
  displacement?: number;
  end?: number;
  outcome?: string;
};
const episodes: Episode[] = [];
const current = new Map<number, Episode>();
const baselines = new Map<number, { total: number; x: number; z: number }>();
const started = performance.now();
while (w.winnerArmyId === -1 && w.tick < 54000) {
  w.step();
  for (const f of w.formations) {
    const i = f.index,
      g = state.groups[i],
      r = g.rally!;
    let e = current.get(i);
    if (r.brokenAt === w.tick) {
      if (e) {
        e.end = w.tick;
        e.outcome = 'broke again';
      }
      e = { group: f.id, side: f.armyId, broke: w.tick, survivors: r.lastBreakCount, cause: r.cause };
      episodes.push(e);
      current.set(i, e);
      baselines.delete(i);
    }
    if (!e) continue;
    if (r.recoverAt === w.tick) e.recovered = w.tick;
    if (r.reformedAt === w.tick) e.reforming = w.tick;
    if (r.rejoinedAt === w.tick) {
      e.returned = w.tick;
      baselines.set(i, { total: g.stats.close + g.stats.spent, x: f.centroidX, z: f.centroidZ });
    }
    if (!f.aliveCount || r.phase === 'withdrawn') {
      e.end = w.tick;
      e.outcome = !f.aliveCount ? 'no survivors' : r.reason;
      current.delete(i);
      continue;
    }
    const base = baselines.get(i);
    if (base && e.returned && w.tick > e.returned && r.phase === 'none') {
      e.displacement = Math.max(
        e.displacement ?? 0,
        Math.round(Math.hypot(f.centroidX - base.x, f.centroidZ - base.z)),
      );
      if (!e.resumed && g.stats.close + g.stats.spent > base.total) e.resumed = w.tick;
    }
  }
}
for (const e of current.values()) {
  e.end = w.tick;
  e.outcome = 'match ended';
}
const count = (key: 'returned' | 'resumed') => episodes.filter((e) => e[key] !== undefined).length;
const total = (n: number[]) => n[0] + n[1];
const summary = {
  game: game.id,
  seed: game.seed,
  revision: game.mission!.revision,
  mode: game.mission!.kind,
  mirroredStarts: !!values.mirror,
  agents: w.agentCount,
  tick: w.tick,
  winner: w.winnerArmyId,
  result: state.score.reason,
  breaks: episodes.length,
  returns: count('returned'),
  actedAfterReturn: count('resumed'),
  sides: state.rallyCounts,
  decisions: state.generalDecision?.sides.map((s) => ({
    reviews: s.reviewCount,
    replans: s.replanCount,
    stayed: s.stayedCount,
  })),
  elapsedMs: Math.round(performance.now() - started),
  digest: w.getStateDigest(),
};
const file = JSON.stringify({ summary, episodes }, null, 2) + '\n';
if (values.out) {
  writeFileSync(values.out, file);
  console.log(JSON.stringify(summary));
} else process.stdout.write(file);
assert.notEqual(w.winnerArmyId, -1, 'Still running after diagnostic limit');
assert.equal(summary.breaks, total(state.rallyCounts.broke));
assert.equal(summary.returns, total(state.rallyCounts.returned));
