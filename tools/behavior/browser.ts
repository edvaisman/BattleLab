import { getPresetById, UNIT_CATALOG } from '@battlelab/scenario-schema';
import { BattleSimulation, FIXED_DT } from '@battlelab/simulation-core';
import { SurfaceType } from '@battlelab/terrain';
import { followCorridor } from '../../packages/simulation-core/src/corridor.js';
import type { Intent, Match, Pose } from './policy.js';

// The released game has no external order sink. Two instance-specific seams
// let the common rulebook own orders and tags, with no edits to shipped code.
// BattleSimulation.step still owns all 20 Hz integration, drag, formation
// turns, crowd separation, obstacles, member slots, fatigue and the spatial grid.
export class BrowserArena {
  readonly sim: BattleSimulation;
  constructor(readonly game: Match) {
    const s = getPresetById('hilltop_siege')!;
    s.seed = game.seed;
    s.terrain = { ...s.terrain, size: 'small', forestDensity: 0 };
    s.formations = game.groups.map((g, i) => {
      const foot = g.role === 'guard';
      const unitType = foot ? 'light_infantry' : 'cavalry';
      return {
        id: 'group' + i,
        name: g.role,
        armyId: g.side as 0 | 1,
        count: g.size,
        unitType,
        shape: 'line',
        stance: 'hold',
        x: g.homeX / 10,
        z: g.homeZ / 10,
        tempo: (foot ? 4 : 6.5) / UNIT_CATALOG[unitType].speed,
        facing: g.side === 0 ? Math.PI : 0,
      };
    });
    const sim = (this.sim = new BattleSimulation(s, false));
    sim['movement'].plan = () => {};
    sim.grid.findNearestEnemy = () => -1;
    const t = sim.terrain;
    t.heights.fill(10);
    t.surfaces.fill(SurfaceType.GRASS);
    t.enclosure!.rearZ = -118;
    for (const segment of t.fortifications) {
      const w = game.walls[segment.id],
        horizontal = w.w > w.d;
      const x = w.x / 10,
        z = w.z / 10,
        dx = horizontal ? w.w / 20 : 0,
        dz = horizontal ? 0 : w.d / 20;
      Object.assign(segment, {
        centerX: x,
        centerZ: z,
        x0: x - dx,
        x1: x + dx,
        z0: z - dz,
        z1: z + dz,
        baseY: 10,
        length: 2 * (dx + dz),
        thickness: 4,
      });
      if ((game.mode === 'open' && segment.face === 'front') || (segment.isGate && !game.unlock))
        t.damageFortification(segment.id, segment.maxHp);
    }
    // Override the authored deployment jitter by the common saved layout.
    for (const f of sim.formations) {
      const g = game.groups[f.index],
        sign = g.side === 0 ? -1 : 1;
      f.anchorX = f.centroidX = g.homeX / 10;
      f.anchorZ = f.centroidZ = g.homeZ / 10;
      f.cols = f.colsEff = 3;
      f.width = 9.9;
      f.depth = 7.2;
      for (let k = 0; k < f.initialCount; k++) {
        const i = f.startAgentIdx + k,
          a = game.actors[i];
        f.slotLocalX[k] = (a.dx * sign) / 10;
        f.slotLocalZ[k] = (a.dz * sign) / 10;
        sim.kinematicsA.set([a.x / 10, a.z / 10, 0, 0], 4 * i);
        sim.kinematicsB.set([10, f.facing, 0.75, g.role === 'guard' ? 4 : 6.5], 4 * i);
      }
    }
  }

  sample(): Pose[] {
    const sim = this.sim;
    return this.game.actors.map((_, i) => {
      const angle = sim.kinematicsB[4 * i + 1];
      // V2.1 provides no native sight query. The common observer must do
      // all filtering here, where Recoil also supplies a coarse mask.
      return {
        x: Math.round(sim.kinematicsA[i * 4] * 10),
        z: Math.round(sim.kinematicsA[i * 4 + 1] * 10),
        fx: Math.round(Math.sin(angle) * 100),
        fz: Math.round(Math.cos(angle) * 100),
        seen: true,
      };
    });
  }

  advance(intents: Intent[], tick: number) {
    const sim = this.sim,
      t = sim.terrain;
    if (tick === this.game.unlock && this.game.unlock > 0) t.damageFortification(4, t.fortifications[4].hp);
    for (let step = 0; step < 4; step++) {
      for (const f of sim.formations) {
        const m = f.movement,
          order = intents[f.index],
          x = order.x / 10,
          z = order.z / 10;
        const speed = this.game.groups[f.index].role === 'guard' ? 4 : 6.5;
        if (x !== m.goalX || z !== m.goalZ || (step === 0 && tick === this.game.unlock)) {
          m.traceTick = -1;
          m.trace = [];
          m.goalX = x;
          m.goalZ = z;
        }
        const distance = Math.hypot(x - f.anchorX, z - f.anchorZ);
        if (distance < 2.2) {
          m.trace = [];
          m.desiredBreadth = 1;
          m.nextX = x;
          m.nextZ = z;
        } else if (m.traceTick === -1 || m.trace.length > 0) {
          m.phase = 'advance';
          followCorridor(t, f, x, z, sim.tick);
        }
        const dx = m.nextX - f.anchorX,
          dz = m.nextZ - f.anchorZ;
        m.speed = Math.hypot(dx, dz) > 0.1 ? speed : 0;
        if (m.speed) f.targetFacing = Math.atan2(dx, dz);
      }
      sim.step(FIXED_DT, false);
      if (
        sim.winnerArmyId !== -1 ||
        sim.projCount !== 0 ||
        sim.recentEvents.length ||
        sim.formations.some((f) => f.isRouting || f.engagedCount > 0 || f.aliveCount !== f.initialCount)
      )
        throw Error('An unrelated release rule intervened in the court');
    }
  }
}
