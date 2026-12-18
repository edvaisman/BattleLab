/** Matched v4 vs guard-discipline candidate comparison across 6 Ridge + 2 Crossing games.
 * Enrols on exact v4 states immediately before a candidate-changed review, separating:
 *   1. sustainedMelee (stay in contest instead of bouncing to guard at tick - since >= 55)
 *   2. bracedPanelRest (hold in place during 30-tick shield rest at range instead of lunging into contest)
 * Leaves profiles-v4 and all legacy/v5 rules bit-for-bit untouched via WeakSet opt-in.
 */
import assert from 'node:assert/strict';
import { BattleSimulation } from '@battlelab/simulation-core';
import { doctrine, isProfileRules } from '@battlelab/scenario-schema';
import { enableGuardDiscipline } from '../../packages/simulation-core/src/v3/guardDiscipline.js';
import { name, schedule } from '../profiles/league.js';

const REVIEW = 240; // 12s
const HORIZON = 480; // 24s

type Trigger = 'sustainedMelee' | 'bracedPanelRest';

interface WindowStats {
  ticks: number;
  losses: number;
  taken: number;
  dealt: number;
  kills: number;
  blocks: number;
  gcSwitches: number;
  grSwitches: number;
  distance: number;
  routed: boolean;
  endIntent: string;
}

interface CaseOutcome {
  game: string;
  unit: string;
  tick: number;
  trigger: Trigger;
  startRange: number;
  v4: { w12: WindowStats; w24: WindowStats };
  cand: { w12: WindowStats; w24: WindowStats };
}

function createTracker(sim: BattleSimulation, i: number) {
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
  let prevTick = g0.since;
  let gcSwitches = 0;
  let grSwitches = 0;
  let routed = f0.isRouting;
  let w12: WindowStats | undefined;

  const sample = (w: BattleSimulation): WindowStats => {
    const f = w.formations[i];
    const g = w.mission!.current.groups[i];
    const v = g.field!;
    return {
      ticks: w.tick - t0,
      losses: startAlive - f.aliveCount,
      taken: +(v.stats.taken - startTaken).toFixed(1),
      dealt: +(v.stats.damage - startDamage).toFixed(1),
      kills: f.kills - startKills,
      blocks: g.stats.blocks - startBlocks,
      gcSwitches,
      grSwitches,
      distance: +Math.hypot(f.centroidX - startX, f.centroidZ - startZ).toFixed(2),
      routed,
      endIntent: g.intent,
    };
  };

  return {
    step(w: BattleSimulation) {
      const f = w.formations[i];
      const g = w.mission!.current.groups[i];
      if (g.intent !== prevIntent) {
        const dt = w.tick - prevTick;
        if (dt <= 65) {
          if (
            (prevIntent === 'guard' && g.intent === 'contest') ||
            (prevIntent === 'contest' && g.intent === 'guard')
          )
            gcSwitches++;
          if (
            (prevIntent === 'guard' && g.intent === 'recover') ||
            (prevIntent === 'recover' && g.intent === 'guard')
          )
            grSwitches++;
        }
        prevIntent = g.intent;
        prevTick = w.tick;
      }
      if (f.isRouting) routed = true;
      if (w.tick - t0 === REVIEW) w12 = sample(w);
    },
    finish(w: BattleSimulation) {
      const w24 = sample(w);
      return { w12: w12 ?? w24, w24 };
    },
  };
}

function runBranch(
  setup: ReturnType<typeof schedule>[number],
  snap: ReturnType<BattleSimulation['captureSnapshot']>,
  i: number,
  optIn: boolean,
  t0: number,
  verifyRestart = false,
) {
  const cfg = structuredClone(setup);
  cfg.mission!.commandRules = 'profiles-v4';
  let sim = new BattleSimulation(cfg, false);
  if (optIn) enableGuardDiscipline(sim);
  sim.resumeMission(structuredClone(snap));
  const tr = createTracker(sim, i);
  let restarted = false;

  while (sim.winnerArmyId < 0 && sim.tick - t0 < HORIZON) {
    sim.step();
    tr.step(sim);
    if (verifyRestart && !restarted && sim.winnerArmyId < 0 && sim.tick - t0 === 40) {
      const midDigest = sim.getStateDigest();
      const fresh = new BattleSimulation(structuredClone(cfg), false);
      if (optIn) enableGuardDiscipline(fresh);
      fresh.resumeMission(structuredClone(sim.captureSnapshot()));
      assert.equal(fresh.getStateDigest(), midDigest, 'candidate snapshot/resume digest mismatch');
      sim = fresh;
      restarted = true;
    }
  }
  const res = tr.finish(sim);
  return { ...res, digest: sim.getStateDigest(), tick: sim.tick, restarted };
}

function detectTrigger(w: BattleSimulation, i: number): Trigger | null {
  const f = w.formations[i];
  const g = w.mission!.current.groups[i];
  const v = g.field!;
  const m = w.scenario.mission!;
  if (!f.aliveCount || f.isRouting || !g.released || g.lock || v.urgent || !v.front) return null;
  if (!v.gear.panel || g.profile.rider || g.profile.stock) return null;
  const range = v.front.distance;
  const melee = range < Math.max(12, f.depth * 0.6 + 5);
  const mounted = !!g.contact?.seen && g.contact.mounted && range < Math.max(20, f.depth * 0.65 + 9);
  const behavior = doctrine[g.profile.drill];
  const panelRest =
    w.tick < g.panelReady ||
    (g.intent === 'guard' && w.tick - g.since >= 48 + Math.round(20 * f.avgStamina));

  // Trigger 1: sustainedMelee — unit in melee contest at exact boundary where closeMelee expires
  if (
    g.intent === 'contest' &&
    melee &&
    !mounted &&
    v.order.method !== 'brace' &&
    v.stress <= behavior.resolve &&
    !panelRest &&
    g.pressureUntil > w.tick &&
    w.tick - g.since === 55 &&
    behavior.protect + v.stress * 0.65 > 0.48
  ) {
    return 'sustainedMelee';
  }

  // Trigger 2: bracedPanelRest — braced shield unit at range whose shield just entered panelRest
  const braceContact =
    isProfileRules(m.commandRules) &&
    v.order.method === 'brace' &&
    range < Math.max(24, f.depth * 0.7 + 12);
  if (
    g.intent === 'guard' &&
    braceContact &&
    !melee &&
    panelRest &&
    v.stress <= behavior.resolve + 0.18 &&
    f.avgStamina >= 0.17
  ) {
    return 'bracedPanelRest';
  }

  return null;
}

const [workerArg = '0', workersArg = '1'] = process.argv.slice(2);
const worker = Number(workerArg);
const workers = Number(workersArg);

const allCases: CaseOutcome[] = [];
const perGame: {
  game: string;
  cases: number;
  sustainedMelee: number;
  bracedPanelRest: number;
  v4NullOk: boolean;
  restarts: number;
}[] = [];

for (const [idx, game] of schedule('listing').slice(0, 8).entries()) {
  if (idx % workers !== worker) continue;
  const id = name(game);
  const orig = structuredClone(game);
  orig.mission!.commandRules = 'profiles-v4';
  const w = new BattleSimulation(orig, false);
  let gCases = 0, gMelee = 0, gBrace = 0, restarts = 0;
  let nullCheck: { tick: number; digest: string } | undefined;
  let v4NullOk = true;
  // Cap per-unit cooldown so we sample distinct events rather than every tick of the same rest
  const lastEnrolled = new Int32Array(w.formations.length).fill(-1000);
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
      if (w.tick - lastEnrolled[i] < 120) continue;
      const trigger = detectTrigger(w, i);
      if (!trigger) continue;
      lastEnrolled[i] = w.tick;

      const t0 = w.tick;
      const range = w.mission!.current.groups[i].field!.front!.distance;
      const snap = w.captureSnapshot();

      if (!nullCheck) {
        const r4 = runBranch(game, snap, i, false, t0);
        nullCheck = { tick: r4.tick, digest: r4.digest };
      }
      const rc = runBranch(game, snap, i, true, t0, restarts === 0);
      if (rc.restarted) restarts++;

      const tracker = createTracker(w, i);
      spans.push({
        tracker,
        finish: t0 + HORIZON,
        done(v4) {
          allCases.push({
            game: id,
            unit: f.id,
            tick: t0,
            trigger,
            startRange: +range.toFixed(2),
            v4,
            cand: { w12: rc.w12, w24: rc.w24 },
          });
        },
      });
      gCases++;
      if (trigger === 'sustainedMelee') gMelee++;
      else gBrace++;
    }
  }
  for (const sp of spans) sp.done(sp.tracker.finish(w));
  assert(v4NullOk, `${id}: v4 null continuation mismatch`);
  perGame.push({
    game: id,
    cases: gCases,
    sustainedMelee: gMelee,
    bracedPanelRest: gBrace,
    v4NullOk,
    restarts,
  });
}

console.log(JSON.stringify({ worker, workers, perGame, cases: allCases }));
