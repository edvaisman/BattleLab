/** External receipts. Nothing in these histories returns to a policy. */
import assert from 'node:assert/strict';
import { BattleSimulation, digestState } from '@battlelab/simulation-core';
import type { ArmyId } from '@battlelab/scenario-schema';

type Point = { positions: string; people: string; control: string };
type Change = {
  tick: number;
  unit: number;
  post: number;
  task: string;
  partner: number;
  method?: string;
  x: number;
  z: number;
};
export class History {
  readonly work: Change[][] = [[], []];
  readonly frames: Point[] = [];
  private last = '';
  observe(w: BattleSimulation) {
    const s = w.mission!.current;
    if (w.tick % 100 === 20)
      for (const side of [0, 1] as const) {
        const info = s.generalDecision!.sides[side];
        assert(info.vision === 'fair-reports' && !info.neuralFallback && info.lastReviewTick === w.tick);
        for (const a of info.recipients) {
          if (!a.accepted) continue;
          const q = s.groups[a.groupIndex],
            o = q.field!.order;
          assert(!q.lock && q.assignedAt === w.tick && w.formations[a.groupIndex].armyId === side);
          this.work[side].push({
            tick: w.tick,
            unit: a.groupIndex,
            post: a.post,
            task: a.task,
            method: o.method,
            partner: o.partner,
            x: q.goalX,
            z: q.goalZ,
          });
        }
      }
    if (w.tick === 1 || w.tick % 5 === 0)
      this.last = digestState(w.formations.map((f) => [f.centroidX, f.centroidZ]));
    this.frames.push({
      positions: this.last,
      people: w.formations.map((f) => f.aliveCount).join('/'),
      control: s.score.controlTicks!.join('/'),
    });
  }
  sign() {
    return {
      length: this.frames.length,
      body: digestState(this.frames),
      orders: this.work.map((rows) => digestState(rows)),
    };
  }
  review(tick: number) {
    return this.work.map((rows) => rows.filter((x) => x.tick === tick));
  }
}
export function difference(one: History, two: History, side: ArmyId) {
  function orders(s: number) {
    const a = one.work[s],
      b = two.work[s];
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) {
        const tick = Math.min(a[i]?.tick ?? Infinity, b[i]?.tick ?? Infinity);
        return tick > Math.min(one.frames.length, two.frames.length) ? null : tick;
      }
    }
    return null;
  }
  function physical(key: keyof Point) {
    for (let i = 0; i < Math.min(one.frames.length, two.frames.length); i++)
      if (one.frames[i][key] !== two.frames[i][key]) return i + 1;
    return null;
  }
  return {
    own: orders(side),
    reply: orders(1 - side),
    move: physical('positions'),
    troops: physical('people'),
    points: physical('control'),
  };
}

/** Same engine source as the owner scoreboard. A retreat to safety
 * reduces field strength without causing casualties. */
export function census(w: BattleSimulation, seat: ArmyId) {
  const result = w.getArmySummaries().map((a) => ({
    initial: a.initial,
    present: a.alive - a.withdrawn,
    casualties: a.casualties,
    withdrawn: a.withdrawn,
    routing: a.routing,
  }));
  return { own: result[seat], other: result[1 - seat] };
}
export function official(w: BattleSimulation, seat: ArmyId) {
  const { score } = w.mission!.current;
  assert(score.reason && [0, 1, 2].includes(w.winnerArmyId) && score.controlTicks);
  function count(side: number) {
    const units = w.formations.filter((f) => f.armyId === side);
    const initial = units.reduce((t, f) => t + f.initialCount, 0);
    const alive = units.reduce((t, f) => t + f.aliveCount, 0);
    return [initial, alive, initial - alive];
  }
  const [seatInitial, seatAlive, seatCasualties] = count(seat),
    [oppInitial, oppAlive, oppCasualties] = count(1 - seat);
  return {
    endTick: w.tick,
    winner: w.winnerArmyId,
    seatWon: w.winnerArmyId === 2 ? 0.5 : Number(w.winnerArmyId === seat),
    reason: score.reason,
    controlTicks: score.controlTicks.slice() as [number, number],
    seatInitial,
    seatAlive,
    seatCasualties,
    oppInitial,
    oppAlive,
    oppCasualties,
    finalDigest: w.getStateDigest(),
  };
}
export const rounded = (x: number) => Math.round(x * 10000) / 10000;
