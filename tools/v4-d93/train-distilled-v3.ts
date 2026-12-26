import fs from 'node:fs';
import path from 'node:path';
import type { ArmyId } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../packages/simulation-core/src/BattleSimulation.js';
import {
  applyDecisionToLiveSim,
  assertD93SeedInSplit,
  buildLiveScenario,
  countWeights,
  createInitialMemory,
  D84_ACTIONS,
  D84_TRAINED_WEIGHTS,
  D93_DEFAULT_DECISION_INTERVAL_TICKS,
  D93_DEFAULT_DEV_CALIBRATION_SEEDS,
  D93_DEFAULT_MAX_TICKS,
  D93_DEFAULT_THEATERS,
  digestWeights,
  extractAttentionFeatures,
  extractLiveLawfulObservation,
  extractStudentFeatures,
  extractTeacherFeatures,
  forwardMlp,
  getD93CommanderProfile,
  mulberry32,
  softmaxPickAction,
  summarizeBeliefs,
  targetForAction,
  type D84NeuralMlpWeights,
  type D93CommanderId,
  type D93TheaterId,
} from '../../packages/simulation-core/src/v4/d93_multiseed_neural_v3/index.js';

interface DistillationSample {
  theater: D93TheaterId;
  weight: number;
  features: number[];
  targetProbs: number[];
  targetActionIdx: number;
  targetCommitment: number;
}

const RIDGE_SAMPLE_WEIGHT = 3.0;

function softmax(logits: readonly number[], temp: number): number[] {
  let maxVal = -Infinity;
  for (let i = 0; i < logits.length; i += 1) {
    if (logits[i] > maxVal) maxVal = logits[i];
  }
  const t = Math.max(0.05, temp);
  const exps = logits.map((v) => Math.exp((v - maxVal) / t));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((e) => e / sum);
}

function argmax(arr: readonly number[]): number {
  let best = 0;
  for (let i = 1; i < arr.length; i += 1) {
    if (arr[i] > arr[best]) best = i;
  }
  return best;
}

function cloneWeights(w: D84NeuralMlpWeights) {
  return {
    inputDim: w.inputDim,
    hiddenDim: w.hiddenDim,
    outputDim: w.outputDim,
    w1: [...w.w1],
    b1: [...w.b1],
    w2: [...w.w2],
    b2: [...w.b2],
    wc: [...w.wc],
    bc: w.bc,
    temperature: w.temperature,
  };
}

function collectDevLiveSamples(): {
  samples: DistillationSample[];
  theaterStats: Record<
    string,
    { matches: number; decisive: number; samples: number; avgDeaths: number; avgTicks: number }
  >;
} {
  const attW = D84_TRAINED_WEIGHTS.attention_memory_trained;
  const teaW = D84_TRAINED_WEIGHTS.teacher_250k_trained;
  const samples: DistillationSample[] = [];
  const theaterStats: Record<
    string,
    { matches: number; decisive: number; samples: number; avgDeaths: number; avgTicks: number }
  > = {};

  const matchups: Array<[D93CommanderId, D93CommanderId]> = [
    ['attention_memory_trained', 'rules_baseline'],
    ['rules_baseline', 'teacher_250k_trained'],
    ['attention_memory_trained', 'teacher_250k_trained'],
    ['teacher_250k_trained', 'attention_memory_trained'],
  ];

  const maxTicks = D93_DEFAULT_MAX_TICKS;
  const interval = D93_DEFAULT_DECISION_INTERVAL_TICKS;

  for (const theater of D93_DEFAULT_THEATERS) {
    let matches = 0;
    let decisive = 0;
    let theaterSamples = 0;
    let deathSum = 0;
    let tickSum = 0;

    // Ridge-balanced distillation: upweight v3_contested_ridge and balance teacher blend
    const isRidge = theater === 'v3_contested_ridge';
    const sampleWeight = isRidge ? RIDGE_SAMPLE_WEIGHT : 1.0;
    const attMix = isRidge ? 0.50 : 0.78;
    const teaMix = 1.0 - attMix;

    for (const seed of D93_DEFAULT_DEV_CALIBRATION_SEEDS) {
      assertD93SeedInSplit(seed, 'dev');
      for (const [seat0, seat1] of matchups) {
        const scenario = buildLiveScenario(theater, seed);
        const sim = new BattleSimulation(scenario, false);
        const profiles = [getD93CommanderProfile(seat0), getD93CommanderProfile(seat1)] as const;
        const memories = [createInitialMemory(), createInitialMemory()] as const;
        const attShadowMem = [createInitialMemory(), createInitialMemory()] as const;
        const teaShadowMem = [createInitialMemory(), createInitialMemory()] as const;
        const stuShadowMem = [createInitialMemory(), createInitialMemory()] as const;
        const rngs = [
          mulberry32((seed ^ 0x51a7c3) >>> 0),
          mulberry32((seed ^ 0x9b3e1d) >>> 0),
        ] as const;

        for (let stepIdx = 0; stepIdx < maxTicks; stepIdx += 1) {
          sim.step(undefined, false);
          if (sim.tick === 1 || sim.tick % interval === 0) {
            for (const side of [0, 1] as const) {
              const armyId: ArmyId = side;
              const ext = extractLiveLawfulObservation(sim, armyId, theater, maxTicks);

              const bAtt = summarizeBeliefs(ext.observation, attShadowMem[side]);
              const { features: fAtt } = extractAttentionFeatures(
                ext.observation,
                attShadowMem[side],
                bAtt,
              );
              const attOut = forwardMlp(attW, fAtt);
              const attProbs = softmax(attOut.logits, Math.max(0.25, attW.temperature));

              const bTea = summarizeBeliefs(ext.observation, teaShadowMem[side]);
              const fTea = extractTeacherFeatures(ext.observation, teaShadowMem[side], bTea);
              const teaOut = forwardMlp(teaW, fTea);
              const teaProbs = softmax(teaOut.logits, Math.max(0.25, teaW.temperature));

              const targetProbs = attProbs.map((p, i) => attMix * p + teaMix * teaProbs[i]);
              const targetActionIdx = argmax(targetProbs);
              const targetCommitment = attMix * attOut.commitment + teaMix * teaOut.commitment;

              const bStu = summarizeBeliefs(ext.observation, stuShadowMem[side]);
              const fStu = extractStudentFeatures(ext.observation, stuShadowMem[side], bStu);
              attShadowMem[side].lastAction = D84_ACTIONS[argmax(attOut.logits)];
              teaShadowMem[side].lastAction = D84_ACTIONS[argmax(teaOut.logits)];
              stuShadowMem[side].lastAction = D84_ACTIONS[targetActionIdx];

              samples.push({
                theater,
                weight: sampleWeight,
                features: fStu,
                targetProbs,
                targetActionIdx,
                targetCommitment,
              });
              theaterSamples += 1;

              const dec = profiles[side].decide(ext.observation, memories[side], rngs[side]);
              applyDecisionToLiveSim(sim, armyId, dec, ext.frame);
            }
          }
          if (sim.winnerArmyId >= 0) break;
        }

        const sums = sim.getArmySummaries();
        const totalDeaths = sums[0].casualties + sums[1].casualties;
        const c0 = sim.mission?.current.score.controlTicks?.[0] ?? 0;
        const c1 = sim.mission?.current.score.controlTicks?.[1] ?? 0;
        const totC = Math.max(1, c0 + c1);
        const s0Score =
          0.45 * (sums[0].alive / Math.max(1, sums[0].initial)) +
          0.30 * (sums[1].casualties / Math.max(1, sums[1].initial)) +
          0.25 * (c0 + c1 > 0 ? c0 / totC : 0.5);
        const s1Score =
          0.45 * (sums[1].alive / Math.max(1, sums[1].initial)) +
          0.30 * (sums[0].casualties / Math.max(1, sums[0].initial)) +
          0.25 * (c0 + c1 > 0 ? c1 / totC : 0.5);
        const isDecisive = sim.winnerArmyId >= 0 || Math.abs(s0Score - s1Score) > 0.002;
        matches += 1;
        if (isDecisive) decisive += 1;
        deathSum += totalDeaths;
        tickSum += sim.tick;
      }
    }

    theaterStats[theater] = {
      matches,
      decisive,
      samples: theaterSamples,
      avgDeaths: Number((deathSum / Math.max(1, matches)).toFixed(1)),
      avgTicks: Number((tickSum / Math.max(1, matches)).toFixed(1)),
    };
  }

  return { samples, theaterStats };
}

function measureAgreement(
  weights: D84NeuralMlpWeights,
  samples: readonly DistillationSample[],
  theaterFilter?: D93TheaterId,
): number {
  let match = 0;
  let total = 0;
  for (const s of samples) {
    if (theaterFilter && s.theater !== theaterFilter) continue;
    total += 1;
    const out = forwardMlp(weights, s.features);
    if (argmax(out.logits) === s.targetActionIdx) match += 1;
  }
  return Number((match / Math.max(1, total)).toFixed(4));
}

function trainStudentWeighted(
  samples: readonly DistillationSample[],
  initWeights: D84NeuralMlpWeights,
  epochs: number,
  lr: number,
  l2: number,
): D84NeuralMlpWeights {
  const w = cloneWeights(initWeights);
  const { inputDim, hiddenDim, outputDim } = w;
  const rng = mulberry32(161_093_093);

  const mW1 = new Float64Array(w.w1.length);
  const vW1 = new Float64Array(w.w1.length);
  const mB1 = new Float64Array(w.b1.length);
  const vB1 = new Float64Array(w.b1.length);
  const mW2 = new Float64Array(w.w2.length);
  const vW2 = new Float64Array(w.w2.length);
  const mB2 = new Float64Array(w.b2.length);
  const vB2 = new Float64Array(w.b2.length);
  const mWc = new Float64Array(w.wc.length);
  const vWc = new Float64Array(w.wc.length);
  let mBc = 0;
  let vBc = 0;

  const beta1 = 0.9;
  const beta2 = 0.999;
  const eps = 1e-8;
  let step = 0;

  const batchSize = 48;
  const order = samples.map((_, i) => i);

  for (let epoch = 0; epoch < epochs; epoch += 1) {
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = order[i];
      order[i] = order[j];
      order[j] = tmp;
    }

    const curLr = lr * (0.12 + 0.88 * Math.cos((Math.PI * 0.5 * epoch) / epochs));

    for (let start = 0; start < order.length; start += batchSize) {
      const end = Math.min(order.length, start + batchSize);
      let weightSum = 0;
      for (let bi = start; bi < end; bi += 1) {
        weightSum += samples[order[bi]].weight;
      }
      const norm = Math.max(1e-6, weightSum);

      const gW1 = new Float64Array(w.w1.length);
      const gB1 = new Float64Array(w.b1.length);
      const gW2 = new Float64Array(w.w2.length);
      const gB2 = new Float64Array(w.b2.length);
      const gWc = new Float64Array(w.wc.length);
      let gBc = 0;

      for (let bi = start; bi < end; bi += 1) {
        const s = samples[order[bi]];
        const sw = s.weight / norm;
        const x = s.features;
        const { logits, hidden, commitment } = forwardMlp(w, x);
        const probs = softmax(logits, 1.0);

        const dLogits = new Array<number>(outputDim);
        for (let o = 0; o < outputDim; o += 1) {
          dLogits[o] = (probs[o] - s.targetProbs[o]) * sw;
        }

        const dHidden = new Float64Array(hiddenDim);
        for (let o = 0; o < outputDim; o += 1) {
          const dl = dLogits[o];
          gB2[o] += dl;
          const rowOff = o * hiddenDim;
          for (let h = 0; h < hiddenDim; h += 1) {
            gW2[rowOff + h] += dl * hidden[h];
            dHidden[h] += dl * w.w2[rowOff + h];
          }
        }

        for (let h = 0; h < hiddenDim; h += 1) {
          const dtanh = dHidden[h] * (1 - hidden[h] * hidden[h]);
          gB1[h] += dtanh;
          const rowOff = h * inputDim;
          for (let i = 0; i < inputDim; i += 1) {
            gW1[rowOff + i] += dtanh * x[i];
          }
        }

        const sig = (commitment - 0.44) / 0.48;
        const dCommit = 2 * (commitment - s.targetCommitment) * 0.48 * sig * (1 - sig) * sw;
        gBc += dCommit;
        for (let i = 0; i < inputDim; i += 1) {
          gWc[i] += dCommit * x[i];
        }
      }

      step += 1;
      const b1c = 1 - Math.pow(beta1, step);
      const b2c = 1 - Math.pow(beta2, step);

      const updateArr = (
        param: number[],
        grad: Float64Array,
        m: Float64Array,
        v: Float64Array,
        applyL2: boolean,
      ) => {
        for (let i = 0; i < param.length; i += 1) {
          const g = grad[i] + (applyL2 ? l2 * param[i] : 0);
          m[i] = beta1 * m[i] + (1 - beta1) * g;
          v[i] = beta2 * v[i] + (1 - beta2) * g * g;
          const mh = m[i] / b1c;
          const vh = v[i] / b2c;
          param[i] -= (curLr * mh) / (Math.sqrt(vh) + eps);
        }
      };

      updateArr(w.w1, gW1, mW1, vW1, true);
      updateArr(w.b1, gB1, mB1, vB1, false);
      updateArr(w.w2, gW2, mW2, vW2, true);
      updateArr(w.b2, gB2, mB2, vB2, false);
      updateArr(w.wc, gWc, mWc, vWc, true);

      mBc = beta1 * mBc + (1 - beta1) * gBc;
      vBc = beta2 * vBc + (1 - beta2) * gBc * gBc;
      w.bc -= (curLr * (mBc / b1c)) / (Math.sqrt(vBc / b2c) + eps);
    }
  }

  return {
    inputDim: w.inputDim,
    hiddenDim: w.hiddenDim,
    outputDim: w.outputDim,
    w1: w.w1.map((v) => Number(v.toFixed(6))),
    b1: w.b1.map((v) => Number(v.toFixed(6))),
    w2: w.w2.map((v) => Number(v.toFixed(6))),
    b2: w.b2.map((v) => Number(v.toFixed(6))),
    wc: w.wc.map((v) => Number(v.toFixed(6))),
    bc: Number(w.bc.toFixed(6)),
    temperature: 0.25,
  };
}

function fmtArr(arr: readonly number[]): string {
  const chunks: string[] = [];
  for (let i = 0; i < arr.length; i += 8) {
    chunks.push('    ' + arr.slice(i, i + 8).map((v) => v.toFixed(6)).join(', '));
  }
  return '[\n' + chunks.join(',\n') + ',\n  ]';
}

function main(): void {
  console.log('=== D93 DEV-ONLY RIDGE-BALANCED DISTILLATION FOR distilled_45k_v3 ===');
  console.log(`Dev calibration seeds: ${D93_DEFAULT_DEV_CALIBRATION_SEEDS.join(', ')}`);
  console.log(`Ridge sample weight: ${RIDGE_SAMPLE_WEIGHT}x`);

  const { samples, theaterStats } = collectDevLiveSamples();
  const ridgeSamples = samples.filter((s) => s.theater === 'v3_contested_ridge').length;
  const weightedTotal = samples.reduce((acc, s) => acc + s.weight, 0);

  console.log(
    `Collected ${samples.length} live dev samples (${ridgeSamples} ridge, weighted total=${weightedTotal}). ZERO sealed seed access.`,
  );
  for (const [t, st] of Object.entries(theaterStats)) {
    console.log(
      `  ${t}: ${st.decisive}/${st.matches} decisive, samples=${st.samples}, avgDeaths=${st.avgDeaths}, avgTicks=${st.avgTicks}`,
    );
  }

  const initW = D84_TRAINED_WEIGHTS.distilled_45k_trained;
  const preAgree = measureAgreement(initW, samples);
  const preRidge = measureAgreement(initW, samples, 'v3_contested_ridge');
  const epochs = 120;
  const calibrated = trainStudentWeighted(samples, initW, epochs, 0.015, 0.0004);
  const postAgree = measureAgreement(calibrated, samples);
  const postRidge = measureAgreement(calibrated, samples, 'v3_contested_ridge');
  const digest = digestWeights(calibrated);
  const params = countWeights(calibrated);

  console.log(
    `Overall agreement: ${(preAgree * 100).toFixed(2)}% -> ${(postAgree * 100).toFixed(2)}%`,
  );
  console.log(
    `Ridge agreement:   ${(preRidge * 100).toFixed(2)}% -> ${(postRidge * 100).toFixed(2)}%`,
  );
  console.log(`distilled_45k_v3 params=${params}, digest=${digest}`);

  const check = forwardMlp(calibrated, samples[0].features);
  const pick = softmaxPickAction(check.logits, calibrated.temperature, mulberry32(42));
  const sector = targetForAction(pick.action, 'left', 'center');
  console.log(
    `Sanity forward pick: action=${pick.action}, targetSector=${sector}, commit=${check.commitment.toFixed(3)}`,
  );

  const outPath = path.resolve(
    process.cwd(),
    'packages/simulation-core/src/v4/d93_multiseed_neural_v3/distilledV3Weights.ts',
  );
  const fileContent = `import type { D93DistilledV3Bundle } from './types.js';

/**
 * Ridge-balanced live-calibrated 275-parameter compact student (16->10->8 + commitment head).
 * Distilled strictly on DEV multi-seed live BattleSimulation rollouts (161,000,000-161,849,999).
 * v3_contested_ridge samples upweighted ${RIDGE_SAMPLE_WEIGHT}x with 50/50 attention/teacher blend.
 * ZERO sealed seed access.
 */
export const D93_DISTILLED_V3_BUNDLE: D93DistilledV3Bundle = {
  version: 'd93-distilled-v3',
  calibrationMethod: 'dev_multiseed_ridge_balanced_kl_mse_adam',
  devCalibrationSeeds: [${D93_DEFAULT_DEV_CALIBRATION_SEEDS.join(', ')}],
  sealedSeedsAccessed: false,
  ridgeSampleWeight: ${RIDGE_SAMPLE_WEIGHT},
  samplesCollected: ${samples.length},
  ridgeSamplesCollected: ${ridgeSamples},
  weightedSampleTotal: ${weightedTotal},
  epochs: ${epochs},
  paramCount: ${params},
  preCalibrationAgreement: ${preAgree},
  postCalibrationAgreement: ${postAgree},
  preRidgeAgreement: ${preRidge},
  postRidgeAgreement: ${postRidge},
  weightDigest: '${digest}',
  weights: {
    inputDim: ${calibrated.inputDim},
    hiddenDim: ${calibrated.hiddenDim},
    outputDim: ${calibrated.outputDim},
    w1: ${fmtArr(calibrated.w1)},
    b1: ${fmtArr(calibrated.b1)},
    w2: ${fmtArr(calibrated.w2)},
    b2: ${fmtArr(calibrated.b2)},
    wc: ${fmtArr(calibrated.wc)},
    bc: ${calibrated.bc.toFixed(6)},
    temperature: ${calibrated.temperature},
  },
};
`;
  fs.writeFileSync(outPath, fileContent, 'utf8');
  console.log(`Wrote calibrated weights to ${outPath}`);
}

main();
