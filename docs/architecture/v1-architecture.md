# BattleLab Architecture (V1 Foundation with V2–V4 Continuity)

## 1. Design Principles

1. **Strict Simulation / Rendering Separation**: `@battlelab/simulation-core` has **zero** imports from `three`, DOM APIs, or browser globals. It runs identically in Node.js (tests, headless benchmarks, V4 batch sweeps), Web Workers, and the browser main thread.
2. **Deterministic Fixed-Timestep Execution**: Simulation advances at fixed `DT = 1/20 s` (20 Hz) using a per-world seeded `mulberry32` PRNG (`seed` hashed via FNV-1a). Previous-tick poses (`prevX`, `prevZ`, `prevYaw`) enable smooth 60+ FPS render interpolation (`alpha`) without coupling physics to frame rate.
3. **WGSL-Aligned Structure-of-Arrays (SoA) Memory Layout**: All per-agent hot data lives in flat `Float32Array` and `Uint32Array` buffers structured in 16-byte (`vec4f`) strides so V3 WebGPU compute shaders can adopt the exact same buffer contract without rewriting simulation logic.
4. **Data-Driven Content Extensibility**: Factions, unit archetypes, formation templates, and scenarios are defined as validated JSON data (`@battlelab/scenario-schema` + `content/`), ensuring historical and fictional units share one common extensible schema.
5. **Visual Spectacle Without Blowing Draw-Call Budgets**: V1 renders up to 10,000+ animated soldiers in `<10` instanced draw calls using procedural articulated meshes animated entirely in the vertex shader (`aPartId` + `aAnimState`), leaving clear hooks for V2 `three-vat` RigVAT skeletons and V3 indirect-drawn octahedral impostors.

---

## 2. Package Architecture

```
BattleLab/
├── packages/
│   ├── scenario-schema/    # Scenario v1 schema, allowlist validation, migrations, unit/faction/formation registries
│   ├── terrain/            # Deterministic heightfield, rivers & crossings, forest groves, destructible fortifications, barrier routing
│   ├── simulation-core/    # Decoupled SoA engine, sparse counting-sort spatial grid, formations, morale, fatigue, melee, ballistics, snapshots
│   ├── analytics/          # Time-series metrics recorder, formation summaries, CSV/JSON exporter, performance profiler
│   └── renderer/           # Three.js WebGL2 renderer: articulated shader-animated InstancedMesh armies, banners, projectiles, dust FX, terrain, camera controller, editor gizmos
├── apps/
│   └── web/                # Vite + TypeScript web application: Viewport, Scenario Editor, Inspector, Playback/Rewind Dock, Minimap, Charts
├── content/                # Canonical JSON data: factions/, units/, formations/, scenarios/
├── assets/                 # Asset registry (registry.json) & future V2 LFS-managed art packs
├── tools/                  # Headless benchmark runner & asset registry validator
└── tests/                  # Automated Vitest suite (determinism, invariants, formations, terrain, serialization, replay, pathological cases)
```

---

## 3. Canonical Agent SoA Memory Layout

Every soldier is addressed by a stable dense integer index `i ∈ [0, count)`. Zero JS objects are allocated per agent.

| Buffer | Type | Stride | Fields | V3 WebGPU Mapping |
|---|---|---|---|---|
| `kinematicsA` | `Float32Array` | 4 (16 B) | `[posX, posZ, velX, velZ]` | `array<vec4f>` (ping-pong) |
| `kinematicsB` | `Float32Array` | 4 (16 B) | `[posY, yaw, radius, maxSpeed]` | `array<vec4f>` |
| `prevPose` | `Float32Array` | 4 (16 B) | `[prevX, prevZ, prevYaw, pad]` | Render interpolation snapshot |
| `steeringMeta` | `Float32Array` | 4 (16 B) | `[goalX, goalZ, desiredSpeed, stateFlags]` | `array<vec4f>` |
| `identityPacked` | `Uint32Array` | 1 (4 B) | Bits: `0..3` faction, `4..9` unitType, `10..21` formationId, `22..27` visualVariant, `28..31` lifecycle | `array<u32>` |
| `animLive` | `Float32Array` | 4 (16 B) | `[clipId, phase, rate, deathProgress]` | `array<vec4f>` (V2 VAT / V3 storage) |
| `hp` / `maxHp` | `Float32Array` | 1 | Individual health | Combat storage buffer |
| `stamina` | `Float32Array` | 1 | Individual stamina `0..1` | Combat storage buffer |
| `morale` | `Float32Array` | 1 | Individual morale offset / state | Combat storage buffer |
| `attackCooldown` | `Float32Array` | 1 | Seconds until next strike / shot | Combat storage buffer |
| `chargeTimer` | `Float32Array` | 1 | Continuous sprint build-up for charge bonus | Combat storage buffer |
| `targetId` | `Int32Array` | 1 | Locked enemy agent index (`-1` none) | Combat storage buffer |
| `slotIndex` | `Int32Array` | 1 | Slot index within parent formation | Formation buffer |

### Spatial Partitioning Contract
- **Sparse Dirty-Cell Counting-Sort Uniform Grid** (`cellSize = 3.0 m` covering battlefield bounds):
  - `cellCount: Uint32Array`, `cellStart: Uint32Array`, `agentCell: Uint32Array`, `sortedIdx: Uint32Array`, `usedCells: Uint32Array`, `cellFactionMask: Uint32Array`.
  - Only cells touched during the tick are cleared and scanned — keeps grid rebuild strictly `O(N)` regardless of battlefield area.
  - Does not permute agent buffers, preserving stable `agentId` indices.

---

## 4. V1 → V4 Evolution Contract

- **V1 (Current)**: CPU SoA simulation (`20 Hz`) + WebGL2 procedural articulated `InstancedMesh` shader animation (1,000–10,000 agents) + complete visual scenario editor + seeded deterministic replay + live charts + GitHub Pages deployment.
- **V2**: Swap renderer mesh factory to `three-vat` RigVAT baked skeletal glTFs converted from `0 A.D.` (CC-BY-SA 3.0) and procedural CC0/MIT Blender rigs (`10,000–30,000` agents), plus data-driven unit/faction editor and WebAudio spatial ambience.
- **V3**: Upload `kinematicsA/B`, `steeringMeta`, `identityPacked`, `animLive`, and the counting-sort grid directly into WebGPU WGSL compute passes (`webgpu-crowd` grid + PBD/TTC steering + indirect frustum/LOD culling + `Horde`-style octahedral impostor far tier) targeting `100,000+` agents with WebGL2 graceful fallback.
- **V4**: Multi-resolution hybrid simulation (Individual ↔ Local Group ↔ Formation ↔ Aggregate statistical cohort) transparently reporting exact counts per resolution, plus seeded parallel batch parameter sweeps and sensitivity laboratory.
