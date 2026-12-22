import {
  ARCHER_HOLD_RULES,
  ARCHER_ONCE_RULES,
  ARCHER_REPEAT_RULES,
  isArcherTrial,
  type Equipment,
  type Mission,
} from '@battlelab/scenario-schema';
import type { Company, MissionState } from './state.js';
import type { Assignment } from './fieldState.js';
import type { BattleSimulation } from '../BattleSimulation.js';

// Per-formation overrides and the forced withdrawal are for offline controls only.
const study = Symbol('empty quiver study');
export interface ArcherStudy {
  formations?: readonly string[];
  /** Omit for the original correction. All alternatives are separate experiments. */
  mode?: 'hold' | 'contributing' | 'outside' | 'press-entry';
}
type StudyWorld = BattleSimulation & {
  [study]?: Readonly<ArcherStudy> & { completed?: ReadonlyMap<string, number> };
};

/** A fixed list isolates one or more formations for a causal comparison.
 * Stable formation IDs still select the same units after reordering the armies. */
export function enableEmptyQuiverClear(w: StudyWorld, { formations, mode = 'hold' }: ArcherStudy = {}) {
  if (isArcherTrial(w.scenario.mission?.commandRules)) throw Error('Fixed archer comparison rules');
  if (w.tick !== 0) throw Error('Choose study options before starting the simulation');
  if (formations?.some((id) => !w.formations.some((f) => f.id === id)))
    throw Error('Unknown formation in study');
  w[study] = Object.freeze({
    formations: formations && Object.freeze([...formations]),
    mode,
  });
}

const held: NonNullable<StudyWorld[typeof study]> = Object.freeze({ mode: 'hold' });
const push: NonNullable<StudyWorld[typeof study]> = Object.freeze({ mode: 'press-entry' });
function selected(w: StudyWorld) {
  const rules = w.scenario.mission?.commandRules;
  if (rules === ARCHER_HOLD_RULES) return held;
  if (rules === ARCHER_REPEAT_RULES || rules === ARCHER_ONCE_RULES) return push;
  return w[study];
}

export function isEmptyQuiverClearEnabled(w: StudyWorld) {
  const selection = selected(w);
  return !!selection && selection.formations?.length !== 0;
}

type ClearOrder = Pick<Assignment, 'task' | 'method' | 'issuer' | 'tick'>;
type ClearContext = {
  formation: string;
  contributing: boolean;
  zoneZ: number;
  order: ClearOrder;
  pressEntryTick?: number;
};

export function isPressOrder(order: ClearOrder) {
  return order.task === 'secure' && order.method === 'push' && order.issuer?.duty === 'press';
}

function activePush(g: Company) {
  const v = g.field;
  return !!v && v.gear.volley === 'bow' && !g.lock && isPressOrder(v.order);
}
function entered(g: Company) {
  return g.field!.inside >= Math.max(1, 0.62 * g.active);
}

/** Sample the same post-step observation as the independent study, before a
 * checkpoint is taken. Losing people or leaving the zone cannot renew an
 * already fulfilled order. Player control and new orders retire the record. */
export function recordPressEntry(s: MissionState) {
  for (const g of s.groups) {
    const v = g.field;
    if (!v) continue;
    if (activePush(g) && entered(g)) v.pressEntryTick = v.order.tick;
    else if (v.pressEntryTick !== undefined && (v.pressEntryTick !== v.order.tick || !activePush(g)))
      delete v.pressEntryTick;
  }
}

export function compatiblePressEntry(g: Company, rules: Mission['commandRules'], tick: number) {
  const v = g.field;
  if (!v) return true;
  if (rules !== ARCHER_ONCE_RULES || !activePush(g)) return v.pressEntryTick === undefined;
  if (v.pressEntryTick === undefined) return !entered(g);
  return (
    Number.isSafeInteger(v.pressEntryTick) &&
    v.pressEntryTick === v.order.tick &&
    v.pressEntryTick >= 20 &&
    v.pressEntryTick <= tick &&
    v.pressEntryTick % 100 === 20
  );
}

/** Forward-only experiment. A fulfilled push cannot send the same group
 * back in without a new order. The log belongs to this world and is never
 * added to normal saves. Always advance this particular study via step().
 * Observe only the group's assignment, active strength and own presence. */
export function firstEntryStudy(w: StudyWorld) {
  enableEmptyQuiverClear(w, { mode: 'press-entry' });
  const completed = new Map<string, number>();
  w[study] = Object.freeze({ ...w[study], completed });
  let tick = 0;
  const bows = w.formations.filter((f) => w.mission!.current.groups[f.index].field!.gear.volley === 'bow');
  function observe() {
    for (const f of bows) {
      const g = w.mission!.current.groups[f.index],
        v = g.field!;
      if (!g.lock && isPressOrder(v.order) && v.inside >= Math.max(1, 0.62 * g.active))
        completed.set(f.id, v.order.tick);
    }
  }
  return {
    step() {
      if (tick !== w.tick || w[study]?.completed !== completed)
        throw Error('This study must be played continuously from the start');
      w.step();
      tick = w.tick;
      observe();
    },
    reached(id: string) {
      return completed.get(id);
    },
  };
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
  const selection = selected(w);
  if (volley !== 'bow' || !selection) return target;
  if (selection.formations && (!context || !selection.formations.includes(context.formation))) return target;
  if (selection.mode !== 'hold') {
    if (!context) throw Error('This comparison needs a formation and its assigned objective');
    if (selection.mode === 'outside') {
      // Gemini Neon 24165c6. Move the formation center past the home edge.
      const ringOut = context.zoneZ + home * (zoneRadius + 8);
      return home > 0 ? Math.max(z, target, ringOut) : Math.min(z, target, ringOut);
    }
    const completed =
      w.scenario.mission?.commandRules === ARCHER_ONCE_RULES
        ? context.pressEntryTick
        : selection.completed?.get(context.formation);
    if (
      !context.contributing &&
      (selection.mode === 'contributing' || (isPressOrder(context.order) && completed !== context.order.tick))
    )
      return target;
  }
  return home > 0 ? Math.max(z, target) : Math.min(z, target);
}
