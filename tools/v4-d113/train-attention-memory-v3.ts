import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertD113EsSeed,
  countWeights,
  createAttentionMemoryProfile,
  D113_COMMANDERS,
  D113_DEFAULT_DEV_ES_SEEDS,
  D113_DEFAULT_DEV_VAL_SEEDS,
  D113_DEFAULT_THEATERS,
  D97_ATTENTION_V2_BUNDLE,
  digestWeights,
  flattenWeights,
  mulberry32,
  runLiveEsMatch,
  unflattenWeights,
  type D113CommanderProfile,
  type D84NeuralMlpWeights,
  type D97TheaterId,
} from '../../packages/simulation-core/src/v4/d113_attention_memory_v3/index.js';

const TRAINER_SEED = 181_000_113;
const GENERATIONS = 4;
const ANTITHETIC_PAIRS_PER_GEN = 6; // rotates across all 3 theaters x 4 opponents
const SIGMA = 0.09;
const LEARNING_RATE = 0.055;
const WEIGHT_DECAY = 0.001;
const ES_MAX_TICKS = 900;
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
  scoreRateVsV2: number;
  scoreRateVsV1: number;
  scoreRateVsDistilled: number;
  scoreRateVsRules: number;
  meanMargin: number;
  theaterScoreRates: Record<D97TheaterId, number>;
  violations: number;
}

function evaluatePair(
  candidate: D113CommanderProfile,
  opp: D113CommanderProfile,
  seed: number,
  theater: D97TheaterId,
  maxTicks: number,
): { scoreRate: number; meanMargin: number; violations: number } {
  assertD113EsSeed(seed);
  const m0 = runLiveEsMatch({ seed, theater, seat0: candidate, seat1: opp, maxTicks });
  const m1 = runLiveEsMatch({ seed, theater, seat0: opp, seat1: candidate, maxTicks });

  const s0 = m0.outcome === 'seat0_win' ? 1 : m0.outcome === 'draw' ? 0.5 : 0;
  const s1 = m1.outcome === 'seat1_win' ? 1 : m1.outcome === 'draw' ? 0.5 : 0;
  const meanMargin = 0.5 * (m0.scoreMargin - m1.scoreMargin);
  const violations =
    m0.conservationViolations +
    m0.trueDeadViolations +
    m0.fogLeakViolations +
    m0.nanViolations +
    m1.conservationViolations +
    m1.trueDeadViolations +
    m1.fogLeakViolations +
    m1.nanViolations;

  return {
    scoreRate: 0.5 * (s0 + s1),
    meanMargin,
    violations,
  };
}

function evaluateValidation(
  weights: D84NeuralMlpWeights,
  valSeeds: readonly number[],
  theaters: readonly D97TheaterId[],
  opponents: readonly D113CommanderProfile[],
  maxTicks: number,
  tag: string,
): EvalStats {
  const candidate = createAttentionMemoryProfile(
    'attention_memory_v3',
    'ES Candidate v3',
    'D113 ES candidate',
    tag,
    weights,
  );

  let totalMargin = 0;
  let pairCount = 0;
  let totalMatches = 0;
  const oppScore: Record<string, number> = {};
  const oppN: Record<string, number> = {};
  for (const opp of opponents) {
    oppScore[opp.id] = 0;
    oppN[opp.id] = 0;
  }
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

  for (const seed of valSeeds) {
    for (const theater of theaters) {
      for (const opp of opponents) {
        const r = evaluatePair(candidate, opp, seed, theater, maxTicks);
        totalMargin += r.meanMargin;
        pairCount += 1;
        totalMatches += 2;
        tScore[theater] += r.scoreRate * 2;
        tN[theater] += 2;
        oppScore[opp.id] += r.scoreRate * 2;
        oppN[opp.id] += 2;
        violations += r.violations;
      }
    }
  }

  const meanMargin = totalMargin / Math.max(1, pairCount);
  const srV2 = (oppScore.attention_memory_v2 ?? 0) / Math.max(1, oppN.attention_memory_v2 ?? 1);
  const srV1 = (oppScore.attention_memory_trained ?? 0) / Math.max(1, oppN.attention_memory_trained ?? 1);
  const srDist = (oppScore.distilled_45k_v3 ?? 0) / Math.max(1, oppN.distilled_45k_v3 ?? 1);
  const srRules = (oppScore.rules_baseline ?? 0) / Math.max(1, oppN.rules_baseline ?? 1);

  const theaterScoreRates: Record<D97TheaterId, number> = {
    v3_contested_ridge: Number((tScore.v3_contested_ridge / Math.max(1, tN.v3_contested_ridge)).toFixed(4)),
    v3_mixed_crossing: Number((tScore.v3_mixed_crossing / Math.max(1, tN.v3_mixed_crossing)).toFixed(4)),
    v4_supply_lines: Number((tScore.v4_supply_lines / Math.max(1, tN.v4_supply_lines)).toFixed(4)),
  };

  const minTheater = Math.min(
    theaterScoreRates.v3_contested_ridge,
    theaterScoreRates.v3_mixed_crossing,
    theaterScoreRates.v4_supply_lines,
  );

  // Balanced multi-opponent objective emphasizing beating v2 & v1 while avoiding theater collapse
  const fitness =
    (oppN.rules_baseline ?? 0) > 0
      ? 0.32 * srV2 + 0.28 * srV1 + 0.15 * srDist + 0.10 * srRules + 0.10 * (0.5 + Math.tanh(meanMargin * 4) * 0.5) + 0.05 * minTheater
      : 0.42 * srV2 + 0.33 * srV1 + 0.18 * (0.5 + Math.tanh(meanMargin * 4) * 0.5) + 0.07 * minTheater;

  return {
    fitness,
    matches: totalMatches,
    scoreRateVsV2: Number(srV2.toFixed(4)),
    scoreRateVsV1: Number(srV1.toFixed(4)),
    scoreRateVsDistilled: Number(srDist.toFixed(4)),
    scoreRateVsRules: Number(srRules.toFixed(4)),
    meanMargin: Number(meanMargin.toFixed(4)),
    theaterScoreRates,
    violations,
  };
}

function main() {
  const tStart = Date.now();
  const baseWeights = D97_ATTENTION_V2_BUNDLE.weights;
  const paramCount = countWeights(baseWeights);
  const baseDigest = digestWeights(baseWeights);
  const opponents: readonly D113CommanderProfile[] = [
    D113_COMMANDERS.attention_memory_v2,
    D113_COMMANDERS.attention_memory_trained,
    D113_COMMANDERS.distilled_45k_v3,
    D113_COMMANDERS.rules_baseline,
  ];
  const valSeeds = [D113_DEFAULT_DEV_VAL_SEEDS[0]];

  for (const s of [...D113_DEFAULT_DEV_ES_SEEDS, ...valSeeds]) {
    assertD113EsSeed(s);
  }

  console.log('=== D113 DEV-ONLY LONG-HORIZON LIVE-PHYSICS ES TRAINING FOR attention_memory_v3 ===');
  console.log(`Warm-start: D97 attention_memory_v2 (${paramCount} params, digest=${baseDigest})`);
  console.log(`Dev ES seeds (181.00M-181.24M): ${D113_DEFAULT_DEV_ES_SEEDS.join(', ')}`);
  console.log(`Dev VAL seeds (181.25M-181.39M): ${valSeeds.join(', ')} (disjoint from ES & eval)`);
  console.log(`ZERO sealed seed access (181.50M-181.99M never referenced).`);

  let totalEsMatchesRun = 0;
  let theta = flattenWeights(baseWeights);
  const rng = mulberry32(TRAINER_SEED);

  const valOpponents = [D113_COMMANDERS.attention_memory_v2, D113_COMMANDERS.attention_memory_trained] as const;
  const baselineVal = evaluateValidation(
    baseWeights,
    valSeeds,
    D113_DEFAULT_THEATERS,
    valOpponents,
    VAL_MAX_TICKS,
    'd113_es_baseline_val',
  );
  totalEsMatchesRun += baselineVal.matches;
  console.log(
    `[Gen 0 baseline] valFitness=${baselineVal.fitness.toFixed(4)} vsV2=${(baselineVal.scoreRateVsV2 * 100).toFixed(1)}% vsV1=${(baselineVal.scoreRateVsV1 * 100).toFixed(1)}% vsDist=${(baselineVal.scoreRateVsDistilled * 100).toFixed(1)}% vsRules=${(baselineVal.scoreRateVsRules * 100).toFixed(1)}% margin=${baselineVal.meanMargin.toFixed(4)} ridge=${(baselineVal.theaterScoreRates.v3_contested_ridge * 100).toFixed(1)}% cross=${(baselineVal.theaterScoreRates.v3_mixed_crossing * 100).toFixed(1)}% supply=${(baselineVal.theaterScoreRates.v4_supply_lines * 100).toFixed(1)}% viol=${baselineVal.violations}`,
  );

  let bestGen = 0;
  let bestWeights = baseWeights;
  let bestVal = baselineVal;

  for (let gen = 1; gen <= GENERATIONS; gen += 1) {
    const genSeed = D113_DEFAULT_DEV_ES_SEEDS[(gen - 1) % D113_DEFAULT_DEV_ES_SEEDS.length];
    const grad = new Array<number>(paramCount).fill(0);
    let diffAbsSum = 0;
    let totalViol = 0;

    for (let p = 0; p < ANTITHETIC_PAIRS_PER_GEN; p += 1) {
      const theater = D113_DEFAULT_THEATERS[p % D113_DEFAULT_THEATERS.length];
      const opp = opponents[(Math.floor(p / D113_DEFAULT_THEATERS.length) + (gen - 1) * 2) % opponents.length];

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
        'attention_memory_v3',
        'ES+',
        'D113 ES+',
        `g${gen}_p${p}_pos`,
        unflattenWeights(flatPos, baseWeights),
      );
      const candNeg = createAttentionMemoryProfile(
        'attention_memory_v3',
        'ES-',
        'D113 ES-',
        `g${gen}_p${p}_neg`,
        unflattenWeights(flatNeg, baseWeights),
      );

      const evPos = evaluatePair(candPos, opp, genSeed, theater, ES_MAX_TICKS);
      const evNeg = evaluatePair(candNeg, opp, genSeed, theater, ES_MAX_TICKS);
      totalEsMatchesRun += 4;
      totalViol += evPos.violations + evNeg.violations;

      const fPos = 0.65 * evPos.scoreRate + 0.35 * (0.5 + Math.tanh(evPos.meanMargin * 4) * 0.5);
      const fNeg = 0.65 * evNeg.scoreRate + 0.35 * (0.5 + Math.tanh(evNeg.meanMargin * 4) * 0.5);
      const oppWeight =
        opp.id === 'attention_memory_v2'
          ? 1.25
          : opp.id === 'attention_memory_trained'
            ? 1.15
            : 1.0;
      const diff = (fPos - fNeg) * oppWeight;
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

    if (gen === 2 || gen === GENERATIONS) {
    const val = evaluateValidation(
      candWeights,
      valSeeds,
      D113_DEFAULT_THEATERS,
      valOpponents,
      VAL_MAX_TICKS,
      `d113_es_g${gen}_val`,
    );
    totalEsMatchesRun += val.matches;
    const improved = val.fitness > bestVal.fitness + 1e-6;
    if (improved) {
      bestGen = gen;
      bestWeights = candWeights;
      bestVal = val;
    }
    console.log(
      `  -> [VAL Gen ${gen}] fitness=${val.fitness.toFixed(4)} vsV2=${(val.scoreRateVsV2 * 100).toFixed(1)}% vsV1=${(val.scoreRateVsV1 * 100).toFixed(1)}% vsDist=${(val.scoreRateVsDistilled * 100).toFixed(1)}% vsRules=${(val.scoreRateVsRules * 100).toFixed(1)}% margin=${val.meanMargin.toFixed(4)} ridge=${(val.theaterScoreRates.v3_contested_ridge * 100).toFixed(1)}% cross=${(val.theaterScoreRates.v3_mixed_crossing * 100).toFixed(1)}% supply=${(val.theaterScoreRates.v4_supply_lines * 100).toFixed(1)}% viol=${val.violations}${improved ? ' *NEW BEST*' : ''}`,
    );
    }
  }

  const finalDigest = digestWeights(bestWeights);
  const elapsedSec = ((Date.now() - tStart) / 1000).toFixed(1);
  console.log(
    `\nSelected Gen ${bestGen} (${elapsedSec}s, ${totalEsMatchesRun} total live ES+val matches): valFitness ${baselineVal.fitness.toFixed(4)} -> ${bestVal.fitness.toFixed(4)} | vsV2 ${(baselineVal.scoreRateVsV2 * 100).toFixed(1)}% -> ${(bestVal.scoreRateVsV2 * 100).toFixed(1)}% | vsV1 ${(baselineVal.scoreRateVsV1 * 100).toFixed(1)}% -> ${(bestVal.scoreRateVsV1 * 100).toFixed(1)}% | digest=${finalDigest}`,
  );

  const fmtArr = (arr: readonly number[], perLine = 8): string => {
    const lines: string[] = [];
    for (let i = 0; i < arr.length; i += perLine) {
      lines.push('      ' + arr.slice(i, i + perLine).map((v) => Number(v.toFixed(6))).join(', ') + ',');
    }
    return lines.join('\n');
  };

  const outPath = resolve(
    'packages/simulation-core/src/v4/d113_attention_memory_v3/attentionV3Weights.ts',
  );
  const content = `import type { D113AttentionV3Bundle } from './types.js';

/**
 * Frozen D113 attention_memory_v3 (495 params, 24->14->8 + commitment head).
 * Warm-started from D97 attention_memory_v2 (digest ${baseDigest}).
 * Refined via deterministic dev-only long-horizon live BattleSimulation Evolution Strategies
 * strictly inside 181,000,000-181,399,999. ZERO sealed seed access.
 */
export const D113_ATTENTION_V3_BUNDLE: D113AttentionV3Bundle = {
  version: 'd113-attention-v3',
  optimizationMethod: 'dev_only_live_es_antithetic_long_horizon',
  warmStartSource: 'D97_ATTENTION_V2_BUNDLE.weights',
  warmStartDigest: '${baseDigest}',
  trainerSeed: ${TRAINER_SEED},
  devEsSeeds: [${D113_DEFAULT_DEV_ES_SEEDS.join(', ')}],
  devValidationSeeds: [${valSeeds.join(', ')}],
  sealedSeedsAccessed: false,
  generations: ${GENERATIONS},
  antitheticPairsPerGen: ${ANTITHETIC_PAIRS_PER_GEN},
  esMaxTicks: ${ES_MAX_TICKS},
  valMaxTicks: ${VAL_MAX_TICKS},
  sigma: ${SIGMA},
  learningRate: ${LEARNING_RATE},
  weightDecay: ${WEIGHT_DECAY},
  opponents: ['attention_memory_v2', 'attention_memory_trained', 'distilled_45k_v3', 'rules_baseline'],
  theaters: ['v3_contested_ridge', 'v3_mixed_crossing', 'v4_supply_lines'],
  selectedGeneration: ${bestGen},
  paramCount: ${paramCount},
  baselineValidationFitness: ${Number(baselineVal.fitness.toFixed(6))},
  selectedValidationFitness: ${Number(bestVal.fitness.toFixed(6))},
  baselineValidationScoreRateVsV2: ${baselineVal.scoreRateVsV2},
  selectedValidationScoreRateVsV2: ${bestVal.scoreRateVsV2},
  baselineValidationScoreRateVsV1: ${baselineVal.scoreRateVsV1},
  selectedValidationScoreRateVsV1: ${bestVal.scoreRateVsV1},
  baselineValidationScoreRateVsDistilled: ${baselineVal.scoreRateVsDistilled},
  selectedValidationScoreRateVsDistilled: ${bestVal.scoreRateVsDistilled},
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
