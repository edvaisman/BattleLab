import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  countScenarioAgents,
  parseScenarioJson,
  serializeScenario,
} from '@battlelab/scenario-schema';
import {
  compareOutcomeAgainstExpected,
  computeIndependentSummary,
  DEFAULT_FIXTURE_ROOT,
  loadOfflineCorpusCases,
  runAdapterComparison,
  sha256Buffer,
  utf8ByteLength,
} from '../tools/scenario-compat/checker';
import { buildInMemoryEdgeCases } from '../tools/scenario-compat/in-memory-cases';
import {
  compareExternalTarget,
  makeBattleLabV21Adapter,
  safeCaseFilename,
} from '../tools/scenario-compat/cli';

describe('Offline public scenario compatibility corpus (v1.0.0, v2.0.0, v2.1.0)', () => {
  const { manifest, cases } = loadOfflineCorpusCases(DEFAULT_FIXTURE_ROOT);
  const inMemoryCases = buildInMemoryEdgeCases();
  const allCases = [...cases, ...inMemoryCases];

  it('verifies pinned release inventory, preserved 21 source identities, offline source hashes, and zero expected-file mutation', () => {
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.pinnedReleases).toEqual([
      { tag: 'v1.0.0', commit: 'd021ad64d78ae62aea79b6cac48971a7d0c178a1', expectedFileCount: 5 },
      { tag: 'v2.0.0', commit: 'd46f6b1408df8c5b1cec2e87c3ecb55e242c01a2', expectedFileCount: 6 },
      { tag: 'v2.1.0', commit: '99b0f9d17e44adf0d2c02b5f0ab7e492c1f0541d', expectedFileCount: 10 },
    ]);
    expect(manifest.publicReleaseCount).toBe(21);
    expect(manifest.publicEntries).toHaveLength(21);
    expect(manifest.uniquePublicBlobCount).toBe(11);
    expect(manifest.validFixtures.length).toBeGreaterThanOrEqual(5);
    expect(manifest.invalidFixtures.length).toBeGreaterThanOrEqual(10);

    // Count per tag independently
    const countsByTag = new Map<string, number>();
    const uniqueShas = new Set<string>();
    const seenCaseIds = new Set<string>();
    for (const entry of manifest.publicEntries) {
      countsByTag.set(entry.releaseTag, (countsByTag.get(entry.releaseTag) ?? 0) + 1);
      uniqueShas.add(entry.sha256);
      expect(seenCaseIds.has(entry.caseId)).toBe(false);
      seenCaseIds.add(entry.caseId);

      // Verify cached blob offline against manifest digest & byte length
      const blobBuf = readFileSync(resolve(entry.blobPath));
      expect(blobBuf.length).toBe(entry.byteLength);
      expect(sha256Buffer(blobBuf)).toBe(entry.sha256);

      // Independent raw JSON check (does not invoke production parser/serializer)
      const rawJson = JSON.parse(blobBuf.toString('utf8')) as {
        id: string;
        armies: Array<{ id: number; factionId: string }>;
        formations: Array<{ id: string; armyId: number; count: number }>;
      };
      let rawA0 = 0;
      let rawA1 = 0;
      for (const f of rawJson.formations) {
        if (f.armyId === 0) rawA0 += f.count;
        else if (f.armyId === 1) rawA1 += f.count;
      }
      expect(rawA0).toBe(entry.summary.army0Agents);
      expect(rawA1).toBe(entry.summary.army1Agents);
      expect(rawA0 + rawA1).toBe(entry.summary.totalAgents);
      expect(rawA0).toBeGreaterThan(0);
      expect(rawA1).toBeGreaterThan(0);
      expect(rawJson.formations.map((f) => f.id)).toEqual(entry.summary.formationIds);
    }

    expect(countsByTag.get('v1.0.0')).toBe(5);
    expect(countsByTag.get('v2.0.0')).toBe(6);
    expect(countsByTag.get('v2.1.0')).toBe(10);
    expect(uniqueShas.size).toBe(11);

    // Verify every original valid and invalid fixture hash offline
    for (const entry of [...manifest.validFixtures, ...manifest.invalidFixtures]) {
      const buf = readFileSync(resolve(entry.fixturePath));
      expect(buf.length).toBe(entry.byteLength);
      expect(sha256Buffer(buf)).toBe(entry.sha256);
    }

    // Verify documented defaults table is populated
    expect(manifest.documentedDefaults.length).toBeGreaterThanOrEqual(5);
    expect(manifest.epistemicNote.toLowerCase()).toContain('cannot establish identical');
  });

  it('passes all 42 corpus + in-memory cases with stable repeated serialization and independent both-side counts', () => {
    const manifestBefore = sha256Buffer(readFileSync(resolve(DEFAULT_FIXTURE_ROOT, 'manifest.json')));
    const adapter = makeBattleLabV21Adapter();
    const report = runAdapterComparison(adapter, allCases);

    expect(report.totalCases).toBe(42);
    expect(report.failedCases).toBe(0);
    expect(report.ok).toBe(true);

    // Explicitly verify stable repeated serialization (pass 1 === pass 2) and both-side counts on every accepted case
    for (const item of allCases) {
      if (item.expected.expectedOutcome !== 'accept') continue;
      const firstParse = parseScenarioJson(item.rawBuffer.toString('utf8'));
      expect(firstParse.ok, `First parse failed for ${item.caseId}`).toBe(true);
      const val1 = firstParse.value!;
      const counts = countScenarioAgents(val1);
      expect(counts.army0).toBe(item.expected.summary!.army0Agents);
      expect(counts.army1).toBe(item.expected.summary!.army1Agents);
      expect(counts.total).toBe(item.expected.summary!.totalAgents);
      expect(counts.army0).toBeGreaterThan(0);
      expect(counts.army1).toBeGreaterThan(0);

      const serialized1 = serializeScenario(val1);
      expect(utf8ByteLength(serialized1)).toBeLessThanOrEqual(262_144);
      const secondParse = parseScenarioJson(serialized1);
      expect(secondParse.ok, `Second parse failed for ${item.caseId}`).toBe(true);
      const serialized2 = serializeScenario(secondParse.value!);
      expect(serialized2).toBe(serialized1);

      const cmp2 = compareOutcomeAgainstExpected(
        item.expected,
        { ok: true, exportedJson: serialized2 },
        { rawSourceBuffer: item.rawBuffer },
      );
      expect(cmp2.ok, `Second round-trip diffed for ${item.caseId}`).toBe(true);
    }

    // Verify expected files & manifest were never rewritten during verification
    const manifestAfter = sha256Buffer(readFileSync(resolve(DEFAULT_FIXTURE_ROOT, 'manifest.json')));
    expect(manifestAfter).toBe(manifestBefore);
  });

  it('distinguishes documented legacy defaults from explicit 0, false, null, empty string, and non-ASCII text', () => {
    const legacyCase = cases.find((c) => c.caseId === 'legacy_minimal_no_v21_fields')!;
    const legacyRes = makeBattleLabV21Adapter().importAndExport(
      legacyCase.rawBuffer.toString('utf8'),
      legacyCase.caseId,
    );
    const legacyCmp = compareOutcomeAgainstExpected(legacyCase.expected, legacyRes);
    expect(legacyCmp.ok).toBe(true);
    expect(legacyCmp.normalizations.map((n) => n.path).sort()).toEqual([
      'assumptions',
      'description',
      'era',
      'schemaVersion',
    ]);
    // Verify no formation optional fields were spuriously defaulted
    const parsedLegacy = JSON.parse(legacyRes.exportedJson!) as {
      formations: Array<Record<string, unknown>>;
    };
    for (const f of parsedLegacy.formations) {
      expect('pinned' in f).toBe(false);
      expect('model' in f).toBe(false);
      expect('tempo' in f).toBe(false);
      expect('spacing' in f).toBe(false);
    }

    // Explicit [null, null] commanders -> documented normalization (omitted)
    const origCmdCase = cases.find((c) => c.caseId === 'v21_original_generals_null_normalization')!;
    const origCmdRes = makeBattleLabV21Adapter().importAndExport(
      origCmdCase.rawBuffer.toString('utf8'),
      origCmdCase.caseId,
    );
    const origCmdCmp = compareOutcomeAgainstExpected(origCmdCase.expected, origCmdRes);
    expect(origCmdCmp.ok).toBe(true);
    expect(origCmdCmp.normalizations.map((n) => n.path)).toEqual(['commanders']);

    // Explicit zeros, false, non-ASCII, edited commanders -> zero normalizations, strict preservation
    const fullCase = cases.find((c) => c.caseId === 'v21_full_options_edited_commanders')!;
    const fullRes = makeBattleLabV21Adapter().importAndExport(
      fullCase.rawBuffer.toString('utf8'),
      fullCase.caseId,
    );
    const fullCmp = compareOutcomeAgainstExpected(fullCase.expected, fullRes);
    expect(fullCmp.ok).toBe(true);
    expect(fullCmp.normalizations).toHaveLength(0);
    const parsedFull = JSON.parse(fullRes.exportedJson!) as {
      name: string;
      era: string;
      seed: number;
      terrain: { seed: number; riverWidth: number };
      formations: Array<{ pinned?: boolean }>;
      assumptions: { fatigueRate: number; terrainSlopeEffect: number; friendlyFire: boolean };
      commanders: { sides: Array<{ aggression: number; creativity: number; discipline: number }> };
    };
    expect(parsedFull.name).toBe('Siège d’Épidaure — 漢軍 & Σπάρτη');
    expect(parsedFull.era).toBe('Cross-Era · 漢 / Hellas');
    expect(parsedFull.seed).toBe(0);
    expect(parsedFull.terrain.seed).toBe(0);
    expect(parsedFull.formations[1].pinned).toBe(false);
    expect(parsedFull.assumptions.fatigueRate).toBe(0);
    expect(parsedFull.assumptions.terrainSlopeEffect).toBe(0);
    expect(parsedFull.assumptions.friendlyFire).toBe(true);
    expect(parsedFull.commanders.sides[1].aggression).toBe(0);
    expect(parsedFull.commanders.sides[1].creativity).toBe(100);
  });

  it('independently catches dropped commander, altered terrain seed, reordered formations, changed count, invented default, and corrupted source', () => {
    const fullCase = cases.find((c) => c.caseId === 'v21_full_options_edited_commanders')!;
    // Build baseline directly from raw fixture JSON (independent of production serializer)
    const rawBaseline = JSON.parse(fullCase.rawBuffer.toString('utf8')) as Record<string, unknown>;
    expect(computeIndependentSummary(fullCase.expected.explicitFields!).totalAgents).toBe(572);

    // 1. Dropped commander
    {
      const mutated = structuredClone(rawBaseline);
      delete mutated.commanders;
      const cmp = compareOutcomeAgainstExpected(fullCase.expected, {
        ok: true,
        parsedValue: mutated,
      });
      expect(cmp.ok).toBe(false);
      expect(cmp.diffs.some((d) => d.category === 'lost_field' && d.path === 'commanders')).toBe(true);
    }

    // 1b. Single side commander dropped to null
    {
      const mutated = structuredClone(rawBaseline) as {
        commanders: { version: 1; sides: [unknown, unknown] };
      };
      mutated.commanders.sides[0] = null;
      const cmp = compareOutcomeAgainstExpected(fullCase.expected, {
        ok: true,
        parsedValue: mutated,
      });
      expect(cmp.ok).toBe(false);
      expect(
        cmp.diffs.some((d) => d.category === 'lost_field' && d.path === 'commanders.sides[0]'),
      ).toBe(true);
    }

    // 2. Altered terrain seed
    {
      const mutated = structuredClone(rawBaseline) as { terrain: { seed: number } };
      mutated.terrain.seed = 1;
      const cmp = compareOutcomeAgainstExpected(fullCase.expected, {
        ok: true,
        parsedValue: mutated,
      });
      expect(cmp.ok).toBe(false);
      expect(
        cmp.diffs.some((d) => d.category === 'value_changed' && d.path === 'terrain.seed'),
      ).toBe(true);
    }

    // 3. Reordered formations (same set, swapped order)
    {
      const mutated = structuredClone(rawBaseline) as { formations: unknown[] };
      [mutated.formations[0], mutated.formations[1]] = [
        mutated.formations[1],
        mutated.formations[0],
      ];
      const cmp = compareOutcomeAgainstExpected(fullCase.expected, {
        ok: true,
        parsedValue: mutated,
      });
      expect(cmp.ok).toBe(false);
      expect(cmp.diffs.some((d) => d.category === 'order_changed' && d.path === 'formations')).toBe(
        true,
      );
    }

    // 4. Changed count
    {
      const mutated = structuredClone(rawBaseline) as { formations: Array<{ count: number }> };
      mutated.formations[1].count = 239;
      const cmp = compareOutcomeAgainstExpected(fullCase.expected, {
        ok: true,
        parsedValue: mutated,
      });
      expect(cmp.ok).toBe(false);
      expect(cmp.diffs.some((d) => d.category === 'count_mismatch' && d.path === '$counts')).toBe(
        true,
      );
      expect(
        cmp.diffs.some((d) => d.category === 'value_changed' && d.path === 'formations[1].count'),
      ).toBe(true);
    }

    // 5. Corrupted source bytes (single flipped byte)
    {
      const corrupted = Buffer.from(fullCase.rawBuffer);
      corrupted[corrupted.length - 2] = corrupted[corrupted.length - 2] ^ 0x01;
      const cmp = compareOutcomeAgainstExpected(
        fullCase.expected,
        { ok: true, parsedValue: rawBaseline },
        { rawSourceBuffer: corrupted },
      );
      expect(cmp.ok).toBe(false);
      expect(cmp.diffs.some((d) => d.category === 'source_corrupted')).toBe(true);
    }

    // 6. Undocumented invented default (adding pinned: false where omitted) & lost explicit false
    {
      const mutated = structuredClone(rawBaseline) as {
        formations: Array<Record<string, unknown>>;
      };
      mutated.formations[2].pinned = false; // was omitted
      delete mutated.formations[1].pinned; // was explicit false
      const cmp = compareOutcomeAgainstExpected(fullCase.expected, {
        ok: true,
        parsedValue: mutated,
      });
      expect(cmp.ok).toBe(false);
      expect(
        cmp.diffs.some((d) => d.category === 'added_default' && d.path === 'formations[2].pinned'),
      ).toBe(true);
      expect(
        cmp.diffs.some((d) => d.category === 'lost_field' && d.path === 'formations[1].pinned'),
      ).toBe(true);
    }

    // 7. Unexpectedly accepting an invalid fixture & unexpectedly rejecting a valid fixture
    {
      const badCase = cases.find((c) => c.caseId === 'invalid_duplicate_formation_id')!;
      const badCmp = compareOutcomeAgainstExpected(badCase.expected, {
        ok: true,
        parsedValue: rawBaseline,
      });
      expect(badCmp.ok).toBe(false);
      expect(badCmp.diffs.some((d) => d.category === 'accepted_invalid')).toBe(true);

      const rejCmp = compareOutcomeAgainstExpected(fullCase.expected, {
        ok: false,
        errors: ['simulated parser error'],
      });
      expect(rejCmp.ok).toBe(false);
      expect(rejCmp.diffs.some((d) => d.category === 'unexpected_rejection')).toBe(true);
    }
  });

  it('supports single-file and directory external adapter comparison via the CLI entry point', () => {
    const tmpDir = mkdtempSync(join(tmpdir(), 'battlelab-compat-test-'));
    try {
      const adapter = makeBattleLabV21Adapter();
      // Export all disk corpus cases into tmpDir mimicking an external V3 engine exporter
      for (const item of cases) {
        const res = adapter.importAndExport(item.rawBuffer.toString('utf8'), item.caseId);
        const safe = safeCaseFilename(item.caseId);
        if (res.ok && res.exportedJson) {
          writeFileSync(join(tmpDir, `${safe}.battlelab.json`), res.exportedJson, 'utf8');
        } else {
          writeFileSync(
            join(tmpDir, `${safe}.rejected.json`),
            JSON.stringify({ ok: false, errors: res.errors ?? [] }),
            'utf8',
          );
        }
      }

      // Full directory comparison passes
      const dirReport = compareExternalTarget(tmpDir);
      expect(dirReport.ok).toBe(true);
      expect(dirReport.totalCases).toBe(cases.length);

      // Single-file comparison passes
      const singlePath = join(tmpDir, `${safeCaseFilename('v2.1.0/modern_arena')}.battlelab.json`);
      const singleReport = compareExternalTarget(singlePath, { caseId: 'v2.1.0/modern_arena' });
      expect(singleReport.ok).toBe(true);

      // Tampering one exported file causes directory comparison to fail with exact diff
      const tampered = JSON.parse(readFileSync(singlePath, 'utf8')) as {
        terrain: { seed: number };
      };
      tampered.terrain.seed += 1;
      writeFileSync(singlePath, JSON.stringify(tampered, null, 2), 'utf8');
      const failedReport = compareExternalTarget(tmpDir);
      expect(failedReport.ok).toBe(false);
      expect(failedReport.failedCases).toBe(1);
      expect(failedReport.results.find((r) => !r.ok)?.caseId).toBe('v2.1.0/modern_arena');
    } finally {
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
