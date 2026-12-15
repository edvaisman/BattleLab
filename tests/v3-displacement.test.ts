import { describe, it, expect } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { createMission } from '@battlelab/scenario-schema';
import { BattlefieldTerrain } from '@battlelab/terrain';

describe('continuous motion at openings', () => {
  it('retains longitudinal progress when the side of the opening is touched', () => {
    const t = new BattlefieldTerrain(createMission('grand').terrain);
    t.damageFortification(4, t.fortifications[4].maxHp);
    // Replay the displacement observed at tick 3615 of the first Grand run.
    const prevX = -28.75,
      prevZ = -18.06,
      r = 0.54;
    const old = t.resolveObstacles(-28.86, -18.03, r, prevZ, prevX);
    expect(Math.hypot(old.x - prevX, old.z - prevZ)).toBeGreaterThan(4);
    const now = t.resolveObstacles(-28.86, -18.03, r, prevZ, prevX, true);
    expect(now.hitObstacle).toBe(true);
    expect(now.x).toBeCloseTo(t.fortifications[4].x0 + r + 0.25);
    expect(now.z).toBeCloseTo(-18.03);
    for (const side of [-1, 1]) {
      for (let a = -39; a <= 39; a++) {
        const z = t.fortLineZ + a * 0.1;
        const pt = t.resolveObstacles(side * 28.86, z + 0.03, r, z, side * 28.75, true);
        expect(Math.hypot(pt.x - side * 28.75, pt.z - z)).toBeLessThan(0.12);
        expect(t.barrierTime(side * 28.75, z, pt.x, pt.z)).toBe(Infinity);
      }
    }
  });
  it('still resolves the broad face and both ends of a vertical segment', () => {
    const t = new BattlefieldTerrain(createMission('grand').terrain);
    const gate = t.fortifications[4],
      z = gate.centerZ + gate.thickness / 2 + 0.8;
    const pt = t.resolveObstacles(0.18, z - 0.11, 0.5, z, 0, true);
    expect(pt.z).toBeCloseTo(z - 0.05);
    expect(pt.x).toBeCloseTo(0.18);
    const wall = t.fortifications.filter((w) => w.face === 'east');
    const through = wall[2];
    t.damageFortification(through.id, through.maxHp);
    for (const side of [-1, 1]) {
      const before = through.centerZ + side * (through.length * 0.5 - 0.86);
      const after = t.resolveObstacles(
        through.centerX,
        before + side * 0.14,
        0.6,
        before,
        through.centerX + 0.1,
        true,
      );
      expect(after.x).toBeCloseTo(through.centerX);
      expect(after.z).toBeCloseTo(before + side * 0.01);
    }
  });
  it('bounds simultaneous correction in a dense occupied cell', () => {
    const scene = createMission('district', { district: 'village' });
    const w = new BattleSimulation(scene, false);
    for (let i = 0; i < 16; i++) {
      w.kinematicsA[i * 4] = i === 0 ? 0 : 0.01;
      w.kinematicsA[i * 4 + 1] = 118;
    }
    w.step();
    for (let i = 0; i < 16; i++) {
      expect(
        Math.hypot(
          w.prevPose[4 * i] - w.kinematicsA[4 * i],
          w.prevPose[4 * i + 1] - w.kinematicsA[4 * i + 1],
        ),
      ).toBeLessThan(0.3);
    }
  });
});
