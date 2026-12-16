import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  ladderSizes,
  parseScenarioJson,
  serializeScenario,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { blockAt } from '@battlelab/terrain';
import { missionLink, readLaunch } from '../apps/web/src/missionLinks';
import { bellstone, referenceCases, squadNames } from '../tools/v3-panel/bellstone-fixture';
import { runBellstone } from '../tools/v3-panel/bellstone-run';

function normalized(s: ScenarioV1, change: 'district' | 'drill' | 'trees') {
  const copy = structuredClone(s);
  copy.id = copy.name = '';
  if (change === 'district') copy.mission!.district = false;
  else if (change === 'trees') copy.terrain.forestDensity = 0;
  else for (const f of copy.formations) if (f.armyId === 1) delete f.drill;
  return copy;
}

it('loads each reference JSON with the same command rules via import and a private share fragment', async () => {
  for (const [size, variant] of referenceCases) {
    const s = bellstone(size, variant);
    const saved = readFileSync('content/scenarios/bellstone/' + s.id + '.battlelab.json', 'utf8');
    expect(parseScenarioJson(saved).value).toEqual(s);
    expect(s.mission).toMatchObject({
      engine: 'command-v1',
      kind: 'hold',
      seconds: 1200,
      sustain: 30,
      orders: [],
    });
    const url = new URL(await missionLink('https://example.org/?mission=court', s));
    expect(url.search).toBe('');
    expect(url.hash.startsWith('#battle=')).toBe(true);
    expect(serializeScenario((await readLaunch(url, true))!)).toBe(serializeScenario(s));
  }
});

it('changes only tree density in the woodland comparison and distinguishes it from a solid obstruction', () => {
  const grove = bellstone(40, 'grove'),
    cleared = bellstone(40, 'clearing');
  expect(normalized(grove, 'trees')).toEqual(normalized(cleared, 'trees'));
  const forest = runBellstone(grove),
    plain = runBellstone(cleared);
  expect(forest.squads.some((s) => s.woodlandSamples > 0)).toBe(true);
  expect(plain.squads.every((s) => s.woodlandSamples === 0)).toBe(true);
  expect([...forest.squads, ...plain.squads].every((s) => s.blockedSamples === 0)).toBe(true);
});

it('isolates the building switch and the Marine drill in separate matched games', () => {
  for (const count of [40, ...ladderSizes] as const) {
    expect(normalized(bellstone(count), 'district')).toEqual(
      normalized(bellstone(count, 'open'), 'district'),
    );
  }
  expect(normalized(bellstone(), 'drill')).toEqual(normalized(bellstone(1000, 'flexible'), 'drill'));
  expect(normalized(bellstone(250, 'arrival'), 'drill')).toEqual(
    normalized(bellstone(250, 'arrival-flexible'), 'drill'),
  );
});

it('keeps the forty and each full row intact, with clear individual starts and no displaced spawns', () => {
  let previous: ScenarioV1['formations'] = [];
  for (const count of [40, ...ladderSizes] as const) {
    const s = bellstone(count);
    const w = new BattleSimulation(s, false);
    const open = new BattleSimulation(bellstone(count, 'open'), false);
    expect(w.terrain.blocks).toHaveLength(24);
    expect(open.terrain.blocks).toHaveLength(0);
    expect(w.agentCount).toBe(count + 40);
    expect(s.formations.slice(0, 4)).toEqual(bellstone(40).formations.slice(0, 4));
    expect(s.formations.slice(0, previous.length)).toEqual(previous);
    if (count >= 1000) previous = s.formations;
    const groups = w.mission!.current.groups;
    expect(groups.slice(0, 4).map((g) => g.tokens)).toEqual([240, 240, 240, 240]);
    expect(s.formations.slice(0, 4).map((f) => f.name)).toEqual(squadNames.map((n) => n + ' squad'));
    if (count !== 40) {
      const visitors = s.formations.filter((f) => f.armyId === 0);
      expect(visitors.every((f) => f.unitType === 'cavalry')).toBe(true);
      expect(visitors.filter((f) => f.rider === 'warden').reduce((n, f) => n + f.count, 0)).toBe(count * 0.3);
    }
    // Compare against the open board as spawn resolution can silently push
    // an invalid placement out of a building before the first tick.
    expect(Buffer.from(w.kinematicsA.buffer).equals(Buffer.from(open.kinematicsA.buffer))).toBe(true);
    const boxes = w.formations.map((f) => {
      const box = {
        left: Infinity,
        right: -Infinity,
        near: Infinity,
        far: -Infinity,
      };
      for (let i = f.startAgentIdx; i < f.startAgentIdx + f.initialCount; i++) {
        const x = w.kinematicsA[i * 4],
          z = w.kinematicsA[i * 4 + 1],
          r = w.kinematicsB[i * 4 + 2];
        if (
          blockAt(w.terrain.blocks, x, z, r) ||
          Math.abs(x) + r >= w.terrain.halfW - 8 ||
          Math.abs(z) + r >= w.terrain.halfD - 8
        )
          throw Error('Invalid start for ' + s.id + ' person ' + i);
        box.left = Math.min(box.left, x - r);
        box.right = Math.max(box.right, x + r);
        box.near = Math.min(box.near, z - r);
        box.far = Math.max(box.far, z + r);
      }
      return box;
    });
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(i + 1)) {
        if (a.left < b.right && b.left < a.right && a.near < b.far && b.near < a.far)
          throw Error(s.id + ' has overlapping groups near ' + i);
      }
  }
});

it('observes real launches, separate obstruction samples and an active paired movement comparison', () => {
  const town = runBellstone(bellstone()),
    field = runBellstone(bellstone(1000, 'open'));
  for (const game of [town, field]) {
    expect(game.reason).toBeTruthy();
    for (const squad of game.squads) {
      expect(squad.launches).toBeGreaterThan(0);
      expect(squad.spent).toBe(squad.launches);
      expect(squad.spent).toBeLessThanOrEqual(squad.budget);
    }
  }
  expect(town.squads.some((s) => s.blockedSamples > 0)).toBe(true);
  expect(field.squads.every((s) => s.blockedSamples === 0)).toBe(true);
  const pairs = runBellstone(bellstone(250, 'arrival'));
  const flexible = runBellstone(bellstone(250, 'arrival-flexible'));
  for (const game of [pairs, flexible]) {
    expect(game.squads.every((s) => s.movedFive === 10 && s.entered === 10)).toBe(true);
  }
  expect(pairs.squads.every((s) => s.paired > 0)).toBe(true);
  expect(flexible.squads.every((s) => s.paired === 0)).toBe(true);
}, 60000);

it('restores a peer game during a live flight and reproduces the observed end state', () => {
  const s = bellstone(40);
  const w = new BattleSimulation(s, false);
  while (!w.projCount && w.tick < 2000 && w.winnerArmyId === -1) w.step();
  expect(w.projCount).toBeGreaterThan(0);
  const restored = new BattleSimulation(s, false);
  restored.restoreSnapshot(w.captureSnapshot());
  while (restored.winnerArmyId < 0 && restored.tick < 24000) restored.step();
  const run = runBellstone(s);
  expect(run.firstVisitorLaunchTick).not.toBeNull();
  expect(run.digest).toBe(restored.getStateDigest());
});
