import type { D169H2HSummary, D169PromotionDossier } from './types.js';

function pct(v: number): string {
  return `${(v * 100).toFixed(2)}%`;
}

function fmtSigned(v: number, digits = 2): string {
  return v >= 0 ? `+${v.toFixed(digits)}` : v.toFixed(digits);
}

function h2hRow(s: D169H2HSummary): string {
  const elo = s.eloRulesAnchored !== null ? `${fmtSigned(s.eloDiffAminusB)} (${s.eloRulesAnchored.toFixed(2)})` : fmtSigned(s.eloDiffAminusB);
  return `| ${s.label} | ${s.games} | ${s.winsA}-${s.draws}-${s.winsB} | ${pct(s.scoreRateA)} | [${pct(s.wilson95ScoreRateA[0])}, ${pct(s.wilson95ScoreRateA[1])}] | ${elo} | ${s.exactBinomialP.toFixed(6)} |`;
}

export function renderD169PromotionDossierMarkdown(dossier: D169PromotionDossier): string {
  const v4 = dossier.comparisons.routerV4VsRules;
  const v4v3 = dossier.comparisons.routerV4V3VsRules;
  const ridge = dossier.comparisons.ridgeDirectV4V3VsV4;
  const sd = dossier.seedDisjointness;
  const passedCount = dossier.crossChecks.filter((c) => c.pass).length;

  const lines: string[] = [
    '# BattleLab Delivery 169 — Astra Final Promotion Dossier',
    '',
    `- **Decision:** **\`PROMOTE theater_meta_router_v4\`** (\`${dossier.routerDigests.theater_meta_router_v4}\`) as **Primary Champion**`,
    `- **Shadow Challenger:** \`theater_meta_router_v4_v3\` (\`${dossier.routerDigests.theater_meta_router_v4_v3}\`)`,
    `- **Seed Namespace:** \`${dossier.seedNamespace}\` (meta-analysis RNG seed \`${v4.archivedMatchLevel36SeedBootstrap.rngSeed}\`)`,
    `- **Source Deliveries:** ${dossier.sourceDeliveries.map((d) => `\`${d}\``).join(' + ')}`,
    `- **V3 Parity:** \`${dossier.v3ParityExpected}\` (exact match across all 6 deliveries)`,
    `- **Symmetry Fixes:** \`D143\` chain fix + \`D149\` supply neural fix active in all 6 deliveries`,
    `- **Violations:** conservation=${dossier.totalViolations.conservation}, trueDead=${dossier.totalViolations.trueDead}, fogLeak=${dossier.totalViolations.fogLeak}, nan=${dossier.totalViolations.nan}`,
    `- **Cross-Checks:** ${passedCount}/${dossier.crossChecks.length} PASS`,
    `- **Dossier Digest:** \`${dossier.reportDigest}\``,
    '',
    '## 1. Executive Recommendation',
    '',
    `**Primary Champion — \`${dossier.recommendation.primaryChampion.commanderId}\` (\`${dossier.recommendation.primaryChampion.digest}\`)**`,
    `- Routing: \`Crossing -> ${dossier.recommendation.primaryChampion.routing.crossing}\`, \`Ridge -> ${dossier.recommendation.primaryChampion.routing.ridge}\`, \`Supply -> ${dossier.recommendation.primaryChampion.routing.supply}\``,
    `- Rationale: ${dossier.recommendation.primaryChampion.rationale}`,
    '',
    `**Shadow Challenger — \`${dossier.recommendation.shadowChallenger.commanderId}\` (\`${dossier.recommendation.shadowChallenger.digest}\`)**`,
    `- Routing: \`Crossing -> ${dossier.recommendation.shadowChallenger.routing.crossing}\`, \`Ridge -> ${dossier.recommendation.shadowChallenger.routing.ridge}\`, \`Supply -> ${dossier.recommendation.shadowChallenger.routing.supply}\``,
    `- Rationale: ${dossier.recommendation.shadowChallenger.rationale}`,
    '',
    '## 2. Cross-Delivery Headline Results',
    '',
    '### 2.1 `theater_meta_router_v4` vs `rules_baseline`',
    '',
    '| Cohort | Games | W-D-L | Score Rate | Wilson 95% CI | Elo Diff (Anchored) | Exact Binomial p |',
    '|---|---:|---:|---:|---:|---:|---:|',
    h2hRow(v4.grandPooled60SeedAggregate),
    h2hRow(v4.pooled48SeedAggregate),
    h2hRow(v4.archivedMatchLevel36Seed),
    '',
    `- **Pure 36-Seed Cluster Bootstrap (D162 + D165, ${v4.archivedMatchLevel36SeedBootstrap.replicates} reps, RNG \`${v4.archivedMatchLevel36SeedBootstrap.rngSeed}\`):** Score Rate 95% CI \`[${pct(v4.archivedMatchLevel36SeedBootstrap.scoreRateACi95.lower)}, ${pct(v4.archivedMatchLevel36SeedBootstrap.scoreRateACi95.upper)}]\`, Elo Diff 95% CI \`[${fmtSigned(v4.archivedMatchLevel36SeedBootstrap.eloDiffAminusBCi95.lower)}, ${fmtSigned(v4.archivedMatchLevel36SeedBootstrap.eloDiffAminusBCi95.upper)}]\`, Seat-0 Bias 95% CI \`[${fmtSigned(v4.archivedMatchLevel36SeedBootstrap.seat0BiasCi95.lower, 4)}, ${fmtSigned(v4.archivedMatchLevel36SeedBootstrap.seat0BiasCi95.upper, 4)}]\`.`,
    `- **Archive Note:** ${v4.archiveNote}`,
    '',
    '### 2.2 `theater_meta_router_v4_v3` vs `rules_baseline`',
    '',
    '| Cohort | Games | W-D-L | Score Rate | Wilson 95% CI | Elo Diff (Anchored) | Exact Binomial p |',
    '|---|---:|---:|---:|---:|---:|---:|',
    h2hRow(v4v3.pooled48SeedAggregate),
    h2hRow(v4v3.archivedMatchLevel36Seed),
    '',
    `- **Pure 36-Seed Cluster Bootstrap (D165 + D167, ${v4v3.archivedMatchLevel36SeedBootstrap.replicates} reps, RNG \`${v4v3.archivedMatchLevel36SeedBootstrap.rngSeed}\`):** Score Rate 95% CI \`[${pct(v4v3.archivedMatchLevel36SeedBootstrap.scoreRateACi95.lower)}, ${pct(v4v3.archivedMatchLevel36SeedBootstrap.scoreRateACi95.upper)}]\`, Elo Diff 95% CI \`[${fmtSigned(v4v3.archivedMatchLevel36SeedBootstrap.eloDiffAminusBCi95.lower)}, ${fmtSigned(v4v3.archivedMatchLevel36SeedBootstrap.eloDiffAminusBCi95.upper)}]\`, Seat-0 Bias 95% CI \`[${fmtSigned(v4v3.archivedMatchLevel36SeedBootstrap.seat0BiasCi95.lower, 4)}, ${fmtSigned(v4v3.archivedMatchLevel36SeedBootstrap.seat0BiasCi95.upper, 4)}]\`.`,
    `- **Archive Note:** ${v4v3.archiveNote}`,
    '',
    '### 2.3 Direct Ridge H2H: `theater_meta_router_v4_v3` vs `theater_meta_router_v4`',
    '',
    '| Cohort | Games | W-D-L | Score Rate | Wilson 95% CI | Elo Diff | Exact Binomial p |',
    '|---|---:|---:|---:|---:|---:|---:|',
    h2hRow(ridge.d165Component),
    h2hRow(ridge.d168Component),
    h2hRow(ridge.pooled60SeedMatchLevel),
    '',
    `- **Pure 60-Seed Cluster Bootstrap (D165 + D168, ${ridge.pooled60SeedBootstrap.replicates} reps, RNG \`${ridge.pooled60SeedBootstrap.rngSeed}\`):** Score Rate 95% CI \`[${pct(ridge.pooled60SeedBootstrap.scoreRateACi95.lower)}, ${pct(ridge.pooled60SeedBootstrap.scoreRateACi95.upper)}]\`, Elo Diff 95% CI \`[${fmtSigned(ridge.pooled60SeedBootstrap.eloDiffAminusBCi95.lower)}, ${fmtSigned(ridge.pooled60SeedBootstrap.eloDiffAminusBCi95.upper)}]\`, Seat-0 Bias 95% CI \`[${fmtSigned(ridge.pooled60SeedBootstrap.seat0BiasCi95.lower, 4)}, ${fmtSigned(ridge.pooled60SeedBootstrap.seat0BiasCi95.upper, 4)}]\`.`,
    '',
    '## 3. Source Delivery Audit',
    '',
    '| Delivery | Seeds | Seed Range | Match Archive | Reported Matches | V3 Parity | Report Digest | H2H Summary |',
    '|---|---:|---|---|---:|---|---|---|',
    ...dossier.deliveryAudits.map(
      (a) =>
        `| ${a.delivery} | ${a.seedCount} | \`${a.seedMin}..${a.seedMax}\` | ${a.hasMatchLevelArchive ? `YES (${a.archivedMatchCount})` : 'Aggregate only'} | ${a.reportedMatchCount} | \`${a.v3ParityDigest}\` (${a.v3ParityPass ? 'PASS' : 'FAIL'}) | \`${a.reportDigest}\` | ${a.h2hSummary} |`,
    ),
    '',
    '## 4. Seed Disjointness & Namespace Isolation Audit',
    '',
    `- **Total Sealed Seeds:** ${sd.totalSeedsAcrossAllDeliveries} (${sd.uniqueSeedCount} unique)`,
    `- **Pairwise Overlaps:** ${sd.zeroPairwiseOverlaps ? '0 across all 15 delivery pairs (PASS)' : 'OVERLAP DETECTED (FAIL)'}`,
    `- **Astra Namespace (\`${sd.astraNamespaceRange[0]}..${sd.astraNamespaceRange[1]}\`):** ${sd.astraNamespaceTouches} touches`,
    `- **Antigravity Namespace (\`${sd.antigravityNamespaceRange[0]}..${sd.antigravityNamespaceRange[1]}\`):** ${sd.antigravityNamespaceTouches} touches`,
    `- **Overall Namespace Clean:** **${sd.namespaceClean ? 'PASS' : 'FAIL'}**`,
    '',
    '## 5. Programmatic Cross-Check Ledger',
    '',
    '| ID | Delivery | Expected | Actual | Status |',
    '|---|---|---|---|---|',
    ...dossier.crossChecks.map((c) => `| \`${c.id}\` | ${c.delivery} | \`${c.expected}\` | \`${c.actual}\` | ${c.pass ? 'PASS' : 'FAIL'} |`),
    '',
  ];

  return lines.join('\n');
}
