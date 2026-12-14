# Recoil native execution probe

## Result

The official **Recoil 2026.09.03 headless binary** executed a real local simulation twice, with an unchanged engine. A research-only Lua gadget added to the official-documentation-linked example game spawned 24 stock Duron robots and one stationary enemy. It issued movement, interrupted the destination after five seconds, and ordered a return after thirty seconds. It finished after 1,800 frames, sixty simulated seconds, with shooting disabled.

Both runs exited zero. All 24 moving units remained present with unchanged health and finite sampled positions. All returned within 80 engine-coordinate units of their individual starting goals. At the intermediate checkpoint, 23 of 24 were within that coarse tolerance; one remained about 511 units away. That exception prevents describing this as an all-waypoint navigation pass. These were targets on an existing uneven terrain map, not a separately certified traversable corridor. Diagnosing goal reachability and route completion is a follow-up requirement.

Enemy LOS changed from false to true. The 1,464 selected position/health/goal rows, rounded to six decimal places and sampled once per simulated second including frame zero, had identical SHA-256 hashes across both runs. This is **same-host selected-state repeatability**, not a full authoritative-state checksum, cross-platform determinism, or replay-restoration proof.

See `result.json`, the retained first-run `probe.log`, and `warnings.log`. Process time included startup and a requested speed cap; it is not a comparable engine-performance benchmark.

## Content warnings and limits

The old example game/map emitted 31 warning/error log lines per run, including missing example explosion definitions, two UI widget files placed in gadget directories, a missing optional UI file, and graphics texture fallback/atlas warnings in the headless context. The research gadget itself loaded and completed. These errors were not silently repaired. The example game is not a finished BattleLab game kit.

This fixture does **not** test melee, shields, horse archery, modern firearms, suppression, historical doctrine, complete army behavior, GPU rendering, mobile usability, or production-scale performance. A robot's pathfinding is evidence about native mechanics, not about whether a mounted regiment will look or act correctly.

The engine has a real headless simulation mode. Its separately named dedicated server relays a network game and is not an interchangeable simulation runner. Official documentation: [headless and dedicated](https://recoilengine.org/docs/guides/getting-started/headless-and-dedicated/), [first steps](https://recoilengine.org/docs/guides/getting-started/first-steps-with-the-engine/), [start script](https://recoilengine.org/articles/start-script-format/).

## Pins and provenance

| Component | Exact input | Treatment |
|---|---|---|
| Engine | Official `2026.09.03` Linux amd64 release, `recoil_2026.09.03_amd64-linux.7z`; SHA-256 in `acquisition.json` | GPL engine; binary fetched and executed locally, not redistributed in this report. |
| Example game | `DarkBlueDiamond/RecoilExampleMod` at `9a50f839463bb98ae5d37e1078ad7774bc44f055` | Existing example used locally; root GPL-3.0 license and legacy notices require per-file treatment before any adoption. No assets copied into BattleLab. |
| Terrain | `beyond-all-reason/Maps` release `2.0`, `altair_crossing_V4.sd7` | Exact URL/hash in `map-acquisition.json`. No top-level license found in archive. Existing test content only; not redistributed or approved for BattleLab use. |
| New fixture | The four files under `fixture/` | Research-authored. Lua gadgets marked GPL-2.0-or-later. No upstream engine source modification. |

An attempted V4.1 map fetch from the current official CDN returned HTTP 403. The experiment therefore uses the versioned V4 map from the project's official GitHub release, not an inferred latest map. This difference does not affect which native engine version ran.

## Reproduce

1. Download/extract the official engine archive recorded in `acquisition.json` to a working directory's `engine/`.
2. Place the pinned example game's source in `engine/games/RecoilExampleMod.sdd/`.
3. Download the pinned test map to `engine/maps/altair_crossing_V4.sd7` from the URL in `map-acquisition.json`. Do not bundle this map as a BattleLab asset without independent permission/provenance.
4. Run `python fixture/run_probe.py /absolute/path/to/working-directory`. The script adds the two local fixture files to the example game, runs twice with a fixed seed, and saves logs and JSON. Its process timeout is eighty seconds per run. No online multiplayer session is opened; `--only-local` is supplied.

The output analysis was added to the runner after the two recorded executions; it computes the same metrics that were independently extracted from their retained logs. It does not modify the simulation fixture.

## Decision implication

Recoil is a **credible native foundation to prototype**, not a completed historical battle simulator. Its existing world, orders, native navigation and sensing facilities are worth a direct comparison against extending BattleLab. The next discriminating test is a small complete encounter using ordinary game-level extensions: conditional formation control, mounted versus foot policies, protection state, restricted information, resource depletion, and intelligible termination. Record extension code and any engine bypasses. If that test needs invasive engine changes or a costly human/horse content pipeline, its advantage may disappear.
