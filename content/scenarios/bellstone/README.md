# Bellstone Watch

Open [Bellstone Watch](https://battlelab-v3-playtest.edvaisman.chatgpt.site/?mission=bellstone) or load [the ward game](bellstone_wards_1000.battlelab.json) in the current V3 playtest. Four squads defend the town. Under **Mission → Setup** choose 100, 250 or 1,000 riders and load the scenario. Under **Mission → Groups** inspect an assignment, give an order or hand control back. **Mission → Marker trails** shows sampled movements of game markers. The simulation and the roster stay the same when the overlay changes.

Each group can occupy one ward after six uninterrupted seconds with at least 40% of its original members and at least three people. A tie across wards counts nowhere. A single established defending group can interrupt a ward’s timer. The visitors need the same three wards for a continuous minute. If one side no longer fields enough groups, its opponent still has to occupy the relevant streets. At six minutes an established defender denies the town unless the visitors completed the hold first. An abandoned town can end in a draw.

Run `pnpm v3:town` for [nine recorded games](../../../benchmarks/v3/bellstone/town-watch.json). Each row records time in seconds, actual arrivals, local sight, contested time and the longest interval without a recorded action after the first action. Neither early victory nor a long game proves balance. These are fictional game rules.

## Earlier comparison games

The nine files below preserve the original single-objective tests for comparison. The playable town above uses different rules and scores. The study exporter still recreates the older files for reproducibility.

Forty Marines in four groups of ten defend the square against 1,000 Mongol riders in eight groups. The visitors need 30 continuous seconds of control under the existing presence and lead rules. The defenders win if they control the square at 20 simulated minutes, or if the visitors are gone and the defenders control it. A draw is possible.

| Watch | Start with | Change one input |
| --- | --- | --- |
| Solid buildings | [Town, 1,000 riders](bellstone_square_1000.battlelab.json) | [Remove the 24 buildings](bellstone_open_1000.battlelab.json) |
| Defender drill | [Pairs, 1,000 riders](bellstone_square_1000.battlelab.json) | [Switch to flexible](bellstone_flexible_1000.battlelab.json) |
| Four squads arriving | [Pairs, 250 riders](bellstone_arrival_250.battlelab.json) | [Switch to flexible](bellstone_arrival_flexible_250.battlelab.json) |
| Modern game projectiles on both sides | [Town, 40 peers](bellstone_square_40.battlelab.json) | [Remove the buildings](bellstone_open_40.battlelab.json) |
| Woodland cover | [Clearing, 40 peers](bellstone_clearing_40.battlelab.json) | [Add trees](bellstone_grove_40.battlelab.json) |

## What changes

- Each pair keeps the same game seed, objective, roles, initial positions, stock and clock. Separate names and IDs identify the files. No recorded orders or side-specific bonuses. The stock mission uses 24 pulse tokens per Marine, 960 in total. The mounted ladder keeps the existing 70/30 outrider and warden split with the original rounding. Mounts are a mobility state.
- The arrival pair moves all four starts one street away from the objective. Watch the first 20 simulated seconds before contact. The ordinary game starts with the four squads already in the circle.
- The woodland pair uses terrain seed 10010, selected by initial tree coverage alone. The ordinary town seed leaves the center bare. The grove uses the existing cover field. District blocks are solid barriers. Tree density can also change observation. A game result cannot isolate the contribution of each rule.
- All times, group sizes, roles and projectiles are synthetic. The crossover tests software behavior. Its outcomes imply no historical or real-world ranking.

These are [Astra's reference files](../../../tools/v3-panel/bellstone-fixture.ts) on the built-in district and open terrain. Keep authored art variants separate. Run `pnpm exec vitest run tests/v3-bellstone.test.ts` for import, the ladder, matched inputs, movement, finite launches, obstruction and replay checks.

## Reproduce the study

```sh
pnpm v3:bellstone --out /tmp/bellstone --study --base http://127.0.0.1:4198/
pnpm v3:build
node tools/v3-panel/bellstone-smoke.mjs /tmp/bellstone --webkit
```

The exporter writes the nine reference games plus town and open games at 100, 250, 500, 2,000, 4,000 and 8,000 riders. The six additional sizes are for exploring scale. They have placement checks only. Mounted groups beyond the first thousand append intact rows without moving existing groups. The largest scenario has 8,040 people.

Use `--study` to save all 27 runs as `observations.json`. Use `--base` to create a self-contained `Bellstone-Watch.html` with recorded positions and launch links to an existing V3 build. The exporter never contacts that host. Supply a clean HTTPS root for remote play. Only the local smoke test uses the loopback URL above and starts its own temporary server. The map works offline, while the actual game needs access to the selected site.

The browser check expects Playwright Chromium and optionally WebKit. Set `CHROMIUM_PATH` and `WEBKIT_PATH` for custom browser executables. It exercises the controls at phone and desktop widths, downloads the selected game, starts the Worker via a share link and imports a second game.

## Results on command 3.11

Node 24.22.3, fixed 20 Hz updates, seeds 1000001, 1000002 and 1000003 in that order. All 27 games ran to a result. These are simulated seconds, independent of playback speed.

| Game | Time to result across seeds | Winner across seeds |
| --- | --- | --- |
| 1,000 riders, town, pairs | 60.40 / 67.00 / 65.80 | Riders in all three |
| 1,000 riders, open, pairs | 57.90 / 57.45 / 57.75 | Riders in all three |
| 1,000 riders, town, flexible | 81.80 / 86.55 / 88.45 | Riders in all three |
| 250 riders, arrival, pairs | 110.40 / 116.15 / 104.80 | Riders in all three |
| 250 riders, arrival, flexible | 103.80 / 110.90 / 109.40 | Riders in all three |
| 40 peers, town | 193.25 / 100.45 / 199.20 | Marines / visitors / Marines |
| 40 peers, open | 174.20 / 196.15 / 201.85 | Marines in all three |
| 40 peers, clearing | 174.20 / 196.15 / 201.85 | Marines in all three |
| 40 peers, grove | 183.15 / 213.00 / 204.65 | Marines in all three |

On the first seed, defenders launched 447 pulses in town and 260 on the open board. Town obstructions appeared in 71 of 4,800 active member checks. The open board had none in 3,886 checks. The observer counts actual new flights every tick and separately samples the game’s launch decision and forest field every ten ticks. Repeated refusals by the same member count as separate checks. The town pair also changes routes and observation. Launch count alone does not establish effective use of cover.

All forty Marines reached the circle by 20 seconds in all six arrival runs. Flexible groups delayed capture by 19.55–22.65 seconds in the 1,000-rider town comparison. That pattern did not repeat consistently in the 250-rider arrival comparison. Three seeds cannot establish balance. These probes leave the command engine, historical profiles and open Siege issues unchanged.
