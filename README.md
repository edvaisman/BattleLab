# BattleLab V2.1

[Open BattleLab](https://edvaisman.github.io/BattleLab/) · [V2.0 archive](https://github.com/edvaisman/BattleLab/releases/tag/v2.0.0) · [V1 archive](https://github.com/edvaisman/BattleLab/releases/tag/v1.0.0) · [V2.1 measurements](benchmarks/v2.1.md) · [Asset credits](ATTRIBUTIONS.md)

BattleLab is a browser-based historical sandbox. Build two armies on a 3D map, follow a formation at ground level, and review the same run from any retained tick. The rules are uncalibrated game abstractions. Open **Files & Notes** for each scenario's historical context and uncertainties.

## V3 browser playtest on this branch

Try **Mission → Setup → Neural v1 · Reports only** on one side of Market District. Leave the opponent on **Fair**. The on-device policy was trained in self-play and selects among legal group plans. Fair remains the default. See [how to play and train](tools/neural/README.md) and the [paired comparison](benchmarks/v3/neural/README.md).

Choose **Market district** from the short list for a matched 2,000-person game. Each controlled square earns a point per second. Reach 480 or lead at the deadline. Both sides keep their scores during a tie. Choose **Mission → Setup** to switch clocks. [How to reproduce the comparison](benchmarks/v3/diagnostics/command12/control-games.md).

Run `pnpm install --frozen-lockfile`, then `pnpm dev` and append `?mission=court` to the local address. For the dedicated build use `pnpm v3:build` and `pnpm preview`. The ordinary build still opens V2.1. This work is separate from the published game.

- **Mission → Setup** selects a scenario, a comparison and a seed. Try `?mission=grand#styles=Daring.Cautious.4` for the earlier 10,000-person setup with those two styles. The setup retains its revision. Play uses the current rules.
- Tap a group in **Mission**. Expand **Formation positions** to see actual people and assigned slots. Tap one to follow it as you review the previous second. Return to **Latest** to avoid branching the game.
- **Mission → Save** gives you the order tape, a local checkpoint, an inspection report and an offline movement recording. Use **Copy text** and **Paste JSON** to transfer the setup if an in-app download fails. The local checkpoint stays in its original browser.

Read the [foundation decision](docs/architecture/v3-foundation-decision.md), [formation experiments](benchmarks/v3/diagnostics/assembly/README.md), [paired courtyard results](benchmarks/v3/court/README.md) and [engineering criteria](benchmarks/v3/protocol.md) for measured limits. V3 remains a playtest.

## Try a battle

1. Try **Bronze Age · Two kingdoms** for Egyptian and Hittite infantry, **East Asia · Han exercise** for infantry and archers or **Modern · Pulse arena** for two fictional teams. The default **Cannae** and all five other V2.0 presets keep their authored openings. **Clash of Empires** has 10,000 agents.
2. Open **Battle briefing**. The strength bar shows each side’s share of starting health, calculated as count × base HP for every unit type. Click the bar for unit mix and opening orders. Select a general or use **Tune** for aggression, creativity and discipline. The preview updates on the field. **Original** keeps that army's authored plan.
3. In **Scenario**, filter formations by name, faction or era, select one, place it by coordinates or drag its footprint, and edit the role, uniform, shape or pace. **My unit and faction library** saves designs locally, exports them and applies individual parts. **Files & Notes** saves a whole scenario.
4. Use **Keep my layout and orders** on any formation you want to control yourself. **Start Battle** folds the briefing. Reopen it for the latest decisions and their reasons. **Space** toggles playback when the field has focus. **.** advances one tick. Drag the timeline to review in either direction. **Branch here** or stepping from the past replaces the later history. **Reset** restores the starting conditions and unlocks editing. Loading another scenario starts a new timeline.
5. In **Lab & Stats → Live Stats**, select a formation for its current action, remaining strength and objective. The minimap marks its center and next waypoint where space allows. The top bar shows everyone still on the field, including groups falling back. Open **Engine** for all survivors and the number that withdrew.
6. Use **1–5** for free, ground, top-down, follow or orbit cameras. **H** hides controls. On touchscreens drag to pan, swipe in Ground view to turn and pinch to zoom. **Sound** enables audio after a gesture. Volume, graphics presets, playback speed measurements and GPU submission counters are in **Lab & Stats → Engine**.

WebGL 2 is required. Mobile quality reduces pixel ratio, shadow work and mesh detail. Larger worlds up to 30,000 are experimental. CPU tests met the 10k contact target in this environment. Hardware GPU frame rate and visual quality await owner testing.

## Play the fortress

- Choose **Siege of the Ridge Fortress** for 2,030 units or **Grand Siege (10,000)** for two armies of 5,000. The courtyard is enclosed on all four sides. Use **Lab & Stats → Live Stats** to track the gate, openings and queued groups.
- In **Scenario → Battlefield**, select **Hilltop Fortress**. The army selector defaults to the 2,030-unit setup or Grand Siege when the current total is 10,000. **Generate Battlefield** replaces the armies and retains the generals, simulation seed and game settings. Pick **Keep current armies** to keep the roster. Changing a terrain slider on an existing fortress keeps its armies by default.
- To compare an older save, use **Scenario → Files & Notes → Load JSON**. Keep the generals on **Original**. The old positions and roster load on the new terrain. If there are no active siege units with ammunition, an advancing group can claim the gate by occupying the approach. Progress persists if the group leaves. A siege group stands by after two openings and falls back if its field force is gone.

## How it works

- A dedicated Worker advances fixed 20 Hz ticks using a seeded, headless TypeScript engine. Two recyclable frame buffers carry poses and inspection data without cross-origin isolation. The same code runs locally if Workers are unavailable. Append `?local` to exercise that path.
- A display clock smooths small timing variations in Worker delivery. Follow and Orbit track interpolated group centers. Orbit stops when paused. Top-down view reduces haze as you zoom out.
- Groups choose a shared objective, keep their place on the line and give way at a narrow crossing. If a group’s center gets ahead of its members it slows down. Soldiers retain their places during a turn. Nearby contact can pull them a short distance from those places. An empty position can be filled from one row behind.
- Map boundaries apply to the whole group. An opening that needs more space is moved inward for play and marked in the briefing. The file retains its authored coordinates. On the hilltop, groups wait for a breach and share access lanes. Optional walls on other maps retain their open ends.
- A retreat leads to one rally area back toward the group’s starting side. A group can rally twice, after at least 12 seconds each time. A shattered group withdraws at the rally point after at least eight seconds of retreat, or after 36 seconds wherever it is. Its survivors count as alive and off the field. Both armies holding without movement or exchanges for 90 seconds yields a draw.
- Generals use the seed and authored formations to derive their openings. Every five simulated seconds a general can reconsider one group's orders. Each change starts a ten-second cooldown for that side. Positions are checked against terrain and other groups. A constrained group can keep its original location. Decisions are part of history.
- Sparse checkpoints retain a bounded replay window. The HUD fingerprint is partial. Tests compare full-state digests within the same engine and runtime. Navigation uses a 2 m grid, clearance-aware A* and invalidation when a wall opens or is restored.
- The [art pipeline](tools/asset-import/0ad/README.md) bakes eight historical and two fictional character models, each with three measured levels of detail and four motion clips. Only the models for the current scenario are requested. The renderer interpolates half-float vertex positions on the GPU. Distant units switch to animated views baked from the same meshes in the browser. Procedural V1 models cover unsupported roles and asset load failures.
- The movement overhaul applies to all scenarios. Opening plans can be kept or customized. A replay in this version can have a different outcome from the same file in V2.0.
- V1 scenario files remain readable within the documented safety limits. Template libraries use format version 1. V2 scenario fields for visual overrides, pace, spacing, general traits and pinned formations are optional. Older clients may reject additions. Export saves the original layout alongside the traits so reloading applies the plan once.
- Source code and procedural art use MIT. The separate 0 A.D., Aristeia and Millennium A.D. adaptations use CC BY-SA 3.0. Kenney sound effects use CC0. All game assets load from the same deployment. See the [registry](assets/registry.json).

## Build and verify

Use Node 24 and pnpm 11.25.0. Run these commands from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

```sh
pnpm validate:assets
pnpm typecheck
pnpm test
pnpm test:formations
pnpm test:formations --preset=hilltop_siege
pnpm test:formations --preset=siege_10k
pnpm test:formations --river
pnpm test:formations --commanders
VITE_BASE_PATH=/BattleLab/ pnpm build
pnpm exec playwright install chromium
pnpm smoke
pnpm bench --quick
pnpm bench --history --commanders --sizes=10000
```

The formation checks run the two siege presets, the 10,000-person hilltop regression and its river and commander variants. Each allows up to 20 simulated minutes. To measure another file, run `node --import tsx tools/benchmarking/formation-check.ts --input=your-file.battlelab.json --out=report.json`. The hilltop checks impose thresholds specific to their fixtures.

Set `BATTLELAB_BASELINE` to the absolute V2.0 production build directory for a matched contrast comparison. Set `BATTLELAB_SOAK=1` to include a 10k run through tick 1100, six resets and a complete hilltop battle with timeline recovery. Set `CHROMIUM_PATH` to use an installed Chromium. Set `BATTLELAB_URL` to test a deployed build. Playwright uses headless SwiftShader and produces screenshots and a runtime sample. GitHub Pages publishes the verified artifact from the same main commit.

## Documentation

- [V1–V4 Roadmap](./ROADMAP.md)
- [Research Audit: Engines & Asset Ecosystems](./docs/research/engine-and-asset-audit.md)
- [System Architecture](./docs/architecture/v1-architecture.md)
- [Simulation Assumptions & Mathematical Models](./docs/architecture/simulation-assumptions.md)
- [Historical Scenarios Dossier](./docs/historical/v1-scenarios-dossier.md)
- [Measured V1 Benchmarks](./benchmarks/v1-baseline.md)
- [Agent Instructions (`AGENTS.md`)](./AGENTS.md) & [Handover Guide (`HANDOVER.md`)](./HANDOVER.md)
