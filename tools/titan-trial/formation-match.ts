/** Outside the product. Run one world at a time in the matching detached
 * build. An ordinary checkout is also usable for the hook-free nulls. */
import assert from 'node:assert/strict';
import { createInterface } from 'node:readline';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { FIELD_RULES, isProfile, type GeneralMode, type ArmyId } from '@battlelab/scenario-schema';
import { loadGame } from '../../apps/web/src/battleSetup.js';
import { parseFormation } from './formation.js';
import { frozen } from './model.js';

type Stats = { calls: number; legalChecks: number; illegalAvoided: number; overrides: number };
type Mask = 'none' | 'seat' | 'wipe' | 'both';
interface Trial {
  id: string;
  seed: number;
  seat: ArmyId;
  mask: Mask;
  mode: 'fair' | 'neural-v2';
  opponent: GeneralMode;
  recover?: number;
  hold?: { index: number; start: number; end: number };
}
function checkedRecurrent() {
  const m = frozen('recurrent') as Record<string, unknown>;
  assert.deepEqual(
    [m.version, m.arch, m.obsDim, m.h1, m.hGru, m.h2, m.actDim],
    [2, 'gru', 36, 64, 48, 48, 10],
  );
  const sizes: Record<string, number> = { w1: 64 * 36, b1: 64, w2: 48 * 48, b2: 48, w3: 48 * 10, b3: 10 };
  for (const gate of ['r', 'z', 'n']) {
    sizes['w' + gate] = 48 * 64;
    sizes['u' + gate] = 48 * 48;
    sizes['b' + gate] = 48;
  }
  for (const [key, n] of Object.entries(sizes)) {
    const w = m[key];
    assert(
      Array.isArray(w) && w.length === n && w.every((x) => Number.isFinite(x) && Math.abs(x) < 100),
      key,
    );
  }
  assert.equal(
    Object.values(sizes).reduce((s, v) => s + v, 0),
    21482,
  );
  return m;
}
type Bridge = {
  resetInferenceStats: () => void;
  getInferenceStats: () => Stats;
  set: (a: unknown, b: unknown, t0: number, t1: number) => void;
  get: (army: ArmyId) => unknown;
};
const kind = process.argv[2];
assert(kind === 'clean' || kind === 'formation' || kind === 'recurrent');
const recurrent = kind === 'recurrent';
const model = recurrent ? checkedRecurrent() : parseFormation();
const dir = 'packages/simulation-core/src/v3/';
const source = dir + 'tactics.ts';
const hash = createHash('sha256').update(readFileSync(source)).digest('hex');
const sha =
  kind === 'clean'
    ? '92af4c919619995e12a60cd36a5ee0109b058eb702ced7253d91d6b4ccc52327'
    : recurrent
      ? 'e8b6d5d55fbab244ec47dbd1a78a53062521070cacafab33c917b9f4d006d4b4'
      : '3a860dd8ba2428e2d7173afdac3c4cbc25519b92c5e46563a52a70aa253bf5be';
assert.equal(hash, sha);
async function open(): Promise<Bridge | undefined> {
  if (kind === 'clean') return;
  const name = recurrent ? 'unitBrainV2' : 'unitBrain';
  const data = readFileSync(dir + name + '.ts', 'utf8').replace(
    '  mounted: boolean | undefined;',
    '  mounted: boolean;',
  );
  assert.equal(
    createHash('sha256').update(data).digest('hex'),
    recurrent
      ? 'c1bc0900aeeaf23f0a1400c83a23665702629b7639fadb008875b5178ccf6bb9'
      : '27245cb503bfb17ef51076ffd04f6d3ec5f060d2e07e2612f241e83962bc2b53',
  );
  const runtime = await import('../../' + dir + name + '.ts');
  return {
    set: recurrent ? runtime.setUnitBrainV2Sides : runtime.setUnitBrainSides,
    get: recurrent ? runtime.getUnitBrainV2Model : runtime.getUnitBrainModel,
    resetInferenceStats: runtime.resetInferenceStats,
    getInferenceStats: runtime.getInferenceStats,
  };
}
const brain = await open();
const sides = [0, 1] as const;
const add = (d: Record<string, number>, k: string) => (d[k] = (d[k] ?? 0) + 1);
const counters = () => ({
  plans: {} as Record<string, number>,
  tactics: {} as Record<string, number>,
  accepted: 0,
  reserve: 0,
  transfers: 0,
  reviews: 0,
  general: 0,
  commander: 0,
  opening: '',
  flips: 0,
  fallback: 0,
  changes: {} as Record<string, number>,
  byRole: {} as Record<string, number>,
});
type Cell = { brainH?: number[] };
function match(job: Trial) {
  const { id, seed, seat, mode, opponent, mask } = job;
  assert((seat === 0 || seat === 1) && Number.isSafeInteger(seed));
  assert(
    mode === 'fair'
      ? opponent === 'fair'
      : mode === 'neural-v2' && (isProfile(opponent) || opponent === 'neural-v2'),
  );
  assert(['none', 'both', 'seat', 'wipe'].includes(mask));
  assert(mask === 'none' || brain);
  assert(mask !== 'wipe' || recurrent);
  const setup = loadGame(id);
  assert(setup?.mission?.engine === 'command-v1');
  setup.seed = seed;
  setup.mission.commandRules = FIELD_RULES;
  assert.equal(FIELD_RULES, 'profiles-v8');
  const modes = seat ? ([opponent, mode] as const) : ([mode, opponent] as const);
  setup.mission.generals = [...modes];
  const intervention = job.hold;
  if (intervention) {
    const { index, start, end } = intervention;
    assert(start > 20 && end > start && !setup.mission.orders.length);
    const group = setup.formations[index].id;
    setup.mission.orders = [
      { tick: start, group, order: 'hold' },
      { tick: end, group, order: 'release' },
    ];
  }
  const enabled = (s: ArmyId) => mask === 'both' || (mask !== 'none' && s === seat);
  for (const s of sides) assert(!brain?.get(s));
  brain?.resetInferenceStats();
  brain?.set(enabled(0) ? model : null, enabled(1) ? model : null, 0, 0);
  try {
    const counts = [counters(), counters()],
      issued: unknown[][] = [[], []];
    const onReview = () => {
      const s = w.mission!.current;
      for (const i of sides) {
        const a = s.generalDecision!.sides[i],
          c = a.chain,
          p = counts[i];
        assert.equal(a.mode, modes[i]);
        assert.equal(a.lastReviewTick, w.tick);
        assert.equal(a.vision, 'fair-reports');
        assert(!a.neuralFallback);
        if (!p.reviews) p.opening = a.planId;
        p.reviews++;
        if (c) {
          if (c.choices > 1) {
            add(p.plans, c.directive);
            p.general++;
          }
          for (const x of c.commanders)
            if (x.choices > 1) {
              add(p.tactics, x.tactic);
              p.commander++;
            }
          p.transfers += c.transfers.filter((t) => t.from >= 0).length;
        }
        for (const r of a.recipients) {
          if (!r.accepted) continue;
          const j = r.groupIndex,
            g = s.groups[j],
            o = g.field!.order;
          assert(!g.lock && w.formations[j].armyId === i && g.assignedAt === w.tick);
          if (c) assert(o.issuer && c.commanders[o.issuer.slot].members.includes(j));
          if (reserves.delete(j)) p.reserve++;
          p.accepted++;
          issued[i].push([w.tick, j, g.goalX, g.goalZ, o.task, o.method, o.partner]);
        }
      }
    };
    let w = new BattleSimulation(setup, false, undefined, undefined, undefined, onReview);
    const reserves = new Set(
      w.formations.filter((f) => !w.mission!.current.groups[f.index].released).map((f) => f.index),
    );
    const initial = sides.map((i) =>
      w.formations.reduce((n, f) => n + (f.armyId === i ? f.aliveCount : 0), 0),
    );
    assert.deepEqual(initial, [1500, 1500]);
    const last = w.formations.map(() => ''),
      limit = setup.mission.seconds * 20;
    const memory = () => w.mission!.current.groups.map((g) => (g.field as Cell | undefined)?.brainH);
    assert(memory().every((h) => !h));
    let resumed = false,
      held = 0,
      wipes = 0,
      lockEffects = 0;
    const beforeRestore = job.recover;
    while (w.winnerArmyId < 0 && w.tick < limit) {
      const s = w.mission!.current;
      if (mask === 'wipe')
        for (const g of s.groups) {
          const field = g.field as Cell | undefined;
          if (field?.brainH) {
            delete field.brainH;
            wipes++;
          }
        }
      w.step();
      const state = w.mission!.current;
      for (let j = 0; j < w.formations.length; j++) {
        const f = w.formations[j],
          i = f.armyId,
          g = state.groups[j],
          p = counts[i],
          cur = g.intent;
        if (!f.aliveCount || f.isRouting) continue;
        const prev = last[j];
        if ((prev === 'guard' && cur === 'contest') || (prev === 'contest' && cur === 'guard')) p.flips++;
        if (g.lock && g.reason.startsWith('UnitBrain:')) lockEffects++;
        if (cur !== prev) {
          add(p.changes, cur);
          add(p.byRole, g.profile.role + '/' + cur);
          if (g.reason === 'UnitBrain: legal fallback') p.fallback++;
        }
        last[j] = cur;
      }
      if (intervention && w.tick >= intervention.start && w.tick < intervention.end) {
        const j = intervention.index;
        assert(w.formations[j].armyId === seat && state.groups[j].lock === 'hold');
        held++;
      }
      if (w.tick === beforeRestore) {
        const digest = w.getStateDigest(),
          old = structuredClone(memory());
        if (recurrent && mask === 'seat') assert(old.some(Boolean));
        const snapshot = structuredClone(w.captureSnapshot());
        w = new BattleSimulation(setup, false, undefined, undefined, undefined, onReview);
        w.resumeMission(snapshot);
        assert.equal(w.getStateDigest(), digest);
        assert.deepEqual(memory(), old);
        resumed = true;
      }
    }
    if (beforeRestore !== undefined) assert(resumed);
    if (intervention) assert.equal(held, intervention.end - intervention.start);
    assert.equal(lockEffects, 0);
    const result = w.mission!.current.score;
    assert(result.reason && w.winnerArmyId >= 0);
    const active = memory().flatMap((h, j) => {
      if (!h) return [];
      assert(
        recurrent &&
          enabled(w.formations[j].armyId) &&
          h.length === 48 &&
          h.every((x) => Number.isFinite(x) && Math.abs(x) <= 1),
      );
      return [h];
    });
    assert.equal(new Set(active).size, active.length);
    const info = brain?.getInferenceStats();
    const stats = {
      calls: info?.calls ?? 0,
      illegalAvoided: info?.illegalAvoided ?? 0,
      overrides: info?.overrides ?? 0,
    };
    if (info) assert.equal(info.legalChecks, stats.calls);
    assert.equal(stats.calls > 0, mask !== 'none');
    if (recurrent && mask === 'seat') assert(active.length);
    if (mask === 'wipe') assert(wipes);
    if (mode !== 'fair') assert(counts[seat].general && counts[seat].commander);
    const alive = sides.map((i) => w.formations.reduce((n, f) => n + (f.armyId === i ? f.aliveCount : 0), 0));
    return {
      ...job,
      winner: w.winnerArmyId,
      reason: result.reason,
      ticks: w.tick,
      control: result.controlTicks!,
      present: result.present,
      alive,
      counts,
      orders: issued.map((v) => digestState(v)),
      stats,
      digest: w.getStateDigest(),
      memory: digestState(memory()),
      streams: active.length,
      held,
      wipes,
    };
  } finally {
    brain?.set(null, null, 0, 0);
    brain?.resetInferenceStats();
    for (const side of sides) assert(!brain?.get(side));
  }
}
for await (const line of createInterface({ input: process.stdin }))
  console.log(JSON.stringify(match(JSON.parse(line))));
