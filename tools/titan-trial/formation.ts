// Observation layout and action order from Gemini Neon, W3. The scorer
// below has no ambient controller, randomness, mutable memory or game access.
import assert from 'node:assert/strict';
import { frozen } from './model.js';
import type { Observation, Intent } from '../../packages/simulation-core/src/v3/policy.js';
import { legal } from '../../packages/simulation-core/src/v3/policy.js';
import type { Task } from '../../packages/simulation-core/src/v3/fieldState.js';

export const UNIT_ACTIONS = [
  'contest',
  'guard',
  'recover',
  'hold',
  'join',
  'prepare',
  'commit',
  'circle',
  'rotate',
  'relay',
] as const;

export type UnitAction = (typeof UNIT_ACTIONS)[number];
export const ACTION_DIM = UNIT_ACTIONS.length; // 10
export const OBS_DIM = 36;
export const H1 = 64;
export const H2 = 64;

export interface UnitBrainModel {
  version: 1;
  obsDim: number;
  h1: number;
  h2: number;
  actDim: number;
  w1: number[]; // h1 * obsDim
  b1: number[]; // h1
  w2: number[]; // h2 * h1
  b2: number[]; // h2
  w3: number[]; // actDim * h2
  b3: number[]; // actDim
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

const taskMap: Record<Task, number> = {
  secure: 0,
  support: 0.25,
  wing: 0.5,
  reserve: 0.75,
  relieve: 0.9,
  rally: 1.0,
};

const methodMap: Record<string, number> = {
  push: 0.2,
  brace: 0.4,
  anchor: 0.6,
  screen: 0.8,
  paired: 0.8,
  sweep: 1.0,
};

export interface UnitObsInput {
  o: Observation;
  stress: number;
  contributing: boolean;
  travel: number;
  front: { x: number; z: number; span: number; count: number; firing: boolean; distance: number } | null;
  active: number;
  outside: boolean;
  warned: boolean;
  mounted: boolean;
  recentlyCovered: boolean;
  panel: boolean;
  urgent: boolean;
  linked: boolean;
  distToPartner: number;
  task: Task;
  method?: string;
  current: Intent;
  melee: boolean;
  riding: boolean;
  readyAt: number;
  tick: number;
  since: number;
}

export function extractUnitObs(inp: UnitObsInput): number[] {
  const { o, front } = inp;
  const role = o.profile.role;
  const curIdx = UNIT_ACTIONS.indexOf(inp.current as UnitAction);
  return [
    clamp(o.energy, 0, 1),
    clamp(inp.stress / 1.5, 0, 1),
    clamp(o.fraction, 0, 1),
    clamp(o.cohesion, 0, 1),
    clamp((o.morale ?? 0) / 12, -1, 1),
    o.hasTokens ? 1 : 0,
    o.markerAvailable ? 1 : 0,
    o.pressured ? 1 : 0,
    inp.warned ? 1 : 0,
    inp.mounted ? 1 : 0,
    inp.recentlyCovered ? 1 : 0,
    inp.panel && !o.panelRest ? 1 : 0,
    o.panelRest ? 1 : 0,
    role === 'block' ? 1 : 0,
    role === 'relay' ? 1 : 0,
    role === 'outrider' ? 1 : 0,
    role === 'warden' ? 1 : 0,
    inp.contributing ? 1 : 0,
    o.defending ? 1 : 0,
    o.atGoal ? 1 : 0,
    inp.urgent ? 1 : 0,
    clamp(inp.travel / 120, 0, 1),
    front ? 1 : 0,
    front ? clamp(front.distance / 120, 0, 1) : 1,
    front ? clamp(front.count / Math.max(1, inp.active) / 2, 0, 1) : 0,
    front?.firing ? 1 : 0,
    inp.outside ? 1 : 0,
    inp.linked ? 1 : 0,
    inp.linked ? clamp(inp.distToPartner / 100, 0, 1) : 1,
    taskMap[inp.task] ?? 0,
    inp.method ? (methodMap[inp.method] ?? 0) : 0,
    curIdx >= 0 ? curIdx / (ACTION_DIM - 1) : 0,
    inp.melee ? 1 : 0,
    o.canRide && inp.riding ? 1 : 0,
    o.tick >= inp.readyAt ? 1 : 0,
    clamp((inp.tick - inp.since) / 100, 0, 1),
  ];
}

export function buildLegalMask(o: Observation): number[] {
  const mask = new Array<number>(ACTION_DIM);
  for (let i = 0; i < ACTION_DIM; i++) {
    mask[i] = legal(o, UNIT_ACTIONS[i]) ? 1 : 0;
  }
  return mask;
}

export function parseFormation(raw: unknown = frozen('formation')): UnitBrainModel {
  assert(raw && typeof raw === 'object');
  const m = raw as UnitBrainModel;
  assert.deepEqual([m.version, m.obsDim, m.h1, m.h2, m.actDim], [1, OBS_DIM, H1, H2, ACTION_DIM]);
  const sizes = {
    w1: H1 * OBS_DIM,
    b1: H1,
    w2: H2 * H1,
    b2: H2,
    w3: ACTION_DIM * H2,
    b3: ACTION_DIM,
  } as const;
  for (const [k, n] of Object.entries(sizes)) {
    const a = m[k as keyof typeof sizes];
    assert(
      Array.isArray(a) && a.length === n && a.every((x) => Number.isFinite(x) && Math.abs(x) <= 100),
      'Invalid ' + k,
    );
  }
  return m;
}

function layer(x: number[], weights: number[], bias: number[], hidden: boolean) {
  return bias.map((b, i) => {
    const row = i * x.length;
    for (let j = 0; j < x.length; j++) b += weights[row + j] * x[j];
    return hidden ? Math.tanh(b) : b;
  });
}

export function formationScores(m: UnitBrainModel, obs: number[]) {
  assert(obs.length === OBS_DIM && obs.every(Number.isFinite), 'Invalid formation observation');
  const h = layer(obs, m.w1, m.b1, true);
  const z = layer(h, m.w2, m.b2, true);
  return layer(z, m.w3, m.b3, false);
}

// This is the greedy scorer only. The authority to call it and the timing of
// local reviews belong to the simulation adapter, not to these ten outputs.
export function formationChoice(m: UnitBrainModel, input: UnitObsInput, locked: boolean) {
  if (locked || input.o.reserve || input.o.people <= 0) return null;
  const mask = buildLegalMask(input.o);
  const scores = formationScores(m, extractUnitObs(input));
  let best = -1;
  for (let i = 0; i < scores.length; i++) {
    if (mask[i] && (best === -1 || scores[i] > scores[best])) best = i;
  }
  if (best < 0) return null;
  return { action: UNIT_ACTIONS[best], raw: UNIT_ACTIONS[scores.indexOf(Math.max(...scores))], scores };
}
