import { equipment, type FormationPlacement, type Equipment } from '@battlelab/scenario-schema';
import type { Company, MissionState } from './state.js';
import type { Intent } from './policy.js';

export type Task = 'secure' | 'support' | 'wing' | 'reserve' | 'relieve' | 'rally';
export const taskNames: Record<Task, string> = {
  secure: 'Take ground',
  support: 'Support',
  wing: 'Turn the line',
  reserve: 'Reserve',
  relieve: 'Relieve',
  rally: 'Regroup behind support',
};

export interface Situation {
  source: number;
  observed: number;
  arrives: number;
  x: number;
  z: number;
  post: number;
  cause: 'losses' | 'pressure' | 'blocked' | 'empty' | 'withdrawal' | 'partner' | 'deadline';
  strength: number;
  losses: number;
  eventTick: number;
}

export interface Assignment {
  task: Task;
  partner: number;
  x: number;
  z: number;
  tick: number;
  reason: string;
}

export interface FieldGroup {
  gear: Equipment;
  order: Assignment;
  staging: { x: number; z: number } | null;
  /** Observations are values only. No target IDs for the movement solver. */
  front: { x: number; z: number; span: number; count: number; firing: boolean; distance: number } | null;
  /** Current short movement leg, updated only on a scheduled group review. */
  leg: { x: number; z: number; facing: number; intent: Intent; expires: number } | null;
  stress: number;
  inside: number;
  lastImpact: number;
  lossTick: number;
  reported: number;
  nextReport: number;
  shotsAt: number;
  chargeStart: number;
  hitsAtCommit: number;
  lastCycle: number;
  /** Forward translation of seven adjacent sections of a line. */
  sections: number[];
  normal: number | null;
  handedOver: boolean;
  reliefArrived: number;
  supportAt: number;
  coveredAt: number;
  clearLeg: { x: number; z: number; until: number } | null;
  movingPair: number;
  urgent: boolean;
  aim: { x: number; z: number }[];
  stats: {
    contacts: number;
    deflected: number;
    damage: number;
    taken: number;
    charges: number;
    shocks: number;
    braced: number;
    recoveries: number;
    harrying: number;
    turns: number;
    paired: number;
    supported: number;
    suppressed: number;
    changes: number;
    redirected: number;
    lastAction: number;
    edgeMoves: number;
    reshaped: number;
  };
}
export interface FieldEvent {
  tick: number;
  group: number;
  kind: 'plan' | 'observe' | 'act' | 'effect' | 'setback' | 'revision' | 'tactic';
  text: string;
  member?: number;
  counterpart?: number;
}
export interface Headquarters {
  dispatches: Situation[];
  lastChange: [number, number];
  changes: [number, number];
  latest: [Situation | null, Situation | null];
  history: FieldEvent[];
}
export function headquarters(): Headquarters {
  return { dispatches: [], lastChange: [-1000, -1000], changes: [0, 0], latest: [null, null], history: [] };
}

export function createFieldGroup(f: FormationPlacement, g: Company): FieldGroup {
  return {
    gear: equipment(f),
    order: { task: 'reserve', partner: -1, x: g.goalX, z: g.goalZ, tick: 0, reason: 'Waiting for command' },
    front: null,
    leg: null,
    staging: null,
    stress: 0,
    inside: 0,
    lastImpact: -1,
    lossTick: -1,
    reported: 0,
    nextReport: 0,
    shotsAt: -1000,
    chargeStart: -1,
    hitsAtCommit: 0,
    lastCycle: -1,
    sections: [0, 0, 0, 0, 0, 0, 0],
    normal: null,
    handedOver: false,
    reliefArrived: -1,
    supportAt: -1,
    coveredAt: -1,
    clearLeg: null,
    movingPair: 0,
    urgent: false,
    aim: [],
    stats: {
      contacts: 0,
      deflected: 0,
      damage: 0,
      taken: 0,
      charges: 0,
      shocks: 0,
      braced: 0,
      recoveries: 0,
      harrying: 0,
      turns: 0,
      paired: 0,
      supported: 0,
      suppressed: 0,
      changes: 0,
      redirected: 0,
      lastAction: -1,
      edgeMoves: 0,
      reshaped: 0,
    },
  };
}

/** Bounded spectator history. Controllers must never read this. */
export function note(
  s: MissionState,
  tick: number,
  group: number,
  kind: FieldEvent['kind'],
  text: string,
  member?: number,
  counterpart?: number,
) {
  const h = s.command!.history;
  if (h.length >= 48) h.shift();
  h.push({
    tick,
    group,
    kind,
    text,
    ...(member === undefined ? {} : { member }),
    ...(counterpart === undefined ? {} : { counterpart }),
  });
}
