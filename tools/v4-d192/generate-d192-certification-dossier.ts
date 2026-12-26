import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  buildD192CertificationDossierV2,
  renderD192CertificationDossierMarkdown,
  type D192ArchivedInputs,
} from '../../packages/simulation-core/src/v4/d192_certification_dossier_v2/index.js';

function readJson<T>(absPath: string): T {
  return JSON.parse(readFileSync(absPath, 'utf8')) as T;
}

function parseArg(flag: string, fallback: string): string {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1]!;
  }
  return fallback;
}

function main(): void {
  const sourcesDir = resolve(process.cwd(), parseArg('--sources', '../sources'));
  const outDir = resolve(process.cwd(), parseArg('--out', '../evidence'));
  mkdirSync(outDir, { recursive: true });

  const inputs: D192ArchivedInputs = {
    d169: readJson(resolve(sourcesDir, 'd169/evidence/d169-promotion-dossier.json')),
    d170: readJson(resolve(sourcesDir, 'd170/evidence/d170-division-soak-report.json')),
    d174: readJson(resolve(sourcesDir, 'd174/evidence/d174-division-v4v3-soak-report.json')),
    d176: readJson(resolve(sourcesDir, 'd176/evidence/d176-division-combat-soak-report.json')),
    d180: readJson(
      resolve(sourcesDir, 'd180/evidence/d180-crossing-supply-combat-soak-report.json'),
    ),
    d184: readJson(resolve(sourcesDir, 'd184/evidence/d184-marathon-4800tick-soak-report.json')),
    d188: readJson(
      resolve(sourcesDir, 'd188/evidence/d188-crossing-supply-marathon-soak-report.json'),
    ),
  };

  const dossier = buildD192CertificationDossierV2(inputs);
  const markdown = renderD192CertificationDossierMarkdown(dossier);

  const jsonPath = resolve(outDir, 'd192-certification-dossier-v2.json');
  const mdPath = resolve(outDir, 'd192-certification-dossier-v2.md');
  writeFileSync(jsonPath, JSON.stringify(dossier, null, 2) + '\n', 'utf8');
  writeFileSync(mdPath, markdown, 'utf8');

  console.log(
    JSON.stringify(
      {
        delivery: dossier.delivery,
        certificationDigest: dossier.certificationDigest,
        crossCheckPassCount: dossier.crossCheckPassCount,
        crossCheckCount: dossier.crossCheckCount,
        allCrossChecksPassed: dossier.allCrossChecksPassed,
        uniqueSeedCount: dossier.seedNamespaceAudit.uniqueSeedCount,
        jsonPath,
        mdPath,
      },
      null,
      2,
    ),
  );

  if (!dossier.allCrossChecksPassed) {
    process.exitCode = 1;
  }
}

main();
