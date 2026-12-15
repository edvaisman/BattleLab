import { it, expect } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation, AnimClipId, LifecycleState, withLifecycle } from '@battlelab/simulation-core';
import { MissionView } from '../packages/renderer/src/MissionView.js';
import { isArenaPulse } from '../packages/renderer/src/EffectsAndBanners.js';

it('tracks the actual objective on the slope, shows only active guards and removes the gate strip', () => {
  const w = new BattleSimulation(createMission('court'));
  const layer = new MissionView(w),
    m = w.mission!.spec;
  const position = layer.circle.geometry.attributes.position;
  for (let i = 1; i < position.count; i += 2) {
    const x = position.getX(i),
      z = position.getZ(i);
    expect(Math.hypot(x - m.x, z - m.z)).toBeCloseTo(m.radius, 4);
    expect(position.getY(i)).toBeCloseTo(w.terrain.getHeight(x, z) + 0.35, 3);
  }
  expect(layer.strip.count).toBe(10);
  w.mission!.current.groups[0].intent = 'guard';
  w.identityPacked[0] = withLifecycle(w.identityPacked[0], LifecycleState.DEAD);
  w.animLive[0] = AnimClipId.FALL;
  w.terrain.damageFortification(4, w.terrain.fortifications[4].maxHp);
  w.tick = 1;
  layer.update(w, 1, 12);
  expect(layer.strip.count).toBe(0);
  expect(layer.guards.count).toBe(5);
  expect(isArenaPulse(w, 0)).toBe(true);
  const before = w.getStateDigest();
  layer.update(w, 1, 100);
  expect(layer.guards.count).toBe(0);
  expect(w.getStateDigest()).toBe(before);
  layer.dispose();
});

it('batches all actual block and vehicle visuals and preserves the roster in both variants', () => {
  for (const large of [false, true]) {
    const w = new BattleSimulation(createMission('district', { large }));
    const layer = new MissionView(w);
    expect(layer.platforms).toBe(large ? 120 : 60);
    expect(layer.buildings.count).toBe(w.terrain.blocks.length * 12);
    expect(layer.transports.count).toBe(8 * layer.platforms);
    expect(layer.people).toBe(large ? 4000 : 2000);
    const pose = layer.transports.matrix.clone();
    for (let i = 0; i < layer.platforms; i++) {
      layer.transports.getMatrixAt(i * 8, pose);
      expect(pose.elements.every(Number.isFinite)).toBe(true);
    }
    expect(layer.group.children.length).toBe(6);
    layer.dispose();
  }
});
