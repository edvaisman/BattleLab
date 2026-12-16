# A1 · Stonebridge Fair (`feat/neon-stonebridge-fair`, Issue #48)

## Overview
Two content-only V3 scenarios (zero engine changes) comparing a 40-defender hold vs 250 mounted challengers across the existing `river_crossing` terrain preset (`size: "medium"`, `seed: 480102`, `riverWidth: 0.45`):
- `content/scenarios/neon-stonebridge/stonebridge_fair_bridge.battlelab.json` (`neon_stonebridge_fair_bridge`): aligned on `central_bridge` (`x = 0.0`, `z = 13.4`, `width = 14`, bridge surface).
- `content/scenarios/neon-stonebridge/stonebridge_fair_ford.battlelab.json` (`neon_stonebridge_fair_ford`): aligned on `west_ford` (`x = -93.6`, `z = 28.0`, `width = 20`, shallow ford surface).

## Declared Comparison Variable & Unavoidable Secondary Differences
- **Declared variable**: crossing lane shifted laterally from `x = 0` (`central_bridge`, narrow dry bridge) to `x = -94` (`west_ford`, wider shallow ford) with identical seed (`480101`), terrain config, rosters (`40` paired `modern_light_infantry` vs `250` `cavalry`), mission clock (`1200s`), and relative formation layout.
- **Unavoidable secondary difference**: on the fixed `river_crossing` seed `480102`, the sinusoidal river meander shifts `riverCenterZ` from `13.4` at `x = 0` to `28.0` at `x = -93.6`, so south-bank riders approach the ford ~14.6 units earlier while defenders remain slightly further back from the water edge.
- **Spawn & objective safety**: all 290 agents and both objective circles sit strictly on dry ground (`0` deep-water or shallow-water spawns).
