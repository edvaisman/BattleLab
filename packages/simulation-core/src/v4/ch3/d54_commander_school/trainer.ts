/**
 * Neon #164 Delivery 54 — Commander School Trainer.
 *
 * Supports:
 *   1. Demonstrations (supervised imitation of expert teacher with rationales)
 *   2. Alternative continuations (counterfactual rollouts across every legal action)
 *   3. Self-play league against:
 *      - rules
 *      - profiles (methodical / aggressive / cautious / deceptive)
 *      - previous_checkpoints
 *      - live_peers
 *   4. Reversed-freeze General training (while commanders stay SHA-256 frozen)
 *
 * Strictly uses dev partition seeds and FAMILIAR (role, missionType) pairs during training.
 * Zero process.env flags.
 */

import {
  CommanderActor,
  GeneralActor,
  selectExpertDemonstration,
  selectRuleGeneralAction,
} from './actors.js';
import {
  generateSituationsForSeed,
  simulateActionContinuation,
} from './environment.js';
import { mean, round4 } from './rng.js';
import {
  GENERAL_ACTIONS,
  GENERAL_PROFILES,
  OPPONENT_FAMILIES,
  assertValidD54Seed,
  getActionsForMode,
  type CommanderSituation,
  type ContinuationSample,
  type DemonstrationSample,
  type GeneralAction,
  type OpponentFamily,
  type TrainingStageSummary,
} from './types.js';

export function buildDemonstrationDataset(
  devSeeds: readonly number[],
  situationsPerSeed: number,
  actionSpace: 'standard' | 'richer'
): DemonstrationSample[] {
  const samples: DemonstrationSample[] = [];
  for (const seed of devSeeds) {
    assertValidD54Seed(seed, 'dev');
    // Only train on FAMILIAR combinations so unfamiliar combinations remain strictly held out.
    const sits = generateSituationsForSeed(seed, situationsPerSeed, 'familiar');
    for (const situation of sits) {
      const demo = selectExpertDemonstration(situation, actionSpace);
      samples.push({
        situation,
        expertAction: demo.action,
        rationale: demo.rationale,
      });
    }
  }
  return samples;
}

export function trainFromDemonstrations(
  actor: CommanderActor,
  devSeeds: readonly number[],
  situationsPerSeed = 20,
  epochs = 6,
  lr = 0.08
): { summary: TrainingStageSummary; demoCount: number } {
  const dataset = buildDemonstrationDataset(devSeeds, situationsPerSeed, actor.actionSpace);
  let lossBefore = 0;
  let lossAfter = 0;
  let updates = 0;

  for (let epoch = 0; epoch < epochs; epoch++) {
    const epochLosses: number[] = [];
    const curLr = lr * (1 - 0.55 * (epoch / Math.max(1, epochs)));
    for (const sample of dataset) {
      const loss = actor.updateFromTarget(sample.situation, sample.expertAction, curLr, 1.0);
      epochLosses.push(loss);
      updates++;
    }
    if (epoch === 0) lossBefore = mean(epochLosses);
    if (epoch === epochs - 1) lossAfter = mean(epochLosses);
  }

  return {
    demoCount: dataset.length,
    summary: {
      stage: 'demonstrations',
      samplesProcessed: dataset.length,
      updatesApplied: updates,
      lossBefore: round4(lossBefore),
      lossAfter: round4(lossAfter),
      checkpointSha256: actor.checksum(),
    },
  };
}

/**
 * Generates counterfactual alternative continuations for every legal action
 * at each decision fork, then updates the actor toward the best continuation
 * weighted by its advantage over the actor's current baseline choice.
 */
export function buildAlternativeContinuations(
  actor: CommanderActor,
  general: GeneralActor,
  situations: readonly CommanderSituation[],
  opponent: OpponentFamily = 'rules'
): ContinuationSample[] {
  const actions = getActionsForMode(actor.actionSpace);
  const samples: ContinuationSample[] = [];

  for (const situation of situations) {
    const generalAction = general.selectAction(situation);
    const baselineAction = actor.selectAction(situation);
    const outcomes = actions.map((action) =>
      simulateActionContinuation(situation, action, generalAction, opponent)
    );
    let best = outcomes[0];
    let baseline = outcomes[0];
    for (const out of outcomes) {
      if (out.reward > best.reward) best = out;
      if (out.action === baselineAction) baseline = out;
    }
    samples.push({
      situation,
      baselineAction,
      bestAction: best.action,
      outcomes,
      advantage: round4(Math.max(0, best.reward - baseline.reward)),
    });
  }

  return samples;
}

export function trainFromAlternativeContinuations(
  actor: CommanderActor,
  general: GeneralActor,
  devSeeds: readonly number[],
  situationsPerSeed = 20,
  epochs = 4,
  lr = 0.06
): TrainingStageSummary {
  const situations: CommanderSituation[] = [];
  for (const seed of devSeeds) {
    assertValidD54Seed(seed, 'dev');
    situations.push(...generateSituationsForSeed(seed, situationsPerSeed, 'familiar'));
  }

  let lossBefore = 0;
  let lossAfter = 0;
  let updates = 0;

  for (let epoch = 0; epoch < epochs; epoch++) {
    const samples = buildAlternativeContinuations(actor, general, situations, 'rules');
    const epochLosses: number[] = [];
    const curLr = lr * (1 - 0.5 * (epoch / Math.max(1, epochs)));
    for (const sample of samples) {
      const weight = 0.45 + 1.8 * sample.advantage;
      const loss = actor.updateFromTarget(sample.situation, sample.bestAction, curLr, weight);
      epochLosses.push(loss);
      updates++;
    }
    if (epoch === 0) lossBefore = mean(epochLosses);
    if (epoch === epochs - 1) lossAfter = mean(epochLosses);
  }

  return {
    stage: 'alternative_continuations',
    samplesProcessed: situations.length,
    updatesApplied: updates,
    lossBefore: round4(lossBefore),
    lossAfter: round4(lossAfter),
    checkpointSha256: actor.checksum(),
  };
}

/**
 * Self-play league against all 4 opponent families:
 *   1. `rules`
 *   2. `profiles`
 *   3. `previous_checkpoints` (frozen earlier snapshot of the commander)
 *   4. `live_peers` (co-evolving peer commander in the pool)
 */
export function trainWithSelfPlay(
  actor: CommanderActor,
  previousCheckpoint: CommanderActor,
  livePeer: CommanderActor,
  general: GeneralActor,
  devSeeds: readonly number[],
  situationsPerSeed = 20,
  rounds = 4,
  lr = 0.05
): { summary: TrainingStageSummary; livePeerSha256: string } {
  const situations: CommanderSituation[] = [];
  for (const seed of devSeeds) {
    assertValidD54Seed(seed, 'dev');
    situations.push(...generateSituationsForSeed(seed, situationsPerSeed, 'familiar'));
  }

  const actions = getActionsForMode(actor.actionSpace);
  let lossBefore = 0;
  let lossAfter = 0;
  let updates = 0;

  for (let round = 0; round < rounds; round++) {
    const roundLosses: number[] = [];
    const curLr = lr * (1 - 0.5 * (round / Math.max(1, rounds)));

    for (let i = 0; i < situations.length; i++) {
      const s = situations[i];
      const family: OpponentFamily = OPPONENT_FAMILIES[i % OPPONENT_FAMILIES.length];
      const genAction =
        family === 'profiles'
          ? selectRuleGeneralAction(s, GENERAL_PROFILES[i % GENERAL_PROFILES.length])
          : general.selectAction(s);

      // Opponent reference action
      const oppAction =
        family === 'previous_checkpoints'
          ? previousCheckpoint.selectAction(s)
          : family === 'live_peers'
            ? livePeer.selectAction(s)
            : actor.selectAction(s);

      const oppOutcome = simulateActionContinuation(s, oppAction, genAction, family);

      let best = oppOutcome;
      for (const a of actions) {
        const out = simulateActionContinuation(s, a, genAction, family);
        if (out.reward > best.reward) best = out;
      }

      const margin = Math.max(0, best.reward - oppOutcome.reward);
      const weight = 0.5 + 1.5 * margin;
      const loss = actor.updateFromTarget(s, best.action, curLr, weight);
      roundLosses.push(loss);
      updates++;

      // Co-evolve the live peer on the same league fork
      if (family === 'live_peers') {
        livePeer.updateFromTarget(s, best.action, curLr * 0.65, 0.75);
      }
    }

    if (round === 0) lossBefore = mean(roundLosses);
    if (round === rounds - 1) lossAfter = mean(roundLosses);
  }

  return {
    livePeerSha256: livePeer.checksum(),
    summary: {
      stage: 'self_play',
      samplesProcessed: situations.length,
      updatesApplied: updates,
      lossBefore: round4(lossBefore),
      lossAfter: round4(lossAfter),
      opponentFamilies: [...OPPONENT_FAMILIES],
      checkpointSha256: actor.checksum(),
    },
  };
}

/**
 * Reversed-freeze protocol training (Protocol B):
 * Freeze commanders (caller verifies SHA-256 unchanged before & after)
 * and train a learnable General actor to pick the best General response.
 */
export function trainGeneralWithFrozenCommanders(
  general: GeneralActor,
  frozenCommander: CommanderActor,
  devSeeds: readonly number[],
  situationsPerSeed = 20,
  epochs = 5,
  lr = 0.08
): TrainingStageSummary {
  const situations: CommanderSituation[] = [];
  for (const seed of devSeeds) {
    assertValidD54Seed(seed, 'dev');
    situations.push(...generateSituationsForSeed(seed, situationsPerSeed, 'familiar'));
  }

  let lossBefore = 0;
  let lossAfter = 0;
  let updates = 0;

  for (let epoch = 0; epoch < epochs; epoch++) {
    const epochLosses: number[] = [];
    const curLr = lr * (1 - 0.5 * (epoch / Math.max(1, epochs)));
    for (const s of situations) {
      const cmdAction = frozenCommander.selectAction(s);
      let bestGen: GeneralAction = GENERAL_ACTIONS[0];
      let bestReward = -Infinity;
      for (const ga of GENERAL_ACTIONS) {
        const out = simulateActionContinuation(s, cmdAction, ga, 'rules');
        if (out.reward > bestReward) {
          bestReward = out.reward;
          bestGen = ga;
        }
      }
      const loss = general.updateFromTarget(s, bestGen, curLr, 1.0);
      epochLosses.push(loss);
      updates++;
    }
    if (epoch === 0) lossBefore = mean(epochLosses);
    if (epoch === epochs - 1) lossAfter = mean(epochLosses);
  }

  return {
    stage: 'general_training',
    samplesProcessed: situations.length,
    updatesApplied: updates,
    lossBefore: round4(lossBefore),
    lossAfter: round4(lossAfter),
    checkpointSha256: general.checksum(),
  };
}
