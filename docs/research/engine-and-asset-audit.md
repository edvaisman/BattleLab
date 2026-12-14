# BattleLab Research Report: Existing Engines, Crowd Systems & Open Asset Ecosystems

**Date:** 2026-12-14  
**Scope:** Pre-implementation technical and licensing audit for BattleLab V1–V4.

---

## 1. Executive Summary

Before implementing BattleLab V1, we audited ten open-source simulation, crowd rendering, GPU animation, and asset-catalog repositories plus the `0 A.D.` / `0ADMods` ecosystem and `Recoil Engine`.

**Core Architectural Verdict:**
- **Do not directly fork** `legiomachia` (plain JS, process-global singletons, tight sim-render-anim coupling, heavy per-agent JS objects that strain at 10k, no scenario editor) or `war-host` (plain JS, macro regiment-only morale, no stamina/fatigue, no forest/general pathfinding, static hopping meshes, no 3D placement editor).
- **Do not copy code or shaders** from `crowdbake` or `compute_battle_sim` — both lack open-source licenses (legally All Rights Reserved).
- **Build a clean, decoupled TypeScript monorepo for V1** that synthesizes the strongest MIT/Apache-2.0/BSD-3-Clause architectural patterns from these projects, while locking in a **WGSL-aligned Structure-of-Arrays (SoA) data layout** and **`three >= 0.186.0`** from day one so V2 (`three-vat` baked skeletal animation + `0 A.D.` Blender asset pipeline) and V3 (`webgpu-crowd` WGSL compute steering + `Horde`-style octahedral far LODs) integrate without rewriting the simulation core.

---

## 2. Repository-by-Repository Audit

| Repository | Stack | License | Audit Verdict | Target Version |
|---|---|---|---|---|
| [`reki2000/legiomachia`](https://github.com/reki2000/legiomachia) | JS, Three.js 0.186, Vite (~15.7k LOC) | **MIT** | **Adapt selectively** — rich mechanics (sparse dirty-cell counting sort, stamina, individual morale, braced spears, arc-length formations, river/fortress terrain), but coupled to globals/Three.js and JS-object `Agent`s cap scaling near 2k–4k. | V1 (algorithms) |
| [`goddrivenbullet/war-host`](https://github.com/goddrivenbullet/war-host) | JS, Three.js 0.170, Vite (~2.8k LOC) | **MIT** | **Adapt selectively** — gold-standard pure SoA sim decoupling (`DT=1/20` + interpolation), strict allowlist JSON validator, destructible wall breaches, fast 1-draw-call merged unit geometry; lacks individual morale/fatigue/pathfinding/limb animation. | V1 (architecture & patterns) |
| [`ggand0/flanks`](https://github.com/ggand0/flanks) | Rust 2024, Bevy 0.19, wgpu (~58.8k LOC) | **MIT OR Apache-2.0** (audio excluded) | **Adapt formulas + V3 native candidate** — exceptional SoA + GPU-driven instancing up to 200k soldiers; scalar crowd-density braking, `CORR_GAIN = 0.15`, bounded turn rate `π rad/s`, recomputed morale with 8-probe flank ring, discipline-weighted rout contagion, rank-closing, headless Blender LOD pipeline. | V1 (math), V2 (Blender pipeline), V3+ (native option) |
| [`iodiot/webgpu-crowd`](https://github.com/iodiot/webgpu-crowd) | TS, raw WebGPU/WGSL | **MIT** | **Reuse directly in V3** — clean 5-pass O(N) GPU counting-sort uniform grid + 16B `vec4f` ping-pong steering up to 100k agents without permuting stable agent IDs. | V1 (data layout contract), V3 (compute pipeline) |
| [`MikeFernandez-Pro/three-vat`](https://github.com/MikeFernandez-Pro/three-vat) | TS, Three.js >= 0.186 (WebGL2 + TSL/WebGPU) | **MIT** | **Direct dependency in V2** — RigVAT + DeltaVAT baker, hierarchical slerp crossfades, shadow support, `createVATLODs`, `createVATCulledCrowd` indirect draws. Note: `VATPlaybackTexture` caps at `maxTextureSize` (4k–16k/crowd), so V3 will read playback from a storage buffer. | V2 (primary animation engine), V3 (forked TSL reader) |
| [`sweriko/Horde`](https://github.com/sweriko/Horde) | TS, Three.js WebGPU/TSL | **MIT** (bundled textures lack provenance — do not ship) | **Adapt impostor shader in V2/V3** — 2-triangle animated octahedral impostors with palette-row faction recoloring (200k instances). Reject its racy non-atomic hash grid & in-place walk mutation. | V2/V3 (ultra-far LOD3/4) |
| [`wayne-wu/webgpu-crowd-simulation`](https://github.com/wayne-wu/webgpu-crowd-simulation) | TS, raw WebGPU/WGSL, Next 10 | **BSD-3-Clause** (bundled `.glb` excluded) | **Adapt math only in V3** — PBD short-range friction, TTC tangential avoidance, XSPH same-group cohesion. Reject 96B AoS layout & `O(N log² N)` in-place bitonic sort. | V3 (crowd physics math) |
| [`natepac/crowdbake`](https://github.com/natepac/crowdbake) | JS, Three.js 0.180 | **⚠️ Unlicensed (All Rights Reserved)** | **REJECTED for code reuse.** Conceptual lessons only (64B cache-line chunking, LOD-center switching, stride-matched rate). | None (do not reuse code) |
| [`Biped-Potato/compute_battle_sim`](https://github.com/Biped-Potato/compute_battle_sim) | Rust, Bevy 0.15, WGSL (~900 LOC) | **⚠️ Unlicensed (All Rights Reserved)** | **REJECTED.** Unlicensed, 2D pixel splats, bitonic sort bind-group churn (190/tick), non-atomic health races, OOB dead-unit index bug, no formations/morale/terrain. | None |
| [`0ad/0ad`](https://github.com/0ad/0ad) & [`0ADMods`](https://github.com/0ADMods) | C++ (Pyrogenesis) + JS + Collada `.dae` / XML | **Code: GPLv2+, Art/Audio: CC-BY-SA 3.0** | **Primary historical art source for V2** — vast multi-era ancient/medieval/Bronze-Age asset library (`0 A.D.`, `aristeia`, `millenniumad`, `xiiiad`, `terra_magna`, `African-civs`). Keep in license-segregated `assets/packs/0ad/` with CC-BY-SA 3.0 attribution. Engine C++ is GPLv2 and not browser-native. | V2 (automated Blender ingestion) |
| [`recoilengine.org`](https://recoilengine.org/) | C++ RTS engine (Beyond All Reason) | **GPLv2+** | **Architectural reference only** — validates strict deterministic lockstep input/seed replay and profiling-first rendering optimization, but desktop C++/GPLv2 does not fit our browser-first MIT sandbox. | Reference only |
| [`ervin-macic/asset-commons`](https://github.com/ervin-macic/asset-commons) | Python + SQLite + React | **MIT** | **Reuse provenance & fetcher patterns** — strict open-license policy, HTTP Range partial-ZIP extraction (`remotezip`), TASL `CREDITS.md` generation, indexed CC0 catalogs (Poly Haven, ambientCG, Kenney, OpenGameArt, Freesound, Quaternius). | V1 (registry schema), V2 (asset pipeline) |

---

## 3. Classification of Reuse Strategy

### 3.1 Reusable Directly (MIT / CC0 Dependencies & Standards)
- **Three.js (`>= 0.186.0`)** + Vite + TypeScript + Vitest (MIT).
- **`three-vat`** (MIT, V2) for RigVAT GPU-instanced skeletal animation and LOD switching.
- **CC0 PBR Ground & Sky Assets** (Poly Haven, ambientCG) and **CC0 Audio** (OpenGameArt CC0 / Freesound CC0) via documented acquisition scripts and machine-readable `assets/registry.json`.
- **Asset provenance & license verification schema** inspired by `asset-commons` (MIT).

### 3.2 Requires Adaptation (MIT / Apache-2.0 / BSD-3-Clause Algorithms & Patterns)
- **Pure SoA decoupled simulation core + `DT = 1/20 s` interpolation + allowlist JSON validation** (patterns from MIT `war-host`).
- **Sparse dirty-cell counting-sort uniform spatial grid + per-cell team bitmask** (adapted from MIT `legiomachia` & `webgpu-crowd`).
- **Recomputed morale level model (casualty ladder, melee exchange EMA, 8-probe flank ring, discipline-weighted rout contagion, rally recovery), scalar crowd-density yield (`CORR_GAIN = 0.15`), bounded turn speed (`π rad/s`), fatigue bands, and rank-closing** (adapted from MIT/Apache-2.0 `flanks`).
- **Destructible fortification wall segments & rubble breaches + multi-stage terrain (plains, hills, river crossings, forests, hilltop fortress)** (adapted from MIT `war-host` & `legiomachia`).
- **GPU-animated rigid-part instanced soldiers via `onBeforeCompile` vertex shader (`aPartId`, `aAnimState`, `aTintMask`)** (inspired by MIT/Apache-2.0 `flanks` rigid-part shader + MIT `war-host` merged geometries) — delivers recognizable limb, weapon, shield, cloak, and horse gallop animation at 10,000 soldiers in <10 draw calls with zero per-frame CPU bone math.
- **0 A.D. historical Collada `.dae` assets (CC-BY-SA 3.0)** via headless Blender conversion + 4-LOD generation pipeline modeled on `flanks/tools/blender/` (V2).
- **WebGPU compute steering + PBD/TTC crowd physics + octahedral far impostors** from MIT `webgpu-crowd`, BSD-3 `webgpu-crowd-simulation`, and MIT `Horde` (V3).

### 3.3 Developed From Scratch for BattleLab
- **BattleLab Unified Scenario Format & Migration Layer (`@battlelab/scenario-schema`)** supporting cross-era historical & fictional armies, visual battlefield placements, terrain parameters, and transparent simulation assumption overrides.
- **Interactive 3D Visual Scenario Editor** (click-to-select, drag-to-reposition, drag/rotate facing angles, live rank footprint previews, army/formation builder, JSON import/export).
- **Deterministic Keyframe Snapshot Replay & Scrubber** (rewind, pause, frame step, variable speed `0.25×`–`4×`, deterministic seed reproduction).
- **Live Analytics & Scientific Assumptions Inspector** (time-series population/morale/cohesion curves, CSV/JSON export, explicit provenance labels distinguishing historical fact / interpretation / game abstraction).
- **Multi-Resolution Hybrid Engine & Batch Experiment Laboratory** (V4).

### 3.4 Rejected Alternatives & Rationale
- **Forking `legiomachia` directly**: Heavy coupling to Three.js/globals and JS-object `Agent`s would block both 10k WebGL2 performance and V3 WebGPU compute migration.
- **Forking `war-host` directly**: Lacks individual fatigue/stamina, individual morale/rallying, limb animations, visual formation placement, and general terrain/forest/river routing.
- **Copying `crowdbake` or `compute_battle_sim`**: Unlicensed (All Rights Reserved); `compute_battle_sim` also suffers from GPU data races and bitonic sort bind-group overhead.
- **Shipping `Mixamo` raw animation files**: Redistribution terms prohibit committing raw Mixamo files into an open-source repository.
- **Using `0 A.D.` Pyrogenesis C++ or `Recoil Engine` C++ as V1 core**: Both are GPLv2+ desktop C++ engines unsuitable for a zero-install MIT browser sandbox.
