/** Replay the authored game. Change just one legal selection at a phase
 * boundary, keeping the other army and all later choices autonomous. */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { BattleSimulation, controlPoints } from '@battlelab/simulation-core';
import {
  profileGame,
  SUPPLY_POSTS,
  serializeScenario,
  parseScenarioJson,
  type ArmyId,
  type GeneralMode,
} from '@battlelab/scenario-schema';
import { scripted, type Council } from '../../packages/simulation-core/src/v3/chain/review.js';

const targets = [1220, 2420];
const game = profileGame('v4_supply_lines')!;
function world(council?: Council) {
  const restored = parseScenarioJson(serializeScenario(game)).value!;
  return new BattleSimulation(restored, false, undefined, undefined, council);
}
const state = (w: BattleSimulation) => w.mission!.current;
function result(w: BattleSimulation) {
  const s = state(w).score;
  assert(w.winnerArmyId >= 0 && s.reason && s.supply && s.controlTicks);
  assert.equal(w.mission!.spec.orders.length, 0);
  return {
    seed: w.scenario.seed,
    generals: w.mission!.spec.generals,
    winner: w.winnerArmyId,
    end: s.reason,
    points: controlPoints(s.controlTicks),
    remaining: s.present,
    tick: w.tick,
    connected: s.supply.connectedTicks,
    digest: w.getStateDigest(),
  };
}
function review(w: BattleSimulation, side: ArmyId) {
  const h = state(w).generalDecision!.sides[side],
    c = h.chain!;
  assert.equal(h.vision, 'fair-reports');
  assert(!h.neuralFallback && c.commanders.length === 5 && h.lastReviewTick === w.tick);
  return {
    id: c.directive,
    focus: SUPPLY_POSTS[c.focus]?.name ?? 'all',
    source: c.report && [c.report.observed, c.report.arrives, c.report.cause],
    local: c.commanders.map((k) => k.tactic),
    transfers: c.transfers,
    accepted: h.recipients
      .filter((r) => r.accepted)
      .map((r) => {
        const g = state(w).groups[r.groupIndex];
        const a = g.field!.order;
        return {
          unit: r.groupId,
          post: SUPPLY_POSTS[r.post].name,
          method: a.method,
          task: a.task,
          x: g.goalX,
          z: g.goalZ,
          partner: a.partner,
        };
      }),
  };
}
function board(w: BattleSimulation) {
  const s = state(w).score;
  return {
    phase: s.supply!.phase,
    rates: s.supply!.rate.map((r) => r / 20),
    held: s.zones.map((z) => z.leader),
    points: controlPoints(s.controlTicks!),
  };
}
function record(w: BattleSimulation) {
  return {
    units: w.formations.map((f) => [f.centroidX, f.centroidZ, f.aliveCount]),
    claims: state(w).score.zones.map((z) => z.leader),
    scoring: [...state(w).score.controlTicks!],
  };
}

// These sampled frames feed the instant post-game comparison. No frame,
// opponent position or future result is an input to either policy.
function frame(w: BattleSimulation) {
  const s = state(w);
  return {
    t: w.tick,
    p: controlPoints(s.score.controlTicks!),
    z: s.score.zones.map((z) => z.leader),
    r: s.score.supply!.rate.slice(),
    g: w.formations.map((f, i) => {
      const a = s.groups[i];
      return [
        Math.round(f.centroidX * 10),
        Math.round(f.centroidZ * 10),
        f.aliveCount,
        a.post,
        Math.round(a.goalX * 10),
        Math.round(a.goalZ * 10),
        a.field!.inside,
        a.field!.order.method ?? '',
        a.intent,
        a.released ? 1 : 0,
      ];
    }),
    ...(w.tick % 100 === 20 && { decisions: [review(w, 0), review(w, 1)] }),
  };
}
const sample = (w: BattleSimulation) =>
  w.tick % 20 === 0 ||
  w.winnerArmyId >= 0 ||
  [1219, 1225, 1230, 1235, 1449, 2419, 2425, 2430, 2432, 2448, 2565, 2703, 2876].includes(w.tick);
function compare() {
  const output = process.argv[2] === 'capture';
  const paths: Record<string, ReturnType<typeof frame>[]> = { authored: [] };
  const w = world();
  if (output) paths.authored.push(frame(w));
  type Saved = ReturnType<typeof w.captureSnapshot>;
  const saves = new Map<number, { snap: Saved; digest: string }>();
  const frames = new Map<number, ReturnType<typeof record>>();
  const normal = new Map<number, unknown>();
  while (w.winnerArmyId < 0 && w.tick < 3600) {
    if (targets.includes(w.tick + 1))
      saves.set(w.tick + 1, { snap: structuredClone(w.captureSnapshot()), digest: w.getStateDigest() });
    w.step();
    if (output && sample(w)) paths.authored.push(frame(w));
    if (w.tick >= targets[0]) frames.set(w.tick, record(w));
    if (w.tick === 20 || targets.includes(w.tick))
      normal.set(w.tick, { tick: w.tick, ...board(w), red: review(w, 0), blue: review(w, 1) });
  }
  assert.equal(saves.size, targets.length);
  const base = result(w);
  console.log(JSON.stringify({ case: 'authored', ...base, reviews: [...normal.values()] }));

  for (const [tick, save] of saves) {
    for (const side of [-1, 0, 1] as const) {
      let changed = 0;
      const policy: Council = {
        fingerprint: scripted.fingerprint,
        pick(b, k, duty, units, options, previous) {
          const ordinary = scripted.pick(b, k, duty, units, options, previous);
          if (b.v.side !== side || b.v.tick !== tick || k !== -1) return ordinary;
          const keep = options.findIndex((o) => o.id === 'continue');
          assert(keep >= 0 && keep !== ordinary.index);
          changed++;
          return { ...ordinary, index: keep };
        },
      };
      const trial = world(policy);
      trial.resumeMission(structuredClone(save.snap));
      assert.equal(trial.getStateDigest(), save.digest);
      trial.step();
      const first = { red: review(trial, 0), blue: review(trial, 1) };
      if (side >= 0) {
        const other = side === 0 ? 'blue' : 'red';
        assert.deepEqual(first[other], (normal.get(tick) as typeof first)[other]);
      }
      const key = tick + '-' + side;
      if (output && side !== -1) paths[key] = [];
      const effects: Record<string, unknown> = {};
      while (true) {
        if (output && side !== -1 && sample(trial)) paths[key].push(frame(trial));
        const f = frames.get(trial.tick);
        if (f) {
          const r = record(trial);
          for (let i = 0; i < f.units.length; i++) {
            const [x, z, n] = f.units[i],
              [xx, zz, nn] = r.units[i];
            if (Math.hypot(x - xx, z - zz) > 0.01)
              effects.motion ??= [trial.tick, trial.formations[i].id, x, z, xx, zz];
            if (n !== nn) effects.people ??= [trial.tick, trial.formations[i].id, n, nn];
          }
          if (r.claims.some((v, i) => v !== f.claims[i])) effects.claims ??= [trial.tick, f.claims, r.claims];
          if (r.scoring.some((v, i) => v !== f.scoring[i]))
            effects.points ??= [trial.tick, f.scoring, r.scoring];
        }
        if (trial.tick >= 3600 || trial.winnerArmyId >= 0) break;
        trial.step();
      }
      const end = result(trial);
      if (side === -1) {
        assert.deepEqual(effects, {});
        assert.deepEqual(end, base);
      }
      assert.equal(changed, Number(side !== -1));
      console.log(
        JSON.stringify({
          case: side === -1 ? 'resume' : 'continue',
          at: tick,
          side,
          prefix: save.digest,
          ...(side !== -1 && { replacement: side === 0 ? first.red : first.blue, effects }),
          ...end,
        }),
      );
    }
  }
  if (output) {
    const groups = game.formations.map((f) => ({
      name: f.name,
      id: f.id,
      role: f.rider ?? f.unitType,
      initial: f.count,
      side: f.armyId,
    }));
    writeFileSync(
      'benchmarks/v3/neon/supply-frames.json',
      JSON.stringify({ seed: game.seed, groups, paths }) + '\n',
    );
  }
}

if (process.argv[2] === 'models') {
  for (const mode of ['neon-45-v1', 'neon-45-v2', 'neon-113-v2', 'neural-v2'] as const) {
    for (const side of [0, 1]) {
      const seats: [GeneralMode, GeneralMode] = ['balanced-v1', 'balanced-v1'];
      seats[side] = mode;
      game.mission!.generals = seats;
      for (let seed = 67110001; seed <= 67110004; seed++) {
        game.seed = seed;
        const w = world();
        const orders = [0, 0, 0],
          transfers = [0, 0, 0];
        while (w.winnerArmyId < 0 && w.tick < 3600) {
          w.step();
          if (w.tick % 100 === 20) {
            const phase = state(w).score.supply!.phase;
            const row = review(w, side as ArmyId);
            orders[phase] += row.accepted.length;
            transfers[phase] += row.transfers.length;
          }
        }
        console.log(JSON.stringify({ case: 'model', mode, side, orders, transfers, ...result(w) }));
      }
    }
  }
} else compare();
