import { describe, expect, it } from 'vitest';
import { contestedRidge, mixedCrossing } from '../packages/scenario-schema/src/contested.js';
import { countScenarioAgents, validateScenario } from '../packages/scenario-schema/src/validation.js';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import { chainBoard } from '../packages/simulation-core/src/v3/chain/board.js';
import { tacticsFor } from '../packages/simulation-core/src/v3/chain/commander.js';
import { refreshLinks } from '../packages/simulation-core/src/v3/chain/coordination.js';
import type { Board } from '../packages/simulation-core/src/v3/chain/types.js';
import { fairGeneralView } from '../packages/simulation-core/src/v3/generalView.js';
import type { Observation } from '../packages/simulation-core/src/v3/policy.js';
import { planTactic } from '../packages/simulation-core/src/v3/tactics.js';

function mockObservation(
  sim: BattleSimulation,
  idx: number,
  overrides: Partial<Observation> = {},
): Observation {
  const f = sim.formations[idx];
  const g = sim.mission!.current.groups[idx];
  return {
    tick: sim.tick,
    profile: g.profile,
    current: g.intent,
    since: g.since,
    readyAt: g.readyAt,
    people: f.aliveCount,
    fraction: f.aliveCount / Math.max(1, f.initialCount),
    cohesion: 0.9,
    slotError: 0,
    energy: f.avgStamina,
    strain: 0.1,
    reserve: !g.released,
    atGoal: false,
    contestable: true,
    gap: 18,
    hasTokens: g.tokens > 0,
    markerAvailable: false,
    exhaustedRole: false,
    blocked: false,
    pressured: false,
    warned: false,
    defending: false,
    canRide: g.riding,
    aggression: 50,
    discipline: 50,
    drift: 0,
    ...overrides,
  };
}

describe('V3 Mixed-Force Scenarios (contestedRidge & mixedCrossing)', () => {
  it('validates both scenarios with exact 1,500-vs-1,500 rosters, reserves, and cumulative control', () => {
    for (const [fn, expectedId] of [
      [contestedRidge, 'v3_contested_ridge'],
      [mixedCrossing, 'v3_mixed_crossing'],
    ] as const) {
      const scenario = fn(1000001);
      expect(scenario.id).toBe(expectedId);
      const result = validateScenario(scenario);
      expect(result.ok, result.errors.join('; ')).toBe(true);

      const counts = countScenarioAgents(scenario);
      expect(counts).toEqual({ total: 3000, army0: 1500, army1: 1500 });
      expect(scenario.formations.length).toBe(20);
      expect(scenario.mission?.kind).toBe('control');
      expect(scenario.mission?.engine).toBe('command-v1');
      expect(scenario.mission?.scoring).toBe('cumulative');

      for (const side of [0, 1] as const) {
        const own = scenario.formations.filter((f) => f.armyId === side);
        expect(own.length).toBe(10);
        const spears = own.filter((f) => f.unitType === 'spear_phalanx');
        const archers = own.filter((f) => f.unitType === 'archers');
        const outriders = own.filter((f) => f.unitType === 'cavalry' && f.rider === 'outrider');
        const wardens = own.filter((f) => f.unitType === 'cavalry' && f.rider === 'warden');
        const reserves = own.filter((f) => f.duty === 'reserve');
        expect(spears.reduce((n, f) => n + f.count, 0)).toBe(800);
        expect(archers.reduce((n, f) => n + f.count, 0)).toBe(300);
        expect(outriders.reduce((n, f) => n + f.count, 0)).toBe(200);
        expect(wardens.reduce((n, f) => n + f.count, 0)).toBe(200);
        expect(reserves.length).toBe(2);
        expect(reserves.some((f) => f.unitType === 'spear_phalanx')).toBe(true);
        expect(reserves.some((f) => f.unitType === 'cavalry' && f.rider === 'warden')).toBe(true);
      }
    }
  });

  it('places mixedCrossing central bridge symmetrically near z=0 with dry spawns', () => {
    const scenario = mixedCrossing(1000001);
    const sim = new BattleSimulation(scenario);
    const bridge = sim.terrain.crossings.find((c) => c.isBridge);
    expect(bridge).toBeDefined();
    expect(Math.abs(bridge!.z)).toBeLessThan(1.5);
  });
});

describe('V3 Gated Field Execution (profiles-v1)', () => {
  it('gives wardens, outriders, shielded infantry, and archers distinct methods under b.profile without changing legacy rules', () => {
    const scenario = contestedRidge(1000001);
    delete scenario.mission!.commandRules;
    scenario.mission!.generals = ['command-rules', 'command-rules'];
    const sim = new BattleSimulation(scenario);
    for (let i = 0; i < 20; i++) sim.step();

    const s = sim.mission!.current;
    const v = fairGeneralView(sim, 0);
    const baseBoard = chainBoard(sim, s, v);

    // Check legacy board (no b.profile): warden gets 'sweep' across near/drive/spread
    const leftMembers = baseBoard.units.filter((u) => !u.heldBack && u.sector === 0);
    const legacyPlans = tacticsFor(baseBoard, 0, 'deploy', leftMembers, new Set());
    const legacyWardenMethods = new Set(
      legacyPlans
        .filter((p) => p.id === 'near' || p.id === 'drive' || p.id === 'spread')
        .flatMap((p) => p.orders)
        .filter((o) => leftMembers.find((m) => m.index === o.groupIndex)?.role === 'warden')
        .map((o) => o.method),
    );
    expect(legacyWardenMethods.size).toBeLessThanOrEqual(1);

    // Check profile-gated board (b.profile set): warden gets distinct methods ('anchor', 'push', 'sweep')
    const profileBoard: Board = { ...baseBoard, profile: 'balanced-v1' };
    const profilePlans = tacticsFor(profileBoard, 0, 'deploy', leftMembers, new Set());
    const byTactic = new Map(profilePlans.map((p) => [p.id, p]));
    const wardenIdx = leftMembers.find((m) => m.role === 'warden')!.index;
    const spearIdx = leftMembers.find((m) => m.role === 'block')!.index;

    expect(byTactic.get('near')?.orders.find((o) => o.groupIndex === wardenIdx)?.method).toBe('anchor');
    expect(byTactic.get('drive')?.orders.find((o) => o.groupIndex === wardenIdx)?.method).toBe('push');
    expect(byTactic.get('spread')?.orders.find((o) => o.groupIndex === wardenIdx)?.method).toBe('sweep');
    expect(byTactic.get('near')?.orders.find((o) => o.groupIndex === spearIdx)?.method).toBe('brace');
    expect(byTactic.get('drive')?.orders.find((o) => o.groupIndex === spearIdx)?.method).toBe('push');

    // Outrider with stock === 0 holds safe flank ('anchor') instead of skirmishing
    const dryOutriders = leftMembers.map((m) => (m.role === 'outrider' ? { ...m, stock: 0 } : m));
    const dryPlans = tacticsFor(profileBoard, 0, 'deploy', dryOutriders, new Set());
    const outriderIdx = dryOutriders.find((m) => m.role === 'outrider')!.index;
    expect(
      dryPlans.find((p) => p.id === 'drive')?.orders.find((o) => o.groupIndex === outriderIdx)?.method,
    ).toBe('anchor');
  });

  it('cancels stale relief when replacement becomes exhausted under profiles-v1', () => {
    const scenario = contestedRidge(1000001);
    scenario.mission!.generals = ['command-rules', 'command-rules'];
    const sim = new BattleSimulation(scenario);
    for (let i = 0; i < 40; i++) sim.step();

    const s = sim.mission!.current;
    const chain = s.generalDecision!.sides[0].chain!;
    const slot0 = chain.commanders[0];
    expect(slot0.members.length).toBeGreaterThanOrEqual(2);
    const [outgoingIdx, reliefIdx] = slot0.members;

    // Set up a valid delegated relief pair
    const outOrder = s.groups[outgoingIdx].field!.order;
    const relOrder = s.groups[reliefIdx].field!.order;
    outOrder.task = 'rally';
    outOrder.partner = reliefIdx;
    outOrder.issuer = { slot: 0, duty: 'protect', tactic: 'rotate' };
    s.groups[outgoingIdx].field!.handedOver = false;
    relOrder.task = 'relieve';
    relOrder.partner = outgoingIdx;
    relOrder.issuer = { slot: 0, duty: 'protect', tactic: 'rotate' };

    // Exhaust the replacement partner
    sim.formations[reliefIdx].avgStamina = 0.12;
    refreshLinks(sim, s);

    // Outgoing formation must cancel stale relief and secure its ground
    expect(s.groups[outgoingIdx].field!.order.task).toBe('secure');
    expect(s.groups[outgoingIdx].field!.order.partner).toBe(-1);
  });

  it('keeps covering until a ready replacement physically occupies the contested ground', () => {
    const sim = new BattleSimulation(contestedRidge(18010001), false);
    const s = sim.mission!.current,
      m = sim.mission!.spec;
    const [line, fresh] = sim.formations.filter(
      (f) => !f.armyId && s.groups[f.index].profile.role === 'block',
    );
    const out = s.groups[line.index],
      incoming = s.groups[fresh.index];
    const v = out.field!;
    out.released = incoming.released = true;
    out.intent = incoming.intent = 'join';
    line.centroidX = 0;
    line.centroidZ = 0;
    fresh.centroidX = 18;
    fresh.centroidZ = 0;
    fresh.avgStamina = 0.8;
    fresh.cohesion = 0.9;
    v.order = {
      task: 'rally',
      partner: fresh.index,
      tick: 0,
      x: 0,
      z: 36,
      reason: 'Rotate',
      method: 'rest',
      issuer: { slot: 0, duty: 'protect', tactic: 'rotate' },
    };
    incoming.goalX = incoming.goalZ = 0;
    incoming.field!.order = {
      task: 'relieve',
      partner: line.index,
      tick: 0,
      x: 0,
      z: 0,
      reason: 'Relieve',
      issuer: v.order.issuer,
    };
    v.inside = 40;
    incoming.field!.inside = 0;
    v.front = { x: 0, z: -12, distance: 12, span: 9, count: 8, firing: true };
    const pick = () =>
      planTactic(sim, s, m, line, mockObservation(sim, line.index, { defending: true, pressured: true }));
    expect(pick().leg?.z).toBe(0);
    expect(v.handedOver).toBe(false);
    fresh.centroidX = 5;
    pick();
    expect(v.handedOver).toBe(false);
    incoming.field!.inside = 40;
    fresh.avgStamina = 0.22;
    pick();
    expect(v.handedOver).toBe(false);
    fresh.avgStamina = 0.8;
    expect(pick().leg?.z).toBe(36);
    expect(v.handedOver).toBe(true);
  });

  it('withdraws stock-exhausted outriders and braces shielded infantry under profiles-v1', () => {
    const scenario = contestedRidge(1000001);
    scenario.mission!.generals = ['command-rules', 'command-rules'];
    const sim = new BattleSimulation(scenario);
    for (let i = 0; i < 40; i++) sim.step();

    const s = sim.mission!.current;
    const m = sim.mission!.spec;

    // Outrider with exhausted stock and visible front withdraws instead of charging melee
    const outrider = sim.formations.find(
      (f) => f.armyId === 0 && s.groups[f.index].profile.role === 'outrider',
    )!;
    const og = s.groups[outrider.index];
    og.tokens = 0;
    og.field!.front = {
      x: outrider.centroidX,
      z: outrider.centroidZ - 18,
      distance: 18,
      span: 10,
      count: 100,
      firing: false,
    };
    const obsOut = mockObservation(sim, outrider.index, { hasTokens: false, gap: 18 });
    const outTactic = planTactic(sim, s, m, outrider, obsOut);
    expect(outTactic.order).toBe('join');
    expect(outTactic.reason).toContain('Mounted stock exhausted');

    // Shielded spear infantry with method 'brace' enters guard posture on visible contact
    const spear = sim.formations.find((f) => f.armyId === 0 && s.groups[f.index].profile.role === 'block')!;
    const sg = s.groups[spear.index];
    sg.field!.order.method = 'brace';
    sg.field!.front = {
      x: spear.centroidX,
      z: spear.centroidZ - 16,
      distance: 16,
      span: 12,
      count: 200,
      firing: false,
    };
    const obsSpear = mockObservation(sim, spear.index, { gap: 16 });
    const spearTactic = planTactic(sim, s, m, spear, obsSpear);
    expect(spearTactic.order).toBe('guard');
  });
});

describe('V3 Matched Causal Controls on Contested Ridge', () => {
  it('repeats an ordinary game exactly and observes two player holds on reserves', () => {
    const s1 = contestedRidge(1000001);
    const s2 = contestedRidge(1000001);
    s1.mission!.generals = ['command-rules', 'command-rules'];
    s2.mission!.generals = ['command-rules', 'command-rules'];

    const simA = new BattleSimulation(s1);
    const simB = new BattleSimulation(s2);

    // Null continuation: identical initial state + orders reproduce bit-identical state at tick 600
    for (let t = 0; t < 600; t++) {
      simA.step();
      simB.step();
    }
    expect(simA.formations.map((f) => [f.centroidX, f.centroidZ, f.aliveCount])).toEqual(
      simB.formations.map((f) => [f.centroidX, f.centroidZ, f.aliveCount]),
    );

    expect(simA.getStateDigest()).toEqual(simB.getStateDigest());
    // Player-authority smoke. A separate matched experiment withholds one dispatch.
    const sHold = contestedRidge(1000001);
    sHold.mission!.generals = ['command-rules', 'command-rules'];
    const simHold = new BattleSimulation(sHold);
    // Exercise the same dated orders as the browser.
    for (const f of simHold.formations) {
      if (f.armyId === 0 && !simHold.mission!.current.groups[f.index].released) {
        expect(simHold.mission!.queue(simHold, f.index, 'hold')).toBe(true);
      }
    }
    for (let t = 0; t < 600; t++) simHold.step();

    // Reserve positions and participation must measurably diverge
    const resIdx = simA.formations.findIndex(
      (f) => f.armyId === 0 && s1.formations[f.index].duty === 'reserve',
    );
    const dz = Math.abs(simA.formations[resIdx].centroidZ - simHold.formations[resIdx].centroidZ);
    expect(dz).toBeGreaterThan(20);
  }, 120000);
});

describe('V3 Field Qualification Regressions (anti-oscillation & stale-partner cleanup)', () => {
  it('prevents guard from preempting recovery when stressed or interrupting active close melee', () => {
    const scenario = contestedRidge(18100000);
    scenario.mission!.generals = ['daring-v1', 'disciplined-v1'];
    const sim = new BattleSimulation(scenario);
    for (let i = 0; i < 40; i++) sim.step();

    const s = sim.mission!.current;
    const m = sim.mission!.spec;
    const spear = sim.formations.find((f) => f.armyId === 0 && s.groups[f.index].profile.role === 'block')!;
    const sg = s.groups[spear.index];
    sg.field!.order.method = 'brace';
    sg.field!.front = { x: spear.centroidX, z: spear.centroidZ - 10, distance: 10, span: 12, count: 200, firing: false };

    // 1. High stress: recover must not be preempted by guard
    sg.field!.stress = 0.95;
    sg.intent = 'recover';
    const obsStressed = {
      tick: sim.tick,
      profile: sg.profile,
      current: sg.intent,
      since: sg.since,
      readyAt: sg.readyAt,
      people: spear.aliveCount,
      fraction: 1,
      cohesion: 0.9,
      slotError: 0,
      energy: 0.8,
      strain: 0.2,
      reserve: false,
      atGoal: false,
      contestable: true,
      gap: 10,
      hasTokens: false,
      markerAvailable: false,
      exhaustedRole: false,
      blocked: false,
      pressured: true,
      warned: true,
      defending: false,
      canRide: false,
      aggression: 50,
      discipline: 50,
      drift: 0,
    };
    const stressedTactic = planTactic(sim, s, m, spear, obsStressed);
    expect(stressedTactic.order).toBe('recover');

    // 2. Active close melee contest (non-mounted): guard must not interrupt within 55 ticks
    sg.field!.stress = 0.05;
    sg.intent = 'contest';
    sg.since = sim.tick - 10;
    sg.field!.leg = { intent: 'contest', x: spear.centroidX, z: spear.centroidZ - 8, facing: 0, expires: sim.tick + 25 };
    const meleeTactic = planTactic(sim, s, m, spear, { ...obsStressed, current: 'contest', since: sg.since });
    expect(meleeTactic.order).toBe('contest');
  });

  it('clears stale partner pointers on temporarily unavailable formations when partner routes', () => {
    const scenario = contestedRidge(18100000);
    scenario.mission!.generals = ['daring-v1', 'disciplined-v1'];
    const sim = new BattleSimulation(scenario);
    for (let i = 0; i < 40; i++) sim.step();

    const s = sim.mission!.current;
    const chain = s.generalDecision!.sides[0].chain!;
    const slot0 = chain.commanders[0];
    const [unitIdx, partnerIdx] = slot0.members;

    // Move unitIdx into unavailable while it still holds a delegated partner pointing at partnerIdx
    slot0.members = slot0.members.filter(i=>i!==unitIdx);
    chain.unavailable.push(unitIdx);
    const uOrder = s.groups[unitIdx].field!.order;
    uOrder.partner = partnerIdx;
    uOrder.issuer = { slot: 0, duty: 'press', tactic: 'drive' };
    sim.formations[partnerIdx].isRouting = true;

    refreshLinks(sim, s);
    expect(s.groups[unitIdx].field!.order.partner).toBe(-1);
  });
});
