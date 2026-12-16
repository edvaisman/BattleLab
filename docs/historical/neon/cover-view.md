# Cover Truth Overlay & Open vs District Comparison (Issue #43)

## Overview
`CoverTruthView` (`packages/renderer/src/CoverTruthView.ts`) is an optional, purely read-only spectator overlay that separates real authoritative geometry from decorative scenery:
- **Authoritative solid blocks** (`sim.terrain.blocks`): translucent cyan-blue footprint pads + roof/ground perimeter outlines aligned 1:1 to `districtBlocks()` (including `halfX = 22` central pinch blocks), draped over `sim.terrain.getHeight(x, z)`.
- **Authoritative terrain cover** (`sim.terrain.getForestCover(x, z) > 0.12`): distinct amber-olive diagonal hatches ONLY on real cover cells (decorative meshes/rocks with `0` cover never render as cover).
- **Group observation inspector**: `renderer.inspectGroupCover(sim, groupIndex)` reads immutable `sim.mission.current.groups[groupIndex]` records and reports `blocked_opportunity`, `crowded_path`, `clear_or_active`, or `missing_observation` without recommending positions.
- **One-tap open vs district pair**: `createOpenControlPair(scenario)` returns a recoverable `{ districtScenario, openControlScenario, seed }` pair with identical seed, rosters, coordinates, and orders and `0` ghost buildings on the open control.

## Usage
- Enable: `renderer.setCoverTruthView(true, sim)`
- Disable & dispose GPU buffers: `renderer.setCoverTruthView(false)`
- Inspect one group: `renderer.inspectGroupCover(sim, groupIndex)`
