# Changelog

All notable changes to BattleLab will be documented in this file.

## Unreleased owner capability evidence — 2026-12-15

- Archived the owner's original private Sites probe report and separated reported in-app behavior from the JSON's unspecified launch context.
- Recorded successful 256-unit hosted continuation/resume, WebSocket connection and echo, basic browser features and substantially shorter owner-path timings than the initial automated connection. Kept full-game scale, cross-runtime parity, shared-memory support, lifecycle recovery and iPad/desktop qualification open.
- Recorded report-download failure inside ChatGPT and successful Chrome export. Added a state-preserving copy/manual-copy or normal-browser export fallback requirement; no runtime fix or new Sites publication is claimed.

## Unreleased cloud assistance and release policy — 2026-12-15

- Made GitHub the permanent development/collaboration source and retained GitHub Releases/Pages until a real released feature uses qualified OpenAI-hosted backend assistance.
- Defined Sites as the later default application release destination for planned or owner-requested releases, with pinned GitHub provenance and no routine Sites development previews.
- Preserved local browser execution while permitting optional cloud jobs, recorded-state replay and qualified live simulation through a shared model; kept full video streaming deferred.
- Authorized a small private capability probe as an explicit early exception, with code and evidence in GitHub and separate local/deployed/owner-device observations.
- Published that single owner-private probe from pinned GitHub source and recorded seven passing local checks plus bounded hosted HTTP/core/checkpoint checks. Hosted continuation matched an independent hosted run; its full-state digest differed from local Node, so cross-runtime replay/takeover is not qualified. Recorded 3.09–6.31-second round trips on the automated connection without inferring CPU speed or owner-device latency. Physical-device and WebSocket echo checks remain pending; the normal game release destination is unchanged.

## Unreleased browser device clarification — 2026-12-15

- Clarified the owner launch requirement: one hosted link opened from the OpenAI/ChatGPT app on phone, iPad or desktop, with a normal-browser fallback when needed.
- Added sourced Android/iPad/desktop distinctions, touch and lifecycle requirements, hosting/thread constraints and a compatibility path with optional acceleration.
- Preserved group-scale gates and consistent battle mechanics across device modes; distinguished measured capacity, automated browser evidence and pending physical-device/in-app qualification. Documentation only.

## Unreleased browser rules and AI direction — 2026-12-15

- Added the owner requirement to develop mechanics and AI from established practices and suitable open-source code/research/demos before equivalent custom work.
- Made local browser execution the V3 delivery requirement, superseding older native-only delivery recommendations while preserving their research evidence.
- Documented bounded hierarchical planning, action/knowledge boundaries, deterministic budgets/replay, workload acceptance and a verified source/license shortlist. No runtime dependency or implementation was added.
- Aligned AGENTS.md, the implementation prompt, scenario-suite entry point, handover, roadmap and historical next-session notice.

## Unreleased scenario scale refinement — 2026-12-15

- Raised main field/fortress acceptance to several thousand people with independently tasked formations, reserves and interacting routes; tiny scenes remain diagnostics.
- Added connected urban district qualification at 2,000 people/60 vehicles and 4,000/120 instead of inferring city-scale behavior from a small armored column.
- Generalized the Marine matchup to a fixed synthetic 40-person roster versus existing-era forces at 100–8,000 people, with mission-defined hold outcomes, declared deployment/composition and explicit capacity limits.
- Aligned the implementation prompt, handover and roadmap, including current release status and reuse of the independent investigation. No runtime, asset or scenario implementation changed.

## Unreleased scenario design — 2026-12-15

- Added a compact acceptance portfolio for the reusable land-battle foundation: six scenario families, eight mechanism fixtures, controlled variants, an extensibility holdout, and clear behavioral/readability requirements versus deferred polish and scale.
- Defined synthetic roster sizes, historical evidence limits, capability validation, platform/crew accounting and conditional outcome reporting. This is design documentation only; no new battle or test result is claimed.

## Unreleased handoff — 2026-12-15

- Added the owner-requested V3 implementation prompt: a bounded Recoil proof, evidence-based foundation selection, then a small playable candidate with contextual historical/modern behaviors and automated verification.
- Explicitly scoped the initial roster, scenarios, coarse model fidelity, native/browser delivery and release gates. Production runtime and assets are unchanged.

## Unreleased research — 2026-12-14

- Added an open-source V3 foundation investigation with pinned inputs, executable probes, measured results and source-qualified limitations. Research only; production simulation and assets are unchanged.
- Preserved BattleLab projectile/baseline evidence, Legiomachia mounted-role and integration defects, FLANKS native integration/longer contact results, and Recoil native movement/order/LOS results.
- Added a model/evidence contract, uncertainty ledger, independent review and next-session brief for behavior-first V3 planning, including a future Mongols-versus-Marines scenario. No such cross-era battle has been simulated by this research.

## [2.1.0] - Preview checkpoint, 2026-12-14

- Reworked formation movement across all scenarios. Groups share objectives, preserve their deployed wing, wait for allies at narrow crossings and slow down for lagging ranks. Groups at a map edge make room for their full footprint.
- Replaced individual flight toward the border with group retreats, limited rallies and separate accounting for survivors who withdrew. Inactive positions can reach a stalemate. Live Stats shows the current action and the minimap marks the selected group’s next waypoint.
- Added the opening briefing with headcounts, unit mix, explained health comparison, optional commander styles and adjustable aggression, creativity and discipline. The original opening and manually pinned orders remain available.
- Smoothed motion between Worker frames, corrected camera transitions and strengthened contrast at high zoom levels in the top-down view.
- Added six new unit types and animated models across Bronze Age, Han and fictional modern games. Added three presets and original sound cues. [Credits](ATTRIBUTIONS.md) cover the licensed material.
- Added full battle, replay, withdrawal and stationary-camera checks. [Measurements](benchmarks/v2.1.md) cover formation integrity, performance and automated browser tests.
- Legacy files still load. Movement and battle outcomes intentionally change in this release. Both earlier release tags remain available.

## [2.0.0] - 2026-12-14

- Added Roman, Athenian, Carthaginian and early medieval Norse infantry from licensed sources with instanced animation, distance-based detail, terrain relief and grass.
- Matched walking phase to measured stride, added cached multi-angle views for distant units and simplified smooth ground for high cameras.
- Added fixed-clock Worker playback, two transferable buffers, playback telemetry, local fallback, byte-bounded replay and explicit timeline branches.
- Added a portable design library, mobile controls, cinematic orbit, clean view, CC0 spatial sound effects and a small fictional showcase.
- Unified validation at editor, file and runtime boundaries. Removed live mechanics edits. Preserved V1 content IDs and the v1.0.0 release.
- Added 2 m A* routing and dynamic corridor widths. River and fort scenarios can play differently.
- Added full-state determinism checks, repeatable CPU benchmarks, software WebGL smoke and verification before Pages deployment. See [measurements](benchmarks/v2.md) and [credits](ATTRIBUTIONS.md).

## [1.0.0] - 2026-12-14

### Added
- **Repository & Permanent Infrastructure**: pnpm TypeScript monorepo (`apps/web`, `packages/{scenario-schema,terrain,simulation-core,analytics,renderer}`), GitHub Actions CI (`ci.yml`), automated GitHub Pages deployment (`deploy-pages.yml`), asset registry (`assets/registry.json`) with automated license policy validation, `AGENTS.md`, `HANDOVER.md`, `ROADMAP.md`, `ATTRIBUTIONS.md`, and research audit report (`docs/research/engine-and-asset-audit.md`).
- **Decoupled Deterministic SoA Simulation Core (`@battlelab/simulation-core`)**:
  - WGSL-aligned `vec4f` / `u32` Structure-of-Arrays buffers (`kinematicsA`, `kinematicsB`, `prevPose`, `steeringMeta`, `identityPacked`, `animLive`).
  - Sparse dirty-cell counting-sort uniform spatial grid with per-cell army bitmasks and stable agent indexing.
  - Per-world seeded PRNG (`mulberry32`), fixed `20 Hz` simulation timestep, state hashing, and full typed-array keyframe snapshot rewind/replay.
  - 7 historical unit archetypes (Light Infantry, Heavy Infantry, Spear Phalanx, Sword Cohort, Archers, Heavy Cavalry, Siege Onager) and 6 factions.
  - 7 formation shapes (`line`, `shieldwall`, `phalanx`, `wedge`, `loose`, `square`, `column`), 7 tactical stances, rank-closing file replacement, scalar crowd-density braking, bounded turn rates, stamina/fatigue, recomputed morale with 8-sector flanking/encirclement detection, discipline-weighted rout contagion, rallying, cavalry charges, braced anti-cavalry spears, and 3D ballistic arrows/boulders.
- **Procedural Tactical Terrain (`@battlelab/terrain`)**:
  - 5 presets (`open_plains`, `rolling_hills`, `river_crossing`, `forested_valley`, `hilltop_fortress`) across 3 sizes (`340m`, `520m`, `760m`).
  - Rivers with bridges and shallow fords, clustered forests with movement drag & missile canopy attenuation, and destructible stone fortifications that collapse into passable rubble breaches.
- **3D WebGL2 Renderer (`@battlelab/renderer`, Three.js `0.186.1`)**:
  - Procedural articulated multi-part historical meshes animated on the GPU via custom `onBeforeCompile` vertex shader (`aPartId`, `aAnim`, `aTeamTint`) in `<= 7` instanced draw calls for up to 10,000+ combatants.
  - Golden-hour sky dome, vertex-colored & detail-textured terrain, waving heraldic regiment banners with live morale bars, instanced arrows/boulders, GPU dust/breach particle FX, adaptive shadow guard, and 4 camera modes (Free-Flight, Ground-Level 1.85m, Top-Down, Formation-Follow).
- **Interactive Scenario Editor & Lab UI (`apps/web`)**:
  - Direct 3D terrain drag-and-drop placement & rotation gizmos, formation/army builder, terrain generator, strict JSON save/load with allowlist validation, 5 built-in scenarios (including `Cannae-Inspired Envelopment` default and `10,000-Agent Clash of Empires` benchmark).
  - Playback controls (Play/Pause, Slow-Mo `0.25×`–`4×`, single-tick Frame Step, Reset, interactive Rewind Timeline Scrubber), Soldier Inspector card, interactive 2D Minimap, live Population & Cohesion curves, CSV/JSON telemetry export, and transparent Epistemic Assumptions panel.
- **Automated Verification & Benchmarks**:
  - 15 Vitest automated tests covering determinism, population accounting, NaN/Inf invariants, terrain/river/siege mechanics, serialization/migration, rewind replay, pathological stress tests, 10k stability, and 3D geometry validity.
  - Headless Node.js benchmark runner (`pnpm bench`) across 1k, 2.4k, 5k, and 10k agents.
