/** Follow the same formation through recovery regardless of commander changes.
 * Include quiet endings, interruptions and deaths. No contribution to decisions. */
import type { BattleSimulation } from '@battlelab/simulation-core';

type Interval = {
  i: number;
  id: string;
  side: number;
  from: number;
  end: number;
  ticks: number;
  underPressure: number;
  x: number;
  z: number;
  metres: number;
  initial: number;
  living: number;
  dealt: number;
  received: number;
  startDamage: number;
  startTaken: number;
  initialEnergy: number;
  energy: number;
  startStress: number;
  stress: number;
  exit?: string;
};

export class RecoveryLog {
  private active = new Map<number, Interval>();
  readonly spans: Interval[] = [];
  private finish(i: number, reason: string) {
    const a = this.active.get(i);
    if (!a) return;
    a.exit = reason;
    if (a.ticks >= 180) this.spans.push(a);
    this.active.delete(i);
  }
  step(w: BattleSimulation) {
    const groups = w.mission!.current.groups;
    for (const f of w.formations) {
      const i = f.index,
        g = groups[i],
        v = g.field!;
      if (g.intent !== 'recover' || !g.released || g.lock || f.isRouting || !f.aliveCount) {
        this.finish(
          i,
          !f.aliveCount
            ? 'lost'
            : f.isRouting
              ? 'routing'
              : g.lock
                ? 'manual'
                : !g.released
                  ? 'reserve'
                  : g.intent,
        );
        continue;
      }
      if (!this.active.has(i))
        this.active.set(i, {
          i,
          id: f.id,
          side: f.armyId,
          from: w.tick,
          end: w.tick,
          ticks: 0,
          underPressure: 0,
          x: f.centroidX,
          z: f.centroidZ,
          metres: 0,
          initial: f.aliveCount,
          living: f.aliveCount,
          dealt: 0,
          received: 0,
          startDamage: v.stats.damage,
          startTaken: v.stats.taken,
          initialEnergy: f.avgStamina,
          energy: f.avgStamina,
          startStress: v.stress,
          stress: v.stress,
        });
      const a = this.active.get(i)!;
      a.ticks++;
      a.end = w.tick;
      if (g.pressureUntil >= w.tick) a.underPressure++;
      a.living = f.aliveCount;
      a.dealt = v.stats.damage - a.startDamage;
      a.received = v.stats.taken - a.startTaken;
      a.metres = Math.hypot(f.centroidX - a.x, f.centroidZ - a.z);
      a.energy = f.avgStamina;
      a.stress = v.stress;
    }
  }
  complete() {
    for (const i of this.active.keys()) this.finish(i, 'finish');
    return this.spans;
  }
}
