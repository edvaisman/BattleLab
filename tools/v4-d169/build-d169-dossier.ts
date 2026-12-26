import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  buildD169PromotionDossier,
  D169_EXPECTED_V3_PARITY_DIGEST,
  renderD169PromotionDossierMarkdown,
  type D169ArchivedInputs,
} from '../../packages/simulation-core/src/v4/d169_promotion_dossier/index.js';
import { runD142V3ParityCheck } from '../../packages/simulation-core/src/v4/d142_true_symmetric_trilogy_and_router_v3/audit.js';

function getArg(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  return fallback;
}

function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

function main(): void {
  const inputsRoot = resolve(getArg('--inputs', '../inputs'));
  const outDir = resolve(getArg('--out', '../out-169'));
  const evidenceDir = resolve(outDir, 'evidence');
  mkdirSync(evidenceDir, { recursive: true });

  const inputs: D169ArchivedInputs = {
    d155: readJson(resolve(inputsRoot, 'd155/evidence/d155-championship-report.json')),
    d158: readJson(resolve(inputsRoot, 'd158/evidence/d158-confirmation-report.json')),
    d162: readJson(resolve(inputsRoot, 'd162/evidence/d162-replication-report.json')),
    d165: readJson(resolve(inputsRoot, 'd165/evidence/d165-elite-championship-report.json')),
    d167: readJson(resolve(inputsRoot, 'd167/evidence/d167-router-v4v3-report.json')),
    d168: readJson(resolve(inputsRoot, 'd168/evidence/d168-ridge-crown-report.json')),
  };

  const liveParity = runD142V3ParityCheck();
  if (!liveParity.pass || liveParity.digest !== D169_EXPECTED_V3_PARITY_DIGEST) {
    throw new Error(
      `Live V3 parity check failed: expected ${D169_EXPECTED_V3_PARITY_DIGEST}, got ${liveParity.digest}`,
    );
  }

  const dossier = buildD169PromotionDossier(inputs);
  const markdown = renderD169PromotionDossierMarkdown(dossier);

  writeFileSync(resolve(evidenceDir, 'd169-promotion-dossier.json'), `${JSON.stringify(dossier, null, 2)}\n`, 'utf8');
  writeFileSync(resolve(outDir, 'PROMOTION_DOSSIER.md'), `${markdown}\n`, 'utf8');

  const passed = dossier.crossChecks.filter((c) => c.pass).length;
  console.log(`D169 dossier built successfully`);
  console.log(`  Cross-checks: ${passed}/${dossier.crossChecks.length} PASS`);
  console.log(`  Seed disjointness: ${dossier.seedDisjointness.uniqueSeedCount}/${dossier.seedDisjointness.totalSeedsAcrossAllDeliveries} unique, clean=${dossier.seedDisjointness.namespaceClean}`);
  console.log(`  Live V3 parity: ${liveParity.digest} (PASS)`);
  console.log(`  Dossier digest: ${dossier.reportDigest}`);
  console.log(`  v4 vs rules (60-seed): ${dossier.comparisons.routerV4VsRules.grandPooled60SeedAggregate.winsA}-${dossier.comparisons.routerV4VsRules.grandPooled60SeedAggregate.draws}-${dossier.comparisons.routerV4VsRules.grandPooled60SeedAggregate.winsB} p=${dossier.comparisons.routerV4VsRules.grandPooled60SeedAggregate.exactBinomialP}`);
  console.log(`  v4_v3 vs rules (48-seed): ${dossier.comparisons.routerV4V3VsRules.pooled48SeedAggregate.winsA}-${dossier.comparisons.routerV4V3VsRules.pooled48SeedAggregate.draws}-${dossier.comparisons.routerV4V3VsRules.pooled48SeedAggregate.winsB} p=${dossier.comparisons.routerV4V3VsRules.pooled48SeedAggregate.exactBinomialP}`);
  console.log(`  Ridge H2H v4_v3 vs v4 (60-seed): ${dossier.comparisons.ridgeDirectV4V3VsV4.pooled60SeedMatchLevel.winsA}-${dossier.comparisons.ridgeDirectV4V3VsV4.pooled60SeedMatchLevel.draws}-${dossier.comparisons.ridgeDirectV4V3VsV4.pooled60SeedMatchLevel.winsB} p=${dossier.comparisons.ridgeDirectV4V3VsV4.pooled60SeedMatchLevel.exactBinomialP}`);

  if (!dossier.allCrossChecksPassed) {
    const failed = dossier.crossChecks.filter((c) => !c.pass);
    throw new Error(`D169 cross-check failures: ${JSON.stringify(failed)}`);
  }
}

main();
