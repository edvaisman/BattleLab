# Bellstone Watch & North Market (Issue #41)

## Overview
This slice (`feat/neon-bellstone-town`) adds town-center landmark architecture to `packages/renderer/src/MarketBuildings.ts` and six importable V3 scenarios under `content/scenarios/neon-bellstone/` (zero overwrites of Astra's `content/scenarios/bellstone/` fixtures).

## Town-Center Architecture (`MarketBuildings.ts`)
All opaque volumes stay strictly inside the real `districtBlocks(expanded)` collision footprints from `packages/terrain/src/blocks.ts` (zero decorative archways implying passable routes through solids, zero protruding low cover):
- **Low Bell House (`bell_house`)** at `(-30, -30)`: single warm terracotta-amber pitched roof accent with a low bell-gable lantern so the central square is immediately recognizable from overhead and phone views.
- **Arcaded Cloth Exchange (`cloth_exchange`)** at `(30, -30)`: shallow blind arcade bays over solid stone masonry.
- **Terraced Courier Lodges (`courier_lodge`)** on the central pinch blocks `(-30, 30)` and `(30, 30)`: stepped timber-balustrade facade preserving the exact `halfX = 22` pinch width.
- **Collision Bounds Debug Overlay**: call `missionView.buildings.setBoundsDebug(true)` to draw wireframe outlines of the exact `districtBlocks()` collision boxes, and `setBoundsDebug(false)` to hide them (zero simulation state mutation).

## Playable Scenarios (`content/scenarios/neon-bellstone/`)
Each district scenario has an exact paired open-field control (`district: false`, `0` blocks) sharing identical seed, terrain size/seed, armies, formations, coordinates, mission clock, sustain, and orders:
1. `bellstone_watch_250.battlelab.json` (`neon_bellstone_watch_250`) + `bellstone_watch_open_control.battlelab.json`: 24-block medium district, 40 paired defenders holding the central square `(0, 0)` vs 250 mounted challengers.
2. `north_market_peer_40v40.battlelab.json` (`neon_north_market_peer_40v40`) + `north_market_peer_open_control.battlelab.json`: 48-block expanded large district, 40 vs 40 peer `control` battle over the off-center North-East Market Cross `(60, -60)`.
3. `north_market_mounted_1000.battlelab.json` (`neon_north_market_mounted_1000`) + `north_market_mounted_open_control.battlelab.json`: 48-block expanded large district, 40 paired defenders holding `(60, -60)` vs 1,000 mounted challengers in 8 banners.

## Launching & Switching Casts
- Import any JSON file above via the V3 scenario importer (`parseScenarioJson` / UI scenario loader).
- Works out of the box with stock casts (`0` external asset downloads).
- When combined with `feat/neon-marine-platoon` (`c5fc5cb`, `#39`) and `feat/neon-mongol-riders` (`cde1c6c`, `#40`), opt in via `renderer.setAppearanceCast('marine_platoon' | 'mongol_host', sim)` and switch back anytime via `renderer.setAppearanceCast('stock', sim)`.
