# Squad Follow & Movement Inspector (Issue #44)

## Overview
`SquadFollowView` (`packages/renderer/src/SquadFollowView.ts`) is an independent, read-only spectator inspector that answers "Where did those ten go?" on any V3 scenario without hard-coded group IDs or names:
- **Dynamic group chips**: `renderer.getSquadChips(sim, armyId?)` returns living, withdrawn, and carried counts plus recorded order (`intent`, `reason`, `goalX`, `goalZ`) vs achieved centroid for every formation.
- **Per-member fading tracks**: bounded history (`MAX_HISTORY_SAMPLES = 24`, explicit `SAMPLE_INTERVAL_TICKS = 4`) keyed by stable member agent IDs.
- **Honest pair links**: draws pair links ONLY when `drill === 'pairs'` AND both members are alive and uncarried.
- **Opt-in smooth camera follow**: `renderer.selectSquadInspector(groupIndex, followCamera)` follows the smoothly damped centroid of all living members (zero leader-change jumps) and exits cleanly via `exitSquadFollowOnManualPan()`.

## Usage
- List groups: `renderer.getSquadChips(sim, 1)`
- Select & follow: `renderer.selectSquadInspector(0, true)`
- Deselect & dispose GPU buffers: `renderer.selectSquadInspector(null)`
