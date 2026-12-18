/** Matched v4 / v5 / candidate withdrawal comparison across 12s and 24s windows.
 * Uses only the isolated per-simulation opt-in switch; leaves legacy through v5 untouched.
 *
 * Usage:
 *   node --import tsx tools/neon-chain-cover/run.ts               # full 8-game run
 *   node --import tsx tools/neon-chain-cover/run.ts 0 4           # shard 0 of 4 (prints JSON)
 */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { profileGame } from '@battlelab/scenario-schema';
import { enableCoverWithdrawal } from '../../packages/simulation-core/src/v3/coverWithdrawal.js';
import { name, schedule } from '../profiles/league.js';

const REVIEW = 240; // 12s
const HORIZON = 480; // 24s

export interface WindowStats {
  ticks: number;
  losses: number;
  taken: number;
  dealt: number;
  kills: number;
  blocks: number;
  distance: number;
  awayFromDanger: number;
  pressureTicks: number;
  reversals: number;
  rejoined: boolean;
  routed: boolean;
  otherActivations: boolean;
  endIntent: string;
}

export interface CaseOutcome {
  game: string;
  unit: string;
  tick: number;
  melee: boolean;
  startRange: number;
  v4: { w12: WindowStats; w24: WindowStats };
  v5: { w12: WindowStats; w24: WindowStats };
  cand: { w12: WindowStats; w24: WindowStats };
}

function createTracker(sim: BattleSimulation, i: number, awayX: number, awayZ: number) {
  const f0 = sim.formations[i];
  const g0 = sim.mission!.current.groups[i];
  const v0 = g0.field!;
  const t0 = sim.tick;
  const startAlive = f0.aliveCount;
  const startX = f0.centroidX;
  const startZ = f0.centroidZ;
  const startDamage = v0.stats.damage;
  const startTaken = v0.stats.taken;
  const startKills = f0.kills;
  const startBlocks = g0.stats.blocks;

  let prevIntent = g0.intent;
  let pressureTicks = 0;
  let reversals = 0;
  let rejoined = false;
  let routed = f0.isRouting;
  let otherActivations = false;
  let w12: WindowStats | undefined;

  const sample = (w: BattleSimulation): WindowStats => {
    const f = w.formations[i];
    const g = w.mission!.current.groups[i];
    const v = g.field!;
    const dx = f.centroidX - startX;
    const dz = f.centroidZ - startZ;
    return {
      ticks: w.tick - t0,
      losses: startAlive - f.aliveCount,
      taken: +(v.stats.taken - startTaken).toFixed(1),
      dealt: +(v.stats.damage - startDamage).toFixed(1),
      kills: f.kills - startKills,
      blocks: g.stats.blocks - startBlocks,
      distance: +Math.hypot(dx, dz).toFixed(2),
      awayFromDanger: +(dx * awayX + dz * awayZ).toFixed(2),
      pressureTicks,
      reversals,
      rejoined,
      routed,
      otherActivations,
      endIntent: g.intent,
    };
  };

  return {
    step(w: BattleSimulation) {
      const f = w.formations[i];
      const g = w.mission!.current.groups[i];
      if (g.intent !== prevIntent) {
        reversals++;
        if (
          g.intent === 'contest' ||
          g.intent === 'join' ||
          g.intent === 'commit' ||
          g.intent === 'relay'
        ) {
          rejoined = true;
        }
        prevIntent = g.intent;
      }
      if (f.isRouting) routed = true;
      if (f.aliveCount && !f.isRouting && g.pressureUntil > w.tick) pressureTicks++;
      if (!otherActivations) {
        otherActivations = w.mission!.current.groups.some(
          (q, j) => j !== i && q.field?.leg?.standUntil !== undefined,
        );
      }
      if (w.tick - t0 === REVIEW) w12 = sample(w);
    },
    finish(w: BattleSimulation) {
      const w24 = sample(w);
      return { w12: w12 ?? w24, w24 };
    },
  };
}

function runBranch(
  setup: ReturnType<typeof profileGame>,
  snap: ReturnType<BattleSimulation['captureSnapshot']>,
  i: number,
  rule: 'profiles-v4' | 'profiles-v5',
  optIn: boolean,
  t0: number,
  awayX: number,
  awayZ: number,
  verifyRestart = false,
) {
  const cfg = structuredClone(setup!);
  cfg.mission!.commandRules = rule;
  let sim = new BattleSimulation(cfg, false);
  if (optIn) enableCoverWithdrawal(sim);
  sim.resumeMission(structuredClone(snap));
  const tr = createTracker(sim, i, awayX, awayZ);
  let restarted = false;

  while (sim.winnerArmyId < 0 && sim.tick - t0 < HORIZON) {
    sim.step();
    tr.step(sim);
    const v = sim.mission!.current.groups[i].field!;
    if (verifyRestart && !restarted && sim.winnerArmyId < 0 && v.leg?.standUntil !== undefined) {
      const midDigest = sim.getStateDigest();
      const fresh = new BattleSimulation(structuredClone(cfg), false);
      if (optIn) enableCoverWithdrawal(fresh);
      fresh.resumeMission(structuredClone(sim.captureSnapshot()));
      assert.equal(fresh.getStateDigest(), midDigest, 'candidate snapshot/resume digest mismatch');
      sim = fresh;
      restarted = true;
    }
  }
  const res = tr.finish(sim);
  return { ...res, digest: sim.getStateDigest(), tick: sim.tick, restarted };
}

export function summarize(cases: CaseOutcome[], key: 'w12' | 'w24') {
  const agg = (pick: (c: CaseOutcome) => WindowStats) => {
    const n = cases.length || 1;
    let losses = 0, taken = 0, dealt = 0, kills = 0, blocks = 0;
    let dist = 0, away = 0, pressure = 0, reversals = 0, rejoined = 0, routed = 0, other = 0;
    for (const c of cases) {
      const s = pick(c);
      losses += s.losses;
      taken += s.taken;
      dealt += s.dealt;
      kills += s.kills;
      blocks += s.blocks;
      dist += s.distance;
      away += s.awayFromDanger;
      pressure += s.pressureTicks;
      reversals += s.reversals;
      if (s.rejoined) rejoined++;
      if (s.routed) routed++;
      if (s.otherActivations) other++;
    }
    return {
      count: cases.length,
      losses,
      taken: Math.round(taken),
      dealt: Math.round(dealt),
      kills,
      blocks,
      avgDistanceM: +(dist / n).toFixed(2),
      avgAwayM: +(away / n).toFixed(2),
      avgPressureTicks: +(pressure / n).toFixed(1),
      avgReversals: +(reversals / n).toFixed(2),
      rejoinedCount: rejoined,
      routedCount: routed,
      otherActivationsCount: other,
    };
  };
  return {
    v4: agg((c) => c.v4[key]),
    v5: agg((c) => c.v5[key]),
    cand: agg((c) => c.cand[key]),
  };
}

const [workerArg = '0', workersArg = '1'] = process.argv.slice(2);
const worker = Number(workerArg);
const workers = Number(workersArg);

const allCases: CaseOutcome[] = [];
const perGame: { game: string; cases: number; ranged: number; melee: number; v4NullOk: boolean; restarts: number }[] = [];

for (const [idx, game] of schedule('listing').slice(0, 8).entries()) {
  if (idx % workers !== worker) continue;
  const id = name(game);
  const orig = structuredClone(game);
  orig.mission!.commandRules = 'profiles-v4';
  const w = new BattleSimulation(orig, false);
  let gCases = 0, gRanged = 0, gMelee = 0, restarts = 0;
  let nullCheck: { tick: number; digest: string } | undefined;
  let v4NullOk = true;
  const spans: {
    tracker: ReturnType<typeof createTracker>;
    finish: number;
    done: (v4: { w12: WindowStats; w24: WindowStats }) => void;
  }[] = [];

  const advanceSpans = (stop: boolean) => {
    for (let j = spans.length - 1; j >= 0; j--) {
      const sp = spans[j];
      sp.tracker.step(w);
      if (stop || w.tick === sp.finish) {
        sp.done(sp.tracker.finish(w));
        spans.splice(j, 1);
      }
    }
    if (nullCheck && w.tick === nullCheck.tick) {
      if (w.getStateDigest() !== nullCheck.digest) v4NullOk = false;
    }
  };

  while (w.winnerArmyId < 0 && w.tick < orig.mission!.seconds * 20) {
    w.step();
    const stop = w.winnerArmyId >= 0;
    advanceSpans(stop);
    if (stop) break;
    for (const f of w.formations) {
      const i = f.index;
      const g = w.mission!.current.groups[i];
      const v = g.field!;
      if (
        !v.gear.panel ||
        g.profile.rider ||
        g.profile.stock ||
        !g.released ||
        g.lock ||
        !f.aliveCount ||
        f.isRouting ||
        g.intent !== 'recover' ||
        w.tick - g.since !== 119 ||
        g.pressureUntil <= w.tick ||
        v.lastImpact < w.tick - 45 ||
        !v.front ||
        f.avgStamina < 0.24
      )
        continue;

      const t0 = w.tick;
      const range = v.front.distance;
      const melee = range < Math.max(12, f.depth * 0.6 + 5);
      const dx = f.centroidX - v.front.x;
      const dz = f.centroidZ - v.front.z;
      const dn = Math.hypot(dx, dz) || 1;
      const awayX = dx / dn, awayZ = dz / dn;
      const snap = w.captureSnapshot();

      if (!nullCheck) {
        const r4 = runBranch(game, snap, i, 'profiles-v4', false, t0, awayX, awayZ);
        nullCheck = { tick: r4.tick, digest: r4.digest };
      }
      const r5 = runBranch(game, snap, i, 'profiles-v5', false, t0, awayX, awayZ);
      const rc = runBranch(game, snap, i, 'profiles-v5', true, t0, awayX, awayZ, restarts === 0);
      if (rc.restarted) restarts++;

      const tracker = createTracker(w, i, awayX, awayZ);
      spans.push({
        tracker,
        finish: t0 + HORIZON,
        done(v4) {
          allCases.push({
            game: id,
            unit: f.id,
            tick: t0,
            melee,
            startRange: +range.toFixed(2),
            v4,
            v5: { w12: r5.w12, w24: r5.w24 },
            cand: { w12: rc.w12, w24: rc.w24 },
          });
        },
      });
      gCases++;
      if (melee) gMelee++;
      else gRanged++;
    }
  }
  // Flush any spans still open at end of game
  for (const sp of spans) sp.done(sp.tracker.finish(w));
  assert(v4NullOk, `${id}: v4 null continuation mismatch`);
  perGame.push({ game: id, cases: gCases, ranged: gRanged, melee: gMelee, v4NullOk, restarts });
}

const ranged = allCases.filter((c) => !c.melee);
const melee = allCases.filter((c) => c.melee);

const output = {
  worker,
  workers,
  perGame,
  cases: allCases,
  summary12s: {
    all: summarize(allCases, 'w12'),
    ranged: summarize(ranged, 'w12'),
    melee: summarize(melee, 'w12'),
  },
  summary24s: {
    all: summarize(allCases, 'w24'),
    ranged: summarize(ranged, 'w24'),
    melee: summarize(melee, 'w24'),
  },
};
console.log(JSON.stringify(output));
