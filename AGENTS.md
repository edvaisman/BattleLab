# AGENTS.md — Instructions for Future Coding Agents

Welcome to **BattleLab**. Read this file and [`HANDOVER.md`](./HANDOVER.md) completely before making any changes.

**P0 owner blocker, 15 December 2026:** read the [integrated rules and AI engine checkpoint](docs/plans/v3-behavior-priorities.md#blocking-checkpoint-deliver-the-integrated-rules-and-ai-engines) first. The next milestone is one working loop from commander intent through group/individual execution and capability-dependent combat to revised decisions, demonstrated through the same engine on mixed-force and fixed-40 configurations. Further courtyard tuning is allowed on that critical path only when it blocks the demonstration. The detailed checklist is reference material, not permission to resume symptom-by-symptom work. Development remains paused for today. Generic marker results, intent labels, passing tests and architecture prose alone cannot close this blocker.

**V3 work on isolated branches.** Read the [foundation decision](docs/architecture/v3-foundation-decision.md) and its pinned owner requirements first. Local browser play, explainable group decisions, objective correctness, ordinary Worker and WebGL2 operation, replay and touch recovery take priority over extreme scale. Retain the production V2.1 route and legacy saves. Report real-device and embedded-launch checks separately from automated WebKit or Chromium runs. Coordinate portable assets with Antigravity via issues #13–16. The V3 integration branch owns runtime changes.

**Current execution authority for V2:** [`docs/reviews/v1-audit-v2-plan.md`](./docs/reviews/v1-audit-v2-plan.md). Follow its prioritized gates and acceptance criteria; it supersedes older V2 ordering. Start with stabilization and the imported-asset vertical slice in parallel. Do not advance to V3 before V2 is genuinely usable. Automated browser smoke only; the owner performs hands-on visual testing.

**V3 delivery.** Follow the [owner's release policy](https://github.com/edvaisman/BattleLab/blob/c6c76a2d9188042d693836294bd70a8aec138c07/docs/architecture/v3-cloud-assist-and-release-policy.md). GitHub is authoritative. Keep ordinary releases on GitHub Releases and Pages. The separate private capability probe has already run. Reserve Sites publication for a qualified assisted release under that policy. Use private workspace previews for owner development checks.

## Mandatory Pre-Work Checklist

1. Inspect `git status`, `git log -n 10 --oneline`, open GitHub Issues (`gh issue list`), and the latest GitHub Release (`gh release list`).
2. Read [`HANDOVER.md`](./HANDOVER.md), [`ROADMAP.md`](./ROADMAP.md), and [`docs/architecture/v1-architecture.md`](./docs/architecture/v1-architecture.md).
3. Run the verification baseline before editing:
   ```bash
   pnpm install --frozen-lockfile
   pnpm typecheck
   pnpm test
   pnpm build
   ```

## Hard Architectural Invariants

1. **Zero Rendering Imports in Simulation Core**: `packages/simulation-core`, `packages/terrain`, `packages/scenario-schema`, and `packages/analytics` MUST NEVER import `three`, WebGL, WebGPU, or browser DOM globals. They must run headlessly in Node.js.
2. **Strict Seeded Determinism**: Never call `Math.random()` inside simulation code. Use the world-owned `SeededRng` instance (`packages/simulation-core/src/rng.ts`). Never introduce module-global mutable simulation state.
3. **WGSL-Aligned SoA Layout**: Preserve the 16-byte (`vec4f`) stride layout (`kinematicsA`, `kinematicsB`, `steeringMeta`, `animLive`) and stable dense agent indexing so V2 (`three-vat`) and V3 (WebGPU compute) can upgrade without rewriting simulation code.
4. **Honest Telemetry & Benchmarks**: Never fabricate FPS or benchmark numbers. Distinguish `totalRepresented`, `individuallySimulated`, `alive`, and `rendered` counts at all times.
5. **Strict License Hygiene**: Never copy code or assets from unlicensed repositories (specifically: **do not** copy code from `natepac/crowdbake` or `Biped-Potato/compute_battle_sim`, and **do not** ship raw Mixamo files or unattributed textures). Every new asset must be registered in `assets/registry.json` and `ATTRIBUTIONS.md`. Keep CC-BY-SA assets (e.g. 0 A.D. in V2) strictly segregated under `assets/packs/`.
6. **Epistemic Transparency**: Historical scenarios must explicitly separate documented facts, disputed claims, reconstructions, and game abstractions. Modern/cross-era mechanics remain explicitly abstract and entertainment-oriented.

## Workflow Rules

- Keep `main` always green, tested, and deployable.
- Develop substantial features on feature branches (`feat/...`, `fix/...`, `perf/...`) and merge via tested PRs or fast-forward after CI passes.
- Add automated Vitest tests for every new mechanic or bugfix.
- Update `HANDOVER.md`, `CHANGELOG.md`, and relevant GitHub Issues before ending a session.
- Never commit secrets, tokens, `node_modules`, `dist/`, or untracked local binaries.
