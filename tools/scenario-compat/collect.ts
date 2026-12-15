#!/usr/bin/env -S node --import tsx
/**
 * Deterministic save-compatibility corpus collector.
 *
 * Extracts all 21 public release scenarios across pinned Git tags
 * (v1.0.0, v2.0.0, v2.1.0), deduplicates identical bytes while preserving
 * every release identity, writes small original valid/invalid fixtures,
 * derives independent semantic expectations directly from raw JSON +
 * documented defaults, and writes tests/fixtures/scenario-compat/manifest.json.
 *
 * Requires local Git tags ONLY when regenerating; ordinary CI tests run
 * completely offline from the checked-in fixtures without Git.
 *
 * License: MIT.
 */

import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import {
  DEFAULT_FIXTURE_ROOT,
  DOCUMENTED_DEFAULT_RULES,
  deriveExpectedInvalidRecord,
  deriveExpectedValidRecord,
  sha256Buffer,
} from './checker';
import { buildOriginalFixtureSpecs } from './original-fixtures';
import type {
  OriginalFixtureEntry,
  PinnedReleaseSpec,
  PublicReleaseEntry,
  ScenarioCompatManifest,
} from './types';

export const PINNED_RELEASES: readonly PinnedReleaseSpec[] = [
  { tag: 'v1.0.0', commit: 'd021ad64d78ae62aea79b6cac48971a7d0c178a1', expectedFileCount: 5 },
  { tag: 'v2.0.0', commit: 'd46f6b1408df8c5b1cec2e87c3ecb55e242c01a2', expectedFileCount: 6 },
  { tag: 'v2.1.0', commit: '99b0f9d17e44adf0d2c02b5f0ab7e492c1f0541d', expectedFileCount: 10 },
];

function git(args: string[]): Buffer {
  return execFileSync('git', args, { maxBuffer: 16 * 1024 * 1024 });
}

function writeStableJson(filePath: string, data: unknown): void {
  writeFileSync(filePath, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

export function collectCorpus(fixtureRoot = DEFAULT_FIXTURE_ROOT): ScenarioCompatManifest {
  const rootAbs = resolve(fixtureRoot);
  const blobsDir = join(rootAbs, 'blobs');
  const origValidDir = join(rootAbs, 'original-valid');
  const origInvalidDir = join(rootAbs, 'original-invalid');
  const expectedDir = join(rootAbs, 'expected');

  rmSync(blobsDir, { recursive: true, force: true });
  rmSync(origValidDir, { recursive: true, force: true });
  rmSync(origInvalidDir, { recursive: true, force: true });
  rmSync(expectedDir, { recursive: true, force: true });
  mkdirSync(blobsDir, { recursive: true });
  mkdirSync(origValidDir, { recursive: true });
  mkdirSync(origInvalidDir, { recursive: true });
  mkdirSync(expectedDir, { recursive: true });

  const blobBySha = new Map<string, string>();
  const publicEntries: PublicReleaseEntry[] = [];

  for (const rel of PINNED_RELEASES) {
    const actualCommit = git(['rev-parse', `${rel.tag}^{commit}`]).toString('utf8').trim();
    if (actualCommit !== rel.commit) {
      throw new Error(
        `Tag ${rel.tag} resolved to ${actualCommit}, expected pinned commit ${rel.commit}`,
      );
    }

    const listed = git(['ls-tree', '-r', '--name-only', rel.tag, 'content/scenarios'])
      .toString('utf8')
      .trim()
      .split('\n')
      .filter((p) => p.endsWith('.battlelab.json'))
      .sort();

    if (listed.length !== rel.expectedFileCount) {
      throw new Error(
        `Tag ${rel.tag} listed ${listed.length} scenarios, expected ${rel.expectedFileCount}`,
      );
    }

    for (const sourcePath of listed) {
      const rawBuf = git(['show', `${rel.tag}:${sourcePath}`]);
      const sha = sha256Buffer(rawBuf);
      const slug = basename(sourcePath, '.battlelab.json');
      const caseId = `${rel.tag}/${slug}`;

      let blobRelPath = blobBySha.get(sha);
      if (!blobRelPath) {
        const blobFilename = `${sha.slice(0, 12)}-${slug}.battlelab.json`;
        blobRelPath = `${fixtureRoot}/blobs/${blobFilename}`;
        writeFileSync(resolve(blobRelPath), rawBuf);
        blobBySha.set(sha, blobRelPath);
      }

      const expectedRecord = deriveExpectedValidRecord(
        caseId,
        'public_release',
        rawBuf,
        `Public release ${rel.tag} (${rel.commit.slice(0, 7)}): ${sourcePath}`,
      );
      const expectedFilename = `public__${rel.tag}__${slug}.expected.json`;
      const expectedRelPath = `${fixtureRoot}/expected/${expectedFilename}`;
      writeStableJson(resolve(expectedRelPath), expectedRecord);

      publicEntries.push({
        caseId,
        releaseTag: rel.tag,
        commit: rel.commit,
        sourcePath,
        blobPath: blobRelPath,
        sha256: sha,
        byteLength: rawBuf.length,
        expectedResultPath: expectedRelPath,
        summary: expectedRecord.summary!,
      });
    }
  }

  const validFixtures: OriginalFixtureEntry[] = [];
  const invalidFixtures: OriginalFixtureEntry[] = [];

  for (const spec of buildOriginalFixtureSpecs()) {
    const rawBuf = Buffer.from(spec.rawText, 'utf8');
    const sha = sha256Buffer(rawBuf);
    const dirName = spec.expectedOutcome === 'accept' ? 'original-valid' : 'original-invalid';
    const fixtureRelPath = `${fixtureRoot}/${dirName}/${spec.caseId}.battlelab.json`;
    writeFileSync(resolve(fixtureRelPath), rawBuf);

    const expectedRecord =
      spec.expectedOutcome === 'accept'
        ? deriveExpectedValidRecord(spec.caseId, 'original_valid', rawBuf, spec.description)
        : deriveExpectedInvalidRecord(
            spec.caseId,
            'original_invalid',
            rawBuf,
            spec.description,
            spec.expectedErrorPatterns ?? [],
          );

    const expectedRelPath = `${fixtureRoot}/expected/${dirName}__${spec.caseId}.expected.json`;
    writeStableJson(resolve(expectedRelPath), expectedRecord);

    const entry: OriginalFixtureEntry = {
      caseId: spec.caseId,
      category: spec.category,
      description: spec.description,
      fixturePath: fixtureRelPath,
      sha256: sha,
      byteLength: rawBuf.length,
      expectedOutcome: spec.expectedOutcome,
      expectedResultPath: expectedRelPath,
    };
    if (spec.expectedOutcome === 'accept') validFixtures.push(entry);
    else invalidFixtures.push(entry);
  }

  const manifest: ScenarioCompatManifest = {
    schemaVersion: 1,
    corpusId: 'battlelab.scenario-compat.v1',
    description:
      'Portable offline save-compatibility corpus spanning all 21 public release scenarios across v1.0.0, v2.0.0, and v2.1.0 plus focused original valid and invalid edge fixtures.',
    epistemicNote:
      'A passing file round trip proves preservation of authored scenario inputs, optional overrides, and documented defaults; it cannot establish identical battle simulation outcomes across engine versions.',
    pinnedReleases: [...PINNED_RELEASES],
    publicReleaseCount: publicEntries.length,
    uniquePublicBlobCount: blobBySha.size,
    publicEntries,
    validFixtures,
    invalidFixtures,
    documentedDefaults: DOCUMENTED_DEFAULT_RULES,
    knownExceptions: [],
  };

  writeStableJson(join(rootAbs, 'manifest.json'), manifest);
  return manifest;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const manifest = collectCorpus();
  console.log(
    `[scenario-compat:collect] Collected ${manifest.publicReleaseCount} public release identities (${manifest.uniquePublicBlobCount} unique blobs), ${manifest.validFixtures.length} original valid fixtures, ${manifest.invalidFixtures.length} original invalid fixtures.`,
  );
}
