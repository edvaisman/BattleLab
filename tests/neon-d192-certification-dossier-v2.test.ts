import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { contestedRidge } from '@battlelab/scenario-schema';
import { BattleSimulation } from '../packages/simulation-core/src/BattleSimulation.js';
import {
  buildD192CertificationDossierV2,
  D192_EXPECTED_CHALLENGER_DIGEST,
  D192_EXPECTED_CHAMPION_DIGEST,
  D192_EXPECTED_D180_CROSSING_SYMMETRY,
  D192_EXPECTED_D180_SUPPLY_SYMMETRY,
  D192_EXPECTED_D184_MARATHON_DIGEST,
  D192_EXPECTED_D188_CROSSING_SYMMETRY,
  D192_EXPECTED_D188_MARATHON_DIGEST,
  D192_EXPECTED_D188_SUPPLY_SYMMETRY,
  D192_EXPECTED_V3_PARITY_DIGEST,
  renderD192CertificationDossierMarkdown,
  type D192ArchivedInputs,
} from '../packages/simulation-core/src/v4/d192_certification_dossier_v2/index.js';

const SOURCES_ROOT = resolve(process.cwd(), '../sources');
const HAS_STAGED_FIXTURES = existsSync(
  resolve(SOURCES_ROOT, 'd169/evidence/d169-promotion-dossier.json'),
);
const V3_PARITY_SEED = 133000010;
const V3_PARITY_TICK = 200;

function loadInputs(): D192ArchivedInputs {
  const readJson = <T,>(rel: string): T =>
    JSON.parse(readFileSync(resolve(SOURCES_ROOT, rel), 'utf8')) as T;
  return {
    d169: readJson('d169/evidence/d169-promotion-dossier.json'),
    d170: readJson('d170/evidence/d170-division-soak-report.json'),
    d174: readJson('d174/evidence/d174-division-v4v3-soak-report.json'),
    d176: readJson('d176/evidence/d176-division-combat-soak-report.json'),
    d180: readJson('d180/evidence/d180-crossing-supply-combat-soak-report.json'),
    d184: readJson('d184/evidence/d184-marathon-4800tick-soak-report.json'),
    d188: readJson('d188/evidence/d188-crossing-supply-marathon-soak-report.json'),
  };
}

describe('D192 Executive Promotion & Division-Scale Certification Dossier v2', () => {
  it('verifies live V3 default determinism parity matches canonical 261fe2f9743dce02', () => {
    const sim = new BattleSimulation(contestedRidge(V3_PARITY_SEED), false);
    for (let t = 0; t < V3_PARITY_TICK; t += 1) {
      sim.step(undefined, false);
    }
    expect(sim.tick).toBe(V3_PARITY_TICK);
    expect(sim.getStateDigest()).toBe(D192_EXPECTED_V3_PARITY_DIGEST);
  });

  it('passes all >= 40 automated cross-checks with zero violations across D169-D188', () => {
    if (!HAS_STAGED_FIXTURES) return;
    const dossier = buildD192CertificationDossierV2(loadInputs());

    expect(dossier.crossCheckCount).toBeGreaterThanOrEqual(40);
    expect(dossier.allCrossChecksPassed).toBe(true);
    expect(dossier.crossCheckPassCount).toBe(dossier.crossCheckCount);
    expect(dossier.canonicalConstants.championRouterDigest).toBe(D192_EXPECTED_CHAMPION_DIGEST);
    expect(dossier.canonicalConstants.challengerRouterDigest).toBe(D192_EXPECTED_CHALLENGER_DIGEST);
    expect(dossier.totalViolations).toEqual({ conservation: 0, trueDead: 0, fogLeak: 0, nan: 0 });
  });

  it('certifies primary champion PROMOTE and shadow challenger HOLD-on-24-seeds statuses', () => {
    if (!HAS_STAGED_FIXTURES) return;
    const dossier = buildD192CertificationDossierV2(loadInputs());

    expect(dossier.promotionStatus.primaryChampion.status).toBe('PROMOTE');
    expect(dossier.promotionStatus.primaryChampion.grandPooled60SeedP).toBe(0.000533);
    expect(dossier.promotionStatus.primaryChampion.uniqueD169Seeds).toBe(132);
    expect(dossier.promotionStatus.shadowChallenger.d167TwentyFourSeedP).toBe(0.072126);
    expect(dossier.promotionStatus.shadowChallenger.thirtySixSeedMatchLevelP).toBeLessThan(0.05);
    expect(dossier.promotionStatus.shadowChallenger.fortyEightSeedPooledP).toBeLessThan(0.05);
  });

  it('verifies complete 10,000-soldier baseline, combat triad, and marathon triad metrics', () => {
    if (!HAS_STAGED_FIXTURES) return;
    const { scaleAndEnduranceCertification: se } = buildD192CertificationDossierV2(loadInputs());

    // Scale Baseline (D170 + D174): 14/14 checkpoints + 2/2 seat-swap symmetry = 16/16 combined
    expect(se.scaleBaseline.checkpointMatchesPassed).toBe(14);
    expect(se.scaleBaseline.seatSwapSymmetryPassed).toBe(2);
    expect(se.scaleBaseline.combinedIntegrityChecksPassed).toBe(16);

    // 2,400-Tick Combat Triad (D176 + D180)
    expect(se.combatTriad2400Tick.totalCasualties).toBe(15526);
    expect(se.combatTriad2400Tick.checkpointMatchesPassed).toBe(8);
    expect(se.combatTriad2400Tick.crossingSymmetryDigest).toBe(D192_EXPECTED_D180_CROSSING_SYMMETRY);
    expect(se.combatTriad2400Tick.supplySymmetryDigest).toBe(D192_EXPECTED_D180_SUPPLY_SYMMETRY);

    // 4,800-Tick Marathon Triad (D184 + D188)
    expect(se.marathonTriad4800Tick.totalCasualties).toBe(20619);
    expect(se.marathonTriad4800Tick.chainedCheckpointLegsPassed).toBe(16);
    expect(se.marathonTriad4800Tick.ridgeMarathonDigest).toBe(D192_EXPECTED_D184_MARATHON_DIGEST);
    expect(se.marathonTriad4800Tick.crossingSupplyMarathonDigest).toBe(
      D192_EXPECTED_D188_MARATHON_DIGEST,
    );
    expect(se.marathonTriad4800Tick.crossingSymmetryDigest).toBe(
      D192_EXPECTED_D188_CROSSING_SYMMETRY,
    );
    expect(se.marathonTriad4800Tick.supplySymmetryDigest).toBe(D192_EXPECTED_D188_SUPPLY_SYMMETRY);
    expect(se.marathonTriad4800Tick.ridgeHeadToHeadRecord).toBe('2-0-0');
    expect(se.marathonTriad4800Tick.maxRssDeltaMb).toBeLessThanOrEqual(22.6602);
  });

  it('audits seed namespace disjointness and deterministic markdown rendering', () => {
    if (!HAS_STAGED_FIXTURES) return;
    const inputs = loadInputs();
    const a = buildD192CertificationDossierV2(inputs);
    const b = buildD192CertificationDossierV2(inputs);

    expect(a.seedNamespaceAudit.zeroPairwiseOverlaps).toBe(true);
    expect(a.seedNamespaceAudit.astraNamespaceTouches).toBe(0);
    expect(a.seedNamespaceAudit.antigravityNamespaceTouches).toBe(0);
    expect(a.seedNamespaceAudit.d192NamespaceClean).toBe(true);
    expect(a.seedNamespaceAudit.namespaceClean).toBe(true);

    expect(a.certificationDigest).toBe(b.certificationDigest);
    expect(renderD192CertificationDossierMarkdown(a)).toBe(
      renderD192CertificationDossierMarkdown(b),
    );
  });
});
