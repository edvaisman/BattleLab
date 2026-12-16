import { createRequire } from 'node:module';
import { expect, it } from 'vitest';
import { createMission } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { DisplayMotion } from '@battlelab/renderer';
import { Crowd } from '../packages/renderer/src/Crowd';
import { MissionView } from '../packages/renderer/src/MissionView';

const { PerspectiveCamera, Matrix4 }: typeof import('three') = createRequire(
  new URL('../packages/renderer/package.json', import.meta.url),
)('three');

it('preserves both teams’ badge identities, interpolates them, and hides them on a fallback', () => {
  const s = createMission('relay', { opponent: 'peer' });
  s.mission!.engine = 'command-v1';
  const w = new BattleSimulation(s, false);
  const view = new DisplayMotion(w),
    crowd = new Crowd();
  const camera = new PerspectiveCamera(60, 1, 0.2, 1200);
  camera.position.set(0, 220, 10);
  camera.lookAt(0, 0, 0);
  const sync = () => crowd.sync(w, camera, 1, 'balanced', false, view);
  crowd.setAppearanceCast('marine_platoon');
  crowd.load(w, true);
  sync();
  const marks = crowd.squadMarkers.group;
  expect(marks.children).toHaveLength(8);
  expect(marks.children[0].name).toMatch(/chevron/);
  expect(marks.children[4].name).toMatch(/chevron/);
  const second = marks.children[1];
  expect(second.name).toMatch(/bars/);
  const before = second.position.clone();
  const original = w.formations[0].aliveCount;
  w.formations[0].aliveCount = 0;
  view.centers[1].x += 3;
  view.cut++;
  sync();
  expect(marks.children[0].visible).toBe(false);
  expect(second.name).toMatch(/bars/);
  expect(second.position.x - before.x).toBeCloseTo(3);
  crowd.setBadgesVisible(false);
  expect(marks.visible).toBe(false);
  w.formations[0].aliveCount = original;
  crowd.setBadgesVisible(true);
  sync();
  expect(marks.children[0].visible).toBe(true);
  crowd.load(w, false);
  sync();
  expect(marks.visible).toBe(false);
  crowd.dispose();
});

it('restores the current cart pose after playback with substitute boxes, even when paused', () => {
  for (const id of ['junction', 'district'] as const) {
    const w = new BattleSimulation(createMission(id), false);
    const v = new MissionView(w);
    const kit = (v.cartKit ?? v.periodCartKit)!;
    const c = w.mission!.current.groups.find((g) => g.crews.length)!.crews[0];
    const before = new Matrix4(),
      after = new Matrix4();
    kit.wheels.getMatrixAt(0, before);
    v.setTransportFallback(true);
    c.x += 4;
    w.tick++;
    v.update(w, 1, 25);
    v.setTransportFallback(false);
    kit.wheels.getMatrixAt(0, after);
    expect(kit.group.visible).toBe(true);
    expect(after.elements[12] - before.elements[12]).toBeCloseTo(4);
    v.dispose();
  }
});
