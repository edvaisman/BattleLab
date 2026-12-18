/** Measure heavy cavalry (warden) post-charge break-clear discipline across
 * 16 league games (v4 vs isolated opt-in candidate), with shard support. */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { enableCavalryCycle } from '../../packages/simulation-core/src/v3/cavalryCycle.js';
import { name, schedule } from '../profiles/league.js';

interface SideStats {
  initial: number;
  alive: number;
  kills: number;
  dealt: number;
  taken: number;
  charges: number;
  shocks: number;
  recLosses: number;
}

function empty(): SideStats {
  return { initial: 0, alive: 0, kills: 0, dealt: 0, taken: 0, charges: 0, shocks: 0, recLosses: 0 };
}

function runGame(game: ReturnType<typeof schedule>[number], optIn: boolean, checkRestart: boolean) {
  const cfg = structuredClone(game);
  cfg.mission!.commandRules = 'profiles-v4';
  let w = new BattleSimulation(cfg, false);
  if (optIn) enableCavalryCycle(w);

  const prevAlive = w.formations.map((f) => f.aliveCount);
  let recLosses = 0;
  let restarted = false;

  while (w.winnerArmyId < 0 && w.tick < cfg.mission!.seconds * 20) {
    w.step();
    for (const f of w.formations) {
      const i = f.index;
      const g = w.mission!.current.groups[i];
      const lost = prevAlive[i] - f.aliveCount;
      prevAlive[i] = f.aliveCount;
      if (g.profile.role === 'warden' && lost > 0 && g.intent === 'recover') {
        recLosses += lost;
      }
    }
    if (checkRestart && !restarted && w.tick === 1200 && w.winnerArmyId < 0) {
      const snap = w.captureSnapshot();
      const w2 = new BattleSimulation(structuredClone(cfg), false);
      if (optIn) enableCavalryCycle(w2);
      w2.resumeMission(structuredClone(snap));
      w = w2;
      restarted = true;
    }
  }

  const st = empty();
  st.recLosses = recLosses;
  for (const f of w.formations) {
    const g = w.mission!.current.groups[f.index];
    if (g.profile.role !== 'warden') continue;
    st.initial += f.initialCount;
    st.alive += f.aliveCount;
    st.kills += f.kills;
    st.dealt += g.field!.stats.damage;
    st.taken += g.field!.stats.taken;
    st.charges += g.field!.stats.charges;
    st.shocks += g.field!.stats.shocks;
  }

  return { win: w.winnerArmyId, tick: w.tick, st, restarted };
}

const shard = Number(process.argv[2] ?? 0);
const totalShards = Number(process.argv[3] ?? 1);

const all = schedule('league');
// Select 16 diverse games spanning all 10 profile pairings
const chosen = all.filter((_, idx) => idx % 5 === 0).slice(0, 16);

const results = [];
for (let idx = 0; idx < chosen.length; idx++) {
  if (idx % totalShards !== shard) continue;
  const game = chosen[idx];
  const v4 = runGame(game, false, false);
  const cand = runGame(game, true, true);
  if (idx === 0) {
    const candNoRestart = runGame(game, true, false);
    assert.equal(cand.win, candNoRestart.win, 'resume determinism win mismatch');
    assert.equal(cand.tick, candNoRestart.tick, 'resume determinism tick mismatch');
    assert.equal(cand.st.alive, candNoRestart.st.alive, 'resume determinism alive mismatch');
  }
  results.push({
    idx,
    game: name(game),
    v4Win: v4.win,
    candWin: cand.win,
    v4: v4.st,
    cand: cand.st,
  });
}

console.log(JSON.stringify(results));
