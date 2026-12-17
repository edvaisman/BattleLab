import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { createMission, PROFILE_MODES } from '@battlelab/scenario-schema';
import { LifecycleState, packIdentity } from '../packages/simulation-core/src/types.js';
import { SpatialGrid } from '../packages/simulation-core/src/spatialGrid.js';
import { loadGame } from '../apps/web/src/battleSetup.js';
import { fairGeneralView } from '../packages/simulation-core/src/v3/generalView.js';
import { chainBoard } from '../packages/simulation-core/src/v3/chain/board.js';
import { directivesFor } from '../packages/simulation-core/src/v3/chain/general.js';
import { breakCommitment, travel } from '../packages/simulation-core/src/v3/chain/staff.js';
import { listing } from '../tools/profiles/listing.js';

describe('Shared field corrections, scoped to profiles-v1', () => {
  it('counts eligible people before capping a mixed cell, retaining the raw limit for older games', () => {
    const g = new SpatialGrid(40, 40, 16);
    const ids = Uint32Array.from({ length: 16 }, (_, i) =>
      packIdentity(i < 8 ? 0 : 1, 0, 0, 0, LifecycleState.ALIVE),
    );
    g.rebuild(new Float32Array(64), ids, 16);
    function sample(filter?: Uint32Array) {
      const a: number[] = [];
      g.forEachInRadius(0, 0, 4, 2, 6, (i) => a.push(i), filter);
      return a;
    }
    expect(sample()).toEqual([0, 1, 2, 3, 4, 5]);
    expect(sample(ids)).toEqual([8, 9, 10, 11, 12, 13]);
  });
  it('separates coincident people using their stable team offset and preserves the old ordinary order', () => {
    function separate(reverse: boolean, revision: boolean) {
      const game = loadGame('neon_salt_plain_standard')!;
      game.seed = 15500000;
      if (revision) game.mission!.commandRules = 'profiles-v1';
      game.formations.sort((a, b) => (reverse ? -1 : 1) * (a.armyId - b.armyId));
      const w = new BattleSimulation(game, false);
      const start = w.formations.find((f) => !f.armyId)!.startAgentIdx * 4;
      w.kinematicsA.copyWithin(start + 4, start, start + 2);
      w.grid.rebuild(w.kinematicsA, w.identityPacked, w.agentCount, w.mission!.carried);
      w.step();
      return [...w.kinematicsA.slice(start, start + 8)];
    }
    const old = separate(false, false);
    expect(separate(true, false)).not.toEqual(old);
    expect(separate(true, true)).toEqual(old);
    expect(separate(false, true)).toEqual(old);
  });
  it('removes an observed order artifact on Valley Seals without silently repairing legacy replays', () => {
    const game = loadGame('neon_valley_seals')!;
    game.seed = 15000000;
    game.mission!.generals = ['fair', 'fair'];
    expect(listing(game, 510).first.sight).toEqual({ tick: 411, unit: 'cin_center' });
    game.mission!.commandRules = 'profiles-v1';
    expect(listing(game, 510).first).toEqual({});
  });
});
describe('Staff constraints', () => {
  it('offers every profile the same choices and suppresses physically impossible arrivals', () => {
    const game = createMission('ridge');
    const m = game.mission!;
    m.commandRules = 'profiles-v1';
    m.engine = 'command-v1';
    m.generals = ['balanced-v1', 'daring-v1'];
    const w = new BattleSimulation(game, false);
    while (w.tick < 19) w.step();
    const b = chainBoard(w, w.mission!.current, fairGeneralView(w, 0));
    b.v.tick = 20;
    const reserve = b.units.find((u) => u.heldBack)!;
    expect(reserve).toBeDefined();
    const ticks = travel(b, reserve, 0).ticks;
    expect(ticks).toBeGreaterThan(80);
    expect(travel(b, { ...reserve, energy: 0.28, stress: 0.3 }, 0).ticks).toBeGreaterThan(ticks);
    const choices = PROFILE_MODES.map((profile) => directivesFor({ ...b, profile }));
    const menu = (v: ReturnType<typeof directivesFor>) => v.map((p) => [p.id, p.focus, p.transfers]);
    expect(choices[0].some((d) => d.transfers.length > 0)).toBe(true);
    for (const plans of choices) expect(menu(plans)).toEqual(menu(choices[0]));
    const ranked = choices.map((ps) => ps.sort((a, b) => b.score - a.score)[0]);
    expect(new Set(ranked.map((p) => p.id + '/' + p.focus)).size).toBeGreaterThan(1);
    b.v.remaining = 50;
    for (const profile of PROFILE_MODES)
      expect(directivesFor({ ...b, profile }).every((d) => !d.transfers.length)).toBe(true);
  });
});

it('links an early about-face to the recipients of a change rather than unrelated fatigue', () => {
  const game = loadGame('v3_contested_ridge')!,
    w = new BattleSimulation(game, false);
  const b = chainBoard(w, w.mission!.current, fairGeneralView(w, 0));
  const u = b.units.find((u) => u.role === 'relay')!;
  const closing = { urgent: true, atRisk: true, winning: false, exposed: false, peril: false };
  expect(breakCommitment('protect', [u], closing)).toBe(false);
  expect(breakCommitment('protect', [u], { ...closing, lossSource: b.units[0].index })).toBe(false);
  expect(breakCommitment('protect', [u], { ...closing, lossSource: u.index })).toBe(true);
  expect(breakCommitment('protect', [u], { ...closing, exposed: true })).toBe(true);
  expect(breakCommitment('press', [u], closing)).toBe(true);
  expect(breakCommitment('protect', [{ ...u, energy: 0.26 }], closing)).toBe(true);
  expect(breakCommitment('protect', [{ ...u, stalled: true }], closing)).toBe(true);
});
