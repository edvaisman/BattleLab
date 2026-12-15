# Reading the fortress evidence

[Decision and results](../../docs/architecture/v3-engine-comparison.md) · [Run the tests](../../docs/research/fortress/README.md) · [Predefined comparisons](../../docs/research/fortress/protocol.md) · [Diagnostic additions](../../docs/research/fortress/follow-up.md)

In the paired files, `.ndjson` starts with a metadata line followed by one JSON record per run. The matching `.json` contains that metadata, a SHA-256 of the newline-delimited file and a computed summary under `data`. The 120 wall-setting trials use a separate 12-seed design. The 975-row release panel and final combined decision are pending. During the running sweep, check the included examples with `node --import tsx tools/behavior/recheck.ts`. Full `pnpm behavior:verify` requires all release, strength and translation files.

[Implementation](implementation.json) fingerprints the release sources, the final reproduction tools, the native executables and the two staged games. See [collection history and optional native verification](../../docs/research/fortress/README.md#which-source-produced-the-data) for the incremental runner snapshots.

| File stem | Rows after header | What each row means |
| --- | ---: | --- |
| [release](release.json) | 975 | A released V2.1 result for one preset, seed, commander combination and initial front state. |
| [occupancy](occupancy.json) | 85 | A separate run recording active positions, group orders and a possession indicator. Includes 10 checks against the release run. |
| [strength](strength.json) | 120 | Original commanders at either endpoint of the wall strength setting, with and without widening, and an open-start control. |
| [order](order.json) | 128 | One of two roster orders on a symmetric flat map for each of 64 separate seeds. |
| [court](court.json) | 520 | A 48-character contest in one engine with the stated recipe and native delay. Includes eight repeat launches. |
| [passage](passage.json) | 28 | Movement through the enclosure in either runtime, ordered by pass, population, initial condition and engine. |
| [front](front.json) | 14 | Additional BattleLab runs using the released front approach with the same exercise orders. |
| [refresh](refresh.json) | 6 | Additional native timed runs with one repeated destination at second 100 for movers more than three units away. The prefix digest covers every original position up to that instant. |
| [crossings](crossings.json) | 6 | An extra timed run sampled every simulation step. Each must match the reference at every whole second. |
| [spacing](spacing.json) | 21 | A first-pass trajectory measured again for spacing. No new runs. |
| [scale](scale.json) | 24 | A 12-second flat translation for each runtime, population and repetition. |
| [fixed](fixed.json) | 24 | The same translation with native pose updates disabled. |

[Decision text](decision.json) supplies the interpretation for the offline report. [Pilot data](pilot.json) records earlier engineering trials, including results superseded by a correction. [Example packets](examples.ndjson) contains **six rows without a header**, the native traces for seed 1734929928. Decode `trace` as base64 then gzip. The viewer regenerates the six corresponding BattleLab runs and verifies all 12 against the saved metrics.

## Clocks and outcomes

- `winner` is 0 for visitors, 1 for garrison, 2 for a draw and −1 for no decision by the horizon. For the order experiment 0 and 1 are simply the two sides. A result summary’s `rate` always uses all seeds in that cell. A paired `gain` is a side-1 win only in the first condition. A `loss` is a side-1 win only in the second. Draws and timeouts stay visible and neither counts as a win.
- In `release`, `order`, `occupancy` and `strength`, times are 20 Hz ticks. Divide by 20 for simulated seconds. A reported `null` time means the event was never observed. In `court`, observation indices and score units are 0.2 simulated seconds each, on top of 20 Hz or 30 Hz physics. The passage timeline uses whole simulated seconds including 0. Elapsed `ms` is a wall-clock measurement. The many concurrent batch runs have no frame-rate interpretation.
- A side array contains **active, routing, withdrawn, eliminated**, in that order. `inside` and `peakInside` refer to active visitors in the release run. The observer's `end` has two active counts inside, visitors then garrison. Arrival and first loss in the release are checked each tick until observed. Spatial summaries inspect whole seconds and the exact end, including half seconds. The strength check samples entry once per second and at the end.
- `premature` counts positions on the other side of the enclosure before any opening, including routing actors. `edge` is the peak number of active or routing actors within 10 units of the map edge. `separated` and `split` are the peak detached actor and split group counts. Detachment requires distance from the active group mean greater than half the nominal group diagonal plus 18. A split requires more than 10% detached. `low` counts active group samples with cohesion below 0.1. `outward` accumulates active defenders outside. `quiet` is the longest sampled interval without additional losses after the first one. The engine uses its own progress clock for a draw.
- `digest` in the release study is the game's end-state digest. `hud` is the shorter fingerprint visible in BattleLab. A court `hash` covers the sampled positions and decisions. A passage `hash` covers the ordered, sampled position arrays. Match a hash only against repeats of the same task and implementation.

## Compact records

- `passage.motion.timeline` holds **inside now, ever entered, within 3, within 10, split groups, peak movers per 10 × 10 cell**. One mover can stall earlier and arrive later. At the initial sample both stationary and moving positions are checked. Thereafter only the moving half has per-person tracks. `idle` is an observed V2.1 inactivity decision in the artificial movement run. It does not stop this exercise.
- `crossings.high` and `.coarse` use base64, zlib and six signed little-endian 32-bit integers per segment. Fields are frame, zero-based actor index, previous x and z, next x and z. Coordinates are in ten-thousandths of a game unit. The files include crossings of the infinite extensions of all four faces. The checker limits the geometric test to the finite walls. `confirmed` matches the same actor and face within one second of a sampled flag, allowing for rounding. `highFlags` counts every flagged high-rate step, including new ones.
- `spacing.samples` counts distinct movers with a neighbor at the same rounded point, within 0.6 units and within 1.2 units. These nested counts are recorded once per second from 13 through 200. They apply to the exercise only.
- Translation `endpoints` use base64, zlib and two signed little-endian 16-bit residuals per actor relative to the assigned slot, in tenths. Initial coordinates are reproduced by [layout](../../tools/behavior/parade.ts). The verifier checks each complete ordered endpoint array.
- The external evidence archive includes full observer and queue coordinates, the 520 court frame streams, native study packets, translation clocks and three scripted images. Extract it as described in its `README.txt`. The archive omits native executables, absolute paths and unrelated engine logs.
