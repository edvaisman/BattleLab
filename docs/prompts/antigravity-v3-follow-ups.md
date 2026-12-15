# Antigravity follow-up queue for BattleLab

These assignments are for Antigravity in [edvaisman/BattleLab](https://github.com/edvaisman/BattleLab). Finish [the mounted pack in #13](https://github.com/edvaisman/BattleLab/issues/13) first, including its tests, second build, PR, CI check and issue handoff. The owner can then start this queue. Work in the numbered order, one PR per assignment. Review can happen while you work on the next one. No merge of an earlier PR is required. Leave all releases and the V3 engine decision to Astra and the owner.

### How to work

- For each assignment fetch the latest `origin/main`, inspect active branches and PRs, issues and releases, read `AGENTS.md`, `HANDOVER.md`, the roadmap, V1 architecture and V2 audit. Run the required baseline. Start a clean worktree from that main revision on the branch named in the assignment. Resume your own existing branch if needed. Use the current public files on main. Do not stack on another assignment, the research branch or Astra's branch.
- Own only the paths listed for that assignment. In every PR add a short, separately headed entry to `HANDOVER.md` and `CHANGELOG.md`. Preserve other changes. Leave `apps/`, `packages/`, `content/`, existing asset packs, existing tests, root manifests, lockfiles, workflows, deployment, benchmarks and `tools/behavior/` untouched. You may read and import existing APIs. No runtime integration, balance changes, engine fork or new claim about historical performance. Report product defects with a minimal reproduction.
- Deliver runnable code, fixtures and measured results. Provide one offline verification command and a clean regeneration command in the owned README. Keep tools isolated. Ordinary CI must work without the network, Git history, Blender, a GPU, a native engine or optional dependencies. Commit small deterministic outputs only. Use `test-results/` for local captures and logs. Do not commit caches, private saves, downloaded source trees or executables. Use automated checks only. The owner handles hands-on visual review.
- Run the targeted tests, `pnpm validate:assets`, `pnpm typecheck`, `pnpm test` and `VITE_BASE_PATH=/BattleLab/ pnpm build`. Record actual outcomes, checked revision, tool versions and any limits. Push the branch, open a PR to `main`, link the issue, verify CI and fix regressions in your scope. Post the PR, revision, checks, measurements, remaining uncertainties and the smallest integration step in that issue. Leave the PR open and unmerged. Never replace another contributor's work.
- A completed green handoff can move to the next assignment. If a genuine external blocker persists, record the failing command and evidence on that issue, preserve a resumable branch, then work on the next independent assignment. Do not use a workaround that changes production behavior or weakens a test. Finish the queue with a short report linking each PR and listing any owner decisions.

## 1. Portable fortress art

**Branch** `feat/antigravity-fortress-art`

Build a small, reusable fortress kit so a player looking down on 10,000 characters can tell where the perimeter is closed and where a passage is open. A close view should also read as a consistent stone enclosure. Deliver portable glTF 2.0 and an independent assembly and inspection tool. This is a visual task. The game remains authoritative about every segment, transition and position.

**Owned additions**

- `assets/packs/fortress-v3/` for the finished deployable modules, manifest and license notices
- `tools/asset-import/fortress-v3/` for generation, assembly, validation, a scripted demonstration and instructions
- `tests/fortress-art.test.ts` for regression checks
- Append only the new art records to `assets/registry.json` and a matching block to `ATTRIBUTIONS.md`. Keep both files mergeable with #13.

**Deliver**

1. Read `packages/terrain/src/terrain.ts` and `packages/renderer/src/TerrainSceneBuilder.ts` around the segment definitions and transforms. Use the real small, medium and large enclosure data and a non-enclosed wall as read-only fixtures. The released enclosure has 30 segment IDs, with gate 4 in front. The older straight wall has nine. Varying spans, orientations and base heights matter. Do not hard-code one map, introduce new obstacles or change any simulation fields.
2. Provide reusable straight wall, corner treatment, tower, visibly closed gate and ground-level open or rubble variants. Give a damaged yet still closed state a different appearance from an opening. Retain a strong silhouette at strategic distance. Make the opening read through shape and value even without color. Anchor decorations to the correct segment so they clear when it changes. Avoid floating pieces, buried doors, stretched stonework and flickering coplanar faces. Stay within the authored footprint. Include an understated team accent if useful.
3. Define local axes, metre scale, pivots, allowed lengths, height and thickness inputs, repeat units, end joins and three detail tiers in a versioned manifest. Supply a pure function that accepts a plain list of segment snapshots and returns stable module IDs and transforms. Demonstrate assembly from that manifest outside the app. Share materials and geometry. Avoid unique meshes for every panel. Measure triangle, material, texture, primitive and instance counts, maximum estimated batches by tier, decoded memory assumptions and the change in deployed bytes. Vite copies the assets directory. Keep authoring files and review sheets elsewhere.
4. Reuse verified licensed historical art where appropriate. An original, deterministic masonry generator is fine when it fits the dimensions or rights better. Record the rationale. Check all inputs and cached files, preserve license texts, URLs, revisions, authors, transformations and SHA-256 values. Keep share-alike adaptations segregated. Honor the existing license validator. Document a pinned build and compare two clean rebuilds.
5. Use an automated offline scene to produce comparison sheets for the owner. Show the same enclosure from above and near ground level, across all tiers and before and after a segment opens. Include a crowded view with simple scale markers. Use the same framing for each state. Attach the sheets to the PR or an accessible review artifact. Label any untested visual claims.

**Acceptance**

- Inspect the actual output geometry and transformed bounds at each tier. Verify finite data, no missing dependencies, consistent origin and scale, clear space at opened segments, continuous joins in intact spans, and no residual closed gate after a change. Explain and measure tolerances against the existing terrain envelope. Check the corners and adjacent openings.
- Exercise intact → damage → gate open → two adjacent openings → restored and out-of-order snapshots. Reapplying a snapshot must yield the same transforms without accumulating objects. Cover all four faces and the old straight wall. Prove that the tests reject an obstructing leftover piece, a misoriented side and a changed digest.
- Supply a runnable check with `pnpm exec vitest run tests/fortress-art.test.ts`, plus the shared handoff checks. End with the module and manifest paths, footprint, rights and remaining owner review.

## 2. Public scenario compatibility

**Branch** `feat/antigravity-save-corpus`

Create a permanent, offline test collection for preserving the owner's existing scenarios through any engine change. The output should let a future importer prove exactly which user choices were retained, defaulted, rejected or lost. Do not build a new importer, migrate the schema, change game rules or tune a battle result.

**Owned additions**

- `tests/fixtures/scenario-compat/` for public source files, edge cases, expected results and a versioned manifest
- `tools/scenario-compat/` for the collector, checker, comparison CLI, optional automated browser check and README
- `tests/scenario-compat.test.ts` for offline test coverage

**Deliver**

1. Pin the public release tags and confirm their resolved commits. Collect every `content/scenarios/*.battlelab.json` at each tag. The inventory at assignment is 5 at `v1.0.0` (`d021ad64d78ae62aea79b6cac48971a7d0c178a1`), 6 at `v2.0.0` (`d46f6b1408df8c5b1cec2e87c3ecb55e242c01a2`) and 10 at `v2.1.0` (`99b0f9d17e44adf0d2c02b5f0ab7e492c1f0541d`). Preserve all 21 source identities even if you deduplicate identical bytes. Record the tag, commit, source path, SHA-256 and original byte count. Verify cached copies offline. Regeneration can use a local clone with tags and `git show`. Keep tests independent of Git and network access.
2. Read `packages/scenario-schema/src/`, existing stability tests and the web import/export flow. Establish expected values from the source files and documented defaults, including units, teams, roster order, formation IDs and counts, scenario and terrain seeds, settings, era and historical notes, generals and placement overrides when present. Distinguish missing fields from explicit zero, false and null. Preserve user-visible text, non-ASCII names, ordered lists and original era labels. Treat defaults separately from fields present in a save.
3. Include small, original fixtures covering optional V2.1 fields, both original and edited generals, pinned groups, explicit terrain settings, the fortress and one earlier scenario without those fields. Add valid near-limit cases and focused invalid inputs covering duplicate IDs, invalid team or unit references, unsupported schema versions, malformed or non-finite values, bad commander data, collection limits and the byte limit with multibyte text. Derive exact acceptance expectations from published limits. Generate large edge cases in memory. No owner uploads, external saves, executable content or private data.
4. Provide a CLI that compares one file or a directory to the recorded expectations. Emit human-readable field-level differences plus machine-readable JSON and a failing exit code for an unexpected loss, added default, rejection or accepted invalid input. Explicitly distinguish expected normalization. Include an adapter entry point for feeding future exported JSON into the same comparison without running a game. Preserve the input bytes. Never rewrite the expected data during verification.
5. Demonstrate actual production import and re-export with an optional standalone Playwright script against a local subpath build. Use at least one case per release, an edited commander case and a rejected input. Assert the previous scenario survives rejection. Record what the test verified and what it did not. Keep browser dependencies out of the standard offline test command.

**Acceptance**

- `pnpm exec vitest run tests/scenario-compat.test.ts` verifies the inventory, source hashes, expected valid and invalid cases, semantic round trips and stable repeated serialization under the current supported parser. Check counts on both sides for every accepted preset. Keep a human-readable table of known legacy defaults and explicit exceptions.
- Prove the comparator detects a dropped commander, altered terrain seed, reordered formations, changed count and corrupted source. At least one assertion per category must be independent of the production serializer. A file round trip cannot establish identical gameplay across versions.
- If a public save breaks, identify the smallest failing data and report it to Astra. Keep the original expected semantics, list any known exception explicitly and make regressions detectable. Run the shared handoff checks and provide the exact CLI command a future engine adapter would use.

## 3. Infantry motion calibration

**Branch** `feat/antigravity-gait-calibration`

Make walking motion measurable before we tune how the next engine plays it. The V2.1 kit uses sampled vertex motion and a shared travel estimate. Build a portable offline tool and small data tables that show whether one distance per cycle works across the ten existing foot kits, their three detail levels and animation transitions. Work from the released GLBs. Preserve every original model and runtime setting.

**Owned additions**

- `tools/asset-import/gait-calibration/` for source, deterministic measurement tables, optional report generator and README
- `tests/gait-calibration.test.ts` for offline tests and small original synthetic motion fixtures
- No changes to deployed assets, the registry, renderer, scenario files, historical converter or #13. This assignment produces numerical measurements and code only. Keep derived art and captures as local or properly attributed PR artifacts.

**Deliver**

1. Inventory the ten infantry GLBs under `assets/packs/0ad/` and confirm their digests against the registry. Read `tools/asset-import/0ad/README.md`, the historical asset tests and renderer motion sampling. Verify the actual distance and phase convention in the source. Read indexed positions, relative targets and animation timing from the files. Reconstruct the current interpolation on CPU, including wraparound and the half-float representation where used. Document metres, local forward axis, clock units, root convention and version assumptions.
2. Identify reliable left and right foot contact regions for every tier. Keep a compact auditable mapping from the file digest and mesh to the selected vertices or landmarks. Distinguish footwear from clothing, accessories and the opposite foot. Give an automated labeled diagnostic view for owner review. If a reduced mesh loses the needed geometry, flag it and explain the fallback. Do not silently infer planted contacts from the lowest vertex of the whole character.
3. At keys and between keys measure contact windows, minimum and maximum foot height, planted drift with forward travel restored, lateral drift, floor penetration and loop discontinuity. Treat left and right independently. Measure at least two full cycles with the seam in the middle. Report sample cadence and repeat at a finer cadence to check convergence. Include one idle-to-march and march-to-idle blend using the actual display convention. Separate ground-relative error from intentional foot lift.
4. Compare the shipped travel estimate with a fitted per-kit distance and a single fit across kits. Use predeclared contact windows and an independent check, such as fitting one foot or one tier and evaluating on the other. Quantify how much remains after fitting. Publish residual errors in centimetres and indicate where a travel adjustment cannot fix the shape of the motion. Preserve bad results and report uncertainty when there are too few valid contacts. A useful finding can be that the existing value is adequate.
5. Emit a versioned plain JSON table keyed by source digest, mesh tier and clip. Include timings, contact intervals, baseline, candidate estimate, measured errors and limitations. Supply a small pure sampler and a command for comparing a newly built pack with the saved measurements. Include compact plots or scripted side and front diagnostics for owner review, labeled with phase and contact status. Do not redistribute mesh data in the tables. Respect the original attributions for any rendered review material.

**Acceptance**

- `pnpm exec vitest run tests/gait-calibration.test.ts` covers all 30 kit and tier combinations offline. Synthetic cases with known travel and contact show that a correct gait passes and that a frozen foot, wrong travel distance, missing clip, switched side, broken seam and changed input are caught. Test an ambiguous sample and a unit or axis error. Report the thresholds and units used.
- Validate repeatable results on two clean runs. Record runtime, data size, the three largest observed sources of error and any measurement that still needs the owner's eye. No unsupported visual or frame-rate claims. Run the shared handoff checks and give Astra one command to regenerate and compare the table.
