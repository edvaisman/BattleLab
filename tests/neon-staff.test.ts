import { describe, it, expect } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import {
  FIELD_RULES,
  MIXED_MODES,
  parseScenarioJson,
  serializeScenario,
  validateScenario,
  profileGame,
} from '@battlelab/scenario-schema';
import { chainBoard } from '../packages/simulation-core/src/v3/chain/board.js';
import { fairGeneralView } from '../packages/simulation-core/src/v3/generalView.js';
import { policyFor, modelAt } from '../packages/simulation-core/src/v3/chain/controller.js';
import { scripted } from '../packages/simulation-core/src/v3/chain/review.js';
import { field, Exercise } from '../apps/web/src/desk/engine.js';
import { first, fromLink, url, type Setup } from '../apps/web/src/desk/rules.js';
import { readLaunch, presetLink } from '../apps/web/src/missionLinks.js';
import { preferenceHint, setGenerals } from '../apps/web/src/profileSetup.js';

const [firstHQ, secondHQ] = MIXED_MODES;
const setup: Setup = { ...first, team: firstHQ, rival: secondHQ, side: 0, start: 20 };

describe('Separate General and field model assignments', () => {
  it('opts in to a fixed pair with an unchanged reports view and field rules', async () => {
    const game = profileGame('v4_supply_lines', 67110001)!;
    expect(game.mission!.generals).not.toContain(firstHQ);
    const baseline = structuredClone(game);
    setGenerals(baseline.mission!, 'balanced-v1', 'balanced-v1');
    const ordinary = new BattleSimulation(baseline, false);
    const board = (w: BattleSimulation) => chainBoard(w, w.mission!.current, fairGeneralView(w, 0));
    setGenerals(game.mission!, firstHQ, secondHQ);
    expect(game.mission!.commandRules).toBe(FIELD_RULES);
    const parsed = parseScenarioJson(serializeScenario(game)).value!;
    expect(parsed.mission!.generals).toEqual(MIXED_MODES);
    const link = new URL(presetLink('https://example.org/', parsed)!);
    expect(await readLaunch(link)).toEqual(parsed);
    link.searchParams.delete('field');
    await expect(readLaunch(link)).rejects.toThrow();
    link.searchParams.set('field', FIELD_RULES);
    link.searchParams.set('generals', firstHQ + '.mix-113-pair-v2');
    await expect(readLaunch(link)).rejects.toThrow();
    const mixed = new BattleSimulation(parsed, false);
    expect(board(mixed).v.vision).toBe('fair-reports');
    expect(board(mixed)).toEqual(board(ordinary));
    game.mission!.commandRules = 'profiles-v7';
    expect(validateScenario(game).ok).toBe(false);
    expect(preferenceHint(firstHQ)).toMatch(/original trained General.*Neon 113K commanders/);
    expect(preferenceHint(secondHQ)).toMatch(/Neon 113K General.*original trained commanders/);
  });

  it('runs each role through the exact frozen network on real legal menus, including prior state', () => {
    const game = field(setup);
    const samples = new Set<string>();
    const w = new BattleSimulation(game, false, undefined, undefined, {
      fingerprint: 'test-consult',
      pick: (...args) => {
        const [b, slot] = args;
        const team = MIXED_MODES[b.v.side];
        const stock = slot < 0 === (b.v.side === 0);
        const desired = stock ? 'neural-v2' : 'neon-113-v2';
        expect(modelAt(team, slot)).toBe(desired);
        const policy = policyFor(team);
        expect(policy).not.toBe(scripted);
        const actual = policy.pick(...args);
        expect(actual).toEqual(policyFor(desired).pick(...args));
        samples.add([b.v.side, slot < 0, !!args[5]].join('/'));
        return actual;
      },
    });
    // Quiet reviews with only one legal option do not run either actor.
    while (w.tick < 1620 && samples.size < 8) w.step();
    expect([...samples].sort()).toEqual([
      '0/false/false',
      '0/false/true',
      '0/true/false',
      '0/true/true',
      '1/false/false',
      '1/false/true',
      '1/true/false',
      '1/true/true',
    ]);
  });

  it('preserves a manual hold and role-specific precision on resume and rejects swapped staff', () => {
    const game = field(setup);
    game.mission!.orders = [{ tick: 20, group: 'side1_9', order: 'hold' }];
    const replay = () => new BattleSimulation(parseScenarioJson(serializeScenario(game)).value!, false);
    const w = replay();
    while (w.tick < 120) w.step();
    const snap = w.captureSnapshot();
    for (const side of [0, 1] as const) {
      const record = snap.mission!.generalDecision!.sides[side];
      const chain = record.chain!;
      expect(record.neuralFallback).toBe(false);
      expect(chain.fingerprint).toBe(policyFor(MIXED_MODES[side]).fingerprint);
      expect(chain.memory).toHaveLength(side ? 80 : 40);
      const memories = chain.commanders.filter((c) => c.memory).map((c) => c.memory!);
      expect(memories.length).toBeGreaterThan(1);
      expect(new Set(memories).size).toBe(memories.length);
      for (const m of memories) expect(m).toHaveLength(side ? 24 : 80);
    }
    expect(snap.mission!.groups[18].lock).toBe('hold');
    const restored = replay();
    restored.resumeMission(structuredClone(snap));
    for (const which of ['hq', 'field', 'wrong', 'nan', 'round-hq', 'round-field']) {
      const bad = structuredClone(snap);
      const sides = bad.mission!.generalDecision!.sides;
      const a = sides[0].chain!,
        b = sides[1].chain!;
      if (which === 'hq') a.memory = b.memory;
      if (which === 'field')
        b.commanders.find((c) => c.memory)!.memory = a.commanders.find((c) => c.memory)!.memory;
      if (which === 'wrong') a.fingerprint = b.fingerprint;
      if (which === 'nan') b.memory![0] = NaN;
      if (which === 'round-hq') a.memory![0] = 1e-9;
      if (which === 'round-field') b.commanders.find((c) => c.memory)!.memory![0] = 1e-9;
      expect(() => replay().resumeMission(bad)).toThrow();
    }
    while (w.tick < 222) {
      w.step();
      restored.step();
    }
    expect(restored.getStateDigest()).toBe(w.getStateDigest());
    expect(restored.mission!.current.groups[18].lock).toBe('hold');
  });

  it('restores the two team selections and the same accepted orders on command desk undo', () => {
    expect(fromLink(new URL(url(setup), 'https://example.org').search)).toEqual(setup);
    const exercise = new Exercise(setup);
    const start = exercise.state();
    const before = exercise.issue(start.version, 100);
    const undo = exercise.undo(before.version);
    expect(undo.live).toEqual(start.live);
    const again = exercise.issue(undo.version, 100);
    expect(again.live).toEqual(before.live);
    expect(again.last).toEqual(before.last);
    expect(JSON.stringify(again)).not.toMatch(/"memory"|"logits"|"snapshot"|"rng"|"enemyUnits"/);
  });
});
