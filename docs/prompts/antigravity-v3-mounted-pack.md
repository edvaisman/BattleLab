# Antigravity · Build the portable horse and rider art pack

Work in [edvaisman/BattleLab](https://github.com/edvaisman/BattleLab). Deliver a **working mounted character pack, a reproducible conversion tool and automated quality checks**. Astra owns fortress behavior, both engine experiments and the V3 decision. This assignment can start immediately and stays useful with either engine.

The existing V2.1 historical pack has ten foot character kits and a verified conversion pipeline. V3 needs reusable mounted art. Solve the time-consuming sourcing, rights, rigging, motion, size and validation work once. The acceptance artifact is a portable glTF 2.0 pack. Engine integration comes later.

## Start in isolation

1. Fetch the latest `origin/main` and inspect active branches, open PRs, issues and the latest release. Read `AGENTS.md`, `HANDOVER.md`, `ROADMAP.md`, `docs/architecture/v1-architecture.md` and the V2 audit. Run the repository baseline from `AGENTS.md`. The reference at assignment was V2.1.0, `99b0f9d`. Honor subsequent changes on main.
2. In a dedicated worktree based on `origin/main`, use `feat/antigravity-mounted-pack`. If that branch already has your work, resume it. Preserve other changes. Do not work from or merge Astra’s benchmark branch or the old research branch. This assignment is the entire scope. Leave engine choice, gameplay, CI, deployment and releases to Astra and the owner.
3. Read `tools/asset-import/0ad/README.md`, `assets/registry.json`, `ATTRIBUTIONS.md`, `tools/asset-import/validate-registry.mjs` and `tests/historical-assets.test.ts`. Inspect the existing kit dimensions, licenses, texture convention and validation code before preparing new assets. You may import existing converters without changing them.

## Build and ship on your branch

- **Deliver one complete pair first.** Source a freely reusable horse, rider and compatible motion. Prefer the pinned 0 A.D. art where the rights and actual rig fit. Assemble a proportionate adult rider seated on a moving horse. Then add a second mounted visual variant with a distinct silhouette through clothing, headwear, saddle cloth or other nonfunctional details. Reuse the same rig, horse and motions where possible. A hue swap alone is insufficient. Keep both designs fictional and unarmed. No historical faction labels or invented claims of authenticity.
- **Preserve a useful source representation.** Supply self-contained GLBs with named horse and rider parts and a documented transform between rider seat and saddle. Use metres, Y up, +Z forward, local ground at Y = 0 and an in-place root. Preserve the rig or a reproducible conversion path from rigged source so a later adapter can sample a different animation format. Include a machine-readable manifest of nodes, clips, scale, durations, loop flags, stride distances, team-color channels and level-of-detail choices. Use ordinary glTF nodes, materials and animations. Explain any project-specific conventions.
- **Make motion measurable.** Include idle, walk and a faster gait with visibly different timing. Synchronize the seated rider to each gait. Include a stop or settle transition. Document which clips are looped, how the last key joins the first, and how you measured ground travel per cycle. All four legs must articulate and the rider must follow the saddle without rigid sliding. Provide a named reference for each hoof and the seat so tests can sample them. Treat stride as animation metadata only.
- **Budget for modest devices.** Prepare close, medium and distant geometry tiers, either named within the file or as documented separate outputs. Keep materials and texture count low. Share textures and avoid duplicate geometry where practical. Give sizes in bytes, texture dimensions, estimated decoded texture memory including assumptions, vertex and triangle counts, and draw primitives per tier. Compare reductions with the close model. If a tier breaks contact or collapses the silhouette, fix it or document a measured compromise. Do not claim runtime performance from mesh counts.
- **Make rebuilding routine.** Supply a documented one-command clean build with pinned tool versions, an external dependency cache, and a local-only verification command. Verify all downloaded and cached inputs against the source manifest before conversion. A changed input must fail clearly. Rebuild twice and compare file hashes, or explain reproducible numerical differences with a geometry and animation comparison. Ordinary tests must work offline from the checked-in pack without Blender, a GPU, an engine installation or external downloads.

## Ownership and licensing

Own only the following additions.

- `assets/packs/mounted-v3/` for deployable art, pack license files, manifests and compact measurements.
- `tools/asset-import/mounted-v3/` for conversion, verification, documentation and optional scripted contact sheets. Use isolated tool dependencies.
- `tests/mounted-pack.test.ts` for regression coverage.
- Append the new records to `assets/registry.json` and a clearly labeled block to `ATTRIBUTIONS.md`. Make only the short, separately headed updates to `HANDOVER.md` and `CHANGELOG.md` required by the repo. Preserve all other entries and avoid reformatting shared files.

Use the repository’s allowed asset licenses. Record author, original URL, immutable revision, source and output SHA-256, license text, transformations and obligations for **every** contributing mesh, rig, animation, material and texture. Preserve share-alike notices and segregation. Keep converter code and art licenses distinct. Reject unclear or restricted material, paid dependencies and unattributed downloads. If the upstream art cannot be verified or fitted, use an original generator and maintain the same tests. Never bypass a failing license check. Do not commit caches, downloaded source trees, executables or build directories.

Leave `apps/`, `packages/`, `content/`, `tools/behavior/`, benchmark results, the existing 0 A.D. pack, existing tests, root manifests, lockfiles and workflows unchanged. Vite copies the entire assets directory. Keep tests, logs and comparison renders outside it. Include the exact added distribution size in the PR. Leave the PR unmerged. No runtime registration in a roster or scenario.

## Prove the result

1. Load the actual files in automated tests using the existing renderer dependency or a compatible offline parser. Check self-containment, finite geometry and animation values, valid indices and skin weights where present, required part and clip names, dimensions, nonempty team masks, working color alternatives and decreasing triangle counts. Reject broken fixtures, including missing motion or a corrupted digest.
2. Evaluate the **animated** transforms at keys and between keys. Report peak rider-to-seat deviation, floor penetration, planted-hoof drift after compensating for travel, and loop seam error for each gait. Document units and justified tolerances. Include at least one negative test that fails for a detached rider or frozen gait. Evaluate each tier, including the reduced models. Use placeholders only while developing.
3. Generate a small comparison sheet by script if rendering is available. Include side and front views, a gait sequence, both variants and both team colors. Put review images in the PR or a linked test artifact. Only the owner conducts hands-on visual checks. Keep unverified visual judgments explicit.
4. Run these checks from the repository root and include actual outcomes, tool versions, timings and limitations in the handoff.

```sh
pnpm validate:assets
pnpm exec vitest run tests/historical-assets.test.ts tests/mounted-pack.test.ts
pnpm typecheck
pnpm test
VITE_BASE_PATH=/BattleLab/ pnpm build
```

## Handoff

Commit and push the working conversion and pack. Open a reviewable PR targeting `main` and link the assignment issue. Update the issue with the PR, exact revision, rebuild and verification commands, measured footprint and motion errors, license summary, and remaining owner checks. Verify CI. Fix failures within your scope. If a shared file changes in parallel, preserve both sets of entries. Flag a conflict that requires wider edits in the issue. Do not merge, tag, deploy, tune balance or start another V3 task.

Finish with a concise report containing the PR URL, tested commit, paths to each usable model and the manifest, the command to reproduce them, the checks that passed, any unresolved limitations and the smallest adapter work Astra would need to load them. Deliver usable assets and tools in this assignment.
