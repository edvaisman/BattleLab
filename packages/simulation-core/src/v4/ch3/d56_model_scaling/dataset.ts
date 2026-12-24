/**
 * Deterministic synthetic tactical benchmark dataset for Delivery 56.
 * Generates multi-group, multi-proposal observations using BattleLab's exact
 * chain feature widths (context=32, roleBit=1, group=40, plan=56).
 *
 * The oracle scores each proposed plan via nonlinear interactions across:
 *   - pooled battlefield context (threat, tempo, reserve ratio, flank pressure)
 *   - attention-weighted group readiness/cohesion/morale/supply
 *   - plan-specific risk/reward/terrain/role-alignment terms
 */
import { CONTEXT_OBS_DIM, GROUP_DIM, PLAN_DIM } from './architecture.js';
import { SeededRng, assertSeedInRange } from './seeds.js';
import type { SeedPartition, TacticalObservation, TacticalSample } from './types.js';

export interface DatasetOptions {
  baseSeed: number;
  count: number;
  partition: SeedPartition;
  groupsPerObs?: number;
  plansPerObs?: number;
  labelNoise?: number;
}

// Fixed deterministic oracle projection directions (derived from a dedicated constant,
// independent of any model weights or external seeds).
function makeOracleProjections() {
  const rng = new SeededRng(124_000_001);
  const wCtx = new Float32Array(CONTEXT_OBS_DIM);
  const wGrp = new Float32Array(GROUP_DIM);
  const wPlan = new Float32Array(PLAN_DIM);
  const wCrossA = new Float32Array(PLAN_DIM);
  const wCrossB = new Float32Array(CONTEXT_OBS_DIM);
  const wCrossG = new Float32Array(GROUP_DIM);
  const wQuad = new Float32Array(PLAN_DIM);

  for (let i = 0; i < CONTEXT_OBS_DIM; i++) {
    wCtx[i] = rng.gaussian() * 0.35;
    wCrossB[i] = rng.gaussian() * 0.4;
  }
  for (let i = 0; i < GROUP_DIM; i++) {
    wGrp[i] = rng.gaussian() * 0.3;
    wCrossG[i] = rng.gaussian() * 0.35;
  }
  for (let i = 0; i < PLAN_DIM; i++) {
    wPlan[i] = rng.gaussian() * 0.32;
    wCrossA[i] = rng.gaussian() * 0.38;
    wQuad[i] = rng.gaussian() * 0.25;
  }
  return { wCtx, wGrp, wPlan, wCrossA, wCrossB, wCrossG, wQuad };
}

const ORACLE = makeOracleProjections();

function dot(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

function generateObservation(
  rng: SeededRng,
  groupsPerObs: number,
  plansPerObs: number,
): TacticalObservation {
  const context = new Float32Array(CONTEXT_OBS_DIM);
  for (let i = 0; i < CONTEXT_OBS_DIM; i++) {
    context[i] = rng.gaussian() * 0.65;
  }
  const roleBit = rng.next() < 0.35 ? 1 : 0; // ~35% General, ~65% Commander

  const groups: Float32Array[] = [];
  for (let g = 0; g < groupsPerObs; g++) {
    const vec = new Float32Array(GROUP_DIM);
    const readinessBias = (rng.next() - 0.5) * 0.8;
    for (let i = 0; i < GROUP_DIM; i++) {
      vec[i] = rng.gaussian() * 0.55 + (i < 4 ? readinessBias : 0);
    }
    groups.push(vec);
  }

  const plans: Float32Array[] = [];
  for (let p = 0; p < plansPerObs; p++) {
    const vec = new Float32Array(PLAN_DIM);
    const styleBias = (rng.next() - 0.5) * 0.7;
    for (let i = 0; i < PLAN_DIM; i++) {
      vec[i] = rng.gaussian() * 0.55 + (i < 6 ? styleBias : 0);
    }
    plans.push(vec);
  }

  return { context, roleBit, groups, plans };
}

function scorePlanOracle(obs: TacticalObservation, plan: Float32Array, groupPool: Float32Array): number {
  const ctxSignal = Math.tanh(dot(obs.context, ORACLE.wCtx));
  const ctxCross = Math.tanh(dot(obs.context, ORACLE.wCrossB));
  const grpCross = Math.tanh(dot(groupPool, ORACLE.wCrossG));
  const planLin = dot(plan, ORACLE.wPlan);
  const planCross = Math.tanh(dot(plan, ORACLE.wCrossA));
  const planQuad = Math.tanh(dot(plan, ORACLE.wQuad));

  const roleMod = obs.roleBit ? 0.65 : -0.45;
  // Nonlinear interaction: best plan depends on context x group x plan x role
  return (
    0.85 * planLin +
    1.65 * planCross * (0.7 * ctxCross + 0.7 * grpCross + 0.35 * roleMod) +
    1.1 * planQuad * (ctxSignal * grpCross) +
    0.5 * Math.sin(2.0 * (planCross + ctxCross))
  );
}

export function generateTacticalDataset(options: DatasetOptions): TacticalSample[] {
  const {
    baseSeed,
    count,
    partition,
    groupsPerObs = 4,
    plansPerObs = 5,
    labelNoise = 0.08,
  } = options;
  assertSeedInRange(baseSeed, partition);
  assertSeedInRange(baseSeed + Math.max(0, count - 1), partition);

  const samples: TacticalSample[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const seed = baseSeed + i;
    const rng = new SeededRng(seed);
    const obs = generateObservation(rng, groupsPerObs, plansPerObs);

    // Compute oracle group summary (attention-like readiness weighting)
    const groupPool = new Float32Array(GROUP_DIM);
    let denom = 0;
    const weights = new Float32Array(obs.groups.length);
    for (let g = 0; g < obs.groups.length; g++) {
      const w = Math.exp(Math.max(-5, Math.min(5, dot(obs.groups[g], ORACLE.wGrp))));
      weights[g] = w;
      denom += w;
    }
    const inv = 1 / Math.max(denom, 1e-12);
    for (let g = 0; g < obs.groups.length; g++) {
      const a = weights[g] * inv;
      const vec = obs.groups[g];
      for (let j = 0; j < GROUP_DIM; j++) groupPool[j] += a * vec[j];
    }

    let bestIdx = 0;
    let bestScore = -Infinity;
    for (let p = 0; p < obs.plans.length; p++) {
      const s = scorePlanOracle(obs, obs.plans[p], groupPool) + rng.gaussian() * labelNoise;
      if (s > bestScore) {
        bestScore = s;
        bestIdx = p;
      }
    }

    samples[i] = { obs, targetIndex: bestIdx, seed, partition };
  }

  return samples;
}
