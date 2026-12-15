# Public Scenario Save-Compatibility Corpus & Comparator (V3 Preparation)

Permanent, offline save-compatibility corpus spanning all three public BattleLab releases (`v1.0.0`, `v2.0.0`, `v2.1.0`), focused original valid and invalid edge fixtures, deterministic in-memory boundary cases, an engine-agnostic semantic comparator CLI, and an optional standalone Playwright UI re-export check.

> **Epistemic boundary:** A passing file round trip proves that user-authored scenario choices, optional V2/V2.1 overrides, ordered rosters, non-ASCII labels, and documented defaults survive import and re-export without silent loss or invented fields. **It cannot establish identical battle gameplay outcomes across engine versions.**

## Pinned Public Release Corpus (21 Identities, 11 Unique Blobs)

All 21 `content/scenarios/*.battlelab.json` files across the three public tags are preserved with full provenance (`releaseTag`, `commit`, `sourcePath`, `blobPath`, `sha256`, `byteLength`, and independent raw-source counts) in [`tests/fixtures/scenario-compat/manifest.json`](../../tests/fixtures/scenario-compat/manifest.json). Identical byte blobs across releases are deduplicated under `tests/fixtures/scenario-compat/blobs/` while keeping all 21 release identities separate.

| Release Tag | Pinned Commit | Scenarios | Notes |
|---|---|---:|---|
| `v1.0.0` | `d021ad64d78ae62aea79b6cac48971a7d0c178a1` | 5 | `benchmark_10k`, `cannae_inspired`, `granicus_river`, `hilltop_siege` (v1), `teutoburg_ambush` |
| `v2.0.0` | `d46f6b1408df8c5b1cec2e87c3ecb55e242c01a2` | 6 | Same 5 as `v1.0.0` + `era_encounter` |
| `v2.1.0` | `99b0f9d17e44adf0d2c02b5f0ab7e492c1f0541d` | 10 | Updated `hilltop_siege` (v2.1 enclosed text) + `bronze_encounter`, `han_exercise`, `modern_arena` (with commanders), `siege_10k` |
| **Total public** | — | **21** | **All 21 parse and round-trip cleanly under V2.1 (`0` broken public saves)** |

Additional corpus cases:
- **5 original valid fixtures** (`tests/fixtures/scenario-compat/original-valid/`): full V2.1 optional fields & edited custom commanders (`0..100`), explicit `[null, null]` Original generals normalization, mixed `[null, Cautious]` fortress + 40-onager cap, minimal legacy save omitting optional/defaulted fields, and exact numeric/collection upper & lower bounds.
- **10 focused invalid fixtures** (`tests/fixtures/scenario-compat/original-invalid/`): duplicate formation ID, invalid `armyId` / single army, unknown `unitType` & `factionId`, unsupported `schemaVersion`, malformed JSON syntax, non-integer/out-of-range/non-boolean values, invalid commander traits, unsupported commander version, siege cap (`41 > 40`) + incompatible visual model + unknown key, and forbidden prototype key (`toString`) + `historicalNote` list limit (`13 > 12`).
- **6 in-memory boundary cases** (`tools/scenario-compat/in-memory-cases.ts`): valid `80` formations / `30,000` agents, valid near-`256 KiB` multibyte UTF-8 save switching pretty → compact JSON, invalid `81` formations, invalid `30,001` agents, invalid `> 256 KiB` multibyte UTF-8 (with UTF-16 length `< 262,144`), and invalid legacy save pushed over `256 KiB` after adding defaults.

## Documented Legacy Defaults, Normalizations & Known Exceptions

The comparator distinguishes missing keys (`undefined`) from explicit `0`, `false`, `""`, and `null`, and separates documented normalizations from unexpected field loss (`lost_field`) or invented defaults (`added_default`).

| Field / Surface | Condition | Documented Behavior | Classification |
|---|---|---|---|
| `schemaVersion` | Omitted in legacy save | Defaults to `1` (`migrateScenario`) | `defaulted_missing_field` |
| `assumptions` | Omitted in legacy save | Populated with `DEFAULT_ASSUMPTIONS` (`migrateScenario`) | `defaulted_missing_field` |
| `description` | Omitted in legacy save | Defaults to `""` (`validateScenario`) | `defaulted_missing_field` |
| `era` | Omitted in legacy save | Defaults to `"Custom"` (`validateScenario`) | `defaulted_missing_field` |
| `commanders` | Explicitly `{ version: 1, sides: [null, null] }` | Omitted on normalized export because both sides are Original (`validateScenario`) | `omitted_noop_commanders` |
| `$serialization` | Pretty JSON `> 262,144` UTF-8 bytes while compact JSON `<= 262,144` bytes | Switches from 2-space pretty JSON to compact single-line JSON (`serializeScenario`) | `compact_json_near_limit` |

**Known broken public saves / exceptions:** **None (`0`).** All 21 public release files across `v1.0.0`, `v2.0.0`, and `v2.1.0` pass strict field-level round trips with zero data loss and zero unexpected defaults under BattleLab `v2.1.0` (`99b0f9d`).

## Commands

### 1. Offline Verification (No Git, Network, or Browser Required)

```bash
pnpm exec vitest run tests/scenario-compat.test.ts
node --import tsx tools/scenario-compat/cli.ts verify
```

### 2. Future V3 Engine / Importer Comparison Command (Astra)

Export imported scenarios from any future engine to a single JSON file or directory (`<caseId-with-__>.battlelab.json` for accepted saves and `<caseId-with-__>.rejected.json` containing `{"ok":false,"errors":[...]}` for rejected saves) and run:

```bash
# Compare a whole directory of future-engine outputs (human-readable + non-zero exit on failure)
node --import tsx tools/scenario-compat/cli.ts compare /path/to/exported-dir

# Machine-readable JSON output for CI integration
node --import tsx tools/scenario-compat/cli.ts compare /path/to/exported-dir --json

# Compare a single exported scenario file against a specific corpus case
node --import tsx tools/scenario-compat/cli.ts compare /path/to/exported.battlelab.json --case v2.1.0/modern_arena
```

Programmatic adapter entry point: import `runAdapterComparison` and `loadOfflineCorpusCases` from `tools/scenario-compat/checker.ts` and supply a `ScenarioCompatAdapter` (`importAndExport(rawJsonText, caseId)`).

### 3. Clean Corpus Regeneration (Requires Local Git Tags `v1.0.0`, `v2.0.0`, `v2.1.0`)

```bash
node --import tsx tools/scenario-compat/collect.ts
```

Note: verification (`verify` and `compare`) **never rewrites** expected data or source blobs.

### 4. Optional Standalone Playwright Browser Check (Local Subpath Build)

Requires a built production subpath bundle and local Chromium (excluded from ordinary offline Vitest):

```bash
VITE_BASE_PATH=/BattleLab/ pnpm build
node --import tsx tools/scenario-compat/browser-check.mjs
```

Logs verified & unverified scope and per-case results to `test-results/scenario-compat-browser.json` (untracked local capture).
