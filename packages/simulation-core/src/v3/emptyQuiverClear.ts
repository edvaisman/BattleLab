import type { Equipment } from '@battlelab/scenario-schema';
import type { BattleSimulation } from '../BattleSimulation.js';

// Offline comparison only. Each simulation owns its choice. Neither the save
// nor the scenario can switch an ordinary game to these experimental rules.
const study = Symbol('empty quiver study');
type StudyWorld = BattleSimulation & { [study]?: true };

export function enableEmptyQuiverClear(w: StudyWorld) {
  if (w.tick !== 0) throw Error('Choose study options before starting the simulation');
  w[study] = true;
}

export function isEmptyQuiverClearEnabled(w: StudyWorld) {
  return w[study] === true;
}

/** The support point can be far ahead of a bow formation that has spent
 * its arrows. Leave its lateral destination and any retreat intact. */
export function emptyQuiverClearZ(
  w: BattleSimulation,
  volley: Equipment['volley'],
  z: number,
  anchorZ: number,
  home: number,
  zoneRadius: number,
): number {
  const target = anchorZ + home * Math.min(12, zoneRadius * 0.25);
  if (volley !== 'bow' || !isEmptyQuiverClearEnabled(w)) return target;
  return home > 0 ? Math.max(z, target) : Math.min(z, target);
}
