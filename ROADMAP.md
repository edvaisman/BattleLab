# BattleLab Roadmap (V1 – V4)

BattleLab is developed incrementally across four major release milestones, keeping `main` continuously buildable, tested, and deployed at every boundary.

---

## Version 1 — Complete Functional 3D Battle Sandbox (Target: 1,000–10,000 Agents)
- [x] GitHub repository, CI/CD, GitHub Pages pipeline, research audit, and V1–V4 architecture
- [x] Decoupled deterministic TypeScript SoA simulation core (`@battlelab/simulation-core`)
- [x] Procedural battlefield generator (`@battlelab/terrain`): plains, rolling hills, forests, rivers & crossings, destructible fortifications
- [x] Historical unit library (light/heavy infantry, spear phalanx, sword cohort, archers, cavalry, siege onagers) & data-driven faction/formation schemas
- [x] Formations, cohesion, rank-closing, fatigue/stamina, recomputed morale, flank/encirclement shocks, routing & rallying, braced spears, cavalry charges, 3D ballistics
- [x] WebGL2 Three.js renderer with GPU-vertex-animated articulated instanced soldiers, waving standards, dust/debris FX, shadows
- [x] Full visual Scenario Editor (armies, formations, 3D placement/rotation, terrain config, assumption sliders, presets, JSON save/load)
- [x] Camera suite (Free-Flight, Ground-Level Spectator, Top-Down, Formation-Follow), Minimap, Playback/Slow-Mo/Fast-Forward/Frame-Step/Rewind
- [x] Live telemetry curves (population, morale, cohesion), FPS/sim timing HUD, CSV/JSON export
- [x] Automated test suite (determinism, accounting, NaN/Inf, pathological stress tests) & headless 1k/5k/10k benchmarks
- [x] Deployed GitHub Pages build & tagged `v1.0.0` release

V1.0.0 released; independent review found correctness and validation gaps. Completion here indicates committed implementation, not independent runtime verification.

---

## Version 2 — Historical Depth & Cinematic Quality (Target: 10,000–30,000 Agents)

**Execution order and release criteria:** [Independent V1 audit / V2 plan](./docs/reviews/v1-audit-v2-plan.md).
- [ ] P0 stabilization: non-destructive replay, full-state determinism verification, schema/editor limits, reproducible active-clash benchmarks and CI/deploy gating
- [ ] Real imported historical animated asset vertical slice (parallel with stabilization)
- [ ] Worker simulation backend, explicit clock/backlog telemetry and bounded snapshot memory (#1)
- [ ] Measured rendering LOD/culling and disposal; honest rendered counts; route improvements (#7)
- [ ] Automated headless Blender + `@gltf-transform/cli` asset pipeline (modeled on `flanks/tools/blender/`)
- [ ] License-segregated `0 A.D.` (CC-BY-SA 3.0) historical Collada-to-glTF ingestion with 4-LOD generation and shared texture atlases
- [ ] GPU-instanced skeletal animation via `three-vat` (`RigVAT` + hierarchical slerp crossfades + stride-matched playback + shadow/crossfade LOD cutoffs)
- [ ] Multi-era visual library (Bronze Age, Classical Antiquity, Early/High/Late Medieval, Early Gunpowder) with per-instance clothing/shield variation
- [ ] Spatial WebAudio battlefield ambience & combat foley (CC0 OpenGameArt / Freesound)
- [ ] Data-driven in-app Unit, Faction, and Formation Template Editor (zero engine code edits required)
- [ ] Historical battle dossier UI distinguishing documented facts, disputed claims, reconstructions, and abstractions
- [ ] Benchmarks at 10k, 20k, and 30k agents with V2 vs V1 comparisons & `v2.0.0` release

---

## Version 3 — GPU-Accelerated Extreme-Scale Simulation (Target: 100,000+ Agents)
- [ ] WebGPU WGSL compute simulation backend (`@battlelab/gpu-simulation`) reusing V1's `vec4f`/`u32` SoA buffer contract
- [ ] O(N) GPU counting-sort spatial grid (2-level prefix sum, based on MIT `webgpu-crowd`)
- [ ] GPU PBD short-range contact friction + TTC tangential avoidance + XSPH squad cohesion (math from BSD-3 `webgpu-crowd-simulation`)
- [ ] GPU frustum + distance-band LOD culling with indirect draw calls (`IndirectStorageBufferAttribute`)
- [ ] Ultra-far LOD3/4 animated octahedral impostors with palette-row faction LUTs (inspired by MIT `Horde`)
- [ ] Performance modes: `Cinematic`, `Balanced`, `Extreme Scale`, and `Headless`
- [ ] Graceful WebGL2 fallback and evaluation of a secondary native Rust/Bevy target (`flanks`-inspired)
- [ ] Benchmarks at 10k, 50k, and 100k agents + `v3.0.0` release

---

## Version 4 — Million-Agent Hybrid Simulation & Experimental Laboratory
- [ ] Multi-resolution hybrid simulation hierarchy: Individual Agents ↔ Local Groups ↔ Formations ↔ Aggregate Statistical Cohorts
- [ ] Seamless dynamic LOD/resolution transitions without population discontinuities or visual popping
- [ ] Explicit telemetry separating Total Represented, Individually Simulated, Visually Rendered, and Aggregate Simulated counts
- [ ] Seeded parallel batch execution & multi-dimensional parameter sweeps over simulation assumptions
- [ ] Outcome distribution charts, sensitivity tornado/heatmap views, side-by-side timeline comparison, and shareable experiment packs
- [ ] Documented scenario/mod pack registry & `v4.0.0` release with comprehensive technical report
