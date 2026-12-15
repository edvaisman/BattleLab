# AGENTS.md — Instructions for Future Coding Agents

Welcome to **BattleLab**. Read this file and [`HANDOVER.md`](./HANDOVER.md) completely before making any changes.

**Latest V3 owner direction, 15 December 2026:** Follow [the browser rules/AI requirements](docs/architecture/v3-browser-ai-direction.md), [cloud-assist/release policy](docs/architecture/v3-cloud-assist-and-release-policy.md), [implementation handoff](docs/prompts/v3-implementation.md) and [scenario suite](docs/research/v3-scenario-suite.md). Preserve a functional local browser mode and optional remote-job/replay/session interfaces using the same versioned rules. Evaluate suitable open-source code/research/demos before custom infrastructure. This supersedes earlier native-only delivery options and extreme-scale-first ordering. Preserve the current runtime and release gates while developing V3 in isolation.

**Development and publishing:** All development, collaboration, source and evidence remain in GitHub. Continue GitHub Releases/Pages until a released user feature actually uses qualified OpenAI-hosted backend assistance; Sites then becomes the default application destination for planned or owner-requested releases. Sites is a deployment mirror, never a separate development branch or routine preview destination. The authorized early private capability probe is the sole current exception and does not trigger a release migration. Preserve GitHub release provenance and the selected audience.

**Device clarification:** The owner must be able to open a hosted BattleLab link from the OpenAI/ChatGPT app on phone, iPad or desktop. Follow the [launch and device contract](docs/architecture/v3-browser-ai-direction.md#11-launch-and-device-contract), including a normal-browser fallback, Android/iPad/desktop qualification, touch access and consistent simulation behavior. In-app compatibility and physical-device capacity remain unproved until measured; the owner performs hands-on device checks.

**Current execution authority for V2:** [`docs/reviews/v1-audit-v2-plan.md`](./docs/reviews/v1-audit-v2-plan.md). Follow its prioritized gates and acceptance criteria; it supersedes older V2 ordering. Start with stabilization and the imported-asset vertical slice in parallel. Do not advance to V3 before V2 is genuinely usable. Automated browser smoke only; the owner performs hands-on visual testing.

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
