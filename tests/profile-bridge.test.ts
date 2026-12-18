import { describe, it, expect } from 'vitest';
import {
  FIELD_RULES,
  FIRST_FIELD,
  PROFILE_RULES,
  profileGame,
  type ProfileRules,
} from '@battlelab/scenario-schema';
import { SurfaceType } from '@battlelab/terrain';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import { enableFieldSuite, protectCrossings } from '../packages/simulation-core/src/v3/fieldSuite.js';
import { retreatCoverTarget } from '../packages/simulation-core/src/v3/coverWithdrawal.js';
import { presetLink, readLaunch } from '../apps/web/src/missionLinks.js';
import { checkpoint, validCheckpoint } from '../apps/web/src/recovery.js';

function setup(rules: ProfileRules) {
  const game = profileGame('v3_mixed_crossing', 18110001)!;
  game.mission!.commandRules = rules;
  return game;
}

describe('Bridge discipline on the saved field', () => {
  it('keeps the original choices on v7 and blocks water targets and lateral bridge exits only on v8', async () => {
    const old = new BattleSimulation(setup(FIRST_FIELD), false);
    const current = new BattleSimulation(setup(FIELD_RULES), false);
    const t = old.terrain;
    const bridge = t.crossings.find((c) => c.isBridge)!;
    const probe = (w: BattleSimulation, x: number, z: number) =>
      retreatCoverTarget(w, { ...w.formations[1], centroidX: x, centroidZ: z }, 0);
    expect(t.getSurfaceAt(bridge.x, bridge.z)).toBe(SurfaceType.BRIDGE);
    expect(probe(old, bridge.x, bridge.z)).not.toBeNull();
    expect(probe(current, bridge.x, bridge.z)).toBeNull();
    const x = 48;
    const z = t.getRiverCenterZ(x) + t.riverHalfWidth + 1;
    const before = probe(old, x, z)!;
    expect(t.getSurfaceAt(before.x, before.z)).toBe(SurfaceType.DEEP_WATER);
    expect(probe(current, x, z)).toBeNull();
    expect(probe(current, x, t.getRiverCenterZ(x))).toBeNull();
    expect(probe(current, x, z + 60)).toEqual(probe(old, x, z + 60));
    expect(probe(current, x, z + 60)).not.toBeNull();
    for (const w of [old, current]) {
      const link = new URL(presetLink('https://example.test/', w.scenario)!);
      const copy = new BattleSimulation((await readLaunch(link))!, false);
      expect(copy.getStateDigest()).toBe(w.getStateDigest());
      expect(protectCrossings(copy)).toBe(w === current);
      enableFieldSuite(copy);
      expect(protectCrossings(copy)).toBe(w === current);
    }
  });

  it('continues an earlier Valley save on its own field version after the default has changed', async () => {
    const valley = profileGame('v4_wooded_valley')!;
    expect(valley.mission!.commandRules).toBe(FIELD_RULES);
    valley.mission!.commandRules = FIRST_FIELD;
    const original = new BattleSimulation(valley, false);
    while (original.tick < 122) original.step();
    const saved = structuredClone(checkpoint(original));
    expect(validCheckpoint(saved)).toBe(true);
    const copy = new BattleSimulation(saved.scenario, false);
    copy.resumeMission(saved.snapshot);
    const link = new URL(presetLink('https://example.test/', saved.scenario)!);
    expect((await readLaunch(link))!.mission!.commandRules).toBe(FIRST_FIELD);
    expect(protectCrossings(copy)).toBe(false);
    while (original.tick < 222) {
      copy.step();
      original.step();
    }
    expect(copy.getStateDigest()).toBe(original.getStateDigest());
  }, 60_000);

  it('repeats the same crossing exposure on opposite sides of the rule change', () => {
    const source = new BattleSimulation(setup(PROFILE_RULES), false);
    while (source.tick < 1581) source.step();
    const snapshot = source.captureSnapshot();
    const i = source.formations.findIndex((f) => f.id === 'side1_2');
    const losses = ([FIRST_FIELD, FIELD_RULES] as const).map((rules) => {
      const w = new BattleSimulation(setup(rules), false);
      w.resumeMission(structuredClone(snapshot));
      expect(digestState(w.captureSnapshot())).toBe(digestState(snapshot));
      while (w.tick < 2061) w.step();
      return source.formations[i].aliveCount - w.formations[i].aliveCount;
    });
    expect(losses).toEqual([32, 1]);
  }, 120_000);
});
