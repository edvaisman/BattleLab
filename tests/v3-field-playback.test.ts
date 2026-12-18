import { expect, it } from 'vitest';
import { DisplayMotion } from '@battlelab/renderer';
import { profileGame } from '@battlelab/scenario-schema';
import { BattleSimulation, FIXED_DT, LifecycleState, withLifecycle } from '@battlelab/simulation-core';
import { applyFrame, encode, Playback, type Frame } from '../apps/web/src/playback.js';

it('keeps moving soldiers, formation counts and arrow trails on the same Valley frame across a rewind', () => {
  const game = profileGame('v4_wooded_valley', 18120000)!;
  const view = new BattleSimulation(game, false);
  const motion = new DisplayMotion(view);
  let start!: Frame;
  const backend = new Playback((frame) => (start = structuredClone(frame)));
  try {
    backend.command({ type: 'init', scenario: game, generation: 1, budget: 16 << 20 });
  } finally {
    backend.dispose();
  }
  applyFrame(view, start, true, motion);
  const live = new BattleSimulation(game, false);
  const oldX = view.kinematicsA[0];
  const n = view.formations[0].initialCount;
  expect(view.agentCount).toBe(3000);

  // A frame between formation reviews. Decode the new identity and position
  // before recounting, but interpolate from the previous displayed position.
  for (let i = 0; i < 3; i++) live.step();
  live.kinematicsA[0] = oldX + 3;
  live.identityPacked[1] = withLifecycle(live.identityPacked[1], LifecycleState.ROUTING);
  live.identityPacked[2] = withLifecycle(live.identityPacked[2], LifecycleState.DEAD);
  live.projCount = 1;
  live.projPos.set([8, 2, 9]);
  live.projVel.set([20, 0, 0]);
  live.projFlags[0] = 3;
  live.projMeta.set([3 * FIXED_DT, 1, 0, 17]);
  const current = structuredClone(start);
  current.tick = live.tick;
  current.trails = true;
  current.projectiles = live.projCount;
  current.bytes = encode(live, current.buffer, live.tick, true);
  applyFrame(view, current, false, motion);
  expect(view.prevPose[0]).toBe(oldX);
  expect(view.kinematicsA[0]).toBe(live.kinematicsA[0]);
  expect(view.formations[0]).toMatchObject({ aliveCount: n - 1, routingCount: 1 });
  let sum = 0;
  for (let i = 0; i < n; i++) if (i !== 2) sum += live.kinematicsA[4 * i];
  expect(motion.centers[0].toX).toBeCloseTo(sum / (n - 1), 6);
  expect(view.projPos[0]).toBe(8);
  expect(view.projPrev[0]).toBeCloseTo(8 - 3 * FIXED_DT * 20);
  expect(view.projFlags[0]).toBe(3);
  expect(view.projMeta[3]).toBe(17);

  applyFrame(view, start, true, motion);
  expect(view.tick).toBe(0);
  expect(view.prevPose[0]).toBe(oldX);
  expect(view.kinematicsA[0]).toBe(oldX);
  expect(motion.centers[0].fromX).toBe(motion.centers[0].toX);
  expect(view.formations[0]).toMatchObject({ aliveCount: n, routingCount: 0 });
  expect(view.projCount).toBe(0);
});
