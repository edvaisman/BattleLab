import type { Mission, ArmyId, FormationPlacement, Directive } from '@battlelab/scenario-schema';
import { profile, type Intent, type Profile } from './policy.js';
import { newScore, type Pair } from './objective.js';
import { schedule } from './schedule.js';

export interface Contact {
  group: number;
  tick: number;
  x: number;
  z: number;
  seen: boolean;
  signal: boolean;
  mounted?: boolean;
  firstSeen?: number;
  movingAwayUntil?: number;
}
export interface Crew {
  first: number; // four existing members, including a driver and a reserve
  active: number;
  x: number;
  z: number;
  angle: number;
  speed: number;
  ready: number;
  stalled: number;
  /** Station assignments are local offsets. The seat references a person ID. */
  operator: number;
  driver: number;
  passenger: number;
  boardAfter: number;
  availableAt: number;
  stopped: boolean;
  assisted: boolean;
  uses: number;
}
export interface Company {
  field?: import('./fieldState.js').FieldGroup;
  rally?: import('./rally.js').RallyState;
  profile: Profile;
  homeX: number;
  homeZ: number;
  goalX: number;
  goalZ: number;
  intent: Intent;
  reason: string;
  since: number;
  until: number;
  lock: Directive | null;
  released: boolean;
  release: {
    tick: number;
    cause: 'scheduled' | 'report' | 'relief';
    source: number;
    observed: number;
    received: number;
  } | null;
  riding: boolean;
  contact: Contact | null;
  pressureUntil: number;
  pressureSince: number;
  panelReady: number;
  strain: number;
  readyAt: number;
  tokens: number;
  active: number;
  lane: number;
  drift: number;
  stateChanges: number;
  orders: number;
  post: number;
  /** Observed physical presence, separate from the assigned ward. */
  presence?: { ward: number; since: number };
  /** Dense courtyard assignment and a friendly post taken over, if any. */
  courtyard: boolean;
  covering: number;
  /** A failed position and an optional short-lived route around other groups. */
  retry: { x: number; z: number; n: number; via: { x: number; z: number } | null; until: number } | null;
  assignedAt: number;
  reassignments: number;
  lastX: number;
  lastZ: number;
  progressAt: number;
  stuck: boolean;
  crowded: number;
  /** Friendly group pacing our approach, or -1 if this group may enter. */
  preceding: number;
  reformAfter: number;
  compactUntil: number;
  shapeTarget: number;
  shapeReady: number;
  waits: number;
  turn: number;
  crews: Crew[];
  stats: {
    spent: number;
    marked: number;
    blocks: number;
    guarded: number;
    guardTravel: number;
    followed: number;
    exposed: number;
    warned: number;
    close: number;
    interrupts: number;
    rejoined: number;
    reforms: number;
    reformTimeouts: number;
    reformInterrupted: number;
    linked: number;
    brokenLinks: number;
    turnedAway: number;
    squareTouches: number;
    reshapes: number;
    shapesFinished: number;
    expired: number;
    observed: number;
    lost: number;
    decisions: number;
    engaged: number;
    peakError: number;
    loaded: number;
    unloaded: number;
    abandoned: number;
    replacements: number;
    donated: number;
    received: number;
    transferredAt: number;
  };
}

export function company(
  f: FormationPlacement,
  start: number,
  stock: number,
  goalX: number,
  goalZ: number,
  lane: number,
): Company {
  const capability = profile(f);
  return {
    profile: capability,
    homeX: f.x,
    homeZ: f.z,
    goalX,
    goalZ,
    lane,
    intent: 'wait',
    reason: 'Awaiting first review',
    since: 0,
    until: 0,
    lock: null,
    released: f.duty !== 'reserve' && f.duty !== 'relief',
    release: null,
    riding: capability.rider,
    contact: null,
    pressureUntil: 0,
    pressureSince: -1,
    panelReady: 0,
    strain: 0,
    readyAt: 0,
    tokens: stock * f.count,
    active: f.count,
    drift: 0,
    stateChanges: 0,
    orders: 0,
    post: 0,
    courtyard: false,
    covering: -1,
    retry: null,
    assignedAt: 0,
    reassignments: 0,
    lastX: f.x,
    lastZ: f.z,
    progressAt: 0,
    stuck: false,
    crowded: 0,
    preceding: -1,
    reformAfter: 0,
    compactUntil: 0,
    shapeTarget: 0,
    shapeReady: 0,
    waits: 0,
    turn: 0,
    crews: Array.from({ length: f.platforms ?? 0 }, (_, k) => ({
      first: start + 4 * k,
      active: 4,
      x: f.x,
      z: f.z,
      angle: f.facing,
      speed: 0,
      ready: 0,
      stalled: 0,
      operator: 0,
      driver: 1,
      passenger: -1,
      boardAfter: 0,
      availableAt: 0,
      stopped: false,
      assisted: false,
      uses: 0,
    })),
    stats: {
      spent: 0,
      marked: 0,
      blocks: 0,
      guarded: 0,
      guardTravel: 0,
      followed: 0,
      exposed: 0,
      warned: 0,
      close: 0,
      interrupts: 0,
      rejoined: 0,
      reforms: 0,
      reformTimeouts: 0,
      reformInterrupted: 0,
      linked: 0,
      brokenLinks: 0,
      turnedAway: 0,
      squareTouches: 0,
      reshapes: 0,
      shapesFinished: 0,
      expired: 0,
      observed: 0,
      lost: 0,
      decisions: 0,
      engaged: 0,
      peakError: 0,
      loaded: 0,
      unloaded: 0,
      abandoned: 0,
      replacements: 0,
      donated: 0,
      received: 0,
      transferredAt: -1,
    },
  };
}
export interface Entry {
  tick: number;
  group: number;
  kind:
    | 'order'
    | 'shape'
    | 'gate'
    | 'contact'
    | 'lost'
    | 'expire'
    | 'score'
    | 'result'
    | 'reserve'
    | 'crew'
    | 'transfer'
    | 'mobility'
    | 'blocked'
    | 'reject'
    | 'tag'
    | 'recovered'
    | 'rally';
  text: string;
}
export function initialState(groups: Company[], initial: Pair, spec: Mission) {
  return {
    groups,
    initial,
    score: newScore(spec),
    queue: schedule(groups.length),
    paths: {
      ...schedule(groups.length),
      expanded: 0,
      peakExpanded: 0,
      consumed: 0,
      exhausted: 0,
      unreachable: 0,
      cancelled: 0,
    },
    entries: [] as Entry[],
    delivered: 0,
    gateTicks: 0,
    gateCount: 0,
    stripNeeded: 0,
    stripGroup: -1,
    gateChanged: -1,
    routeVersion: 0,
    activated: [0, 0] as Pair,
    pendingReports: [null, null] as [Report | null, Report | null],
    messages: [0, 0] as Pair,
    nextSource: [0, 0] as Pair,
    changed: [-1, -1] as Pair,
    released: [-1, -1] as Pair,
    reports: [null, null] as [Report | null, Report | null],
    peakActiveMarkers: 0,
    unserved: 0,
  };
}
export interface Report {
  front?: { x: number; z: number; span: number; facing: number; engaged: boolean };
  army: ArmyId;
  post: number;
  received: number;
  source: number;
  tick: number;
  x: number;
  z: number;
}
export type MissionState = ReturnType<typeof initialState> & {
  command?: import('./fieldState.js').Headquarters;
  generalDecision?: import('./armyGeneral.js').GeneralDecisionState;
  rallyCounts?: import('./rally.js').RallyCounts;
  fieldOrders?: import('./chain/requests.js').FieldReceipt[];
  reinforcements?: import('./reinforcement.js').Reinforcement[];
};

export function record(s: MissionState, tick: number, group: number, kind: Entry['kind'], text: string) {
  if (s.entries.length >= 80) s.entries.shift();
  s.entries.push({ tick, group, kind, text });
}
