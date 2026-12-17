import { describe, it, expect } from 'vitest';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { parseScenarioJson, serializeScenario, validateScenario } from '@battlelab/scenario-schema';
import { loadGame } from '../apps/web/src/battleSetup.js';
import { readLaunch, missionLink } from '../apps/web/src/missionLinks.js';
import { policyFor, loadCommand } from '../packages/simulation-core/src/v3/chain/controller.js';
import { fairGeneralView } from '../packages/simulation-core/src/v3/generalView.js';
import { chainBoard } from '../packages/simulation-core/src/v3/chain/board.js';
import { tacticsFor } from '../packages/simulation-core/src/v3/chain/commander.js';
import { directivesFor } from '../packages/simulation-core/src/v3/chain/general.js';
import { observe } from '../packages/simulation-core/src/v3/chain/features.js';
import {
  parseBundle,
  initial,
  infer,
  council,
  ARMY,
  COMMAND,
} from '../packages/simulation-core/src/v3/chain/network.js';
import { scripted, type Council } from '../packages/simulation-core/src/v3/chain/review.js';
import raw from '../packages/simulation-core/src/v3/chain/weights.json';

function game(id = 'neon_salt_plain_standard') {
  const s = loadGame(id)!;
  s.seed = 16480000;
  s.mission!.generals = ['neural-v2', 'neural-v2'];
  return s;
}
function to(w: BattleSimulation, t: number) {
  while (w.tick < t && w.winnerArmyId < 0) w.step();
  expect(w.tick).toBe(t);
  return w.mission!.current.generalDecision?.sides;
}
const deployed = parseBundle(raw);

describe('Two frozen policies in the deployed command path', () => {
  it('loads only a complete, correctly shaped pair and does not change defaults', async () => {
    expect(loadGame('v3_district')!.mission!.generals).toEqual(['fair', 'fair']);
    const s = game('v3_district');
    s.mission!.generals = ['command-rules', 'neural-v2'];
    expect(parseScenarioJson(serializeScenario(s)).value!.mission!.generals).toEqual(s.mission!.generals);
    expect(
      (await readLaunch(new URL(await missionLink('https://example.test/', s))))!.mission!.generals,
    ).toEqual(s.mission!.generals);
    expect(validateScenario({ ...s, mission: { ...s.mission, engine: undefined } }).ok).toBe(false);
    expect(policyFor('neural-v2').fingerprint).toBe(digestState(raw));
    expect(policyFor('command-rules')).toBe(scripted);
    const corrupt = structuredClone(deployed);
    corrupt.commander.actor[1] = NaN;
    expect(loadCommand(corrupt)).toBeUndefined();
    expect(loadCommand({ ...raw, commander: raw.general })).toBeUndefined();
    expect(loadCommand({ ...raw, general: undefined })).toBeUndefined();
    expect(loadCommand({ ...raw, version: 1 })).toBeUndefined();
    expect(Object.values(raw.general).flat().length).toBe(32243);
    expect(Object.values(raw.commander).flat().length).toBe(13587);
  });
  it('rebuilds private memories from a portable replay, checkpoint, and rewind', () => {
    const s = game(),
      w = new BattleSimulation(s);
    // Tick zero is a setup, and is replayed from the portable scenario.
    expect(() => new BattleSimulation(s).resumeMission(w.captureSnapshot())).toThrow(/mission checkpoint/);
    to(w, 19);
    const early = w.captureSnapshot();
    const first = to(w, 20)!;
    const states = new Set<number[]>();
    for (const r of first) {
      expect(r.neuralFallback).toBe(false);
      expect(r.vision).toBe('fair-reports');
      expect(r.chain!.memory).toHaveLength(ARMY);
      states.add(r.chain!.memory!);
      for (const c of r.chain!.commanders) {
        expect(c.memory).toHaveLength(COMMAND);
        states.add(c.memory!);
      }
    }
    expect(states.size).toBe(6);
    to(w, 410);
    const saved = w.captureSnapshot();
    to(w, 785);
    const digest = w.getStateDigest();
    w.seek(410);
    w.seek(785);
    expect(w.getStateDigest()).toBe(digest);
    const copy = parseScenarioJson(serializeScenario(s)).value!;
    for (const snap of [early, saved, null]) {
      const fresh = new BattleSimulation(copy);
      if (snap) fresh.resumeMission(snap);
      to(fresh, 785);
      expect(fresh.getStateDigest()).toBe(digest);
    }
  });
  it.each([0, 1] as const)('bounds the effect of a dated report on both actor outputs at seat %i', (side) => {
    const w = new BattleSimulation(game(), false);
    const c = to(w, 120)![side].chain!;
    const state = w.mission!.current;
    const local = c.commanders.find((k) => k.members.length)!;
    const signal = (age: number, delay = 0) => ({
      army: side,
      source: local.members[0],
      post: 0,
      tick: w.tick - age,
      received: w.tick + delay,
      x: 10,
      z: -19,
    });
    const read = () => {
      const b = chainBoard(w, state, fairGeneralView(w, side), c);
      // Probe both candidate functions on the same decision state, even
      // if the runtime would skip a slot with only one legal alternative.
      const units = b.units.filter((u) => local.members.includes(u.index));
      const general = observe(b, -1, 'continue', b.units, directivesFor(b));
      const commander = observe(
        b,
        local.slot,
        local.duty,
        units,
        tacticsFor(b, local.slot, local.duty, units, new Set()),
      );
      return [infer(deployed, -1, general, c.memory!), infer(deployed, local.slot, commander, local.memory!)];
    };
    state.reports[side] = null;
    const clean = read();
    const enemy = w.formations.find((f) => f.armyId !== side)!;
    enemy.centroidX += 55;
    enemy.centroidZ -= 13;
    state.groups[enemy.index].tokens = 0;
    state.generalDecision!.sides[side === 0 ? 1 : 0].chain!.memory!.fill(1);
    expect(read()).toEqual(clean);
    state.reports[side] = signal(15, 1);
    expect(read()).toEqual(clean);
    state.reports[side] = signal(120);
    expect(read()).toEqual(clean);
    state.reports[side] = signal(119);
    for (const [i, actor] of read().entries()) {
      expect(actor.memory).not.toEqual(clean[i].memory);
      expect(actor.logits).not.toEqual(clean[i].logits);
    }
  });
  it('rejects stale weights, missing state, impossible authority and foreign memories', () => {
    const s = game(),
      w = new BattleSimulation(s, false);
    to(w, 20);
    const snapshot = w.captureSnapshot();
    type Record = NonNullable<ReturnType<typeof to>>[number];
    for (const corrupt of [
      (r: Record) => delete r.chain!.memory,
      (r: Record) => (r.chain!.fingerprint = 'stale'),
      (r: Record) => (r.chain!.updates = 99),
      (r: Record) => (r.chain!.commanders[0].memory = Array(COMMAND).fill(1.01)),
      (r: Record) => (r.chain!.commanders[0].memory = Array(ARMY).fill(0)),
      (r: Record) => delete r.chain!.commanders[0].memory,
      (r: Record) => (r.chain!.commanders[0].duty = 'search'),
      (r: Record) => (r.chain!.commanders[0].accepted = 100),
      (r: Record) => (r.neuralMemory = Array(16).fill(0)),
      (r: Record) => (r.neuralFallback = true),
    ]) {
      const snap = structuredClone(snapshot);
      corrupt(snap.mission!.generalDecision!.sides[0]);
      expect(() => new BattleSimulation(s).resumeMission(snap)).toThrow(/chain of command/);
    }
    const old = structuredClone(s);
    old.mission!.generals = ['command-rules', 'neural-v2'];
    expect(() => new BattleSimulation(old).resumeMission(snapshot)).toThrow(/chain of command/);
  });
  it('rejects self-links, conflicting authority and a forged order history without equating a roster to live availability', () => {
    const s = game('v3_district');
    s.mission!.generals = ['command-rules', 'command-rules'];
    const w = new BattleSimulation(s, false);
    const [a] = to(w, 20)!;
    expect(a.chain!.transfers.length).toBeGreaterThan(0);
    const snap = w.captureSnapshot();
    const i = a.recipients.at(-1)!.groupIndex;
    const alternate = (snap.mission!.groups[i].field!.order.issuer!.slot + 1) % a.chain!.commanders.length;
    const reject = (edit: (m: NonNullable<typeof snap.mission>) => void) => {
      const altered = structuredClone(snap);
      edit(altered.mission!);
      expect(() => new BattleSimulation(s, false).resumeMission(altered)).toThrow(/chain of command/);
    };
    reject((m) => {
      m.groups[i].field!.order.partner = i;
    });
    reject((m) => {
      m.groups[i].lock = 'hold';
    });
    reject((m) => {
      m.groups[i].field!.order.issuer!.slot = alternate;
    });
    reject((m) => {
      m.generalDecision!.sides[0].chain!.lastOrders.at(-1)!.groupId = 'missing';
    });
    reject((m) => {
      m.generalDecision!.sides[0].chain!.lastOrders.at(-1)!.tick = 19;
    });
    reject((m) => {
      m.generalDecision!.sides[0].chain!.transfers[0].reserveSince = 20;
    });
    reject((m) => {
      m.generalDecision!.sides[0].chain!.transfers[0].from = alternate;
    });
    reject((m) => {
      m.generalDecision!.sides[0].chain!.lastOrders.at(-1)!.reason = 'forged';
    });
    reject((m) => {
      m.generalDecision!.sides[0].chain!.focus = 0;
    });
    const recovered = new BattleSimulation(s, false);
    recovered.resumeMission(structuredClone(snap));
    expect(w.getStateDigest()).toBe(recovered.getStateDigest());
  });
  it('matches the offline actor bitwise and is equivariant to reordering legal proposals', () => {
    const s = game();
    s.mission!.generals = ['neural-v2', 'fair'];
    const live = new BattleSimulation(s, false);
    const trained = council(raw);
    const counters = [0, 0];
    const checked: Council = {
      fingerprint: trained.fingerprint,
      pick(b, k, duty, units, options, old) {
        const h = old ?? initial(k),
          input = observe(b, k, duty, units, options);
        const y = trained.pick(b, k, duty, units, options, old);
        const reverse = infer(
          deployed,
          k,
          { context: input.context, groups: input.groups.reverse(), plans: input.plans.reverse() },
          h,
        );
        expect(reverse.memory).toEqual(y.memory);
        expect(reverse.logits.reverse()).toEqual(y.logits);
        counters[Number(k >= 0)]++;
        return y;
      },
    };
    const offline = new BattleSimulation(s, false, undefined, undefined, checked);
    to(live, 821);
    to(offline, 821);
    expect(counters.every((n) => n > 1)).toBe(true);
    expect(live.getStateDigest()).toBe(offline.getStateDigest());
  });
  it.each(['free', 'release'] as const)(
    'plays the identical game as the benchmark without injecting a policy for %s',
    async (opening) => {
      const { match } = await import('../tools/command-chain/duel.js');
      const trial = {
        id: 'neon_long_orchard_clearing',
        seed: 16400001,
        candidate: 'neural-v2',
        opponent: 'fair',
        opening,
      } as const;
      const frozen = council(deployed);
      expect(() => match(trial, 0, frozen)).toThrow(/without controller injection/);
      const { digest: deployedHash, ...online } = match(trial, 0);
      const { digest: injectedHash, ...simulated } = match({ ...trial, candidate: 'both' }, 0, frozen);
      // The controller names and the offline fingerprint enter the world
      // digest. Physical orders, scores, decisions and outcomes must agree.
      expect(deployedHash).not.toBe(injectedHash);
      expect(online).toEqual(simulated);
    },
  );

  it('releases no locked groups and respects later overrides after reloading', () => {
    const s = game('v3_district');
    s.mission!.orders = [
      { tick: 20, order: 'hold', group: 'side0_17' },
      { tick: 25, order: 'hold', group: 'side1_2' },
    ];
    const w = new BattleSimulation(s, false);
    const sides = to(w, 25)!;
    const i = w.formations.findIndex((f) => f.id === 'side0_17');
    expect(sides[0].chain!.unavailable).toContain(i);
    const recovered = new BattleSimulation(s, false);
    recovered.resumeMission(w.captureSnapshot());
    to(w, 120);
    to(recovered, 120);
    expect(w.getStateDigest()).toBe(recovered.getStateDigest());
    for (const order of s.mission!.orders) {
      const f = w.formations.find((f) => f.id === order.group)!;
      expect(sides[f.armyId].chain!.unavailable).toContain(f.index);
      expect(w.mission!.current.groups[f.index].lock).toBe('hold');
      expect(w.mission!.current.groups[f.index].field!.order.issuer).toBeUndefined();
    }
  });
});
