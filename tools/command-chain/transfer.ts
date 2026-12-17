/** Measurement only. Follow the receiving command across local order revisions.
 * A reassignment can fail to produce any progress or even any movement.
 * All seats and all orders are left untouched. */
import assert from 'node:assert/strict';
import { zoneQuorum, type BattleSimulation } from '@battlelab/simulation-core';
import type { ArmyId } from '@battlelab/scenario-schema';
import { ready } from '../../packages/simulation-core/src/v3/assignment.js';

type End = 'finished' | 'reassigned' | 'unavailable' | 'left-post' | 'left-command';
export type TransferRecord = {
  id: string;
  tick: number;
  from: number;
  to: number;
  post: number;
  role: string;
  cause: string;
  directive: string;
  tactic: string;
  assignment: string;
  startInside: number;
  entry?: number;
  moved?: number;
  arrived?: number;
  leading?: number;
  revision?: number;
  startDistance: number;
  bestDistance: number;
  end: number;
  stop: End;
};
type Trace = { row: TransferRecord; x: number; z: number; residence: number; leading: number };
const tenth = (x: number) => Math.round(x * 10) / 10;
export class TransferLedger {
  readonly rows: TransferRecord[] = [];
  private readonly active = new Map<number, Trace>();
  readonly sizes: Record<number, number> = {};
  constructor(private readonly side: ArmyId) {}
  watch(w: BattleSimulation) {
    const state = w.mission!.current,
      score = state.score;
    const r = state.generalDecision?.sides[this.side];
    if (!r?.chain) return;
    const c = r.chain;
    const issued = r.lastReviewTick === w.tick;
    const close = (unit: number, reason: End) => {
      const trace = this.active.get(unit);
      if (!trace) return;
      trace.row.stop = reason;
      trace.row.end = w.tick;
      this.active.delete(unit);
    };
    if (issued) {
      for (const k of c.commanders) {
        const n = k.members.length;
        this.sizes[n] = (this.sizes[n] ?? 0) + 1;
      }
      for (const t of c.transfers) {
        if (t.from < 0) continue;
        const j = t.unit,
          f = w.formations[j],
          g = state.groups[j],
          o = g.field!.order;
        const owner = c.commanders[t.to],
          z = score.zones[g.post];
        assert(f.armyId === this.side && owner.members.includes(j) && t.from !== t.to);
        assert(
          z &&
            o.issuer?.slot === t.to &&
            o.tick === w.tick &&
            r.recipients.some((a) => a.groupIndex === j && a.accepted),
        );
        close(j, 'reassigned');
        const distance = tenth(Math.hypot(f.centroidX - z.x, f.centroidZ - z.z));
        const row: TransferRecord = {
          id: f.id,
          tick: w.tick,
          from: t.from,
          to: t.to,
          post: g.post,
          role: g.profile.role,
          cause: c.report?.cause ?? 'other',
          directive: c.directive,
          tactic: owner.tactic,
          assignment: o.method ?? o.task,
          startInside: g.field!.inside,
          startDistance: distance,
          bestDistance: distance,
          end: w.tick,
          stop: 'finished',
        };
        this.rows.push(row);
        this.active.set(j, { row, x: f.centroidX, z: f.centroidZ, residence: 0, leading: 0 });
      }
    }
    for (const [j, t] of this.active) {
      const a = t.row,
        g = state.groups[j],
        f = w.formations[j];
      if (!ready(f, g) || !g.released) {
        close(j, 'unavailable');
        continue;
      }
      if (!c.commanders[a.to]?.members.includes(j)) {
        close(j, 'left-command');
        continue;
      }
      if (g.post !== a.post) {
        close(j, 'left-post');
        continue;
      }
      a.end = w.tick;
      if (w.tick === a.tick) continue;
      if (g.assignedAt !== a.tick) a.revision ??= w.tick;
      const z = score.zones[a.post];
      if (Math.hypot(f.centroidX - t.x, f.centroidZ - t.z) >= 1) a.moved ??= w.tick;
      a.bestDistance = Math.min(a.bestDistance, tenth(Math.hypot(f.centroidX - z.x, f.centroidZ - z.z)));
      if (g.field!.inside > 0) a.entry ??= w.tick;
      const sustained =
        g.field!.inside >= Math.max(1, Math.min(zoneQuorum(score), Math.ceil(f.initialCount / 5)));
      t.residence = sustained ? t.residence + 1 : 0;
      t.leading = sustained && score.controlTicks && z.leader === this.side ? t.leading + 1 : 0;
      if (t.residence >= 20) a.arrived ??= w.tick;
      if (t.leading >= 20) a.leading ??= w.tick;
    }
  }
  summary(expected: number) {
    assert.equal(this.rows.length, expected, 'Missing a transfer in the outcome log');
    return { sizes: this.sizes, moves: this.rows };
  }
}

export function movement(records: TransferRecord[]) {
  const count = (test: (r: TransferRecord) => boolean) => records.filter(test).length;
  return {
    shifts: records.length,
    alreadyInside: count((t) => t.startInside > 0),
    moved: count((t) => !!t.moved),
    enteredFromOutside: count((t) => !t.startInside && !!t.entry),
    arrived: count((t) => !!t.arrived),
    arrivedFromOutside: count((t) => !t.startInside && !!t.arrived),
    arrivedBeforeRevision: count((t) => !!t.arrived && (!t.revision || t.arrived < t.revision)),
    leading: count((t) => !!t.leading),
    leadingFromOutside: count((t) => !t.startInside && !!t.leading),
    endedBeforeArrival: count((t) => !t.arrived && t.stop === 'finished'),
    reassignedBeforeArrival: count((t) => !t.arrived && t.stop === 'reassigned'),
    onReport: count((t) => t.cause !== 'other'),
    advancedTen: count((t) => Math.round(t.startDistance * 10) - Math.round(t.bestDistance * 10) >= 100),
  };
}
