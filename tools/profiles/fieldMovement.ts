import type { BattleSimulation } from '@battlelab/simulation-core';

/** Reviews refresh the target every half second. Follow the same surviving
 * people through an uninterrupted order within one withdrawal window. Count
 * progress along its original retreat direction, so a moving target or a
 * casualty changing the centroid cannot earn credit. */
interface Movement {
  until: number;
  order: 'guard' | 'join';
  tick: number;
  nx: number;
  nz: number;
  starts: Float32Array;
  counted: boolean;
}

export class FieldMovement {
  private readonly active = new Map<number, Movement>();
  readonly totals = { guardRuns: 0, guardsMoved: 0, restRuns: 0, restsMoved: 0 };
  readonly examples: {
    formation: string;
    order: string;
    from: number;
    to: number;
    people: number;
    meanMetres: number;
  }[] = [];

  sample(w: BattleSimulation) {
    for (const f of w.formations) {
      const i = f.index;
      const g = w.mission!.current.groups[i];
      const leg = g.field?.leg;
      if (
        g.lock ||
        f.isRouting ||
        !f.aliveCount ||
        !leg?.standUntil ||
        leg.expires <= w.tick ||
        leg.standUntil <= w.tick ||
        g.intent !== leg.intent ||
        (leg.intent !== 'guard' && leg.intent !== 'join')
      ) {
        this.active.delete(i);
        continue;
      }
      const guarded = leg.intent === 'guard';
      const last = this.active.get(i);
      const begin = f.startAgentIdx;
      if (!last || last.until !== leg.standUntil || last.order !== leg.intent) {
        const dx = leg.x - f.centroidX;
        const dz = leg.z - f.centroidZ;
        const gap = Math.hypot(dx, dz);
        if (gap < 1) {
          this.active.delete(i);
          continue;
        }
        this.active.set(i, {
          tick: w.tick,
          until: leg.standUntil,
          order: leg.intent,
          nx: dx / gap,
          nz: dz / gap,
          starts: w.kinematicsA.slice(begin * 4, (begin + f.initialCount) * 4),
          counted: false,
        });
        this.totals[guarded ? 'guardRuns' : 'restRuns']++;
      } else if (!last.counted) {
        let people = 0;
        let sum = 0;
        for (let j = 0; j < f.initialCount; j++) {
          if (w.hp[begin + j] <= 0) continue;
          people++;
          const k = (begin + j) * 4;
          sum +=
            (w.kinematicsA[k] - last.starts[j * 4]) * last.nx +
            (w.kinematicsA[k + 1] - last.starts[j * 4 + 1]) * last.nz;
        }
        if (!people || sum / people < 1) continue;
        this.totals[guarded ? 'guardsMoved' : 'restsMoved']++;
        last.counted = true;
        if (!this.examples.some((e) => e.order === g.intent)) {
          this.examples.push({
            formation: f.id,
            order: g.intent,
            from: last.tick,
            to: w.tick,
            people,
            meanMetres: sum / people,
          });
        }
      }
    }
  }
}
