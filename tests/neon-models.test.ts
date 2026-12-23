import { describe, it, expect } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  FIELD_RULES,
  NEON_MODES,
  isNeon,
  parseScenarioJson,
  serializeScenario,
  validateScenario,
} from '@battlelab/scenario-schema';
import { digestState } from '../packages/simulation-core/src/digest.js';
import { neon } from '../packages/simulation-core/src/v3/chain/models.js';
import small from '../packages/simulation-core/src/v3/chain/models/small.json';
import { star } from '../packages/simulation-core/src/v3/chain/star.js';
import { policyFor } from '../packages/simulation-core/src/v3/chain/controller.js';
import { chainBoard } from '../packages/simulation-core/src/v3/chain/board.js';
import { fairGeneralView } from '../packages/simulation-core/src/v3/generalView.js';
import { directivesFor } from '../packages/simulation-core/src/v3/chain/general.js';
import { field, Exercise } from '../apps/web/src/desk/engine.js';
import { first, fromLink, url, type Setup } from '../apps/web/src/desk/rules.js';
import { readLaunch, presetLink } from '../apps/web/src/missionLinks.js';
import { loadGame } from '../apps/web/src/battleSetup.js';
import { setGenerals } from '../apps/web/src/profileSetup.js';
import fixture from '../benchmarks/v3/neon/parity.json';

const row = (n: number, offset: number) =>
  Array.from({ length: n }, (_, i) => (((i * 17 + offset * 31) % 129) - 64) / 64);
const input = (t: number) => ({
  context: row(32, 3 + t),
  groups: Array.from({ length: t + 1 }, (_, i) => row(40, 11 * t + i)),
  plans: Array.from({ length: 7 - t }, (_, i) => row(56, 13 * t + i)),
});
const delta = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));

describe('Neon command models', () => {
  it('matches independent NumPy paths with a changing menu and separate role bits', () => {
    for (const { mode, slot, steps } of fixture) {
      if (!isNeon(mode)) throw Error(mode);
      const net = neon[mode];
      let state = net.initial();
      for (const [t, expected] of steps.entries()) {
        const before = state.slice(),
          obs = input(t);
        const actual = net.infer(slot, obs, state);
        expect(delta(actual.logits, expected.logits)).toBeLessThan(1e-5);
        expect(delta(actual.memory, expected.memory)).toBeLessThan(1e-6);
        expect(actual.index).toEqual(expected.logits.indexOf(Math.max(...expected.logits)));
        net.infer(slot < 0 ? 2 : -1, obs);
        expect(net.infer(slot, obs, state)).toEqual(actual);
        expect(state).toEqual(before);
        state = actual.memory;
      }
    }
  });
  it('rejects bad weights, a wrong carry, an empty menu and nonfinite rows', () => {
    const wrong = structuredClone(small);
    wrong.tensors.W_g.offset++;
    expect(() => star(wrong, digestState(wrong))).toThrow();
    expect(() =>
      star({ ...small, weightsB64: '!' + small.weightsB64.slice(1) }, digestState(small)),
    ).toThrow();
    expect(() => star(small, 'other')).toThrow();
    const net = neon['neon-45-v1'];
    expect(() => net.infer(-1, input(0), [0])).toThrow();
    expect(() => net.infer(-1, { ...input(0), plans: [] })).toThrow();
    const bad = input(0);
    bad.groups[0][0] = NaN;
    expect(() => net.infer(-1, bad)).toThrow();
    const tied = input(1);
    tied.plans = [tied.plans[0], tied.plans[0]];
    expect(net.infer(1, tied).index).toBe(0);
  });
  it('offers identical fair options and preserves the exact pair on links and portable files', async () => {
    const base = loadGame(first.field)!;
    expect(base.mission!.generals!.some(isNeon)).toBe(false);
    const board = (w: BattleSimulation) => chainBoard(w, w.mission!.current, fairGeneralView(w, 0));
    const control = board(new BattleSimulation(field({ ...first, rival: 'balanced-v1' }), false));
    for (const [i, id] of NEON_MODES.entries()) {
      const g = structuredClone(base);
      setGenerals(g.mission!, id, NEON_MODES[(i + 1) % 3]);
      g.seed = first.seed;
      expect(g.mission!.commandRules).toBe(FIELD_RULES);
      const s = parseScenarioJson(serializeScenario(g)).value!;
      const link = new URL(presetLink('https://example.org/', s)!);
      expect(await readLaunch(link)).toEqual(s);
      link.searchParams.set('field', 'profiles-v4');
      await expect(readLaunch(link)).rejects.toThrow();
      const b = board(new BattleSimulation(s, false));
      expect(b.v.vision).toBe('fair-reports');
      expect(b).toEqual(control);
      expect(directivesFor(b)).toEqual(directivesFor(control));
      g.mission!.commandRules = 'profiles-v4';
      expect(validateScenario(g).ok).toBe(false);
    }
  });
  it('retains separate memories through recovery and rejects wrong size, model and nonfinite values', () => {
    const g = field({ ...first, team: 'neon-45-v1', rival: 'neon-113-v2' });
    g.mission!.orders = [{ tick: 20, group: 'side1_9', order: 'hold' }];
    const w = new BattleSimulation(g, false);
    while (w.tick < 120) w.step();
    const snap = w.captureSnapshot();
    const sides = snap.mission!.generalDecision!.sides;
    for (const side of [0, 1] as const) {
      const id = side ? 'neon-113-v2' : 'neon-45-v1',
        m = sides[side],
        c = m.chain!;
      expect(m.neuralFallback).toBe(false);
      expect(c.fingerprint).toBe(policyFor(id).fingerprint);
      expect(c.memory).toHaveLength(side ? 80 : 48);
      expect(c.commanders.some((p) => p.memory)).toBe(true);
      for (const p of c.commanders) if (p.updates) expect(p.memory).toHaveLength(side ? 80 : 48);
    }
    expect(sides[1].chain!.unavailable).toContain(18);
    expect(snap.mission!.groups[18].lock).toBe('hold');
    for (const which of ['size', 'wrong', 'nan', 'local', 'hole']) {
      const bad = structuredClone(snap);
      const q = bad.mission!.generalDecision!.sides[0].chain!;
      if (which === 'size') q.memory!.pop();
      if (which === 'local') q.commanders.find((c) => c.memory)!.memory!.pop();
      if (which === 'wrong') q.fingerprint = policyFor('neon-45-v2').fingerprint;
      if (which === 'nan') q.memory![0] = NaN;
      if (which === 'hole') delete q.memory![0];
      expect(() => new BattleSimulation(g, false).resumeMission(bad)).toThrow();
    }
    const restored = new BattleSimulation(g, false);
    restored.resumeMission(structuredClone(snap));
    while (w.tick < 222) {
      w.step();
      restored.step();
    }
    expect(restored.getStateDigest()).toBe(w.getStateDigest());
    expect(restored.mission!.current.groups[18].lock).toBe('hold');
  }, 60000);
  it('lets both armies use the selected brain and reproduces a player turn after undo', () => {
    const s: Setup = { ...first, team: 'neon-45-v2', rival: 'neon-113-v2', side: 1, start: 20 };
    const q = new URL(url(s), 'https://example.org/').search;
    expect(fromLink(q)).toEqual(s);
    expect(() => fromLink(q + '&team=neon-45-v1')).toThrow();
    expect(() => fromLink(q.replace('neon-45-v2', 'constructor'))).toThrow();
    expect(field(s).mission!.generals).toEqual([s.rival, s.team]);
    const practice = new Exercise(s);
    const a = practice.state();
    expect(JSON.stringify(a)).not.toMatch(/"memory"|"logits"|"snapshot"|"rng"|"enemyUnits"/);
    const b = practice.issue(a.version, 100);
    const restored = practice.undo(b.version);
    expect(restored.live).toEqual(a.live);
    const again = practice.issue(restored.version, 100);
    expect(again.live).toEqual(b.live);
    expect(again.last).toEqual(b.last);
  }, 60000);
});
