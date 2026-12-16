/** Observe ordinary matches. No injected casualties, morale or commands.
 * Report each break separately. A status change, movement, and a later action
 * are three different observations. Never infer a return from an old hit. */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { parseScenarioJson, validateScenario } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  createGeneralDecisionState,
  GENERAL_INITIAL_REVIEW,
  GENERAL_REVIEW_INTERVAL,
} from '../../packages/simulation-core/src/v3/armyGeneral.js';
import { boards, currentRulesCopy, newGame } from '../../apps/web/src/battleSetup.js';

const { values } = parseArgs({
  options: {
    board: { type: 'string', default: 'v3_bellstone' },
    file: { type: 'string' },
    out: { type: 'string' },
    authored: { type: 'boolean' },
    mirror: { type: 'boolean' },
    seed: { type: 'string' },
    'swap-labels': { type: 'boolean' },
    'no-dispatch': { type: 'boolean' },
    'current-copy': { type: 'boolean' },
  },
});
const board = boards.find((b) => b.id === values.board);
assert.ok(board, 'Choose a launcher map id');
const input = values.file
  ? parseScenarioJson(readFileSync(values.file, 'utf8')).value
  : newGame(board, ['default', 'default'], values.authored ? 'authored' : 'deathmatch');
assert.ok(input, 'Invalid setup');
const setup = values['current-copy'] ? currentRulesCopy(input) : input;
if (values.seed !== undefined) setup.seed = Number(values.seed);
if (values['swap-labels'])
  assert.equal(setup.mission?.kind, 'deathmatch', 'Label comparisons require a symmetric objective');
for (const f of setup.formations) {
  if (values.mirror) {
    f.x = -f.x;
    f.facing = -f.facing;
  }
  if (values['swap-labels']) f.armyId = f.armyId === 0 ? 1 : 0;
}
const checked = validateScenario(setup);
assert.ok(checked.value, checked.errors.join('\n'));
const game = checked.value;
const w = new BattleSimulation(game, false);
const state = w.mission?.current;
assert.ok(state?.rallyCounts, 'Use a V3 rally setup or pass --current-copy for an explicit copy');
if (values['no-dispatch']) {
  state.generalDecision = createGeneralDecisionState(game.mission);
  state.generalDecision.dispatchEnabled = false;
}
const order = (i: number) => {
  const g = state.groups[i],
    f = g.field!.order;
  return { task: f.task, post: g.post, partner: f.partner, x: f.x, z: f.z, released: g.released };
};
type Delivery = {
  tick: number;
  side: number;
  group: string;
  plan: string;
  reason: string;
  before: ReturnType<typeof order>;
  after: ReturnType<typeof order>;
  displacement: number;
  acted?: number;
};
const deliveries: Delivery[] = [];
const tracking = new Map<number, { delivery: Delivery; total: number; x: number; z: number }>();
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
  const review =
    w.tick + 1 >= GENERAL_INITIAL_REVIEW &&
    (w.tick + 1 - GENERAL_INITIAL_REVIEW) % GENERAL_REVIEW_INTERVAL === 0;
  const prior = review && state.command ? w.formations.map((f) => order(f.index)) : null;
  w.step();
  if (prior)
    for (const mem of state.generalDecision?.sides ?? []) {
      if (mem.lastReviewTick !== w.tick) continue;
      for (const rec of mem.recipients) {
        if (!rec.accepted) continue;
        const i = rec.groupIndex,
          f = w.formations[i],
          g = state.groups[i];
        const delivery: Delivery = {
          tick: w.tick,
          side: f.armyId,
          group: f.id,
          plan: mem.planId,
          reason: rec.reason,
          before: prior[i],
          after: order(i),
          displacement: 0,
        };
        deliveries.push(delivery);
        tracking.set(i, { delivery, total: g.stats.close + g.stats.spent, x: f.centroidX, z: f.centroidZ });
      }
    }
  for (const [i, t] of tracking) {
    const g = state.groups[i],
      f = w.formations[i];
    if (!f.aliveCount || g.assignedAt !== t.delivery.tick || f.isRouting || g.rally?.phase !== 'none') {
      tracking.delete(i);
      continue;
    }
    t.delivery.displacement = Math.max(
      t.delivery.displacement,
      Math.round(Math.hypot(f.centroidX - t.x, f.centroidZ - t.z)),
    );
    if (!t.delivery.acted && w.tick > t.delivery.tick && g.stats.close + g.stats.spent > t.total)
      t.delivery.acted = w.tick;
  }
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
  swappedLabels: !!values['swap-labels'],
  dispatchEnabled: !values['no-dispatch'],
  agents: w.agentCount,
  tick: w.tick,
  winner: w.winnerArmyId,
  result: state.score.reason,
  breaks: episodes.length,
  returns: count('returned'),
  actedAfterReturn: count('resumed'),
  sides: state.rallyCounts,
  decisions: state.generalDecision?.sides.map((s, side) => ({
    reviews: s.reviewCount,
    replans: s.replanCount,
    stayed: s.stayedCount,
    accepted: deliveries.filter((d) => d.side === side).length,
    changed: deliveries.filter((d) => d.side === side && JSON.stringify(d.before) !== JSON.stringify(d.after))
      .length,
    moved: deliveries.filter((d) => d.side === side && d.displacement > 0).length,
    acted: deliveries.filter((d) => d.side === side && d.acted).length,
  })),
  elapsedMs: Math.round(performance.now() - started),
  digest: w.getStateDigest(),
};
const file = JSON.stringify({ summary, episodes, deliveries }, null, 2) + '\n';
if (values.out) {
  writeFileSync(values.out, file);
  console.log(JSON.stringify(summary));
} else process.stdout.write(file);
assert.notEqual(w.winnerArmyId, -1, 'Still running after diagnostic limit');
assert.equal(summary.breaks, total(state.rallyCounts.broke));
assert.equal(summary.returns, total(state.rallyCounts.returned));
