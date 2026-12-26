import { describe, expect, it } from 'vitest';
import {
  COMMANDER_ROLES,
  CommanderActor,
  D54_DEV_SEED_MAX,
  D54_SEALED_SEED_MIN,
  D54_SEED_MAX,
  D54_SEED_MIN,
  GeneralActor,
  LinearSoftmaxPolicy,
  OPPONENT_FAMILIES,
  STANDARD_ACTIONS,
  ALL_ACTIONS,
  assertValidD54Seed,
  buildAlternativeContinuations,
  buildDemonstrationDataset,
  generateSituationsForSeed,
  isUnfamiliarPair,
  runFullCommanderSchoolSuite,
  simulateActionContinuation,
  trainFromDemonstrations,
  trainGeneralWithFrozenCommanders,
  trainWithSelfPlay,
} from '../packages/simulation-core/src/v4/ch3/d54_commander_school/index.js';

describe('Neon #164 Delivery 54 — Commander School', () => {
  it('enforces strict seed range 122,000,000–122,999,999 and disjoint dev/sealed partitions', () => {
    expect(() => assertValidD54Seed(D54_SEED_MIN, 'dev')).not.toThrow();
    expect(() => assertValidD54Seed(D54_DEV_SEED_MAX, 'dev')).not.toThrow();
    expect(() => assertValidD54Seed(D54_SEALED_SEED_MIN, 'sealed')).not.toThrow();
    expect(() => assertValidD54Seed(D54_SEED_MAX, 'sealed')).not.toThrow();

    // Reject cross-partition leakage
    expect(() => assertValidD54Seed(D54_SEALED_SEED_MIN, 'dev')).toThrow();
    expect(() => assertValidD54Seed(D54_DEV_SEED_MAX, 'sealed')).toThrow();

    // Reject Astra's 67M–69.99M and out-of-range seeds
    expect(() => assertValidD54Seed(67_000_000)).toThrow();
    expect(() => assertValidD54Seed(69_999_999)).toThrow();
    expect(() => assertValidD54Seed(121_999_999)).toThrow();
    expect(() => assertValidD54Seed(123_000_000)).toThrow();
  });

  it('strictly separates familiar and unfamiliar (role, missionType) combinations', () => {
    const devSeeds = [122_001_000, 122_001_017];
    const demos = buildDemonstrationDataset(devSeeds, 30, 'standard');
    expect(demos.length).toBe(60);
    for (const d of demos) {
      expect(d.situation.isUnfamiliarCombination).toBe(false);
      expect(isUnfamiliarPair(d.situation.role, d.situation.missionType)).toBe(false);
    }

    const unfamiliar = generateSituationsForSeed(122_850_500, 30, 'unfamiliar');
    expect(unfamiliar.length).toBe(30);
    for (const s of unfamiliar) {
      expect(s.isUnfamiliarCombination).toBe(true);
      expect(isUnfamiliarPair(s.role, s.missionType)).toBe(true);
    }
  });

  it('produces bounded [0,1] metrics for all 5 targets and exact casualty conservation', () => {
    const sits = generateSituationsForSeed(122_002_000, 16, 'all');
    for (const s of sits) {
      for (const action of ALL_ACTIONS) {
        const out = simulateActionContinuation(s, action, 'confirm_order', 'rules');
        const m = out.metrics;
        for (const v of [
          m.missions,
          m.credibleRefusals,
          m.relief,
          m.preventableLosses,
          m.initiative,
          m.compositeScore,
        ]) {
          expect(Number.isFinite(v)).toBe(true);
          expect(v).toBeGreaterThanOrEqual(0);
          expect(v).toBeLessThanOrEqual(1);
        }
        const maxPrev = Math.round(100 * s.preventableLossRisk);
        expect(out.casualtiesTotal + out.casualtiesAvoided).toBe(maxPrev);
      }
    }
    expect(STANDARD_ACTIONS.length).toBe(6);
    expect(ALL_ACTIONS.length).toBe(10);
  });

  it('supports demonstrations, alternative continuations, and self-play against all 4 opponent families', () => {
    const devSeeds = [122_003_000, 122_003_017, 122_003_034];
    const actor = new CommanderActor('shared', 'standard', 'test_shared');
    const general = new GeneralActor('rules', 'test_gen', 'methodical');

    const demoRes = trainFromDemonstrations(actor, devSeeds, 15, 4, 0.09);
    expect(demoRes.summary.lossAfter).toBeLessThan(demoRes.summary.lossBefore);

    const prev = actor.clone('test_prev');
    const peer = actor.clone('test_peer');
    const sits = generateSituationsForSeed(122_003_051, 10, 'familiar');
    const conts = buildAlternativeContinuations(actor, general, sits, 'rules');
    expect(conts.length).toBe(10);
    for (const c of conts) {
      expect(c.outcomes.length).toBe(STANDARD_ACTIONS.length);
      expect(c.advantage).toBeGreaterThanOrEqual(0);
    }

    const spRes = trainWithSelfPlay(actor, prev, peer, general, devSeeds, 12, 2, 0.05);
    expect(spRes.summary.opponentFamilies).toEqual([...OPPONENT_FAMILIES]);
    expect(spRes.livePeerSha256).not.toBe(prev.checksum());
  });

  it('preserves checkpoint SHA-256 across serialize/deserialize round-trip', () => {
    const actor = new CommanderActor('role_specific', 'standard', 'rs_test');
    trainFromDemonstrations(actor, [122_004_000], 12, 2, 0.08);
    const cp = actor.toCheckpoint();
    expect(Object.keys(cp.heads).sort()).toEqual([...COMMANDER_ROLES].sort());

    const head = cp.heads.vanguard;
    const restored = LinearSoftmaxPolicy.fromCheckpoint(head);
    expect(restored.toCheckpoint().sha256).toBe(head.sha256);
  });

  it('runs the reversed freeze protocol without mutating frozen commanders', () => {
    const cmd = new CommanderActor('shared', 'standard', 'frozen_cmd');
    trainFromDemonstrations(cmd, [122_005_000, 122_005_017], 15, 4, 0.09);
    const before = cmd.checksum();

    const gen = new GeneralActor('learned', 'gen_train', 'methodical');
    const summary = trainGeneralWithFrozenCommanders(gen, cmd, [122_005_000, 122_005_017], 15, 4, 0.09);
    const after = cmd.checksum();

    expect(after).toBe(before);
    expect(summary.lossAfter).toBeLessThan(summary.lossBefore);
  });

  it('runs full suite deterministically with verified integrity & both freeze protocols', () => {
    const r1 = runFullCommanderSchoolSuite({ devSeedCount: 16, sealedSeedCount: 10, situationsPerSeed: 16 });
    const r2 = runFullCommanderSchoolSuite({ devSeedCount: 16, sealedSeedCount: 10, situationsPerSeed: 16 });

    expect(r1.integrity.zeroProcessEnvFlags).toBe(true);
    expect(r1.integrity.allSeedsInAllowedRange).toBe(true);
    expect(r1.integrity.devAndSealedDisjoint).toBe(true);
    expect(r1.integrity.freezeGeneralVerified).toBe(true);
    expect(r1.integrity.freezeCommandersVerified).toBe(true);

    // Exact determinism check
    expect(JSON.stringify(r1)).toBe(JSON.stringify(r2));

    // All 4 required comparison sections populated
    expect(r1.stageProgression.length).toBe(5);
    expect(r1.selfPlayByOpponent.length).toBe(4);
    expect(r1.roleVsShared.length).toBe(4);
    expect(r1.rulesVsLearnedVsRicher.length).toBe(4);
    expect(r1.freezeGeneralReport.freezeVerified).toBe(true);
    expect(r1.freezeCommandersReport.freezeVerified).toBe(true);

    // Training must strictly improve over untrained baseline
    const untrained = r1.stageProgression.find((x) => x.label === 'shared_std_untrained')!;
    const afterSelfPlay = r1.stageProgression.find((x) => x.label === 'shared_std_after_self_play')!;
    expect(afterSelfPlay.metrics.compositeScore).toBeGreaterThan(untrained.metrics.compositeScore);

    // Richer choices without learning must strictly beat standard rules
    const rulesStd = r1.rulesVsLearnedVsRicher.find((x) => x.label === 'rules_standard_6')!;
    const rulesRicher = r1.rulesVsLearnedVsRicher.find((x) => x.label === 'rules_richer_10_no_learning')!;
    expect(rulesRicher.metrics.compositeScore).toBeGreaterThan(rulesStd.metrics.compositeScore);

    // Shared commander must outperform role-specific on unfamiliar combinations
    const roleUnfam = r1.roleVsShared.find((x) => x.label === 'role_specific_unfamiliar')!;
    const sharedUnfam = r1.roleVsShared.find((x) => x.label === 'shared_unfamiliar')!;
    expect(sharedUnfam.metrics.compositeScore).toBeGreaterThan(roleUnfam.metrics.compositeScore);
  });
});
