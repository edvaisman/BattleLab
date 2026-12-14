# BattleLab — Historical & Counterfactual 3D Battle Simulation Sandbox

**BattleLab** is an open-source, interactive 3D mass battle simulation sandbox and experimental historical laboratory. Construct scenarios visually, deploy historical or counterfactual armies across procedural terrain, modify transparent simulation assumptions, fly from high tactical overviews down to soldier eye-level, and explore emergent collective battlefield behavior.

- **Live Web App (GitHub Pages):** https://edvaisman.github.io/BattleLab/
- **Latest Stable Release:** `v1.0.0` (1,000–10,000 individually simulated combatants)
- **License:** MIT (code & V1 procedural assets; see [`ATTRIBUTIONS.md`](./ATTRIBUTIONS.md) & [`assets/registry.json`](./assets/registry.json))

---

## Key Features (V1)

- **Decoupled Deterministic SoA Simulation Engine (`@battlelab/simulation-core`)**
  - Fixed `20 Hz` timestep (`DT = 0.05 s`) with smooth 60+ FPS render interpolation and per-world seeded `mulberry32` PRNG.
  - WGSL-aligned `vec4f`/`u32` Structure-of-Arrays buffers + sparse dirty-cell counting-sort uniform spatial grid (designed for V2 `three-vat` and V3 WebGPU compute continuity).
  - Formations (`Line`, `Shield Wall`, `Deep Phalanx`, `Shock Wedge`, `Loose Skirmish`, `Defensive Square`, `March Column`), rank-closing file compaction, cohesion, fatigue/stamina, recomputed morale with 8-sector flanking/encirclement detection, discipline-weighted rout contagion, rallying, cavalry charges, braced spear anti-cavalry impalement, and 3D ballistic arrows & siege boulders.
- **Procedural Tactical Battlefields (`@battlelab/terrain`)**
  - 5 presets (`Open Plains`, `Rolling Hills`, `River Crossing`, `Forested Valley`, `Hilltop Fortress`) across 3 sizes (`340m`, `520m`, `760m`).
  - Rivers with bridges and shallow fords, clustered forests with movement drag & missile cover, and destructible stone curtain walls/gatehouses that collapse into passable rubble breaches.
- **Articulated GPU-Animated 3D Renderer (`@battlelab/renderer`)**
  - 7 visually distinct historical unit archetypes (`Light Infantry`, `Heavy Infantry`, `Spear Phalanx`, `Sword Cohort`, `Archers`, `Heavy Cavalry`, `Siege Onager`) animated directly in the vertex shader (`<= 7` instanced draw calls for up to 10,000+ combatants).
  - Waving heraldic standards with live morale bars, instanced ballistic arrows/boulders, dust & breach impact particles, and 4 camera modes (`Free Flight`, `Ground-Level 1.85m`, `Top-Down`, `Formation Follow`).
- **Visual Scenario Editor & Experimental Lab (`apps/web`)**
  - Click and drag formations directly on the 3D terrain to position them; drag the golden handle to rotate facing angles.
  - 5 built-in scenarios including *Cannae-Inspired Envelopment* (2,400 soldiers, default) and *Clash of Empires* (10,000-agent benchmark).
  - Strict validated JSON save/load (`.battlelab.json`), Pause / Slow-Mo (`0.25×`–`4×`) / Frame Step / Rewind Timeline Scrubber, Soldier Inspector, interactive 2D Minimap, live Population & Cohesion curves, CSV/JSON telemetry export, and transparent Epistemic Assumption sliders.

---

## Repository Structure

```text
BattleLab/
├── apps/web/                   # Vite + TypeScript browser app, Scenario Editor & Lab HUD
├── packages/
│   ├── scenario-schema/        # Strict allowlist JSON schema, migrations, unit/faction/formation catalogs & presets
│   ├── terrain/                # Seeded procedural heightfields, rivers, forests, destructible forts & routing
│   ├── simulation-core/        # Zero-DOM deterministic SoA battle engine, spatial grid & rewind snapshots
│   ├── analytics/              # Time-series recorder & CSV/JSON experiment exporter
│   └── renderer/               # Three.js 0.186+ WebGL2 instanced renderer, GPU animation shaders & cameras
├── content/                    # Canonical JSON definitions for units, factions, formations & scenarios
├── assets/registry.json        # Machine-readable asset provenance & license registry
├── tools/
│   ├── asset-import/           # Asset registry license validator & V2 0 A.D. Blender pipeline notes
│   └── benchmarking/           # Headless Node.js 1k–10k benchmark runner
├── tests/                      # Vitest automated test suite (determinism, invariants, stress, geometry)
├── benchmarks/                 # Measured performance baselines (v1-baseline.md)
└── docs/                       # Research audit, V1–V4 architecture, simulation assumptions & historical dossier
```

---

## Building, Testing & Benchmarking

Requires **Node.js ≥ 20** and **pnpm ≥ 10**.

```bash
pnpm install
pnpm dev              # Start local Vite development server
pnpm typecheck        # Strict TypeScript check across all packages
pnpm test             # Run Vitest automated test suite (15 tests)
pnpm validate:assets  # Verify assets/registry.json against license policy
pnpm build            # Build production bundle in apps/web/dist
pnpm bench            # Run headless Node CPU benchmarks (1k, 2.4k, 5k, 10k agents)
```

---

## Documentation

- [V1–V4 Roadmap](./ROADMAP.md)
- [Research Audit: Engines & Asset Ecosystems](./docs/research/engine-and-asset-audit.md)
- [System Architecture](./docs/architecture/v1-architecture.md)
- [Simulation Assumptions & Mathematical Models](./docs/architecture/simulation-assumptions.md)
- [Historical Scenarios Dossier](./docs/historical/v1-scenarios-dossier.md)
- [Measured V1 Benchmarks](./benchmarks/v1-baseline.md)
- [Agent Instructions (`AGENTS.md`)](./AGENTS.md) & [Handover Guide (`HANDOVER.md`)](./HANDOVER.md)
