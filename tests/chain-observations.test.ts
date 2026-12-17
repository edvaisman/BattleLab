import { describe, expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { loadGame } from '../apps/web/src/battleSetup.js';
import { fairGeneralView } from '../packages/simulation-core/src/v3/generalView.js';
import { chainBoard } from '../packages/simulation-core/src/v3/chain/board.js';
import { directivesFor } from '../packages/simulation-core/src/v3/chain/general.js';
import { tacticsFor } from '../packages/simulation-core/src/v3/chain/commander.js';
import { observe, CONTEXT, PLAN, GROUP } from '../packages/simulation-core/src/v3/chain/features.js';
import { initial, COMMAND, ARMY } from '../packages/simulation-core/src/v3/chain/network.js';

function first(seat: 0 | 1, shift: boolean) {
  const game = loadGame('v3_district')!;
  if (shift) for (const f of game.formations.filter((f) => f.armyId !== seat).slice(0, 2)) f.x += 12;
  const w = new BattleSimulation(game, false);
  while (w.tick < 19) w.step();
  const s = w.mission!.current;
  const i = w.formations.find((f) => f.armyId === seat)!.index;
  if (shift)
    s.command!.dispatches.push({
      source: i,
      post: 0,
      observed: 1,
      arrives: 40,
      cause: 'losses',
      strength: 1,
      losses: 3,
      eventTick: 1,
      x: 2,
      z: 5,
    });
  const v = fairGeneralView(w, seat);
  v.tick = 20;
  return chainBoard(w, s, v);
}

const army = (b: ReturnType<typeof first>) => observe(b, -1, 'continue', b.units, directivesFor(b));
function local(b: ReturnType<typeof first>) {
  const units = b.units.filter((u) => u.sector === 0 && !u.heldBack);
  return observe(b, 0, 'protect', units, tacticsFor(b, 0, 'protect', units, new Set()));
}

describe('Information available to both command networks', () => {
  it.each([0, 1] as const)('filters unseen shifts and future reports at seat %i', (seat) => {
    const a = first(seat, false),
      b = first(seat, true);
    expect(army(b)).toEqual(army(a));
    expect(local(b)).toEqual(local(a));
    for (const obs of [army(a), local(a)]) {
      expect(obs.context).toHaveLength(CONTEXT);
      expect(obs.groups.every((g) => g.length === GROUP)).toBe(true);
      expect(obs.plans.length).toBeGreaterThan(1);
      expect(obs.plans.every((p) => p.length === PLAN)).toBe(true);
      expect(
        [...obs.groups.flat(), ...obs.plans.flat(), ...obs.context].every(
          (x) => Number.isFinite(x) && Math.abs(x) <= 1,
        ),
      ).toBe(true);
    }
    expect(army(a).groups).toHaveLength(20);
    expect(local(a).groups).toHaveLength(4);
    const member = a.units.find((u) => u.sector === 0 && !u.heldBack)!;
    a.v.dispatches.push({
      source: member.index,
      post: 0,
      observed: 1,
      arrives: 19,
      cause: 'losses',
      strength: 1,
      losses: 3,
      eventTick: 1,
      x: 2,
      z: 5,
    });
    expect(army(a)).not.toEqual(army(b));
    expect(local(a)).not.toEqual(local(b));
  });
  it('keeps other commands’ private capabilities and dispatches out of the local features', () => {
    const b = first(0, false),
      before = local(b),
      all = army(b);
    const other = b.units.find((u) => !u.heldBack && u.sector === 1)!;
    other.energy = 0;
    other.mounted = !other.mounted;
    b.v.dispatches.push({
      source: other.index,
      post: 1,
      observed: 1,
      arrives: 19,
      cause: 'pressure',
      strength: 7,
      losses: 0,
      eventTick: 1,
      x: 2,
      z: 5,
    });
    expect(army(b)).not.toEqual(all);
    expect(local(b)).toEqual(before);
    const own = b.units.find((u) => u.sector === 0 && !u.heldBack)!;
    own.shield = !own.shield;
    expect(local(b).groups).not.toEqual(before.groups);
  });
  it('excludes scripted ranks and identifiers and allocates private recurrent states', () => {
    const b = first(1, false),
      p = directivesFor(b);
    const read = () => observe(b, -1, 'continue', b.units, p);
    const obs = read();
    for (const d of p) {
      d.score += 999;
      d.goal = 'redacted';
    }
    b.v.side = 0;
    expect(read()).toEqual(obs);
    expect(initial(-1)).toHaveLength(ARMY);
    const h = initial(1);
    h[2] = 1;
    expect(initial(0)).toHaveLength(COMMAND);
    expect(initial(1)[2]).toBe(0);
  });
});
