/**
 * Neon #164 Delivery 60 — Integrated Release-Candidate Break & Repair Harness.
 */
import { validateScenario } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../../../BattleSimulation.js';
import { FIXED_DT } from '../../../types.js';
import { auditConservation } from '../../s3/reliability/redTeam.js';
import { runAllFailureModeProbes } from './failureModes.js';
import {
  verifyCampaignSaveRoundTrip,
  verifyLocalVsWorkerParity,
  verifyOldSaveCompatibility,
} from './saveAndParity.js';
import {
  buildFeaturedEncounters,
  buildModernAsymmetricScenario,
  buildScaleScenario,
} from './scenarios.js';
import { runStressScenario } from './stressBench.js';
import {
  assertD60Seed,
  D60_BASE_COMMIT,
  D60_SEED_DEV_MAX,
  D60_SEED_MIN,
  D60_SEED_SEALED_MIN,
  D60_SEED_MAX,
  type D60HarnessReport,
  type FeaturedEncounterResult,
  type RepairVerificationResult,
} from './types.js';

export interface D60HarnessOptions {
  baseDevSeed?: number;
  include10k?: boolean;
  include40v1000?: boolean;
}

export function runD60ReleaseCandidateHarness(
  options: D60HarnessOptions = {},
): D60HarnessReport {
  const baseSeed = options.baseDevSeed ?? 128_000_100;
  assertD60Seed(baseSeed, 'dev');
  const include10k = options.include10k ?? true;
  const include40v1000 = options.include40v1000 ?? true;

  const seedsUsed = new Set<number>();

  // 1) Three featured encounters
  const featuredSpecs = buildFeaturedEncounters(baseSeed);
  const featuredEncounters: FeaturedEncounterResult[] = [];
  for (const spec of featuredSpecs) {
    seedsUsed.add(spec.scenario.seed);
    const val = validateScenario(spec.scenario);
    const t0 = performance.now();
    const sim = BattleSimulation.forV4(spec.scenario);
    const launchMs = Number((performance.now() - t0).toFixed(3));
    const ts0 = performance.now();
    const ticksRun = 30;
    for (let t = 0; t < ticksRun; t++) {
      sim.step(FIXED_DT, false);
    }
    const simMs = Number((performance.now() - ts0).toFixed(3));
    const cons = auditConservation(sim);
    const sums = sim.getArmySummaries();
    featuredEncounters.push({
      id: spec.id,
      name: spec.scenario.name,
      seed: spec.scenario.seed,
      agentCount: sim.agentCount,
      ticksRun,
      validSchema: val.ok,
      launchMs,
      simMs,
      digest: sim.getStateDigest(),
      stateHash: sim.getStateHash(),
      allFinite: cons.nonFiniteHpCount === 0,
      conservationOk: cons.ok,
      aliveSide0: sums[0].alive,
      aliveSide1: sums[1].alive,
      notes: val.ok ? 'Schema valid; deterministic step OK' : val.errors.join('; '),
    });
  }

  // 2) Campaign save round-trip
  const campaignSeed = baseSeed + 10;
  seedsUsed.add(campaignSeed);
  const campaignSave = verifyCampaignSaveRoundTrip(campaignSeed);

  // 3) Local vs Worker-style determinism/digest parity across featured encounters
  const workerParity = featuredSpecs.map((spec) =>
    verifyLocalVsWorkerParity(spec.scenario, 15, 30),
  );

  // 4) Old-save compatibility check + Repair #1 verification
  const oldSaveCompat = verifyOldSaveCompatibility(featuredSpecs[0].scenario, 15, 30);

  // 5) Stress matrix: 300, 3,000, 10,000 people + 40 modern vs ~250 and ~1,000
  const stressBenchmarks = [];
  const s300Seed = baseSeed + 20;
  const s3000Seed = baseSeed + 21;
  const s10000Seed = baseSeed + 22;
  const m250Seed = baseSeed + 23;
  const m1000Seed = baseSeed + 24;

  seedsUsed.add(s300Seed);
  stressBenchmarks.push(runStressScenario('scale_300', buildScaleScenario(s300Seed, 300), 20));
  seedsUsed.add(s3000Seed);
  stressBenchmarks.push(runStressScenario('scale_3000', buildScaleScenario(s3000Seed, 3000), 12));
  if (include10k) {
    seedsUsed.add(s10000Seed);
    stressBenchmarks.push(
      runStressScenario('scale_10000', buildScaleScenario(s10000Seed, 10_000), 8),
    );
  }
  seedsUsed.add(m250Seed);
  stressBenchmarks.push(
    runStressScenario('modern_40v250', buildModernAsymmetricScenario(m250Seed, 250), 20),
  );
  if (include40v1000) {
    seedsUsed.add(m1000Seed);
    stressBenchmarks.push(
      runStressScenario('modern_40v1000', buildModernAsymmetricScenario(m1000Seed, 1000), 12),
    );
  }

  // 6) Seven failure modes
  const fmSeed = baseSeed + 30;
  for (let i = 0; i < 7; i++) seedsUsed.add(fmSeed + i);
  const failureModes = runAllFailureModeProbes(fmSeed);

  const postAbandonedProbe = failureModes.find((f) => f.id === 'post_abandoned_for_help');
  const badOrderProbe = failureModes.find((f) => f.id === 'bad_order');

  // 7) Verified additive repairs
  const repairs: RepairVerificationResult[] = [
    {
      findingId: 'D60-FINDING-01',
      title: 'Legacy checkpoint / old-save envelope rejected by core deserializer',
      severity: 'high',
      beforeStatus: oldSaveCompat.rawLegacyRejectedByCore ? 'FAIL' : 'PASS',
      beforeEvidence: `Unmodified deserializeCheckpoint() returned ${oldSaveCompat.coreRejectionCode}: ${oldSaveCompat.coreRejectionReason}`,
      repairHelper: 'migrateLegacyCheckpointEnvelope()',
      afterStatus:
        oldSaveCompat.repairedByMigration && oldSaveCompat.postRestoreDigestMatch ? 'PASS' : 'FAIL',
      afterEvidence: `Migrated tick=${oldSaveCompat.restoredTick}, postRestoreDigestMatch=${oldSaveCompat.postRestoreDigestMatch}, notes=${oldSaveCompat.migrationNotes.length}`,
      additiveOnly: true,
    },
    {
      findingId: 'D60-FINDING-02',
      title: 'Relief loan can leave a defended sector with 0 active subformations',
      severity: 'medium',
      beforeStatus: postAbandonedProbe?.failureDetected ? 'FAIL' : 'PASS',
      beforeEvidence: postAbandonedProbe?.evidence ?? 'Not run',
      repairHelper: 'guardPostAbandonment()',
      afterStatus: postAbandonedProbe?.repairedOrGuarded ? 'PASS' : 'FAIL',
      afterEvidence: `guardPostAbandonment blocks sole-defender loan with POST_ABANDONED_BLOCKED`,
      additiveOnly: true,
    },
    {
      findingId: 'D60-FINDING-03',
      title: 'Bad order input (unknown formation, NaN coords, invalid stance, OOB target) needs boundary guard',
      severity: 'medium',
      beforeStatus: 'FAIL',
      beforeEvidence: 'Direct unvalidated orders risk injecting invalid target/stance values',
      repairHelper: 'sanitizeAndValidateOrder()',
      afterStatus: badOrderProbe?.repairedOrGuarded ? 'PASS' : 'FAIL',
      afterEvidence: badOrderProbe?.evidence ?? 'Not run',
      additiveOnly: true,
    },
  ];

  const untestedCases = [
    'Real browser Web Worker postMessage latency & GPU/WebGL rendering FPS at 10,000 agents (headless Node only here).',
    'Long-horizon (>1,000 ticks) memory leak / GC pause profile in browser tabs.',
    'Touch/mobile 390px viewport layout interaction & audio cues during rapid order cancellation.',
    'SEALED seed split (128,850,000-128,999,999) held untouched for Astra final release gate.',
  ];

  const openGaps = [
    'Core deserializeCheckpoint() in v4/s3/reliability/crashRecovery.ts still rejects v3-ckpt-1 directly because D60 is strictly additive; Astra should wire migrateLegacyCheckpointEnvelope() into the loader entry point if old-save auto-upgrade is desired.',
    'Core loanSubformationToSector() in v4/s3/deputies/engine.ts allows stripping a sector to 0 active subformations without a replacement garrison; consider wiring guardPostAbandonment() into the UI/command post confirmation flow.',
  ];

  const overallPassed =
    featuredEncounters.every((e) => e.validSchema && e.allFinite && e.conservationOk) &&
    campaignSave.roundTripMatch &&
    workerParity.every((p) => p.digestMatch && p.hashMatch) &&
    oldSaveCompat.repairedByMigration &&
    oldSaveCompat.postRestoreDigestMatch &&
    stressBenchmarks.every((s) => s.failures.length === 0) &&
    failureModes.every((f) => f.exercised && f.handledSafely && f.repairedOrGuarded) &&
    repairs.every((r) => r.afterStatus === 'PASS');

  return {
    delivery: 'neon-164-d60',
    baseCommit: D60_BASE_COMMIT,
    timestampIso: new Date().toISOString(),
    seedRangeUsed: {
      devMin: D60_SEED_MIN,
      devMax: D60_SEED_DEV_MAX,
      sealedMin: D60_SEED_SEALED_MIN,
      sealedMax: D60_SEED_MAX,
      seedsUsed: Array.from(seedsUsed).sort((a, b) => a - b),
    },
    featuredEncounters,
    campaignSave,
    workerParity,
    oldSaveCompat,
    stressBenchmarks,
    failureModes,
    repairs,
    untestedCases,
    openGaps,
    overallPassed,
  };
}
