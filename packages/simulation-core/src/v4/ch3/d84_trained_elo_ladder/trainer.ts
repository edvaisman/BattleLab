import { runD84MatchWithProfiles } from './arena';
import {
  createAttentionMemoryProfile,
  createDistilledStudentProfile,
  createTeacherProfile,
  getCommanderProfile,
} from './commanders';
import {
  createInitialMemory,
  extractStudentFeatures,
  extractTeacherFeatures,
  summarizeBeliefs,
} from './features';
import { sanitizeLawfulObservation } from './lawfulObserver';
import {
  countWeights,
  createZeroTemplate,
  digestWeights,
  flattenWeights,
  forwardMlp,
  roundWeights,
  unflattenWeights,
} from './models';
import {
  assertD84SeedInRange,
  createMulberry32,
  DEFAULT_D84_TRAIN_SEEDS,
  deriveSubSeed,
  hashStringHex,
} from './seeds';
import { D84_THEATER_IDS } from './theaters';
import type {
  D84CommanderProfile,
  D84NeuralMlpWeights,
  D84TrainedWeightsBundle,
  D84TrainingMetrics,
  D84TrainingReport,
} from './types';

function gaussian(rng: () => number): number {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

interface EvalResult {
  fitness: number;
  matches: number;
  conservationViolations: number;
  fogLeakViolations: number;
  winRateVsRules: number;
}

function evaluateCandidate(
  candidate: D84CommanderProfile,
  opponents: readonly { profile: D84CommanderProfile; weight: number }[],
  trainSeeds: readonly number[],
  decisionBudgetMs = 12.0,
): EvalResult {
  let weightedScore = 0;
  let totalWeight = 0;
  let matches = 0;
  let consViol = 0;
  let fogViol = 0;
  let rulesMatches = 0;
  let rulesScoreSum = 0;

  for (const opp of opponents) {
    for (const theater of D84_THEATER_IDS) {
      for (const seed of trainSeeds) {
        assertD84SeedInRange(seed, 'dev');
        const pairId = `train:${theater}:${seed}:${candidate.id}_vs_${opp.profile.id}`;
        const m0 = runD84MatchWithProfiles(
          {
            seed,
            split: 'dev',
            theater,
            seat0: candidate.id,
            seat1: opp.profile.id,
            pairId,
            isSwapped: false,
            decisionBudgetMs,
          },
          candidate,
          opp.profile,
        );
        const m1 = runD84MatchWithProfiles(
          {
            seed,
            split: 'dev',
            theater,
            seat0: opp.profile.id,
            seat1: candidate.id,
            pairId,
            isSwapped: true,
            decisionBudgetMs,
          },
          opp.profile,
          candidate,
        );

        consViol += m0.conservationViolations + m1.conservationViolations;
        fogViol += m0.fogLeakViolations + m1.fogLeakViolations;
        matches += 2;

        const s0 = m0.outcome === 'seat0_win' ? 1 : m0.outcome === 'draw' ? 0.5 : 0;
        const s1 = m1.outcome === 'seat1_win' ? 1 : m1.outcome === 'draw' ? 0.5 : 0;
        const pairScore = (s0 + s1) * 0.5;
        const pairMargin = (m0.scoreMargin - m1.scoreMargin) * 0.5;
        const combined = pairScore + 0.012 * Math.max(-25, Math.min(25, pairMargin));

        weightedScore += opp.weight * combined;
        totalWeight += opp.weight;

        if (opp.profile.id === 'rules_baseline') {
          rulesMatches += 2;
          rulesScoreSum += s0 + s1;
        }
      }
    }
  }

  return {
    fitness: totalWeight > 0 ? weightedScore / totalWeight : 0,
    matches,
    conservationViolations: consViol,
    fogLeakViolations: fogViol,
    winRateVsRules: rulesMatches > 0 ? rulesScoreSum / rulesMatches : 0,
  };
}

interface EsTrainOptions {
  readonly generations: number;
  readonly populationSize: number;
  readonly sigmaStart: number;
  readonly sigmaEnd: number;
  readonly learningRate: number;
  readonly eliteCount: number;
}

function trainWithElitistEs(
  template: D84NeuralMlpWeights,
  makeProfile: (w: D84NeuralMlpWeights) => D84CommanderProfile,
  opponents: readonly { profile: D84CommanderProfile; weight: number }[],
  trainSeeds: readonly number[],
  rng: () => number,
  opts: EsTrainOptions,
): {
  bestWeights: D84NeuralMlpWeights;
  initialFitness: number;
  finalFitness: number;
  bestGeneration: number;
  matchesEvaluated: number;
  conservationViolations: number;
  fogLeakViolations: number;
} {
  let mean = flattenWeights(template);
  let bestVec = [...mean];
  const initEval = evaluateCandidate(makeProfile(template), opponents, trainSeeds);
  let bestFitness = initEval.fitness;
  let bestGeneration = 0;
  let matchesEvaluated = initEval.matches;
  let consViol = initEval.conservationViolations;
  let fogViol = initEval.fogLeakViolations;

  for (let gen = 1; gen <= opts.generations; gen += 1) {
    const progress = (gen - 1) / Math.max(1, opts.generations - 1);
    const sigma = opts.sigmaStart + (opts.sigmaEnd - opts.sigmaStart) * progress;

    const candidates: Array<{ vec: number[]; fitness: number }> = [];
    // Keep current best as elitist anchor.
    candidates.push({ vec: [...bestVec], fitness: bestFitness });

    for (let p = 0; p < opts.populationSize; p += 1) {
      const base = p % 2 === 0 ? bestVec : mean;
      const vec = base.map((v) => v + sigma * gaussian(rng));
      const w = unflattenWeights(template, vec);
      const ev = evaluateCandidate(makeProfile(w), opponents, trainSeeds);
      matchesEvaluated += ev.matches;
      consViol += ev.conservationViolations;
      fogViol += ev.fogLeakViolations;
      candidates.push({ vec, fitness: ev.fitness });
    }

    candidates.sort((a, b) => b.fitness - a.fitness);
    if (candidates[0].fitness > bestFitness) {
      bestFitness = candidates[0].fitness;
      bestVec = [...candidates[0].vec];
      bestGeneration = gen;
    }

    // Update mean toward top-K elites (CEM / rank-weighted ES update).
    const k = Math.min(opts.eliteCount, candidates.length);
    const eliteMean = new Array<number>(mean.length).fill(0);
    for (let i = 0; i < k; i += 1) {
      for (let j = 0; j < mean.length; j += 1) {
        eliteMean[j] += candidates[i].vec[j];
      }
    }
    for (let j = 0; j < mean.length; j += 1) {
      eliteMean[j] /= k;
      mean[j] = (1 - opts.learningRate) * mean[j] + opts.learningRate * eliteMean[j];
    }
  }

  return {
    bestWeights: roundWeights(unflattenWeights(template, bestVec), 4),
    initialFitness: Number(initEval.fitness.toFixed(4)),
    finalFitness: Number(bestFitness.toFixed(4)),
    bestGeneration,
    matchesEvaluated,
    conservationViolations: consViol,
    fogLeakViolations: fogViol,
  };
}

interface DistillSample {
  studentFeatures: number[];
  teacherActionIdx: number;
  teacherLogits: number[];
}

function collectDistillationDataset(
  teacherWeights: D84NeuralMlpWeights,
  trainSeeds: readonly number[],
): DistillSample[] {
  const teacherProfile = createTeacherProfile(teacherWeights);
  const opponents = [
    getCommanderProfile('rules_baseline'),
    getCommanderProfile('lawful_flanker'),
    getCommanderProfile('lawful_cautious'),
  ];
  const samples: DistillSample[] = [];
  const teacherMem = createInitialMemory();
  const studentMem = createInitialMemory();

  for (const opp of opponents) {
    for (const theater of D84_THEATER_IDS) {
      for (const seed of trainSeeds.slice(0, 3)) {
        assertD84SeedInRange(seed, 'dev');
        runD84MatchWithProfiles(
          {
            seed,
            split: 'dev',
            theater,
            seat0: 'teacher_250k_trained',
            seat1: opp.id,
            pairId: `distill:${theater}:${seed}:${opp.id}`,
            isSwapped: false,
          },
          teacherProfile,
          opp,
          (raw, seat) => {
            if (seat !== 0) return;
            const obs = sanitizeLawfulObservation(raw);
            const bT = summarizeBeliefs(obs, teacherMem);
            const fT = extractTeacherFeatures(obs, teacherMem, bT);
            const tOut = forwardMlp(teacherWeights, fT);
            let bestIdx = 0;
            for (let i = 1; i < tOut.logits.length; i += 1) {
              if (tOut.logits[i] > tOut.logits[bestIdx]) bestIdx = i;
            }
            const bS = summarizeBeliefs(obs, studentMem);
            const fS = extractStudentFeatures(obs, studentMem, bS);
            samples.push({
              studentFeatures: fS,
              teacherActionIdx: bestIdx,
              teacherLogits: tOut.logits,
            });
          },
        );
      }
    }
  }
  return samples;
}

function distillStudentMlp(
  template: D84NeuralMlpWeights,
  samples: readonly DistillSample[],
  epochs = 28,
  lr = 0.035,
): { weights: D84NeuralMlpWeights; accuracy: number } {
  const { inputDim, hiddenDim, outputDim } = template;
  const w1 = [...template.w1];
  const b1 = [...template.b1];
  const w2 = [...template.w2];
  const b2 = [...template.b2];
  const wc = [...template.wc];
  const bc = template.bc;

  for (let ep = 0; ep < epochs; ep += 1) {
    const stepLr = lr * Math.pow(0.95, ep);
    for (const s of samples) {
      const x = s.studentFeatures;
      const hidden = new Array<number>(hiddenDim);
      for (let h = 0; h < hiddenDim; h += 1) {
        let acc = b1[h];
        const row = h * inputDim;
        for (let i = 0; i < inputDim; i += 1) acc += w1[row + i] * x[i];
        hidden[h] = Math.tanh(acc);
      }
      const logits = new Array<number>(outputDim);
      let maxL = -Infinity;
      for (let o = 0; o < outputDim; o += 1) {
        let acc = b2[o];
        const row = o * hiddenDim;
        for (let h = 0; h < hiddenDim; h += 1) acc += w2[row + h] * hidden[h];
        logits[o] = acc;
        if (acc > maxL) maxL = acc;
      }

      // Softmax cross-entropy against teacher hard+soft target.
      let sumE = 0;
      const probs = new Array<number>(outputDim);
      for (let o = 0; o < outputDim; o += 1) {
        const e = Math.exp(logits[o] - maxL);
        probs[o] = e;
        sumE += e;
      }
      const dLogit = new Array<number>(outputDim);
      for (let o = 0; o < outputDim; o += 1) {
        probs[o] /= sumE;
        const target = o === s.teacherActionIdx ? 1 : 0;
        dLogit[o] = probs[o] - target;
      }

      const dHidden = new Array<number>(hiddenDim).fill(0);
      for (let o = 0; o < outputDim; o += 1) {
        const row = o * hiddenDim;
        for (let h = 0; h < hiddenDim; h += 1) {
          dHidden[h] += dLogit[o] * w2[row + h];
          w2[row + h] -= stepLr * dLogit[o] * hidden[h];
        }
        b2[o] -= stepLr * dLogit[o];
      }

      for (let h = 0; h < hiddenDim; h += 1) {
        const dt = dHidden[h] * (1 - hidden[h] * hidden[h]);
        const row = h * inputDim;
        for (let i = 0; i < inputDim; i += 1) {
          w1[row + i] -= stepLr * dt * x[i];
        }
        b1[h] -= stepLr * dt;
      }
    }
  }

  const trained: D84NeuralMlpWeights = {
    inputDim,
    hiddenDim,
    outputDim,
    w1,
    b1,
    w2,
    b2,
    wc,
    bc,
    temperature: template.temperature,
  };

  let correct = 0;
  for (const s of samples) {
    const out = forwardMlp(trained, s.studentFeatures);
    let best = 0;
    for (let i = 1; i < out.logits.length; i += 1) {
      if (out.logits[i] > out.logits[best]) best = i;
    }
    if (best === s.teacherActionIdx) correct += 1;
  }

  return {
    weights: trained,
    accuracy: samples.length > 0 ? Number((correct / samples.length).toFixed(4)) : 0,
  };
}

export interface D84TrainOptions {
  trainerSeed?: number;
  devTrainingSeeds?: readonly number[];
  teacherGenerations?: number;
  studentGenerations?: number;
  attentionGenerations?: number;
  populationSize?: number;
}

export function runD84DevTrainer(opts?: D84TrainOptions): {
  bundle: D84TrainedWeightsBundle;
  report: D84TrainingReport;
} {
  const trainerSeed = opts?.trainerSeed ?? 152_000_101;
  const devTrainingSeeds = [...(opts?.devTrainingSeeds ?? DEFAULT_D84_TRAIN_SEEDS)];
  for (const seed of devTrainingSeeds) {
    assertD84SeedInRange(seed, 'dev');
  }
  const pop = opts?.populationSize ?? 16;

  const rules = getCommanderProfile('rules_baseline');
  const flanker = getCommanderProfile('lawful_flanker');
  const cautious = getCommanderProfile('lawful_cautious');

  const baseLeague = [
    { profile: rules, weight: 2.2 },
    { profile: flanker, weight: 1.0 },
    { profile: cautious, weight: 1.0 },
  ];

  // Stage 1: Train teacher_250k_trained on dev seeds only.
  const tRng = createMulberry32(deriveSubSeed(trainerSeed, 'teacher'));
  const tTemplate = createZeroTemplate(20, 20, 8, 0.12, tRng, 0.18);
  const tRes = trainWithElitistEs(tTemplate, createTeacherProfile, baseLeague, devTrainingSeeds, tRng, {
    generations: opts?.teacherGenerations ?? 28,
    populationSize: pop,
    sigmaStart: 0.24,
    sigmaEnd: 0.05,
    learningRate: 0.55,
    eliteCount: 4,
  });

  // Stage 2: Distill teacher -> distilled_45k_trained student, then ES fine-tune on dev league.
  const sRng = createMulberry32(deriveSubSeed(trainerSeed, 'student'));
  const sTemplate = createZeroTemplate(16, 10, 8, 0.14, sRng, 0.16);
  const distillSamples = collectDistillationDataset(tRes.bestWeights, devTrainingSeeds);
  const distilled = distillStudentMlp(sTemplate, distillSamples, 32, 0.04);
  const teacherProfile = createTeacherProfile(tRes.bestWeights);
  const studentLeague = [...baseLeague, { profile: teacherProfile, weight: 0.5 }];
  const sRes = trainWithElitistEs(distilled.weights, createDistilledStudentProfile, studentLeague, devTrainingSeeds, sRng, {
    generations: opts?.studentGenerations ?? 24,
    populationSize: pop,
    sigmaStart: 0.20,
    sigmaEnd: 0.045,
    learningRate: 0.55,
    eliteCount: 4,
  });

  // Stage 3: Train attention_memory_trained on dev league (including teacher & student).
  const aRng = createMulberry32(deriveSubSeed(trainerSeed, 'attention'));
  const aTemplate = createZeroTemplate(24, 14, 8, 0.12, aRng, 0.18);
  const studentProfile = createDistilledStudentProfile(sRes.bestWeights);
  const attLeague = [
    ...baseLeague,
    { profile: teacherProfile, weight: 0.4 },
    { profile: studentProfile, weight: 0.3 },
  ];
  const aRes = trainWithElitistEs(aTemplate, createAttentionMemoryProfile, attLeague, devTrainingSeeds, aRng, {
    generations: opts?.attentionGenerations ?? 26,
    populationSize: pop,
    sigmaStart: 0.22,
    sigmaEnd: 0.05,
    learningRate: 0.55,
    eliteCount: 4,
  });

  const tDigest = digestWeights(tRes.bestWeights);
  const sDigest = digestWeights(sRes.bestWeights);
  const aDigest = digestWeights(aRes.bestWeights);
  const weightDigest = hashStringHex(`${tDigest}|${sDigest}|${aDigest}`);

  const bundle: D84TrainedWeightsBundle = {
    version: 'd84-v1',
    trainerSeed,
    devTrainingSeeds,
    weightDigest,
    teacher_250k_trained: tRes.bestWeights,
    distilled_45k_trained: sRes.bestWeights,
    attention_memory_trained: aRes.bestWeights,
  };

  const metrics: D84TrainingMetrics[] = [
    {
      commanderId: 'teacher_250k_trained',
      generations: opts?.teacherGenerations ?? 28,
      initialFitness: tRes.initialFitness,
      finalFitness: tRes.finalFitness,
      bestGeneration: tRes.bestGeneration,
      trainMatchesEvaluated: tRes.matchesEvaluated,
      activeWeightCount: countWeights(tRes.bestWeights),
      weightDigest: tDigest,
    },
    {
      commanderId: 'distilled_45k_trained',
      generations: opts?.studentGenerations ?? 24,
      initialFitness: sRes.initialFitness,
      finalFitness: sRes.finalFitness,
      bestGeneration: sRes.bestGeneration,
      trainMatchesEvaluated: sRes.matchesEvaluated,
      distillationAccuracy: distilled.accuracy,
      activeWeightCount: countWeights(sRes.bestWeights),
      weightDigest: sDigest,
    },
    {
      commanderId: 'attention_memory_trained',
      generations: opts?.attentionGenerations ?? 26,
      initialFitness: aRes.initialFitness,
      finalFitness: aRes.finalFitness,
      bestGeneration: aRes.bestGeneration,
      trainMatchesEvaluated: aRes.matchesEvaluated,
      activeWeightCount: countWeights(aRes.bestWeights),
      weightDigest: aDigest,
    },
  ];

  const report: D84TrainingReport = {
    delivery: '84-trained-neural-elo-dethrone',
    trainerSeed,
    devTrainingSeeds,
    sealedSeedsTouched: 0,
    envFlagsUsed: 0,
    conservationViolationsDuringTraining:
      tRes.conservationViolations + sRes.conservationViolations + aRes.conservationViolations,
    fogLeakViolationsDuringTraining:
      tRes.fogLeakViolations + sRes.fogLeakViolations + aRes.fogLeakViolations,
    metrics,
    weightDigest,
  };

  return { bundle, report };
}
