import { describe, it, expect } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { parseScenarioJson, serializeScenario } from '@battlelab/scenario-schema';
import { loadGame } from '../apps/web/src/battleSetup.js';
import { missionLink, readLaunch } from '../apps/web/src/missionLinks.js';
import { fairGeneralView, generalView } from '../packages/simulation-core/src/v3/generalView.js';
import { chainBoard, free } from '../packages/simulation-core/src/v3/chain/board.js';
import { createGeneralDecisionState } from '../packages/simulation-core/src/v3/armyGeneral.js';
import { directivesFor } from '../packages/simulation-core/src/v3/chain/general.js';
import { tacticsFor } from '../packages/simulation-core/src/v3/chain/commander.js';
import { scripted, planCommand, type Council } from '../packages/simulation-core/src/v3/chain/review.js';
import type { Directive, Tactic } from '../packages/simulation-core/src/v3/chain/types.js';

const salt = 'neon_salt_plain_standard',
  district = 'v3_district';
function setup(id = salt) {
  const game = loadGame(id)!;
  game.seed = 16100000;
  game.mission!.generals = ['command-rules', 'fair'];
  return game;
}
function step(w: BattleSimulation, t: number) {
  while (w.tick < t && w.winnerArmyId < 0) w.step();
  expect(w.tick).toBe(t);
}
function first(id = salt) {
  const w = new BattleSimulation(setup(id), false);
  step(w, 19);
  const s = w.mission!.current;
  const v = fairGeneralView(w, 0);
  v.tick = 20;
  return chainBoard(w, s, v);
}
const read = (w: BattleSimulation) => w.mission!.current.generalDecision!.sides[0];
function force(army: Directive, command: Tactic, focus = 0): Council {
  return {
    fingerprint: 'fixture',
    pick(_b, slot, _duty, _units, options) {
      const pick = options.findIndex((o) =>
        slot < 0
          ? 'transfers' in o && o.id === army && (o.focus === focus || o.focus === -1)
          : o.id === command,
      );
      return { index: Math.max(0, pick), logits: options.map((_, i) => (i === pick ? 1 : 0)) };
    },
  };
}
describe('Army, commander and formation execution', () => {
  it('preserves the opt-in setup in both file formats and Fair by default', async () => {
    const s = setup();
    expect(loadGame(salt)!.mission!.generals).toEqual(['fair', 'fair']);
    expect(parseScenarioJson(serializeScenario(s)).value!.mission!.generals).toEqual(s.mission!.generals);
    const url = await missionLink('https://example.test/', s);
    expect((await readLaunch(new URL(url)))?.mission?.generals).toEqual(s.mission!.generals);
    expect(() => new BattleSimulation(s, true, undefined, undefined, scripted)).toThrow(/Offline/);
  });
  it('commits four reserves through four separate District commanders and issues real orders', () => {
    const w = new BattleSimulation(setup(district), false);
    step(w, 20);
    const m = read(w),
      c = m.chain!;
    expect(c.directive).toBe('deploy');
    expect(c.transfers).toHaveLength(4);
    expect(c.commanders.map((k) => k.members.length)).toEqual([5, 5, 5, 5]);
    expect(new Set(c.commanders.flatMap((k) => k.members)).size).toBe(20);
    for (const move of c.transfers) {
      expect(move.from).toBe(-1);
      const u = w.mission!.current.groups[move.unit];
      expect(u.released).toBe(true);
      expect(u.field!.order.issuer).toEqual({ slot: move.to, duty: 'deploy', tactic: 'deploy' });
      expect(u.field!.order.tick).toBe(20);
      expect(c.commanders[move.to].members).toContain(move.unit);
    }
    expect(m.recipients.filter((r) => r.accepted)).toHaveLength(4);
    expect(w.mission!.current.generalDecision!.sides[1].chain).toBeUndefined();
  });
  it('respects locks on the dispatch tick, returns ownership and never unlocks a formation', () => {
    const s = setup(district),
      g = s.formations.find((f) => f.id === 'side0_17')!,
      idx = s.formations.indexOf(g);
    s.mission!.orders = [
      { tick: 20, group: g.id, order: 'hold' },
      { tick: 106, group: g.id, order: 'release' },
    ];
    const w = new BattleSimulation(s, false);
    step(w, 20);
    expect(w.mission!.current.groups[idx].lock).toBe('hold');
    expect(read(w).chain!.unavailable).toContain(idx);
    expect(read(w).recipients.some((r) => r.groupIndex === idx)).toBe(false);
    step(w, 120);
    expect(read(w).chain!.commanders.flatMap((c) => c.members)).toContain(idx);
    expect(w.mission!.current.groups[idx].lock).toBeNull();
  });
  it('records a reserve that reformed between two General reviews, then redeploys with a fresh order', () => {
    const g = setup();
    g.seed = 16200002;
    g.mission!.generals = ['command-rules', 'command-rules'];
    const w = new BattleSimulation(g, false);
    const s = w.mission!.current;
    const unit = w.formations.find((f) => f.id === 'sp_b2')!.index;
    const live = s.groups[unit];
    step(w, 1120);
    const record = s.generalDecision!.sides[1];
    expect(record.chain!.commanders[0].members).toContain(unit);
    expect(live.released).toBe(true);
    step(w, 1180);
    expect(live.released).toBe(false);
    expect(live.field!.order.task).toBe('reserve');
    expect(live.field!.order.issuer).toBeUndefined();
    expect(live.field!.order.method).toBeUndefined();
    step(w, 1220);
    expect(record.chain!.transfers).toContainEqual({ unit, from: -1, to: 0, reserveSince: 1180 });
    expect(live.release?.tick).toBe(1220);
    const snap = w.captureSnapshot();
    new BattleSimulation(g, false).resumeMission(snap);
    snap.mission!.generalDecision!.sides[1].chain!.transfers[0].reserveSince = 1220;
    expect(() => new BattleSimulation(g, false).resumeMission(snap)).toThrow(/chain of command/);
  });
  it('does not credit a returning formation to a commander who did not control it last review', () => {
    const g = setup();
    g.seed = 16200000;
    g.mission!.generals = ['command-rules', 'command-rules'];
    const w = new BattleSimulation(g, false);
    step(w, 1119);
    const s = w.mission!.current;
    const prior = structuredClone(read(w).chain!);
    const v = fairGeneralView(w, 0);
    v.tick = 1120;
    const next = () => planCommand(chainBoard(w, s, v, prior), prior, scripted).chain;
    // Use a live reinforcement. Change only the preceding roster, as if
    // a player had held this group through the last review and released it.
    const unit = w.formations.find((f) => f.id === 'sp_a2')!.index;
    expect(next().transfers).toEqual([{ unit, from: 0, to: 1 }]);
    prior.commanders[0].members = prior.commanders[0].members.filter((i) => i !== unit);
    prior.unavailable.push(unit);
    const back = next();
    expect(back.transfers).toEqual([{ unit, from: -2, to: 1 }]);
    expect(back.commanders[1].members).toContain(unit);
  });
  it('checks who actually owns a unit after a report and a two-unit transfer', () => {
    const b = first(district);
    const old = planCommand(b, undefined, force('continue', 'continue'));
    const dest = b.units.find((u) => u.sector === 1 && !u.heldBack)!;
    b.v.tick = 820;
    b.v.dispatches.push({
      source: dest.index,
      post: 1,
      cause: 'losses',
      observed: 780,
      arrives: 808,
      eventTick: 778,
      strength: 3,
      losses: 4,
      x: dest.x,
      z: dest.z,
    });
    const { chain, plan } = planCommand(b, old.chain, force('regroup', 'combine', 1));
    expect(chain.report?.observed).toBe(780);
    expect(chain.transfers).toHaveLength(2);
    expect(chain.commanders[1].members.length).toBe(old.chain.commanders[1].members.length + 2);
    for (const t of chain.transfers)
      expect(plan.assignments.filter((a) => a.groupIndex === t.unit && a.issuer?.slot === 1)).toHaveLength(1);
    for (const u of b.units) {
      if (chain.transfers.some((t) => t.unit === u.index)) u.available = false;
    }
    const next = planCommand(b, chain, force('continue', 'continue')).chain;
    expect(next.commanders[1].members.length).toBe(old.chain.commanders[1].members.length);
    expect(next.reformed).toBeGreaterThan(chain.reformed);
  });
  it('lets the commander vary actual movement for an identical army decision', () => {
    const exercise = (choice: Tactic) => {
      const w = new BattleSimulation(setup(), false, undefined, undefined, force('continue', choice));
      step(w, 20);
      const c = read(w).chain!;
      expect(c.directive).toBe('continue');
      expect(c.commanders.every((k) => k.tactic === choice)).toBe(true);
      const f = w.formations[0],
        i = f.startAgentIdx * 4;
      step(w, 110);
      const u = w.mission!.current.groups[0];
      return {
        method: u.field!.order.method,
        position: Array.from(w.kinematicsA.slice(i, i + 2)),
        goal: [u.goalX, u.goalZ],
        leg: u.field!.leg,
      };
    };
    const near = exercise('near'),
      drive = exercise('drive');
    expect(near.method).toBe('anchor');
    expect(drive.method).toBe('push');
    expect(near.goal).not.toEqual(drive.goal);
    expect(near.leg).not.toEqual(drive.leg);
    expect(near.position).not.toEqual(drive.position);
  });
  it('conditions orders on actual capabilities and supply, protects ongoing commitments', () => {
    const b = first();
    const team = b.units[0],
      p = b.units[1];
    const pick = () =>
      tacticsFor(b, 0, 'continue', [team, p], new Set())
        .find((c) => c.id === 'combine')
        ?.orders.find((a) => a.groupIndex === team.index);
    expect(pick()?.method).toBe('paired');
    team.stock = 0;
    expect(pick()?.method).not.toBe('paired');
    team.role = 'guard';
    team.shield = true;
    expect(pick()?.method).toBe('brace');
    team.role = 'warden';
    team.shield = false;
    team.mounted = true;
    expect(pick()?.method).toBe('sweep');
    team.role = 'outrider';
    team.stock = 3;
    expect(pick()?.method).toBe('screen');
    team.mounted = false;
    team.role = 'support';
    expect(pick()?.method).toBe('cover');
    team.committed = true;
    expect(pick()).toBeUndefined();
    team.committed = false;
    team.protected = true;
    expect(free(team)).toBe(false);
    expect(pick()).toBeUndefined();
  });
  it('keeps only reciprocal teams of two and adapts when a player takes one of them', () => {
    const w = new BattleSimulation(setup(district), false, undefined, undefined, force('deploy', 'combine'));
    step(w, 20);
    const current = w.mission!.current;
    const first = read(w).chain!.commanders[0];
    expect(first.members.length).toBe(5);
    const order = (j: number) => current.groups[j].field!.order;
    const paired = first.members.filter((j) => order(j).method === 'paired');
    expect(paired).toHaveLength(4);
    for (const j of paired) {
      const other = order(j).partner;
      expect(other).not.toBe(j);
      expect(paired).toContain(other);
      expect(order(other).partner).toBe(j);
    }
    const i = paired[0],
      j = order(i).partner;
    const unaffected = paired.filter((k) => k !== i && k !== j);
    expect(w.mission!.queue(w, j, 'hold')).toBe(true);
    step(w, 21);
    expect(current.groups[j].lock).toBe('hold');
    expect(order(j).issuer).toBeUndefined();
    expect(order(i).partner).toBe(-1);
    expect(order(i).method).not.toBe('paired');
    expect(order(unaffected[0]).partner).toBe(unaffected[1]);
    expect(w.mission!.queue(w, j, 'release')).toBe(true);
    step(w, 22);
    expect(current.groups[j].lock).toBeNull();
    expect(order(i).partner).toBe(-1);
    expect(order(j).partner).toBe(-1);
  });
  it.each([
    ['v3_ridge', 2, 0],
    ['v3_court', 1, 0],
    ['neon_lantern_relay', 2, 1],
    ['neon_north_market_peer_40v40', 0, 1],
    [salt, 0, 1],
  ] as const)('breaks deployment links before the first commander review on %s', (id, i, partner) => {
    const game = setup(id);
    game.seed = 17000000;
    const w = new BattleSimulation(game, false);
    step(w, 1);
    const g = w.mission!.current.groups;
    const initial = g.map((u) => u.field!.order.partner);
    const oldLeg = g[i].field!.leg;
    expect(initial[i]).toBe(partner);
    expect(g[i].field!.order.issuer).toBeUndefined();
    expect(w.mission!.queue(w, partner, 'hold')).toBe(true);
    step(w, 2);
    expect(g[partner].lock).toBe('hold');
    expect(g.map((u) => u.field!.order.partner)).toEqual(
      initial.map((p, index) => (index === partner || p === partner ? -1 : p)),
    );
    if (oldLeg) expect(g[i].field!.leg).not.toBe(oldLeg);
    const saved = w.captureSnapshot();
    const scenario = parseScenarioJson(serializeScenario(w.scenario)).value!;
    const resume = new BattleSimulation(scenario, false);
    resume.resumeMission(saved);
    const replay = new BattleSimulation(scenario, false);
    for (const tick of [3, 19, 20, 121]) {
      step(w, tick);
      step(resume, tick);
      step(replay, tick);
      expect(g[partner].lock).toBe('hold');
      expect(g[i].field!.order.partner).not.toBe(partner);
      // Once commanders arrive they can assign a different, live partner.
      const linked = g[i].field!.order.partner;
      if (linked < 0) expect(g[i].reason).not.toMatch(/open side of the linked group/);
      else {
        expect(tick).toBeGreaterThanOrEqual(20);
        expect(g[linked].lock).toBeNull();
      }
      expect(resume.getStateDigest()).toBe(w.getStateDigest());
      expect(replay.getStateDigest()).toBe(w.getStateDigest());
    }
  });
  it('keeps Fair deployment behavior unchanged when only the other army uses commanders', () => {
    const game = setup('v3_ridge');
    game.seed = 17000000;
    game.mission!.generals = ['fair', 'command-rules'];
    const w = new BattleSimulation(game, false);
    step(w, 1);
    expect(w.mission!.queue(w, 0, 'hold')).toBe(true);
    step(w, 3);
    expect(w.mission!.current.groups[2].field!.order.partner).toBe(0);
  });
  it('does not revive a cached wing movement on an immediate hold and release', () => {
    const game = setup('v3_ridge');
    game.seed = 17000000;
    const w = new BattleSimulation(game, false);
    step(w, 4);
    const g = w.mission!.current.groups;
    const oldLeg = g[2].field!.leg!;
    expect(oldLeg).toBeTruthy();
    expect(g[2].field!.order.partner).toBe(0);
    expect(w.mission!.queue(w, 0, 'hold')).toBe(true);
    expect(w.mission!.queue(w, 0, 'release')).toBe(true);
    step(w, 5);
    expect(g[0].lock).toBeNull();
    expect(g[2].field!.order.partner).toBe(-1);
    expect(g[2].field!.leg).not.toBe(oldLeg);
    expect(g[2].field!.leg?.x).not.toBe(oldLeg.x);
  });
  it('invalidates a flanking order as soon as the player takes its partner on Ridge', () => {
    const game = setup('v3_ridge');
    game.seed = 17000000;
    game.mission!.generals = ['command-rules', 'command-rules'];
    const w = new BattleSimulation(game, false);
    step(w, 25);
    const s = w.mission!.current;
    const index = (id: string) => w.formations.find((f) => f.id === id)!.index;
    const wing = s.groups[index('side0_3')],
      other = index('side0_1');
    expect(wing.field!.order).toMatchObject({ task: 'wing', partner: other, issuer: { slot: 0 } });
    const before = wing.field!.leg;
    expect(before).not.toBeNull();
    expect(w.mission!.queue(w, other, 'hold')).toBe(true);
    step(w, 26);
    expect(s.groups[other].lock).toBe('hold');
    expect(wing.field!.order.partner).toBe(-1);
    expect(wing.field!.leg).not.toBe(before);
    const resumed = new BattleSimulation(w.scenario, false);
    resumed.resumeMission(w.captureSnapshot());
    for (const tick of [73, 120, 123, 145]) {
      step(w, tick);
      step(resumed, tick);
      expect(s.groups[other].lock).toBe('hold');
      expect(wing.field!.order.partner).not.toBe(other);
      expect(w.getStateDigest()).toBe(resumed.getStateDigest());
    }
    expect(w.mission!.queue(w, other, 'release')).toBe(true);
    step(w, 146);
    expect(s.groups[other].lock).toBeNull();
    expect(read(w).chain!.unavailable).toContain(other);
    step(w, 220);
    expect(read(w).chain!.commanders.flatMap((c) => c.members)).toContain(other);
  });
  it('rejects an impossible player lock at review but permits the same takeover one tick later', () => {
    const game = setup();
    game.seed = 16920000;
    game.mission!.generals = ['command-rules', 'command-rules'];
    const w = new BattleSimulation(game, false);
    step(w, 1020);
    const r = read(w),
      i = r.chain!.commanders[0].members[0];
    const s = w.captureSnapshot();
    expect(s.mission!.groups[i].field!.order.issuer).toBeUndefined();
    const restore = (snap: typeof s) => new BattleSimulation(w.scenario, false).resumeMission(snap);
    restore(structuredClone(s));
    for (const mutant of ['lock', 'self', 'issuer', 'transfer']) {
      const bad = structuredClone(s);
      const member = bad.mission!.groups[i];
      const cmd = bad.mission!.generalDecision!.sides[0].chain!;
      if (mutant === 'lock') member.lock = 'hold';
      else if (mutant === 'self') member.field!.order.partner = i;
      else if (mutant === 'issuer')
        member.field!.order.issuer = { slot: 1, duty: 'continue', tactic: 'near' };
      else cmd.transfers = [{ unit: i, from: -2, to: 0 }];
      expect(() => restore(bad)).toThrow(/chain of command/);
    }
    expect(w.mission!.queue(w, i, 'hold')).toBe(true);
    step(w, 1021);
    expect(read(w).chain!.commanders[0].members).toContain(i);
    expect(w.mission!.current.groups[i].lock).toBe('hold');
    restore(w.captureSnapshot());
  });
  it.each([16920000, 16920003])(
    'cancels a missing replacement and releases the front from waiting on seed %i',
    (seed) => {
      const game = setup();
      game.seed = seed;
      game.mission!.generals = ['command-rules', 'command-rules'];
      const w = new BattleSimulation(game, false);
      step(w, 420);
      const s = w.mission!.current,
        outgoing = s.groups.find((g) => g.field!.order.task === 'rally' && !g.field!.handedOver)!;
      const j = outgoing.field!.order.partner;
      expect(s.groups[j].field!.order.task).toBe('relieve');
      expect(w.mission!.queue(w, j, 'hold')).toBe(true);
      step(w, 421);
      expect(outgoing.field!.order).toMatchObject({ partner: -1, task: 'secure', tick: 421 });
      expect(outgoing.field!.order.issuer).toBeUndefined();
      expect(s.groups[j].lock).toBe('hold');
      const clone = new BattleSimulation(w.scenario, false);
      clone.resumeMission(w.captureSnapshot());
      step(w, 520);
      step(clone, 520);
      expect(outgoing.field!.handedOver).toBe(false);
      expect(s.groups[j].lock).toBe('hold');
      expect(w.getStateDigest()).toBe(clone.getStateDigest());
    },
  );
  it('keeps unobserved movement and events in transit out of both choices', () => {
    const build = (shift: boolean) => {
      const game = setup(district);
      if (shift) for (const u of game.formations.filter((f) => f.armyId === 1).slice(0, 2)) u.x += 12;
      const w = new BattleSimulation(game, false);
      if (shift)
        w.mission!.current.command!.dispatches.push({
          source: 0,
          post: 0,
          observed: 1,
          arrives: 80,
          cause: 'losses',
          strength: 3,
          losses: 1,
          eventTick: 1,
          x: 0,
          z: 5,
        });
      step(w, 20);
      expect(() => chainBoard(w, w.mission!.current, generalView(w, 0))).toThrow(/reports/);
      return read(w);
    };
    expect(build(true)).toEqual(build(false));
  });
  it('can run with zero available members or dispatch disabled without creating ghost orders', () => {
    const b = first();
    for (const u of b.units) u.available = false;
    expect(directivesFor(b)).toHaveLength(1);
    const { chain, plan } = planCommand(b, undefined, scripted);
    expect(chain.commanders.every((c) => !c.members.length)).toBe(true);
    expect(plan.assignments).toEqual([]);
    const s = setup(district),
      w = new BattleSimulation(s, false);
    const d = createGeneralDecisionState(s.mission!);
    d.dispatchEnabled = false;
    w.mission!.current.generalDecision = d;
    step(w, 20);
    expect(read(w).recipients.every((r) => !r.accepted)).toBe(true);
    expect(read(w).chain).toBeUndefined();
    expect(w.mission!.current.groups.some((g) => g.field?.order.issuer)).toBe(false);
  });
  it('preserves ownership across recovery and rejects duplicated or foreign units', () => {
    const game = setup();
    const w = new BattleSimulation(game, false);
    step(w, 420);
    const snap = w.captureSnapshot(),
      recovered = new BattleSimulation(game, false);
    recovered.resumeMission(snap);
    step(w, 620);
    step(recovered, 620);
    expect(recovered.getStateDigest()).toBe(w.getStateDigest());
    for (const id of [0, 4]) {
      const broken = structuredClone(snap);
      broken.mission!.generalDecision!.sides[0].chain!.commanders[0].members.push(id);
      expect(() => new BattleSimulation(game, false).resumeMission(broken)).toThrow(/chain of command/);
    }
  });
});
