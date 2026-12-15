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
- [x] Enclosed hilltop with destructible perimeter, two siege rosters, gate progress, legacy roster support and breach replay
- [ ] Optional follow-up art for more roles, plus further work on 30k tail latency and user-authored obstacles

---

## Version 3 — Local browser battles

The [foundation decision and owner requirements](docs/architecture/v3-foundation-decision.md) supersede the earlier GPU-first ordering. **P0 blocker:** the [integrated rules and AI engine checkpoint](docs/plans/v3-behavior-priorities.md#blocking-checkpoint-deliver-the-integrated-rules-and-ai-engines) is the next milestone. The detailed entries below are supporting acceptance and later qualification, not independent projects. Development is paused for today. Earlier V1/V2 mechanic checkmarks do not establish that the active V3 mission uses those mechanics.

- [ ] **Blocking engine demonstration:** commander objectives -> group tactics -> individual execution -> meaningful capability-dependent combat -> revised decisions; same rules/interfaces for an existing mixed-force case and the fixed-40 challenge, in a reviewable browser build

- [x] Compare the browser and Recoil on a shared game, check browser components and record reuse decisions
- [x] Playable objective-based encounter with distinct group policies and explanations for orders, interruptions and outcomes
- [x] Touch inspection of actual slot ownership through review, clipboard and file transfer of saved scenarios
- [ ] Dependable movement and participation: sustained recovery while moving, congested traffic, withdrawal and specialist action evidence across layouts
- [ ] Meaningful equipment and combat effects in the active V3 resolver, including protection, ammunition, fatigue, suppression and morale; retain generic markers as an engineering fixture
- [ ] Separate versioned capabilities from doctrine/training, mission and observations; prove equipment-only and doctrine-only controls
- [ ] Complete reusable shield/missile, mounted harassment, shock-cavalry and modern mutual-support interactions within the existing suite
- [ ] Coordinated group tasks, justified reserve commitment and plan revision through the same constrained command interface
- [ ] Reproduce the [new owner feedback](docs/reviews/owner-playtest-2026-12-15.md) with a pinned executable; preserve the input/runtime revision distinction
- [ ] Isolate an entrance effect on a board without saturated garrison wins as one diagnostic, not the primary definition of V3 success
- [ ] Versioned manifests, inspectable events, reliable replay, saved games and safe return after suspension
- [ ] Six scenario families, eight mechanism fixtures, an independent content holdout and a continuous 20-minute district exercise
- [ ] Interacting 2k and 4k district groups and selected 4k–10k field and passage workloads with explicit resource and throughput limits
- [ ] Automated Chromium and WebKit checks, hosted HTTPS playtest, owner review on desktop, Android and iPad, followed by release review

### Deferred scaling experiments
- [ ] WebGPU WGSL compute simulation backend (`@battlelab/gpu-simulation`) reusing V1's `vec4f`/`u32` SoA buffer contract
- [ ] O(N) GPU counting-sort spatial grid (2-level prefix sum, based on MIT `webgpu-crowd`)
- [ ] GPU PBD short-range contact friction + TTC tangential avoidance + XSPH squad cohesion (math from BSD-3 `webgpu-crowd-simulation`)
- [ ] GPU frustum + distance-band LOD culling with indirect draw calls (`IndirectStorageBufferAttribute`)
- [ ] Ultra-far LOD3/4 animated octahedral impostors with palette-row faction LUTs (inspired by MIT `Horde`)
- [ ] Performance modes: `Cinematic`, `Balanced`, `Extreme Scale`, and `Headless`
- [ ] Graceful WebGL2 fallback and evaluation of a secondary native Rust/Bevy target (`flanks`-inspired)
- [ ] Separate headless and rendering benchmarks at 10k, 50k, and 100k agents

---

## Version 4 — Million-Agent Hybrid Simulation & Experimental Laboratory
- [ ] Multi-resolution hybrid simulation hierarchy: Individual Agents ↔ Local Groups ↔ Formations ↔ Aggregate Statistical Cohorts
- [ ] Seamless dynamic LOD/resolution transitions without population discontinuities or visual popping
- [ ] Explicit telemetry separating Total Represented, Individually Simulated, Visually Rendered, and Aggregate Simulated counts
- [ ] Seeded parallel batch execution & multi-dimensional parameter sweeps over simulation assumptions
- [ ] Outcome distribution charts, sensitivity tornado/heatmap views, side-by-side timeline comparison, and shareable experiment packs
- [ ] Documented scenario/mod pack registry & `v4.0.0` release with comprehensive technical report
