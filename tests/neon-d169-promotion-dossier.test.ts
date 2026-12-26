import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runD142V3ParityCheck } from '../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';
import {
  buildD169PromotionDossier,
  D169_EXPECTED_ROUTER_V4_DIGEST,
  D169_EXPECTED_ROUTER_V4V3_DIGEST,
  D169_EXPECTED_V3_PARITY_DIGEST,
  renderD169PromotionDossierMarkdown,
  type D169ArchivedInputs,
} from '../packages/simulation-core/src/v4/d169_promotion_dossier/index.js';

const D169_INPUTS_ROOT = resolve(process.cwd(), '../inputs');
const HAS_D169_INPUTS = [
  'd155/evidence/d155-championship-report.json',
  'd158/evidence/d158-confirmation-report.json',
  'd162/evidence/d162-replication-report.json',
  'd165/evidence/d165-elite-championship-report.json',
  'd167/evidence/d167-router-v4v3-report.json',
  'd168/evidence/d168-ridge-crown-report.json',
].every((rel) => existsSync(resolve(D169_INPUTS_ROOT, rel)));

function loadInputs(): D169ArchivedInputs {
  const readJson = <T,>(rel: string): T => JSON.parse(readFileSync(resolve(D169_INPUTS_ROOT, rel), 'utf8')) as T;
  return {
    d155: readJson('d155/evidence/d155-championship-report.json'),
    d158: readJson('d158/evidence/d158-confirmation-report.json'),
    d162: readJson('d162/evidence/d162-replication-report.json'),
    d165: readJson('d165/evidence/d165-elite-championship-report.json'),
    d167: readJson('d167/evidence/d167-router-v4v3-report.json'),
    d168: readJson('d168/evidence/d168-ridge-crown-report.json'),
  };
}

describe('D169 Astra Final Promotion Dossier', () => {
  it('verifies live V3 parity matches canonical 261fe2f9743dce02', () => {
    const parity = runD142V3ParityCheck();
    expect(parity.pass).toBe(true);
    expect(parity.digest).toBe(D169_EXPECTED_V3_PARITY_DIGEST);
  });

  it.skipIf(!HAS_D169_INPUTS)('recomputes all cross-delivery sums, digests, and violations with zero discrepancies', () => {
    const inputs = loadInputs();
    const dossier = buildD169PromotionDossier(inputs);

    expect(dossier.allCrossChecksPassed).toBe(true);
    expect(dossier.routerDigests.theater_meta_router_v4).toBe(D169_EXPECTED_ROUTER_V4_DIGEST);
    expect(dossier.routerDigests.theater_meta_router_v4_v3).toBe(D169_EXPECTED_ROUTER_V4V3_DIGEST);
    expect(dossier.totalViolations).toEqual({ conservation: 0, trueDead: 0, fogLeak: 0, nan: 0 });

    // v4 vs rules 60-seed grand-pooled aggregate
    const v4_60 = dossier.comparisons.routerV4VsRules.grandPooled60SeedAggregate;
    expect(v4_60.games).toBe(360);
    expect(v4_60.winsA).toBe(176);
    expect(v4_60.draws).toBe(68);
    expect(v4_60.winsB).toBe(116);
    expect(v4_60.exactBinomialP).toBeLessThan(0.001);

    // v4_v3 vs rules 48-seed pooled aggregate
    const v4v3_48 = dossier.comparisons.routerV4V3VsRules.pooled48SeedAggregate;
    expect(v4v3_48.games).toBe(288);
    expect(v4v3_48.winsA).toBe(127);
    expect(v4v3_48.draws).toBe(66);
    expect(v4v3_48.winsB).toBe(95);
    expect(v4v3_48.exactBinomialP).toBeLessThan(0.05);

    // Direct Ridge H2H 60-seed match-level
    const ridge60 = dossier.comparisons.ridgeDirectV4V3VsV4.pooled60SeedMatchLevel;
    expect(ridge60.games).toBe(120);
    expect(ridge60.winsA).toBe(48);
    expect(ridge60.draws).toBe(39);
    expect(ridge60.winsB).toBe(33);
    expect(dossier.comparisons.ridgeDirectV4V3VsV4.pooled60SeedBootstrap.clusterCount).toBe(60);
  });

  it.skipIf(!HAS_D169_INPUTS)('audits seed disjointness across all 6 deliveries and protected namespaces', () => {
    const inputs = loadInputs();
    const dossier = buildD169PromotionDossier(inputs, { replicates: 200 });
    const sd = dossier.seedDisjointness;

    expect(sd.totalSeedsAcrossAllDeliveries).toBe(132);
    expect(sd.uniqueSeedCount).toBe(132);
    expect(sd.zeroPairwiseOverlaps).toBe(true);
    expect(sd.astraNamespaceTouches).toBe(0);
    expect(sd.antigravityNamespaceTouches).toBe(0);
    expect(sd.namespaceClean).toBe(true);
  });

  it.skipIf(!HAS_D169_INPUTS)('is 100% deterministic across repeated builds with the same RNG seed', () => {
    const inputs = loadInputs();
    const a = buildD169PromotionDossier(inputs, { replicates: 500, rngSeed: 238_999_001 });
    const b = buildD169PromotionDossier(inputs, { replicates: 500, rngSeed: 238_999_001 });

    expect(a.reportDigest).toBe(b.reportDigest);
    expect(a.comparisons.routerV4VsRules.archivedMatchLevel36SeedBootstrap.scoreRateACi95).toEqual(
      b.comparisons.routerV4VsRules.archivedMatchLevel36SeedBootstrap.scoreRateACi95,
    );
    expect(a.comparisons.ridgeDirectV4V3VsV4.pooled60SeedBootstrap.eloDiffAminusBCi95).toEqual(
      b.comparisons.ridgeDirectV4V3VsV4.pooled60SeedBootstrap.eloDiffAminusBCi95,
    );

    const md = renderD169PromotionDossierMarkdown(a);
    expect(md).toContain('PROMOTE theater_meta_router_v4');
    expect(md).toContain(D169_EXPECTED_ROUTER_V4_DIGEST);
    expect(md).toContain(D169_EXPECTED_ROUTER_V4V3_DIGEST);
    expect(md).toContain(D169_EXPECTED_V3_PARITY_DIGEST);
  });
});
