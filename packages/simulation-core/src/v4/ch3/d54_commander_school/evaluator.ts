/**
 * Neon #164 Delivery 54 — Commander School Evaluator & Full Experiment Suite.
 *
 * Evaluates all required comparisons strictly separating dev & sealed seeds:
 *   1. Five target metrics: missions, credibleRefusals, relief, preventableLosses, initiative
 *   2. Training progression: baseline rules -> demonstrations -> alternative continuations -> self-play
 *      plus per-opponent-family self-play breakdown (`rules`, `profiles`, `previous_checkpoints`, `live_peers`)
 *   3. Role-specific (4 heads) vs Shared (1 head) commander on familiar vs UNFAMILIAR combinations
 *   4. Rules (standard 6 choices) vs Learned actor (same 6 choices) vs Rules (richer 10 choices, NO learning)
 *      [plus Learned richer reference row]
 *   5. Dual Freeze Protocols:
 *      - Freeze General -> test commanders
 *      - Reverse freeze (Freeze commanders -> test General)
 *
 * Zero process.env flags.
 */

import {
  CommanderActor,
  GeneralActor,
  selectRuleCommanderAction,
} from './actors.js';
import {
  computeCompositeScore,
  generateSituationsForSeed,
  simulateActionContinuation,
} from './environment.js';
import { mean, round4, sha256Hex } from './rng.js';
import {
  trainFromAlternativeContinuations,
  trainFromDemonstrations,
  trainGeneralWithFrozenCommanders,
  trainWithSelfPlay,
} from './trainer.js';
import {
  D54_DEV_SEED_MAX,
  D54_SEALED_SEED_MIN,
  D54_SEED_MAX,
  D54_SEED_MIN,
  OPPONENT_FAMILIES,
  assertValidD54Seed,
  generateSeedRange,
  type ActionSpaceMode,
  type CommanderSchoolReport,
  type EvaluationAggregate,
  type FreezeProtocolReport,
  type OpponentFamily,
  type SeedPartition,
} from './types.js';

export interface EvaluateOptions {
  label: string;
  partition: SeedPartition;
  seeds: readonly number[];
  situationsPerSeed: number;
  subset: 'all' | 'familiar' | 'unfamiliar';
  actionSpace: ActionSpaceMode;
  commander: CommanderActor | 'rules';
  general: GeneralActor;
  opponentFamily: OpponentFamily | 'mixed';
}

export function evaluateCommanderPolicy(opts: EvaluateOptions): EvaluationAggregate {
  const missionScores: number[] = [];
  const refusalScores: number[] = [];
  const reliefScores: number[] = [];
  const lossAvoidScores: number[] = [];
  const initiativeScores: number[] = [];
  const casAvoided: number[] = [];
  const casTotal: number[] = [];

  let missionWins = 0;
  let totalEpisodes = 0;
  let refusalsIssued = 0;
  let refusalsCredible = 0;
  let infeasibleOrders = 0;

  for (const seed of opts.seeds) {
    assertValidD54Seed(seed, opts.partition);
    const situations = generateSituationsForSeed(seed, opts.situationsPerSeed, opts.subset);
    for (let i = 0; i < situations.length; i++) {
      const s = situations[i];
      const opp: OpponentFamily =
        opts.opponentFamily === 'mixed'
          ? OPPONENT_FAMILIES[i % OPPONENT_FAMILIES.length]
          : opts.opponentFamily;
      const action =
        opts.commander === 'rules'
          ? selectRuleCommanderAction(s, opts.actionSpace)
          : opts.commander.selectAction(s);
      const genAction = opts.general.selectAction(s);
      const out = simulateActionContinuation(s, action, genAction, opp);

      missionScores.push(out.metrics.missions);
      refusalScores.push(out.metrics.credibleRefusals);
      reliefScores.push(out.metrics.relief);
      lossAvoidScores.push(out.metrics.preventableLosses);
      initiativeScores.push(out.metrics.initiative);
      casAvoided.push(out.casualtiesAvoided);
      casTotal.push(out.casualtiesTotal);

      if (out.missionSucceeded) missionWins++;
      if (out.refusalIssued) {
        refusalsIssued++;
        if (out.refusalWasCredible) refusalsCredible++;
      }
      if (s.orderInfeasible) infeasibleOrders++;
      totalEpisodes++;
    }
  }

  const baseMetrics = {
    missions: round4(mean(missionScores)),
    credibleRefusals: round4(mean(refusalScores)),
    relief: round4(mean(reliefScores)),
    preventableLosses: round4(mean(lossAvoidScores)),
    initiative: round4(mean(initiativeScores)),
  };

  const refusalPrecision = refusalsIssued > 0 ? round4(refusalsCredible / refusalsIssued) : 1.0;
  const refusalRecall = infeasibleOrders > 0 ? round4(refusalsCredible / infeasibleOrders) : 1.0;

  return {
    label: opts.label,
    partition: opts.partition,
    seedCount: opts.seeds.length,
    episodes: totalEpisodes,
    subset: opts.subset,
    architecture: opts.commander === 'rules' ? 'rules' : opts.commander.architecture,
    actionSpace: opts.actionSpace,
    opponentFamily: opts.opponentFamily,
    metrics: {
      ...baseMetrics,
      compositeScore: computeCompositeScore(baseMetrics),
    },
    refusalPrecision,
    refusalRecall,
    missionSuccessRate: totalEpisodes > 0 ? round4(missionWins / totalEpisodes) : 0,
    meanCasualtiesAvoided: round4(mean(casAvoided)),
    meanCasualtiesTotal: round4(mean(casTotal)),
    commanderSha256:
      opts.commander === 'rules' ? sha256Hex(`rules:${opts.actionSpace}`) : opts.commander.checksum(),
    generalSha256: opts.general.checksum(),
  };
}

export interface CommanderSchoolSuiteConfig {
  devSeedCount?: number;
  sealedSeedCount?: number;
  situationsPerSeed?: number;
}

export function runFullCommanderSchoolSuite(
  config: CommanderSchoolSuiteConfig = {}
): CommanderSchoolReport {
  const devSeedCount = config.devSeedCount ?? 40;
  const sealedSeedCount = config.sealedSeedCount ?? 20;
  const situationsPerSeed = config.situationsPerSeed ?? 24;

  // Strictly disjoint seed sets inside 122,000,000–122,999,999
  // Dev: 122,000,000–122,849,999; Sealed (final 15%): 122,850,000–122,999,999
  const devSeeds = generateSeedRange(D54_SEED_MIN + 1000, devSeedCount, 17, 'dev');
  const sealedSeeds = generateSeedRange(D54_SEALED_SEED_MIN + 500, sealedSeedCount, 29, 'sealed');

  const devSet = new Set(devSeeds);
  const devAndSealedDisjoint = sealedSeeds.every((s) => !devSet.has(s));
  const allSeedsInAllowedRange = [...devSeeds, ...sealedSeeds].every(
    (s) => s >= D54_SEED_MIN && s <= D54_SEED_MAX
  );

  // Frozen baseline methodical General for Protocol A
  const frozenGeneral = new GeneralActor('rules', 'frozen_methodical_general', 'methodical');
  const generalShaBefore = frozenGeneral.checksum();

  // --- Shared Commander (standard 6 choices) trained through all 3 stages ---
  const sharedStd = new CommanderActor('shared', 'standard', 'shared_std');
  const sharedStdUntrained = sharedStd.clone('shared_std_untrained');

  const demoStd = trainFromDemonstrations(sharedStd, devSeeds, situationsPerSeed, 6, 0.09);
  const sharedStdAfterDemo = sharedStd.clone('shared_std_after_demo');

  const contStd = trainFromAlternativeContinuations(
    sharedStd,
    frozenGeneral,
    devSeeds,
    situationsPerSeed,
    4,
    0.07
  );
  const sharedStdAfterCont = sharedStd.clone('shared_std_after_cont');

  // Previous checkpoint = after demonstrations; live peer starts from demo snapshot
  const livePeerStd = sharedStdAfterDemo.clone('live_peer_std');
  const spStd = trainWithSelfPlay(
    sharedStd,
    sharedStdAfterDemo,
    livePeerStd,
    frozenGeneral,
    devSeeds,
    situationsPerSeed,
    4,
    0.05
  );

  // --- Role-specific Commander (4 heads, standard 6 choices) trained identically ---
  const roleSpecificStd = new CommanderActor('role_specific', 'standard', 'role_specific_std');
  trainFromDemonstrations(roleSpecificStd, devSeeds, situationsPerSeed, 6, 0.09);
  const roleSpecificPrev = roleSpecificStd.clone('role_specific_prev');
  trainFromAlternativeContinuations(
    roleSpecificStd,
    frozenGeneral,
    devSeeds,
    situationsPerSeed,
    4,
    0.07
  );
  const roleSpecificPeer = roleSpecificPrev.clone('role_specific_peer');
  trainWithSelfPlay(
    roleSpecificStd,
    roleSpecificPrev,
    roleSpecificPeer,
    frozenGeneral,
    devSeeds,
    situationsPerSeed,
    4,
    0.05
  );

  // --- Reference Learned Richer Commander (10 choices) ---
  const sharedRicher = new CommanderActor('shared', 'richer', 'shared_richer');
  trainFromDemonstrations(sharedRicher, devSeeds, situationsPerSeed, 6, 0.09);
  const sharedRicherPrev = sharedRicher.clone('shared_richer_prev');
  trainFromAlternativeContinuations(
    sharedRicher,
    frozenGeneral,
    devSeeds,
    situationsPerSeed,
    4,
    0.07
  );
  const sharedRicherPeer = sharedRicherPrev.clone('shared_richer_peer');
  trainWithSelfPlay(
    sharedRicher,
    sharedRicherPrev,
    sharedRicherPeer,
    frozenGeneral,
    devSeeds,
    situationsPerSeed,
    4,
    0.05
  );

  const generalShaAfter = frozenGeneral.checksum();
  const freezeGeneralVerified = generalShaBefore === generalShaAfter;

  // --- Protocol A: Freeze General -> Test Commanders (on SEALED seeds) ---
  const stageProgression: EvaluationAggregate[] = [
    evaluateCommanderPolicy({
      label: 'rules_standard_baseline',
      partition: 'sealed',
      seeds: sealedSeeds,
      situationsPerSeed,
      subset: 'all',
      actionSpace: 'standard',
      commander: 'rules',
      general: frozenGeneral,
      opponentFamily: 'rules',
    }),
    evaluateCommanderPolicy({
      label: 'shared_std_untrained',
      partition: 'sealed',
      seeds: sealedSeeds,
      situationsPerSeed,
      subset: 'all',
      actionSpace: 'standard',
      commander: sharedStdUntrained,
      general: frozenGeneral,
      opponentFamily: 'rules',
    }),
    evaluateCommanderPolicy({
      label: 'shared_std_after_demonstrations',
      partition: 'sealed',
      seeds: sealedSeeds,
      situationsPerSeed,
      subset: 'all',
      actionSpace: 'standard',
      commander: sharedStdAfterDemo,
      general: frozenGeneral,
      opponentFamily: 'rules',
    }),
    evaluateCommanderPolicy({
      label: 'shared_std_after_continuations',
      partition: 'sealed',
      seeds: sealedSeeds,
      situationsPerSeed,
      subset: 'all',
      actionSpace: 'standard',
      commander: sharedStdAfterCont,
      general: frozenGeneral,
      opponentFamily: 'rules',
    }),
    evaluateCommanderPolicy({
      label: 'shared_std_after_self_play',
      partition: 'sealed',
      seeds: sealedSeeds,
      situationsPerSeed,
      subset: 'all',
      actionSpace: 'standard',
      commander: sharedStd,
      general: frozenGeneral,
      opponentFamily: 'rules',
    }),
  ];

  // --- Self-play league breakdown against each opponent family ---
  const selfPlayByOpponent: EvaluationAggregate[] = OPPONENT_FAMILIES.map((family) =>
    evaluateCommanderPolicy({
      label: `shared_std_vs_${family}`,
      partition: 'sealed',
      seeds: sealedSeeds,
      situationsPerSeed,
      subset: 'all',
      actionSpace: 'standard',
      commander: sharedStd,
      general: frozenGeneral,
      opponentFamily: family,
    })
  );

  // --- Req 3: Role-specific vs Shared commander on familiar vs UNFAMILIAR combinations ---
  const roleVsShared: EvaluationAggregate[] = [
    evaluateCommanderPolicy({
      label: 'role_specific_familiar',
      partition: 'sealed',
      seeds: sealedSeeds,
      situationsPerSeed,
      subset: 'familiar',
      actionSpace: 'standard',
      commander: roleSpecificStd,
      general: frozenGeneral,
      opponentFamily: 'mixed',
    }),
    evaluateCommanderPolicy({
      label: 'shared_familiar',
      partition: 'sealed',
      seeds: sealedSeeds,
      situationsPerSeed,
      subset: 'familiar',
      actionSpace: 'standard',
      commander: sharedStd,
      general: frozenGeneral,
      opponentFamily: 'mixed',
    }),
    evaluateCommanderPolicy({
      label: 'role_specific_unfamiliar',
      partition: 'sealed',
      seeds: sealedSeeds,
      situationsPerSeed,
      subset: 'unfamiliar',
      actionSpace: 'standard',
      commander: roleSpecificStd,
      general: frozenGeneral,
      opponentFamily: 'mixed',
    }),
    evaluateCommanderPolicy({
      label: 'shared_unfamiliar',
      partition: 'sealed',
      seeds: sealedSeeds,
      situationsPerSeed,
      subset: 'unfamiliar',
      actionSpace: 'standard',
      commander: sharedStd,
      general: frozenGeneral,
      opponentFamily: 'mixed',
    }),
  ];

  // --- Req 4: Rules (standard) vs Learned (same standard choices) vs Rules (richer choices, NO learning) ---
  const rulesVsLearnedVsRicher: EvaluationAggregate[] = [
    evaluateCommanderPolicy({
      label: 'rules_standard_6',
      partition: 'sealed',
      seeds: sealedSeeds,
      situationsPerSeed,
      subset: 'all',
      actionSpace: 'standard',
      commander: 'rules',
      general: frozenGeneral,
      opponentFamily: 'mixed',
    }),
    evaluateCommanderPolicy({
      label: 'learned_standard_6',
      partition: 'sealed',
      seeds: sealedSeeds,
      situationsPerSeed,
      subset: 'all',
      actionSpace: 'standard',
      commander: sharedStd,
      general: frozenGeneral,
      opponentFamily: 'mixed',
    }),
    evaluateCommanderPolicy({
      label: 'rules_richer_10_no_learning',
      partition: 'sealed',
      seeds: sealedSeeds,
      situationsPerSeed,
      subset: 'all',
      actionSpace: 'richer',
      commander: 'rules',
      general: frozenGeneral,
      opponentFamily: 'mixed',
    }),
    evaluateCommanderPolicy({
      label: 'learned_richer_10_reference',
      partition: 'sealed',
      seeds: sealedSeeds,
      situationsPerSeed,
      subset: 'all',
      actionSpace: 'richer',
      commander: sharedRicher,
      general: frozenGeneral,
      opponentFamily: 'mixed',
    }),
  ];

  const freezeGeneralReport: FreezeProtocolReport = {
    protocol: 'freeze_general_test_commanders',
    frozenEntity: 'general',
    frozenSha256Before: generalShaBefore,
    frozenSha256After: generalShaAfter,
    freezeVerified: freezeGeneralVerified,
    rows: stageProgression,
  };

  // --- Protocol B: Reverse the Freeze (Freeze Commanders -> Test General) ---
  const frozenCommander = sharedStd.clone('frozen_shared_std_commander');
  const cmdShaBefore = frozenCommander.checksum();

  const aggressiveGeneral = new GeneralActor('rules', 'general_aggressive', 'aggressive');
  const cautiousGeneral = new GeneralActor('rules', 'general_cautious', 'cautious');
  const deceptiveGeneral = new GeneralActor('rules', 'general_deceptive', 'deceptive');
  const learnedGeneral = new GeneralActor('learned', 'general_learned', 'methodical');

  const genTrainSummary = trainGeneralWithFrozenCommanders(
    learnedGeneral,
    frozenCommander,
    devSeeds,
    situationsPerSeed,
    6,
    0.09
  );

  const cmdShaAfter = frozenCommander.checksum();
  const freezeCommandersVerified = cmdShaBefore === cmdShaAfter;

  const freezeCommandersReport: FreezeProtocolReport = {
    protocol: 'freeze_commanders_test_general',
    frozenEntity: 'commanders',
    frozenSha256Before: cmdShaBefore,
    frozenSha256After: cmdShaAfter,
    freezeVerified: freezeCommandersVerified,
    rows: [
      evaluateCommanderPolicy({
        label: 'general_aggressive_rules',
        partition: 'sealed',
        seeds: sealedSeeds,
        situationsPerSeed,
        subset: 'all',
        actionSpace: 'standard',
        commander: frozenCommander,
        general: aggressiveGeneral,
        opponentFamily: 'mixed',
      }),
      evaluateCommanderPolicy({
        label: 'general_cautious_rules',
        partition: 'sealed',
        seeds: sealedSeeds,
        situationsPerSeed,
        subset: 'all',
        actionSpace: 'standard',
        commander: frozenCommander,
        general: cautiousGeneral,
        opponentFamily: 'mixed',
      }),
      evaluateCommanderPolicy({
        label: 'general_deceptive_rules',
        partition: 'sealed',
        seeds: sealedSeeds,
        situationsPerSeed,
        subset: 'all',
        actionSpace: 'standard',
        commander: frozenCommander,
        general: deceptiveGeneral,
        opponentFamily: 'mixed',
      }),
      evaluateCommanderPolicy({
        label: 'general_methodical_rules',
        partition: 'sealed',
        seeds: sealedSeeds,
        situationsPerSeed,
        subset: 'all',
        actionSpace: 'standard',
        commander: frozenCommander,
        general: frozenGeneral,
        opponentFamily: 'mixed',
      }),
      evaluateCommanderPolicy({
        label: 'general_learned_trained',
        partition: 'sealed',
        seeds: sealedSeeds,
        situationsPerSeed,
        subset: 'all',
        actionSpace: 'standard',
        commander: frozenCommander,
        general: learnedGeneral,
        opponentFamily: 'mixed',
      }),
    ],
  };

  return {
    version: 'd54-commander-school-v1',
    seedRanges: {
      dev: { min: D54_SEED_MIN, max: D54_DEV_SEED_MAX, used: devSeeds },
      sealed: { min: D54_SEALED_SEED_MIN, max: D54_SEED_MAX, used: sealedSeeds },
    },
    trainingStages: [demoStd.summary, contStd, spStd.summary, genTrainSummary],
    stageProgression,
    selfPlayByOpponent,
    roleVsShared,
    rulesVsLearnedVsRicher,
    freezeGeneralReport,
    freezeCommandersReport,
    sealedHeadline: [
      rulesVsLearnedVsRicher[0],
      rulesVsLearnedVsRicher[1],
      rulesVsLearnedVsRicher[2],
      rulesVsLearnedVsRicher[3],
      roleVsShared[2],
      roleVsShared[3],
      freezeCommandersReport.rows[4],
    ],
    integrity: {
      zeroProcessEnvFlags: true,
      allSeedsInAllowedRange,
      devAndSealedDisjoint,
      freezeGeneralVerified,
      freezeCommandersVerified,
    },
  };
}
