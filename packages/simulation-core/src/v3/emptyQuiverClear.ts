import type { Equipment } from '@battlelab/scenario-schema';
import type { Assignment } from './fieldState.js';
import type { BattleSimulation } from '../BattleSimulation.js';

// Offline comparison only. Each simulation owns its choice. Neither the save
// nor the scenario can switch an ordinary game to these experimental rules.
const study = Symbol('empty quiver study');
export interface ArcherStudy {
  formations?: readonly string[];
  /** Omit for the original correction. All alternatives are separate experiments. */
  mode?: 'hold' | 'contributing' | 'outside' | 'press-entry';
}
type StudyWorld = BattleSimulation & { [study]?: Readonly<ArcherStudy> };

/** A fixed list isolates one or more formations for a causal comparison.
 * Stable formation IDs still select the same units after reordering the armies. */
export function enableEmptyQuiverClear(w: StudyWorld, { formations, mode = 'hold' }: ArcherStudy = {}) {
  if (w.tick !== 0) throw Error('Choose study options before starting the simulation');
  if (formations?.some((id) => !w.formations.some((f) => f.id === id)))
    throw Error('Unknown formation in study');
  w[study] = Object.freeze({
    formations: formations && Object.freeze([...formations]),
    mode,
  });
}

export function isEmptyQuiverClearEnabled(w: StudyWorld) {
  const selection = w[study];
  return !!selection && selection.formations?.length !== 0;
}

type ClearOrder = Pick<Assignment, 'task' | 'method' | 'issuer'>;
type ClearContext = {
  formation: string;
  contributing: boolean;
  zoneZ: number;
  order: ClearOrder;
};

export function isPressOrder(order: ClearOrder) {
  return order.task === 'secure' && order.method === 'push' && order.issuer?.duty === 'press';
}

/** The support point can be far ahead of a bow formation that has spent
 * its arrows. Leave its lateral destination and any retreat intact. */
export function emptyQuiverClearZ(
  w: StudyWorld,
  volley: Equipment['volley'],
  z: number,
  anchorZ: number,
  home: number,
  zoneRadius: number,
  context?: ClearContext,
): number {
  const target = anchorZ + home * Math.min(12, zoneRadius * 0.25);
  const selection = w[study];
  if (volley !== 'bow' || !selection) return target;
  if (selection.formations && (!context || !selection.formations.includes(context.formation))) return target;
  if (selection.mode !== 'hold') {
    if (!context) throw Error('This comparison needs a formation and its assigned objective');
    if (selection.mode === 'outside') {
      // Gemini Neon 24165c6. Move the formation center past the home edge.
      const ringOut = context.zoneZ + home * (zoneRadius + 8);
      return home > 0 ? Math.max(z, target, ringOut) : Math.min(z, target, ringOut);
    }
    if (!context.contributing && (selection.mode === 'contributing' || isPressOrder(context.order)))
      return target;
  }
  return home > 0 ? Math.max(z, target) : Math.min(z, target);
}
