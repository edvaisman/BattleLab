# BattleLab V2

[Open BattleLab](https://edvaisman.github.io/BattleLab/) · [V1 archive](https://github.com/edvaisman/BattleLab/releases/tag/v1.0.0) · [Performance data](benchmarks/v2.md) · [Asset credits](ATTRIBUTIONS.md)

BattleLab is a browser-based historical sandbox. Build two armies on a 3D map, follow a formation at ground level, and review the same run from any retained tick. The rules are uncalibrated game abstractions. Open **Files & Notes** for each scenario's historical context and uncertainties.

## Try a battle

1. Choose **Norse and Roman** for a 192-agent fictional encounter, **Cannae** for the default classical scene, or **Clash of Empires** for 10,000 agents.
2. In **Scenario**, filter formations, select one, place it by coordinates or drag its footprint, and edit the role, uniform, shape or pace. **My unit and faction library** saves designs locally, exports them and applies individual parts. **Files & Notes** saves a whole scenario.
3. Start with **Space**. Pause or step with **.**. Drag the timeline to review in either direction. **Branch here** or stepping from the past replaces the later history. **Reset** restores the starting conditions and unlocks editing. Loading another scenario starts a new timeline.
4. Use **1–5** for free, ground, top-down, follow or orbit cameras. **H** hides controls. On touchscreens drag to pan, swipe in Ground view to turn and pinch to zoom. **Sound** enables audio after a gesture. Volume, graphics presets, playback speed measurements and GPU submission counters are in **Lab & Stats → Engine**.

WebGL 2 is required. Mobile quality reduces pixel ratio, shadow work and mesh detail. Larger worlds up to 30,000 are experimental. CPU tests met the 10k contact target in this environment. Hardware GPU frame rate and visual quality await owner testing.

## How it works

- A dedicated Worker advances fixed 20 Hz ticks using a seeded, headless TypeScript engine. Two recyclable frame buffers carry poses and inspection data without cross-origin isolation. The same code runs locally if Workers are unavailable. Append `?local` to exercise that path.
- Sparse checkpoints retain a bounded replay window. The HUD fingerprint is partial. Tests compare full-state digests within the same engine and runtime. Navigation uses a 2 m grid, clearance-aware A* and invalidation when a wall opens or is restored.
- The [art pipeline](tools/asset-import/0ad/README.md) bakes four licensed historical infantry models, each with three measured levels of detail and four original motion clips. The renderer interpolates half-float vertex positions on the GPU. Distant units switch to animated views baked from the same meshes in the browser. Procedural V1 models cover unsupported roles and asset load failures.
- V1 scenario files remain readable within the documented safety limits. Template libraries use format version 1. V2 scenario fields for visual overrides, pace and spacing are optional. V1 clients may reject those additions.
- Source code and procedural art use MIT. The separate 0 A.D. and Millennium A.D. adaptations use CC BY-SA 3.0. Kenney sound effects use CC0. All game assets load from the same deployment. See the [registry](assets/registry.json).

## Build and verify

Use Node 24 and pnpm 11.25.0. Run these commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

```sh
pnpm validate:assets
pnpm typecheck
pnpm test
VITE_BASE_PATH=/BattleLab/ pnpm build
pnpm exec playwright install chromium
pnpm smoke
pnpm bench --quick
```

Set `BATTLELAB_SOAK=1` to include a 10k run through tick 1100, timeline recovery and six resets. Set `CHROMIUM_PATH` to use an installed Chromium. Set `BATTLELAB_URL` to test a deployed build. Playwright uses headless SwiftShader and produces screenshots and a runtime sample. GitHub Pages publishes the verified artifact from the same main commit.

## Documentation

- [V1–V4 Roadmap](./ROADMAP.md)
- [Research Audit: Engines & Asset Ecosystems](./docs/research/engine-and-asset-audit.md)
- [System Architecture](./docs/architecture/v1-architecture.md)
- [Simulation Assumptions & Mathematical Models](./docs/architecture/simulation-assumptions.md)
- [Historical Scenarios Dossier](./docs/historical/v1-scenarios-dossier.md)
- [Measured V1 Benchmarks](./benchmarks/v1-baseline.md)
- [Agent Instructions (`AGENTS.md`)](./AGENTS.md) & [Handover Guide (`HANDOVER.md`)](./HANDOVER.md)
