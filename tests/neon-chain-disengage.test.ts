import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { profileGame } from '@battlelab/scenario-schema';
import { assign } from '../packages/simulation-core/src/v3/assignment.js';
import { adoptTactic, planTactic } from '../packages/simulation-core/src/v3/tactics.js';
import type { Observation } from '../packages/simulation-core/src/v3/policy.js';

async function auditDisengage(
  scenario: 'v3_contested_ridge' | 'v3_mixed_crossing',
  seed: number,
  swap = false,
) {
  const game = profileGame(scenario, seed)!;
  game.mission!.commandRules = 'profiles-v5';
  if (swap) game.mission!.generals!.reverse();
  const w = new BattleSimulation(game, false);
  const s = w.mission!.current;
  const open = new Map<
    number,
    {
      startT: number;
      lastT: number;
      underPressure: number;
      startLiving: number;
      lastLiving: number;
      startTaken: number;
      lastTaken: number;
    }
  >();
  const prevIntent = new Map<number, string>();
  let spearExposedIntervals = 0;
  let spearExposedLosses = 0;
  let grReversals = 0;
  let standOuts = 0;
  let side0_3Damage = 0;

  function close(i: number) {
    const a = open.get(i);
    if (!a) return;
    const ticks = a.lastT - a.startT + 1;
    const received = a.lastTaken - a.startTaken;
    if (s.groups[i].field!.gear.panel && ticks >= 180 && a.underPressure >= 180 && received > 0) {
      spearExposedIntervals++;
      spearExposedLosses += a.startLiving - a.lastLiving;
    }
    open.delete(i);
  }

  while (w.winnerArmyId < 0 && w.tick < game.mission!.seconds * 20) {
    w.step();
    if (w.tick % 400 === 0) await new Promise((r) => setImmediate(r));
    for (const f of w.formations) {
      const i = f.index,
        g = s.groups[i],
        v = g.field!;
      const prev = prevIntent.get(i);
      if ((prev === 'guard' && g.intent === 'recover') || (prev === 'recover' && g.intent === 'guard')) {
        grReversals++;
      }
      if (prev === 'recover' && g.reason.startsWith('Withdrawal exposed')) standOuts++;
      prevIntent.set(i, g.intent);
      if (g.intent !== 'recover' || !g.released || g.lock || f.isRouting || !f.aliveCount) {
        close(i);
        continue;
      }
      if (!open.has(i)) {
        open.set(i, {
          startT: w.tick,
          lastT: w.tick,
          underPressure: 0,
          startLiving: f.aliveCount,
          lastLiving: f.aliveCount,
          startTaken: v.stats.taken,
          lastTaken: v.stats.taken,
        });
      }
      const a = open.get(i)!;
      a.lastT = w.tick;
      a.lastLiving = f.aliveCount;
      a.lastTaken = v.stats.taken;
      if (g.pressureUntil >= w.tick) a.underPressure++;
    }
  }
  for (const i of [...open.keys()]) close(i);
  const f3 = w.formations.find((f) => f.id === 'side0_3');
  if (f3) side0_3Damage = s.groups[f3.index].field!.stats.damage;
  return {
    tick: w.tick,
    winner: w.winnerArmyId,
    digest: w.getStateDigest(),
    spearExposedIntervals,
    spearExposedLosses,
    grReversals,
    standOuts,
    side0_3Damage,
  };
}

function makeShieldScenario(
  energy: number,
  pressured: boolean,
  lastImpactOffset: number,
  mounted = false,
  range = 5,
) {
  const game = profileGame('v3_contested_ridge', 18100000)!;
  game.mission!.commandRules = 'profiles-v5';
  const w = new BattleSimulation(game, false);
  const s = w.mission!.current;
  const f = w.formations.find((u) => s.groups[u.index].field!.gear.panel)!;
  const g = s.groups[f.index];
  const v = g.field!;
  w.tick = 1000;
  g.released = true;
  g.lock = null;
  g.intent = 'recover';
  g.since = 850; // 150 ticks in recover (>= 120)
  v.leg = { intent: 'recover', x: f.centroidX, z: f.centroidZ, facing: f.facing, expires: 990 };
  v.stress = 0.95;
  v.lastImpact = w.tick - lastImpactOffset;
  v.front = {
    x: f.centroidX,
    z: f.centroidZ - range,
    span: 12,
    count: 80,
    firing: range > 12,
    distance: range,
  };
  g.contact = mounted
    ? ({
        seen: true,
        mounted: true,
        x: f.centroidX,
        z: f.centroidZ - range,
        distance: range,
        tick: w.tick,
      } as never)
    : null;
  const obs: Observation = {
    tick: w.tick,
    profile: g.profile,
    current: g.intent,
    since: g.since,
    readyAt: g.readyAt,
    people: f.aliveCount,
    fraction: 0.85,
    cohesion: 0.85,
    slotError: 0,
    energy,
    strain: 0.1,
    reserve: false,
    atGoal: false,
    contestable: true,
    gap: range,
    hasTokens: false,
    markerAvailable: false,
    exhaustedRole: false,
    blocked: false,
    pressured,
    warned: pressured,
    panelRest: false,
    defending: false,
    canRide: false,
    aggression: 0,
    discipline: 0,
    drift: 0,
    rallyEnabled: true,
    morale: 0,
  };
  return { w, s, m: game.mission!, f, g, v, obs };
}

describe('neon-chain-disengage', () => {
  it('eliminates sustained exposed spear recovery on Ridge 18100000 and restores outgoing engagement', async () => {
    const res = await auditDisengage('v3_contested_ridge', 18100000, false);
    expect(res.winner).toBeGreaterThanOrEqual(0);
    expect(res.spearExposedIntervals).toBe(0);
    expect(res.spearExposedLosses).toBe(0);
    expect(res.standOuts).toBeGreaterThan(0);
    expect(res.side0_3Damage).toBeGreaterThan(2500);
    expect(res.grReversals).toBeLessThan(80);
  }, 120_000);

  it('eliminates sustained exposed spear recovery on Crossing 18110000', async () => {
    const res = await auditDisengage('v3_mixed_crossing', 18110000, false);
    expect(res.winner).toBeGreaterThanOrEqual(0);
    expect(res.spearExposedIntervals).toBe(0);
    expect(res.spearExposedLosses).toBe(0);
  }, 120_000);

  it('preserves safe recovery when pressure has cleared (negative case)', () => {
    const { w, s, m, f, obs } = makeShieldScenario(0.85, false, 100, false, 20);
    const plan = planTactic(w, s, m, f, obs);
    expect(plan.order).toBe('recover');
    expect(plan.leg.standUntil).toBeUndefined();
  });

  it('preserves real energy exhaustion recovery (negative case)', () => {
    const { w, s, m, f, obs } = makeShieldScenario(0.14, true, 5, false, 5);
    const plan = planTactic(w, s, m, f, obs);
    expect(plan.order).toBe('recover');
    expect(plan.leg.standUntil).toBeUndefined();
  });

  it('breaks exposed melee recovery into contest and ranged exposure into guard', () => {
    const close = makeShieldScenario(0.82, true, 10, false, 5);
    const pClose = planTactic(close.w, close.s, close.m, close.f, close.obs);
    expect(pClose.order).toBe('contest');
    expect(pClose.reason).toContain('Withdrawal exposed');
    expect(pClose.leg.standUntil).toBe(1240);
    expect(close.v.leg?.standUntil).toBeUndefined();

    const ranged = makeShieldScenario(0.82, true, 10, false, 24);
    const pRanged = planTactic(ranged.w, ranged.s, ranged.m, ranged.f, ranged.obs);
    expect(pRanged.order).toBe('guard');
    expect(pRanged.reason).toContain('Withdrawal exposed');
    expect(pRanged.leg.standUntil).toBe(1240);
  });

  it('preserves close cavalry defense even when standing firm after exposed recovery', () => {
    const cav = makeShieldScenario(0.82, true, 10, true, 8);
    const plan = planTactic(cav.w, cav.s, cav.m, cav.f, cav.obs);
    expect(plan.order).toBe('guard');
    expect(plan.reason).toContain('Brace toward approaching riders');
  });

  it('binds protection to the accepted leg and clears it on reassignment', () => {
    const { w, s, m, f, g, v, obs } = makeShieldScenario(0.82, true, 5);
    const p = planTactic(w, s, m, f, obs);
    adoptTactic(w, s, f, p, 'recover');
    expect(v.leg?.standUntil).toBeUndefined();
    g.intent = obs.current = 'contest';
    g.since = obs.since = w.tick;
    adoptTactic(w, s, f, p, 'recover');
    expect(v.leg?.standUntil).toBe(1240);
    w.tick = obs.tick = 1060;
    v.lastImpact = w.tick - 5;
    expect(planTactic(w, s, m, f, obs).leg.standUntil).toBe(1240);
    w.tick = obs.tick = 1240;
    v.lastImpact = w.tick - 1;
    expect(planTactic(w, s, m, f, obs).leg.standUntil).toBeUndefined();
    expect(assign(w, s, f, { ...v.order, tick: w.tick })).toBe(true);
    expect(v.leg).toBeNull();
    expect(planTactic(w, s, m, f, obs).leg.standUntil).toBeUndefined();
  });

  it('does not sustain an expired threat or skip real shield rest', () => {
    const { w, s, m, f, g, obs } = makeShieldScenario(0.82, true, 8, false, 24);
    obs.panelRest = true;
    const p = planTactic(w, s, m, f, obs);
    expect(p.order).toBe('hold');
    expect(p.leg.standUntil).toBe(1240);
    g.intent = obs.current = 'hold';
    adoptTactic(w, s, f, p, 'recover');
    obs.pressured = false;
    expect(planTactic(w, s, m, f, obs).leg.standUntil).toBeUndefined();
    obs.pressured = true;
    obs.energy = 0.14;
    expect(planTactic(w, s, m, f, obs).order).toBe('recover');
  });

  it.each(['passage', 'locked', 'reserve', 'tooSoon', 'stale', 'calm', 'tired'] as const)(
    'keeps local defense out of %s',
    (condition) => {
      const { w, s, m, f, g, v, obs } = makeShieldScenario(0.82, true, 8);
      if (condition === 'passage') obs.passage = true;
      if (condition === 'locked') g.lock = 'hold';
      if (condition === 'reserve') g.released = false;
      if (condition === 'tooSoon') g.since = w.tick - 119;
      if (condition === 'stale') v.lastImpact = w.tick - 46;
      if (condition === 'calm') obs.pressured = false;
      if (condition === 'tired') obs.energy = 0.239;
      const proposal = planTactic(w, s, m, f, obs);
      expect(proposal.leg.standUntil).toBeUndefined();
    },
  );

  it.each(['profiles-v3', 'profiles-v4'] as const)('leaves earlier field rules %s untouched', (version) => {
    const v3 = makeShieldScenario(0.82, true, 10, false, 5);
    v3.m.commandRules = version;
    const plan = planTactic(v3.w, v3.s, v3.m, v3.f, v3.obs);
    expect(plan.order).toBe('recover');
    expect(plan.leg.standUntil).toBeUndefined();
  });
});
