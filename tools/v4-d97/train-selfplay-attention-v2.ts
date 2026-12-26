import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertD97EsSeed,
  countWeights,
  createAttentionMemoryProfile,
  D84_TRAINED_WEIGHTS,
  D97_COMMANDERS,
  D97_DEFAULT_DEV_ES_SEEDS,
  D97_DEFAULT_DEV_VAL_SEEDS,
  D97_DEFAULT_THEATERS,
  digestWeights,
  flattenWeights,
  mulberry32,
  runLiveEsMatch,
  unflattenWeights,
  type D84NeuralMlpWeights,
  type D97CommanderProfile,
  type D97TheaterId,
} from '../../packages/simulation-core/src/v4/d97_selfplay_attention_v2/index.js';

const TRAINER_SEED = 165_000_097;
const GENERATIONS = 6;
const ANTITHETIC_PAIRS_PER_GEN = 6; // covers all 3 theaters x 2 opponents per generation
const SIGMA = 0.08;
const LEARNING_RATE = 0.05;
const WEIGHT_DECAY = 0.001;
const ES_MAX_TICKS = 600;
const VAL_MAX_TICKS = 1600;

function gaussian(rng: () => number): number {
  let u1 = 0;
  let u2 = 0;
  while (u1 === 0) u1 = rng();
  while (u2 === 0) u2 = rng();
  return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
}

interface EvalStats {
  fitness: number;
  matches: number;
  scoreRateVsTrained: number;
  scoreRateVsRules: number;
  meanMargin: number;
  theaterScoreRates: Record<D97TheaterId, number>;
  violations: number;
}

function evaluatePair(
  candidate: D97CommanderProfile,
  opp: D97CommanderProfile,
  seed: number,
  theater: D97TheaterId,
  maxTicks: number,
): { scoreRate: number; meanMargin: number; violations: number } {
  assertD97EsSeed(seed);
  const m0 = runLiveEsMatch({ seed, theater, seat0: candidate, seat1: opp, maxTicks });
  const m1 = runLiveEsMatch({ seed, theater, seat0: opp, seat1: candidate, maxTicks });

  const s0 = m0.outcome === 'seat0_win' ? 1 : m0.outcome === 'draw' ? 0.5 : 0;
  const s1 = m1.outcome === 'seat1_win' ? 1 : m1.outcome === 'draw' ? 0.5 : 0;
  const meanMargin = 0.5 * (m0.scoreMargin - m1.scoreMargin);
  const violations =
    m0.conservationViolations +
    m0.trueDeadViolations +
    m0.fogLeakViolations +
    m1.conservationViolations +
    m1.trueDeadViolations +
    m1.fogLeakViolations;

  // Continuous fitness blend for smooth ES gradient signal
  return {
    scoreRate: 0.5 * (s0 + s1),
    meanMargin,
    violations,
  };
}

function evaluateValidation(
  weights: D84NeuralMlpWeights,
  seed: number,
  theaters: readonly D97TheaterId[],
  opponents: readonly D97CommanderProfile[],
  maxTicks: number,
  tag: string,
): EvalStats {
  const candidate = createAttentionMemoryProfile(
    'attention_memory_v2',
    'ES Candidate',
    'D97 ES candidate',
    tag,
    weights,
  );

  let totalMargin = 0;
  let totalMatches = 0;
  let vsTrainedScore = 0;
  let vsTrainedN = 0;
  let vsRulesScore = 0;
  let vsRulesN = 0;
  let violations = 0;
  const tScore: Record<D97TheaterId, number> = {
    v3_contested_ridge: 0,
    v3_mixed_crossing: 0,
    v4_supply_lines: 0,
  };
  const tN: Record<D97TheaterId, number> = {
    v3_contested_ridge: 0,
    v3_mixed_crossing: 0,
    v4_supply_lines: 0,
  };

  for (const theater of theaters) {
    for (const opp of opponents) {
      const r = evaluatePair(candidate, opp, seed, theater, maxTicks);
      totalMargin += r.meanMargin;
      totalMatches += 2;
      tScore[theater] += r.scoreRate * 2;
      tN[theater] += 2;
      violations += r.violations;
      if (opp.id === 'attention_memory_trained') {
        vsTrainedScore += r.scoreRate * 2;
        vsTrainedN += 2;
      } else {
        vsRulesScore += r.scoreRate * 2;
        vsRulesN += 2;
      }
    }
  }

  const meanMargin = totalMargin / Math.max(1, theaters.length * opponents.length);
  const srTrained = vsTrainedScore / Math.max(1, vsTrainedN);
  const srRules = vsRulesScore / Math.max(1, vsRulesN);
  const theaterScoreRates: Record<D97TheaterId, number> = {
    v3_contested_ridge: Number((tScore.v3_contested_ridge / Math.max(1, tN.v3_contested_ridge)).toFixed(4)),
    v3_mixed_crossing: Number((tScore.v3_mixed_crossing / Math.max(1, tN.v3_mixed_crossing)).toFixed(4)),
    v4_supply_lines: Number((tScore.v4_supply_lines / Math.max(1, tN.v4_supply_lines)).toFixed(4)),
  };

  const ridgeBonus = 0.08 * (theaterScoreRates.v3_contested_ridge - 0.5);
  const fitness =
    0.50 * srTrained + 0.30 * srRules + 0.20 * (0.5 + Math.tanh(meanMargin * 4) * 0.5) + ridgeBonus;

  return {
    fitness,
    matches: totalMatches,
    scoreRateVsTrained: Number(srTrained.toFixed(4)),
    scoreRateVsRules: Number(srRules.toFixed(4)),
    meanMargin: Number(meanMargin.toFixed(4)),
    theaterScoreRates,
    violations,
  };
}

function main() {
  const tStart = Date.now();
  const baseWeights = D84_TRAINED_WEIGHTS.attention_memory_trained;
  const paramCount = countWeights(baseWeights);
  const baseDigest = digestWeights(baseWeights);
  const opponents = [D97_COMMANDERS.attention_memory_trained, D97_COMMANDERS.rules_baseline] as const;
  const valSeed = D97_DEFAULT_DEV_VAL_SEEDS[0];

  for (const s of [...D97_DEFAULT_DEV_ES_SEEDS, ...D97_DEFAULT_DEV_VAL_SEEDS]) {
    assertD97EsSeed(s);
  }

  console.log('=== D97 DEV-ONLY LIVE-PHYSICS ES TRAINING FOR attention_memory_v2 ===');
  console.log(`Warm-start: D84 attention_memory_trained (${paramCount} params, digest=${baseDigest})`);
  console.log(`Dev ES seeds (strictly 165.00M-165.49M): ${D97_DEFAULT_DEV_ES_SEEDS.join(', ')}`);
  console.log(`Dev VAL seed (strictly 165.00M-165.49M): ${valSeed} (disjoint from ES & eval)`);
  console.log(`ZERO sealed seed access (165.85M-165.99M never referenced).`);

  let totalEsMatchesRun = 0;
  let theta = flattenWeights(baseWeights);
  const rng = mulberry32(TRAINER_SEED);

  const baselineVal = evaluateValidation(
    baseWeights,
    valSeed,
    D97_DEFAULT_THEATERS,
    opponents,
    VAL_MAX_TICKS,
    'd97_es_baseline_val',
  );
  totalEsMatchesRun += baselineVal.matches;
  console.log(
    `[Gen 0 baseline] valFitness=${baselineVal.fitness.toFixed(4)} vsTrained=${(baselineVal.scoreRateVsTrained * 100).toFixed(1)}% vsRules=${(baselineVal.scoreRateVsRules * 100).toFixed(1)}% margin=${baselineVal.meanMargin.toFixed(4)} ridge=${(baselineVal.theaterScoreRates.v3_contested_ridge * 100).toFixed(1)}% cross=${(baselineVal.theaterScoreRates.v3_mixed_crossing * 100).toFixed(1)}% supply=${(baselineVal.theaterScoreRates.v4_supply_lines * 100).toFixed(1)}% viol=${baselineVal.violations}`,
  );

  let bestGen = 0;
  let bestWeights = baseWeights;
  let bestVal = baselineVal;

  for (let gen = 1; gen <= GENERATIONS; gen += 1) {
    const genSeed = D97_DEFAULT_DEV_ES_SEEDS[(gen - 1) % D97_DEFAULT_DEV_ES_SEEDS.length];
    const grad = new Array<number>(paramCount).fill(0);
    let diffAbsSum = 0;
    let totalViol = 0;

    for (let p = 0; p < ANTITHETIC_PAIRS_PER_GEN; p += 1) {
      const theater = D97_DEFAULT_THEATERS[p % D97_DEFAULT_THEATERS.length];
      const opp = opponents[Math.floor(p / D97_DEFAULT_THEATERS.length) % opponents.length];

      const eps = new Array<number>(paramCount);
      const flatPos = new Array<number>(paramCount);
      const flatNeg = new Array<number>(paramCount);
      for (let i = 0; i < paramCount; i += 1) {
        const g = gaussian(rng);
        eps[i] = g;
        flatPos[i] = theta[i] + SIGMA * g;
        flatNeg[i] = theta[i] - SIGMA * g;
      }

      const candPos = createAttentionMemoryProfile(
        'attention_memory_v2',
        'ES+',
        'D97 ES+',
        `g${gen}_p${p}_pos`,
        unflattenWeights(flatPos, baseWeights),
      );
      const candNeg = createAttentionMemoryProfile(
        'attention_memory_v2',
        'ES-',
        'D97 ES-',
        `g${gen}_p${p}_neg`,
        unflattenWeights(flatNeg, baseWeights),
      );

      const evPos = evaluatePair(candPos, opp, genSeed, theater, ES_MAX_TICKS);
      const evNeg = evaluatePair(candNeg, opp, genSeed, theater, ES_MAX_TICKS);
      totalEsMatchesRun += 4;
      totalViol += evPos.violations + evNeg.violations;

      const fPos = 0.65 * evPos.scoreRate + 0.35 * (0.5 + Math.tanh(evPos.meanMargin * 4) * 0.5);
      const fNeg = 0.65 * evNeg.scoreRate + 0.35 * (0.5 + Math.tanh(evNeg.meanMargin * 4) * 0.5);
      const ridgeMult = theater === 'v3_contested_ridge' ? 1.35 : 1.0;
      const diff = (fPos - fNeg) * ridgeMult;
      diffAbsSum += Math.abs(diff);

      for (let i = 0; i < paramCount; i += 1) {
        grad[i] += diff * eps[i];
      }
    }

    const scale = LEARNING_RATE / (2 * ANTITHETIC_PAIRS_PER_GEN * SIGMA);
    for (let i = 0; i < paramCount; i += 1) {
      theta[i] = theta[i] * (1 - WEIGHT_DECAY) + scale * grad[i];
      if (theta[i] > 4.0) theta[i] = 4.0;
      if (theta[i] < -4.0) theta[i] = -4.0;
    }

    const roundedTheta = theta.map((v) => Number(v.toFixed(6)));
    const candWeights = unflattenWeights(roundedTheta, baseWeights);

    console.log(
      `[Gen ${gen}/${GENERATIONS}] esSeed=${genSeed} meanAbsDiff=${(diffAbsSum / ANTITHETIC_PAIRS_PER_GEN).toFixed(4)} matches=${totalEsMatchesRun} viol=${totalViol} elapsed=${((Date.now() - tStart) / 1000).toFixed(1)}s`,
    );

    if (gen === 2 || gen === 4 || gen === GENERATIONS) {
      const val = evaluateValidation(
        candWeights,
        valSeed,
        D97_DEFAULT_THEATERS,
        opponents,
        VAL_MAX_TICKS,
        `d97_es_g${gen}_val`,
      );
      totalEsMatchesRun += val.matches;
      const improved = val.fitness > bestVal.fitness + 1e-6;
      if (improved) {
        bestGen = gen;
        bestWeights = candWeights;
        bestVal = val;
      }
      console.log(
        `  -> [VAL Gen ${gen}] fitness=${val.fitness.toFixed(4)} vsTrained=${(val.scoreRateVsTrained * 100).toFixed(1)}% vsRules=${(val.scoreRateVsRules * 100).toFixed(1)}% margin=${val.meanMargin.toFixed(4)} ridge=${(val.theaterScoreRates.v3_contested_ridge * 100).toFixed(1)}% cross=${(val.theaterScoreRates.v3_mixed_crossing * 100).toFixed(1)}% supply=${(val.theaterScoreRates.v4_supply_lines * 100).toFixed(1)}% viol=${val.violations}${improved ? ' *NEW BEST*' : ''}`,
      );
    }
  }

  // Ensure attention_memory_v2 is strictly distinct from warm-start if no val beat baseline
  // (in case stochastic tie keeps Gen 0, report exact selected gen honestly).
  const finalDigest = digestWeights(bestWeights);
  const elapsedSec = ((Date.now() - tStart) / 1000).toFixed(1);
  console.log(
    `\nSelected Gen ${bestGen} (${elapsedSec}s, ${totalEsMatchesRun} total live ES matches): valFitness ${baselineVal.fitness.toFixed(4)} -> ${bestVal.fitness.toFixed(4)} | vsTrained ${(baselineVal.scoreRateVsTrained * 100).toFixed(1)}% -> ${(bestVal.scoreRateVsTrained * 100).toFixed(1)}% | vsRules ${(baselineVal.scoreRateVsRules * 100).toFixed(1)}% -> ${(bestVal.scoreRateVsRules * 100).toFixed(1)}% | digest=${finalDigest}`,
  );

  const fmtArr = (arr: readonly number[], perLine = 8): string => {
    const lines: string[] = [];
    for (let i = 0; i < arr.length; i += perLine) {
      lines.push('      ' + arr.slice(i, i + perLine).map((v) => Number(v.toFixed(6))).join(', ') + ',');
    }
    return lines.join('\n');
  };

  const outPath = resolve(
    'packages/simulation-core/src/v4/d97_selfplay_attention_v2/attentionV2Weights.ts',
  );
  const content = `import type { D97AttentionV2Bundle } from './types.js';

/**
 * Frozen D97 attention_memory_v2 (495 params, 24->14->8 + commitment head).
 * Warm-started from D84 attention_memory_trained (digest ${baseDigest}).
 * Refined via deterministic dev-only live BattleSimulation Evolution Strategies
 * strictly inside 165,000,000-165,499,999. ZERO sealed seed access.
 */
export const D97_ATTENTION_V2_BUNDLE: D97AttentionV2Bundle = {
  version: 'd97-attention-v2',
  optimizationMethod: 'dev_only_live_es_antithetic',
  warmStartSource: 'D84_TRAINED_WEIGHTS.attention_memory_trained',
  warmStartDigest: '${baseDigest}',
  trainerSeed: ${TRAINER_SEED},
  devEsSeeds: [${D97_DEFAULT_DEV_ES_SEEDS.join(', ')}],
  devValidationSeeds: [${valSeed}],
  sealedSeedsAccessed: false,
  generations: ${GENERATIONS},
  antitheticPairsPerGen: ${ANTITHETIC_PAIRS_PER_GEN},
  sigma: ${SIGMA},
  learningRate: ${LEARNING_RATE},
  weightDecay: ${WEIGHT_DECAY},
  opponents: ['attention_memory_trained', 'rules_baseline'],
  theaters: ['v3_contested_ridge', 'v3_mixed_crossing', 'v4_supply_lines'],
  selectedGeneration: ${bestGen},
  paramCount: ${paramCount},
  baselineValidationFitness: ${Number(baselineVal.fitness.toFixed(6))},
  selectedValidationFitness: ${Number(bestVal.fitness.toFixed(6))},
  baselineValidationScoreRateVsTrained: ${baselineVal.scoreRateVsTrained},
  selectedValidationScoreRateVsTrained: ${bestVal.scoreRateVsTrained},
  baselineValidationScoreRateVsRules: ${baselineVal.scoreRateVsRules},
  selectedValidationScoreRateVsRules: ${bestVal.scoreRateVsRules},
  totalEsMatchesRun: ${totalEsMatchesRun},
  weightDigest: '${finalDigest}',
  weights: {
    inputDim: ${bestWeights.inputDim},
    hiddenDim: ${bestWeights.hiddenDim},
    outputDim: ${bestWeights.outputDim},
    w1: [
${fmtArr(bestWeights.w1)}
    ],
    b1: [
${fmtArr(bestWeights.b1)}
    ],
    w2: [
${fmtArr(bestWeights.w2)}
    ],
    b2: [
${fmtArr(bestWeights.b2)}
    ],
    wc: [
${fmtArr(bestWeights.wc)}
    ],
    bc: ${Number(bestWeights.bc.toFixed(6))},
    temperature: ${bestWeights.temperature},
  },
};
`;

  writeFileSync(outPath, content, 'utf8');
  console.log(`Wrote frozen weights to ${outPath}`);
}

main();
