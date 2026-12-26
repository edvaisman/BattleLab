import { isNeonTeam, isProfile, type NeonTeam, type ProfileMode, type ProfileRules, type Profile } from '@battlelab/scenario-schema';
import type { PlannedAssignment, GeneralRecipientRecord } from '../armyGeneral.js';
import type { Situation } from '../fieldState.js';
import type { GeneralView } from '../generalView.js';

export const directives = [
  'continue',
  'deploy',
  'press',
  'protect',
  'reinforce',
  'regroup',
  'search',
] as const;
export type Directive = (typeof directives)[number];
export const tactics = [
  'continue',
  'deploy',
  'near',
  'drive',
  'spread',
  'combine',
  'rotate',
  'sweep',
  'search',
] as const;
export type Tactic = (typeof tactics)[number];
export const methods = ['anchor', 'push', 'brace', 'paired', 'screen', 'sweep', 'cover', 'rest'] as const;
export type Method = (typeof methods)[number];
export interface Issuer {
  slot: number;
  duty: Directive;
  tactic: Tactic;
}
export interface Transfer {
  unit: number;
  from: number; // source at issue. -1 reserve, -2 rejoining after being unavailable
  reserveSince?: number; // actual time of a return to reserve between reviews
  to: number;
}
export interface DirectivePlan {
  id: Directive;
  goal: string;
  focus: number; // commander ID. -1 addresses all
  transfers: Transfer[];
  report?: Situation;
  score: number; // scripted preference, never an estimate of win probability
}
export interface TacticPlan {
  id: Tactic;
  goal: string;
  orders: PlannedAssignment[];
  score: number;
}

export type Formation = Extract<GeneralView['groups'][number], { relation: 'own' }> & {
  role: Profile['role'];
  drill: Profile['drill'];
  shield: boolean;
  mounted: boolean;
  reach: number;
  supplies: number;
  pace: number;
  stress: number;
  homeX: number;
  homeZ: number;
  sector: number;
  previous: number;
  available: boolean;
  protected: boolean;
  committed: boolean;
  method?: Method;
  lastDuty?: Directive;
};
export interface Board {
  rotated?: true;
  /** Opt-in D143 180-degree rotational symmetry for side-1 evaluation. Default false/unset preserves V2/V3 bit-for-bit. */
  symmetricExecution?: true;
  /** Only this side's active, versioned General. */
  profile?: ProfileMode;
  /** Shared timing and course-change rules. Omitted on older command games. */
  fieldRevision?: Exclude<ProfileRules, 'profiles-v1'>;
  contact?: { observed: number; received: number; source: number; engaged: boolean };
  v: GeneralView;
  units: Formation[];
  sectors: number;
  multiple: boolean;
  movable: boolean;
}
export interface Review {
  slot: number;
  post: number;
  duty: Directive;
  members: number[];
  tactic: Tactic;
  goal: string;
  alternative: string;
  choices: number;
  score: number;
  runnerUp: number;
  accepted: number;
  memory?: number[];
  updates: number;
}
export interface CommandState {
  version: 1;
  fingerprint: string;
  directive: Directive;
  focus: number;
  goal: string;
  alternative: string;
  score: number;
  runnerUp: number;
  choices: number;
  updates: number;
  memory?: number[];
  report?: Situation;
  commanders: Review[];
  transfers: Transfer[];
  reserves: number[];
  unavailable: number[];
  changes: number;
  reformed: number;
  lastOrders: Array<GeneralRecipientRecord & { slot: number; tick: number }>;
}
export type CommandMode = 'command-rules' | 'neural-v2' | ProfileMode | NeonTeam;
export function chainMode(mode?: string): mode is CommandMode {
  return mode === 'command-rules' || mode === 'neural-v2' || isProfile(mode) || isNeonTeam(mode);
}
