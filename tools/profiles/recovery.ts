/** Compare the delivered field fixes on the exact same authored roster.
 * Count a reversal only on an actual change of intent. A stale reference is
 * distinct from a tactic following it. No hooks into command selection. */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BattleSimulation } from '@battlelab/simulation-core';
import { type ScenarioV1, type ProfileRules } from '@battlelab/scenario-schema';
import { name, schedule, readTrace } from './league.js';
const versions: ProfileRules[] = ['profiles-v1', 'profiles-v2', 'profiles-v3', 'profiles-v4', 'profiles-v5'];
const roles = ['guard', 'recover', 'contest'];
function inspect(setup: ScenarioV1, version: ProfileRules) {
  const game = structuredClone(setup);
  game.mission!.commandRules = version;
  const w = new BattleSimulation(game, false);
  const s = w.mission!.current;
  const troops = s.groups.map((g, i) => ({
    id: w.formations[i].id,
    role: g.profile.role,
    last: String(g.intent),
    since: 0,
    guardRecover: 0,
    guardContest: 0,
    guardTicks: 0,
    recoverTicks: 0,
    contestTicks: 0,
    first: [] as unknown[],
    stale: 0,
    opening: 0,
    firstStale: 0,
    handovers: 0,
    received: 0,
    charges: 0,
  }));
  while (w.winnerArmyId < 0 && w.tick < game.mission!.seconds * 20) {
    w.step();
    for (const f of w.formations) {
      const i = f.index,
        g = s.groups[i],
        v = g.field!,
        row = troops[i],
        o = v.order;
      if (!f.aliveCount || f.isRouting || g.lock) {
        row.last = 'interrupted';
        row.since = w.tick;
        continue;
      }
      const partner = w.formations[o.partner];
      if (partner && (!partner.aliveCount || partner.isRouting || !s.groups[o.partner].released)) {
        row.stale++;
        if (!o.issuer) row.opening++;
        row.firstStale ||= w.tick;
      }
      if (g.intent === 'guard') row.guardTicks++;
      if (g.intent === 'recover') row.recoverTicks++;
      if (g.intent === 'contest') row.contestTicks++;
      if (v.reliefArrived === w.tick && v.handedOver) row.handovers++;
      if (o.issuer && o.task === 'rally' && o.tick === w.tick) row.received++;
      row.charges = v.stats.charges;
      if (row.last === g.intent) continue;
      const length = w.tick - row.since;
      if (
        length <= 65 &&
        roles.includes(row.last) &&
        roles.includes(g.intent) &&
        (row.last === 'guard' || g.intent === 'guard')
      ) {
        if (row.last === 'recover' || g.intent === 'recover') row.guardRecover++;
        else row.guardContest++;
        if (row.first.length < 4)
          row.first.push({
            tick: w.tick,
            from: row.last,
            to: g.intent,
            length,
            stress: v.stress,
            energy: f.avgStamina,
            urgent: v.urgent,
          });
      }
      row.since = w.tick;
      row.last = g.intent;
    }
  }
  assert(w.winnerArmyId >= 0 && s.score.reason);
  const sums = (key: 'guardRecover' | 'guardContest' | 'stale' | 'opening' | 'handovers' | 'received') =>
    troops.reduce((a, r) => a + r[key], 0);
  return {
    id: name(game),
    version,
    tick: w.tick,
    winner: w.winnerArmyId,
    finish: s.score.reason,
    digest: w.getStateDigest(),
    guardRecover: sums('guardRecover'),
    guardContest: sums('guardContest'),
    stale: sums('stale'),
    opening: sums('opening'),
    handovers: sums('handovers'),
    offered: sums('received'),
    troops,
  };
}
const [dir, old1, old2, worker = '0', workers = '1', only] = process.argv.slice(2);
assert(dir && old1 && old2);
const roots = [old1, old2, undefined];
mkdirSync(dir, { recursive: true });
const runs = schedule('listing');
for (const [n, setup] of runs.entries()) {
  if (n % Number(workers) !== Number(worker)) continue;
  for (const [k, v] of versions.entries()) {
    if (only && only !== v) continue;
    const g = structuredClone(setup);
    g.mission!.commandRules = v;
    const a = inspect(g, v);
    const root = roots[k];
    if (root)
      assert.equal(
        a.digest,
        readTrace(root, g).summary.digest,
        'Legacy replay drift ' + name(setup) + ' ' + v,
      );
    writeFileSync(join(dir, name(g) + '-' + v + '.json'), JSON.stringify(a) + '\n');
    const { troops, ...info } = a;
    console.log(JSON.stringify(info));
  }
}
