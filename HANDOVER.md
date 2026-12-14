# BattleLab Handover Documentation

**Last Updated:** 2026-12-14  
**Latest Stable Version:** `v1.0.0` (V1 Complete Functional 3D Battle Sandbox)  
**Repository:** `https://github.com/edvaisman/BattleLab`  
**Live Deployment:** `https://edvaisman.github.io/BattleLab/`

---

## Independent review / next agent

Read [`docs/reviews/v1-audit-v2-plan.md`](./docs/reviews/v1-audit-v2-plan.md) first. V1 release and successful CI/deploy are confirmed; static review identified correctness, reproducibility, validation and performance gaps. Treat the original V2 kickoff below as context, not the updated order. The next agent should prioritize the P0 fixes and an imported historical asset vertical slice in parallel, then Worker/LOD and polish. Hardware GPU and hands-on visual validation remain pending.

## 1. Current Project Status

**V1 is complete, tested, benchmarked, and deployed.**
- All 5 workspace packages (`scenario-schema`, `terrain`, `simulation-core`, `analytics`, `renderer`) and the web app (`apps/web`) compile cleanly under strict TypeScript (`pnpm typecheck`), pass 15 automated Vitest tests (`pnpm test`), pass license/provenance validation (`pnpm validate:assets`), and build cleanly (`pnpm build`).
- Browser verification confirmed zero WebGL shader errors, zero uncaught JS exceptions, clean non-overlapping layout at `1280×712`, and working battle playback, Ground-level camera, timeline rewind, and JSON telemetry export.

---

## 2. Key Architectural Decisions & Rationale

1. **Clean Decoupled TypeScript Monorepo Over Direct Fork**:
   - Audited `legiomachia`, `war-host`, `flanks`, `webgpu-crowd`, `three-vat`, `crowdbake`, `Horde`, `webgpu-crowd-simulation`, `compute_battle_sim`, `0 A.D.`, `Recoil Engine`, and `asset-commons` (full report in [`docs/research/engine-and-asset-audit.md`](./docs/research/engine-and-asset-audit.md)).
   - Did not fork `legiomachia` (global mutable state, sim-render coupling, JS-object `Agent` scaling ceiling, no scenario editor) or `war-host` (no stamina/individual morale/general routing/limb animation/3D placement editor).
   - Strictly excluded code/shaders from `crowdbake` and `compute_battle_sim` (both unlicensed / All Rights Reserved).
   - Synthesized proven MIT/Apache-2.0 patterns into a zero-DOM, zero-Three.js `@battlelab/simulation-core` with per-instance `SeededRng` and fixed `20 Hz` stepping.
2. **WGSL-Aligned SoA Layout & `three@0.186.1` Pin for V2/V3 Continuity**:
   - Hot agent buffers (`kinematicsA`, `kinematicsB`, `steeringMeta`, `animLive`) use 16-byte `vec4f` strides and stable dense indices (`identityPacked: Uint32Array`, counting-sort `sortedIdx`), directly matching V3 WebGPU compute shaders (`webgpu-crowd` pattern) and V2 `three-vat` (`peerDependency: three >= 0.186.0`).
3. **GPU-Animated Articulated Rigid-Part Instancing (V1)**:
   - Renders all 7 historical unit types with animated limbs, weapons, shields, capes, galloping horses, and fall-over defeat in `<= 7` instanced draw calls via `onBeforeCompile`, achieving ground-level clarity and 10k-agent render scalability before V2 skeletal `three-vat` glTFs arrive.

---

## 3. Known Limitations & Bugs

1. **No Hardware GPU Benchmarking in Cloud VM**: Headless cloud browser uses software SwiftShader, causing `capturePage` screenshot timeouts under continuous 3D WebGL rendering. Hands-on GPU visual evaluation and 60 FPS GPU profiling at 10k must be performed on user hardware (live HUD Engine tab reports FPS/frame time/draw calls).
2. **Corpse Accumulation & Single-LOD Geometry**: Fallen agents remain rendered in the unit `InstancedMesh` batch for visual battlefield permanence; at 10k+ in V2/V3, add static corpse freezing or distance LOD reduction so triangle counts stay bounded.
3. **Simplified Obstacle Navigation**: `BattlefieldTerrain.computeRouteWaypoint` handles rivers (bridges/fords) and the hilltop fortification curtain wall/breaches cleanly, but arbitrary user-sculpted obstacles or multi-ring concentric forts (V2) will benefit from a full 2D A* navgrid with corridor-width narrowing (modeled on MIT `legiomachia/src/sim/nav.js`).
4. **No Audio Yet**: Battlefield ambience and spatial combat SFX are scheduled for V2 (using CC0 OpenGameArt / Freesound assets).
5. **No Web Worker Offload Yet**: Simulation runs on the main thread with a `28 ms/frame` safety cap (sufficient for 1k–10k at `4–25 ms/tick`, but moving `BattleSimulation` into a dedicated Web Worker will eliminate main-thread frame spikes on 10k+ clashes).

---

## 4. Performance Bottlenecks to Address Next

- **Active-Combat 10k Peak Spikes (`p95 46.98 ms`, `max 125.94 ms` on 2.3 GHz Xeon)**: Occurs on formation-update ticks (every 5th tick) when `computeFlankFactor` runs 8 radius queries across 20 dense formations + rank-closing sorts. Caching a coarse `8 m` per-army density grid (`InfluenceField`, inspired by MIT/Apache-2.0 `flanks`) will cut formation flank probing to O(1) and smooth out p95 step time dramatically.
- **CPU `instanceMatrix` Uploads at 10k**: Writing 10,000 `THREE.Matrix4`s in JS each frame is fast enough for 10k (`~2–4 ms`), but V2/V3 should switch to compact `vec4(x, y, z, yaw)` instance attributes read directly in the shader (cutting CPU→GPU upload bandwidth 4×!).

---

## 5. Recommended Next Steps (V2 Kickoff)

Track progress via the open GitHub Issues created for V2–V4:
1. Build the coarse `8 m` `InfluenceField` + Web Worker simulation offload to push 10k–30k CPU sim well under `10 ms/tick`.
2. Implement the automated headless Blender + `@gltf-transform/cli` asset pipeline (modeled on `flanks/tools/blender/`) to ingest license-segregated `0 A.D.` (CC-BY-SA 3.0) historical models into `assets/packs/0ad/` with 4 LODs.
3. Integrate MIT `three-vat` (`RigVAT`) into `@battlelab/renderer` (partitioned <= 8k/crowd to respect `VATPlaybackTexture` height limits) + Poly Haven CC0 PBR terrain materials + OpenGameArt/Freesound CC0 spatial audio.
4. Build the in-app data-driven Unit, Faction, and Formation Template Editor.
5. Add automated Playwright browser smoke testing with `--use-gl=angle --use-angle=swiftshader` and short single-frame render assertions in CI.

---

## 6. Relevant External Repositories & Research

See full licensing and technical breakdown in [`docs/research/engine-and-asset-audit.md`](./docs/research/engine-and-asset-audit.md):
- **Reusable MIT/Apache-2.0/BSD-3**: `reki2000/legiomachia`, `goddrivenbullet/war-host`, `ggand0/flanks`, `iodiot/webgpu-crowd`, `MikeFernandez-Pro/three-vat`, `sweriko/Horde`, `wayne-wu/webgpu-crowd-simulation`, `ervin-macic/asset-commons`.
- **Historical Art (CC-BY-SA 3.0, segregated in V2)**: `0 A.D.` (`gitea.wildfiregames.com/0ad/0ad`) and `0ADMods` (`aristeia`, `millenniumad`, `xiiiad`, `terra_magna`).
- **Do NOT Copy (Unlicensed)**: `natepac/crowdbake`, `Biped-Potato/compute_battle_sim`.
