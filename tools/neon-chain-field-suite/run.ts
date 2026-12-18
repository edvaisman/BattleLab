/** Unified qualification benchmark for the composed V3 modular field layer
 * (Moving-Cover Withdrawal + Guard-Contest Discipline + Footprint-Aware Relief
 * Handover + Heavy Cavalry 30m Break-Clear + Flank Turn).
 * The default uses production rules on fresh and resumed worlds. "supplied"
 * repeats the c85244d combined experiment with its corrected cover selection.
 * "first" selects the first playable version of the field rules, before bridge protection.
 * With --same-clock count survivors in both worlds at the earlier finish.
 * Runs symmetric 20-game 5-profile league (all 10 pairings x both sides) plus
 * all 6 transfer scenarios (Mixed Crossing, 40 vs 250, 40 vs 1,000). */
import assert from 'node:assert/strict';
import { FIELD_RULES, FIRST_FIELD, type ScenarioV1 } from '@battlelab/scenario-schema';
import { FieldMovement } from '../profiles/fieldMovement.js';
import { BattleSimulation } from '@battlelab/simulation-core';
import { enableFieldSuite } from '../../packages/simulation-core/src/v3/fieldSuite.js';
import { name, schedule } from '../profiles/league.js';

interface RunMetrics {
  field: string;
  digest: string;
  movement: FieldMovement['totals'];
  win: number;
  tick: number;
  initial: number;
  alive: number;
  kills: number;
  routed: number;
  gcSwitches: number;
  reliefOffered: number;
  reliefCompleted: number;
  coverageGaps: number;
  wardenInitial: number;
  wardenAlive: number;
  wardenKills: number;
  wardenDealt: number;
  wardenTaken: number;
  wardenCharges: number;
  wardenShocks: number;
  wardenRecLosses: number;
  restarted: boolean;
}

function runSim(game: ScenarioV1, optIn: boolean, checkRestart: boolean, living?: number[]): RunMetrics {
  const cfg = structuredClone(game);
  const release = optIn && (preset === 'release' || preset === 'first');
  cfg.mission!.commandRules = release ? (preset === 'first' ? FIRST_FIELD : FIELD_RULES) : 'profiles-v4';
  const movement = new FieldMovement();
  function create() {
    const w = new BattleSimulation(structuredClone(cfg), false);
    if (optIn && !release)
      enableFieldSuite(w, {
        cavalryCycle: preset !== 'core3',
        flankTurn: preset === 'supplied',
      });
    return w;
  }
  let w = create();

  const prevAlive = w.formations.map((f) => f.aliveCount);
  const prevIntent = w.formations.map(() => '');
  const prevSwitchTick = w.formations.map(() => -999);
  const activeRelief = new Map<number, { tick: number; partner: number; done: boolean }>();

  let gcSwitches = 0;
  let reliefOffered = 0;
  let reliefCompleted = 0;
  let coverageGaps = 0;
  let wardenRecLosses = 0;
  let restarted = false;

  while (w.winnerArmyId < 0 && w.tick < cfg.mission!.seconds * 20) {
    w.step();
    movement.sample(w);
    if (living) living[w.tick] = w.formations.reduce((n, f) => n + f.aliveCount, 0);
    for (const f of w.formations) {
      const i = f.index;
      const g = w.mission!.current.groups[i];
      const v = g.field!;
      const lost = prevAlive[i] - f.aliveCount;
      prevAlive[i] = f.aliveCount;

      // Rapid guard <-> contest thrashing (<= 65 ticks)
      if (
        (prevIntent[i] === 'guard' && g.intent === 'contest') ||
        (prevIntent[i] === 'contest' && g.intent === 'guard')
      ) {
        if (w.tick - prevSwitchTick[i] <= 65) gcSwitches++;
        prevSwitchTick[i] = w.tick;
      }
      prevIntent[i] = g.intent;

      // Relief handover tracking
      const isRally = v.order.task === 'rally' && v.order.partner >= 0;
      const prevR = activeRelief.get(i);
      if (isRally && (!prevR || prevR.tick !== v.order.tick || prevR.partner !== v.order.partner)) {
        reliefOffered++;
        activeRelief.set(i, { tick: v.order.tick, partner: v.order.partner, done: false });
      }
      const curR = activeRelief.get(i);
      if (curR && !curR.done && v.handedOver) {
        curR.done = true;
        reliefCompleted++;
        const pg = curR.partner >= 0 ? w.mission!.current.groups[curR.partner] : null;
        if (v.inside > 0 && (!pg || pg.field!.inside <= 0)) coverageGaps++;
      }
      if (!isRally && curR) activeRelief.delete(i);

      // Heavy cavalry post-charge recovery losses
      if (g.profile.role === 'warden' && lost > 0 && g.intent === 'recover') {
        wardenRecLosses += lost;
      }
    }

    if (checkRestart && !restarted && w.tick === 1200 && w.winnerArmyId < 0) {
      const midDigest = w.getStateDigest();
      const snap = structuredClone(w.captureSnapshot());
      const w2 = create();
      w2.resumeMission(snap);
      assert.equal(w2.getStateDigest(), midDigest, 'mid-match resume digest mismatch');
      w = w2;
      restarted = true;
    }
  }

  let initial = 0,
    alive = 0,
    kills = 0,
    routed = 0;
  let wardenInitial = 0,
    wardenAlive = 0,
    wardenKills = 0,
    wardenDealt = 0,
    wardenTaken = 0,
    wardenCharges = 0,
    wardenShocks = 0;

  for (const f of w.formations) {
    const g = w.mission!.current.groups[f.index];
    initial += f.initialCount;
    alive += f.aliveCount;
    kills += f.kills;
    if (f.isRouting || f.aliveCount === 0) routed++;
    if (g.profile.role === 'warden') {
      wardenInitial += f.initialCount;
      wardenAlive += f.aliveCount;
      wardenKills += f.kills;
      wardenDealt += g.field!.stats.damage;
      wardenTaken += g.field!.stats.taken;
      wardenCharges += g.field!.stats.charges;
      wardenShocks += g.field!.stats.shocks;
    }
  }

  assert(w.winnerArmyId >= 0, 'unfinished game');
  return {
    field: cfg.mission!.commandRules,
    digest: w.getStateDigest(),
    movement: movement.totals,
    win: w.winnerArmyId,
    tick: w.tick,
    initial,
    alive,
    kills,
    routed,
    gcSwitches,
    reliefOffered,
    reliefCompleted,
    coverageGaps,
    wardenInitial,
    wardenAlive,
    wardenKills,
    wardenDealt,
    wardenTaken,
    wardenCharges,
    wardenShocks,
    wardenRecLosses,
    restarted,
  };
}

const mode = process.argv[2] ?? 'league20';
const shard = Number(process.argv[3] ?? 0);
const totalShards = Number(process.argv[4] ?? 1);
const preset = process.argv[5] ?? 'release';
assert(['release', 'first', 'supplied', 'full4', 'core3'].includes(preset), 'unknown comparison');
assert(['league20', 'transfer', 'initial'].includes(mode), 'unknown schedule');
assert(Number.isInteger(shard) && Number.isInteger(totalShards) && shard >= 0 && shard < totalShards);

const games =
  mode === 'transfer' || mode === 'initial'
    ? schedule(mode)
    : // Symmetric 20-game league: seed 18100000 x both sides for all 10 profile pairings
      schedule('league').filter((g) => g.seed === 18100000);

const compareTime = process.argv.includes('--same-clock');
assert(!compareTime || preset !== 'core3', 'the comparison needs both worlds');
const out = [];
for (let idx = 0; idx < games.length; idx++) {
  if (idx % totalShards !== shard) continue;
  const game = games[idx];
  const before: number[] = [];
  const after: number[] = [];
  const v4 = preset === 'core3' ? null : runSim(game, false, false, compareTime ? before : undefined);
  const suite = runSim(game, true, true, compareTime ? after : undefined);
  let sameClock;
  if (compareTime && v4) {
    const tick = Math.min(v4.tick, suite.tick);
    assert.equal(before[v4.tick], v4.alive);
    assert.equal(after[suite.tick], suite.alive);
    assert(Number.isInteger(before[tick]) && Number.isInteger(after[tick]));
    sameClock = { tick, v4: before[tick], suite: after[tick] };
  }
  if (process.argv.includes('--progress')) console.error(idx, name(game), suite.digest);
  out.push({
    preset,
    idx,
    kind: mode,
    scenario: game.id,
    game: name(game),
    generals: game.mission!.generals,
    v4,
    suite,
    sameClock,
  });
}

console.log(JSON.stringify(out));
