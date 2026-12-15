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
- [x] Replay review and branching, full-state tests, shared validation, benchmark artifacts and CI-gated deployment ([#10](https://github.com/edvaisman/BattleLab/issues/10))
- [x] Worker, clock, transport and byte-budgeted replay with CPU fallback (#1)
- [x] Pinned Blender conversion, licensed Roman, Athenian, Carthaginian and early medieval Norse kits, four clips and three measured mesh levels plus runtime impostors (#3)
- [x] Instanced vertex animation, compact transforms, culling, quality settings and resource disposal (#4)
- [x] Spatial CC0 foley, synthesized wind and horn, volume and mute (#5)
- [x] Versioned unit, formation and faction design library, historical notes and fictional showcase (#6)
- [x] Grid navigation, corridor narrowing and dynamic breach invalidation (#7)
- [x] [1k–30k CPU measurements](benchmarks/v2.md), mobile controls, automated browser verification and release workflow ([#11](https://github.com/edvaisman/BattleLab/pull/11))
- [x] V2.1 formation movement, local rank replacement, reassessment after losses and whole-group retreats with [10k regression evidence](benchmarks/v2.1.md)
- [x] Opening comparison, optional general traits, decisions with reasons, pinned groups and replayable plans
- [x] Stationary-camera checks, Worker frame interpolation and top-down contrast
- [x] Bronze Age and Han models plus fictional modern uniforms and three new scenarios
- [ ] Owner hardware measurements and visual review of lighting, animation, transitions, foot placement and mobile usability
- [ ] Evaluate a fully enclosed hilltop map separately from the current curtain wall
- [ ] Optional follow-up art for more roles, plus further work on 30k tail latency and user-authored obstacles

---

## Version 3 — Browser Tactical Behavior and Reusable Land-Battle Foundation

**Latest owner direction, 15 December 2026:** [Develop the rules and AI layers from proven practices and suitable open-source components](docs/architecture/v3-browser-ai-direction.md), with a functional local browser mode, bounded planning, deterministic replay and measured performance. Preserve optional cloud jobs/replay/live-session interfaces under the [cloud-assist/release policy](docs/architecture/v3-cloud-assist-and-release-policy.md). GitHub remains the complete development/collaboration source. Continue GitHub Releases/Pages until a release actually uses qualified backend assistance; Sites then becomes the default planned/owner-requested application release destination. The small private capability probe is an early exception, not a migration. Native-only user installation is superseded; native studies remain comparative evidence.

**Device clarification:** A hosted link opened from the OpenAI/ChatGPT app must support phone, iPad and desktop use, with an ordinary-browser fallback. Follow the [launch and device contract](docs/architecture/v3-browser-ai-direction.md#11-launch-and-device-contract): qualify actual contexts, preserve touch access and common simulation rules, and measure limits before promising scale. Browser compatibility is part of the foundation; optional GPU/thread acceleration and visual quality cannot become hidden changes to the experiment.

**Owner scale refinement, 15 December 2026:** The [scenario suite](docs/research/v3-scenario-suite.md) requires several-thousand-person main battles, coordinated formations/reserves, connected urban district qualification at 2,000 people/60 vehicles then 4,000/120, and a fixed 40-person Marine roster versus increasing forces from existing eras. Tiny scenes are diagnostics. Selected 8,000–10,000-person field/passage checks qualify useful group scale; 100k/million-person work below remains deferred. These are acceptance targets, not implemented results.

**Research proposal, not an implemented migration:** reconcile the [executed engine investigation](docs/research/v3-open-engine-evaluation/README.md) and independent foundation results, then make bounded browser foundation/component decisions through the [current implementation handoff](docs/prompts/v3-implementation.md). Earlier native-first recommendations are historical. Contextual group behavior, knowledge, protection, resources and whole-encounter correctness precede extreme counts.

### Deferred extreme-scale backlog from the earlier V3 proposal

The following remains recorded for later review, not the current implementation order or permission to replace browser delivery with a native application.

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
