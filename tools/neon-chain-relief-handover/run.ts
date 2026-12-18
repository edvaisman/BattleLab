/** Measure footprint-aware relief handover completion, zero-coverage-gap safety,
 * and incumbent survival across 16 league games (v4 vs isolated opt-in candidate). */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { enableReliefHandover } from '../../packages/simulation-core/src/v3/reliefHandover.js';
import { name, schedule } from '../profiles/league.js';

interface GameHandoverStats {
  game: string;
  v4Offered: number;
  v4Completed: number;
  v4CoverageGap: number;
  v4IncumbentSurv240: number;
  v4Win: number;
  candOffered: number;
  candCompleted: number;
  candCoverageGap: number;
  candIncumbentSurv240: number;
  candWin: number;
  restarted: boolean;
}

function runGame(game: ReturnType<typeof schedule>[number], optIn: boolean, checkRestart: boolean) {
  const cfg = structuredClone(game);
  cfg.mission!.commandRules = 'profiles-v4';
  let w = new BattleSimulation(cfg, false);
  if (optIn) enableReliefHandover(w);

  let offered = 0;
  let completed = 0;
  let coverageGap = 0;
  let restarted = false;
  const active = new Map<number, { tick: number; partner: number; done: boolean }>();
  const postHandover: { i: number; checkTick: number; aliveAtHandover: number }[] = [];
  let survRatioSum = 0;
  let survCount = 0;

  while (w.winnerArmyId < 0 && w.tick < cfg.mission!.seconds * 20) {
    w.step();
    for (let k = postHandover.length - 1; k >= 0; k--) {
      const p = postHandover[k];
      if (w.tick >= p.checkTick || w.winnerArmyId >= 0) {
        const f = w.formations[p.i];
        survRatioSum += f.aliveCount / Math.max(1, p.aliveAtHandover);
        survCount++;
        postHandover.splice(k, 1);
      }
    }
    for (const f of w.formations) {
      const i = f.index;
      const g = w.mission!.current.groups[i];
      const v = g.field!;
      const isRally = v.order.task === 'rally' && v.order.partner >= 0;
      const prev = active.get(i);
      if (isRally && (!prev || prev.tick !== v.order.tick || prev.partner !== v.order.partner)) {
        offered++;
        active.set(i, { tick: v.order.tick, partner: v.order.partner, done: false });
      }
      const cur = active.get(i);
      if (cur && !cur.done && v.handedOver) {
        cur.done = true;
        completed++;
        const partnerGroup = cur.partner >= 0 ? w.mission!.current.groups[cur.partner] : null;
        if (v.inside > 0 && (!partnerGroup || partnerGroup.field!.inside <= 0)) coverageGap++;
        postHandover.push({ i, checkTick: w.tick + 240, aliveAtHandover: f.aliveCount });
        if (checkRestart && !restarted && w.winnerArmyId < 0) {
          const midDigest = w.getStateDigest();
          const fresh = new BattleSimulation(structuredClone(cfg), false);
          if (optIn) enableReliefHandover(fresh);
          fresh.resumeMission(structuredClone(w.captureSnapshot()));
          assert.equal(fresh.getStateDigest(), midDigest, 'reliefHandover resume digest mismatch');
          w = fresh;
          restarted = true;
        }
      }
      if (!isRally && cur) active.delete(i);
    }
  }
  for (const p of postHandover) {
    const f = w.formations[p.i];
    survRatioSum += f.aliveCount / Math.max(1, p.aliveAtHandover);
    survCount++;
  }
  return {
    offered,
    completed,
    coverageGap,
    incumbentSurv240: survCount ? +(survRatioSum / survCount).toFixed(3) : 1,
    win: w.winnerArmyId,
    digest: w.getStateDigest(),
    restarted,
  };
}

const [workerArg = '0', workersArg = '1'] = process.argv.slice(2);
const worker = Number(workerArg);
const workers = Number(workersArg);

const games = schedule('league').slice(0, 16);
const results: GameHandoverStats[] = [];

for (const [idx, g] of games.entries()) {
  if (idx % workers !== worker) continue;
  const b = runGame(g, false, false);
  const c = runGame(g, true, true);
  results.push({
    game: name(g),
    v4Offered: b.offered,
    v4Completed: b.completed,
    v4CoverageGap: b.coverageGap,
    v4IncumbentSurv240: b.incumbentSurv240,
    v4Win: b.win,
    candOffered: c.offered,
    candCompleted: c.completed,
    candCoverageGap: c.coverageGap,
    candIncumbentSurv240: c.incumbentSurv240,
    candWin: c.win,
    restarted: c.restarted,
  });
}

console.log(JSON.stringify({ worker, workers, results }));
