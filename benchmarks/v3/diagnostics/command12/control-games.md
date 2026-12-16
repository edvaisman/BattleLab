# What happened after the first minute?

The 56.30-second full-board Market District is a poor test of command quality. At `4918a9d` the larger team could complete its continuous claim before anyone on the other team reached a square. The 1,200-person side won all 24 trials across eight seeds and three controller settings. All eight full-board runs ended between 56.30 and 56.55 seconds. Keep the original for replay regression. Its seed 1000001 digest is `cfa5d173d64dbc8d`.

## What changed

- Fresh Market District starts have 1,000 people and 30 transports per side. The regular streets remove the single off-centre pinch. Mirrored paths break equal-cost ties in corresponding local coordinates. Review and navigation queues preserve request age and share capacity between teams. Reversing team order in a file preserves the seed stream for each team. Identifiers used by selections and saved commands stay intact.
- Each controlled area awards one point per second, including a two–two split. The lead must exceed 10% and meet a minimum based on one fifth of the smaller remaining side, distributed across the zones. Passengers cannot score from a vehicle. The simulation keeps fractions through interruptions. Equal displayed scores at the deadline draw.
- The standard target is 120 per area, or 480 across four squares. A team can win earlier by securing ground when the opposition has no one left who can return. A recoverable retreat still counts. Walking to the edge after a permanent departure no longer delays the result.
- The general compares time left, current rates and the projected finish, considers reported pressure and outstanding trips, and can release a reserve or move a spare group. A team on an existing manual assignment remains protected. Arrival is estimated. Neither a chosen assignment nor a changed result proves the advice was good.
- The original menu links, imported setups, timed defense, wards, transport objectives and last side standing keep their rules. A new compact points link includes `contest=points`. The original fixture still opens with `?mission=district&engine=command&generals=full-board.full-board`.

## Same ten fast games

These are all ten starts that ended in under one minute in the earlier 51-game catalog sweep. Times are simulation seconds with the default report-limited generals and the existing seed for each game. The middle column uses the corrected rosters and shared schedule with the original continuous target. The last column measures how long both teams had at least one eligible person in the **same** area, independent of which team scored. Paired variants are related observations.

| Game | Prior menu | Matched continuous | Points | Shared area in points game |
| --- | ---: | ---: | ---: | ---: |
| Long Orchard woodland | 57.40 | 80.10 | 107.55 | 33.40 |
| Long Orchard clearing | 54.50 | 66.80 | 98.55 | 27.65 |
| Salt Plain | 55.75 | 76.90 | 99.10 | 18.05 |
| Salt Plain switched | 55.75 | 76.90 | 99.10 | 18.05 |
| North Market peers | 56.80 | 52.20 | 84.10 | 8.85 |
| North Market peers, open | 40.15 | 39.95 | 98.20 | 0.95 |
| Lantern Relay | 31.25 | 39.05 | 79.05 | 23.40 |
| League Games | 20.70 | 90.35 | 150.00 | 145.15 |
| Reed Crossing | 19.40 | 42.15 | 147.15 | 80.50 |
| Valley Seals | 19.65 | 41.85 | 150.00 | 145.10 |

Median duration went from 47.33 to 99.10 seconds. Median shared occupancy rose from 11.38 to 25.53 seconds. The matched continuous version already achieved 24.48 seconds of shared occupancy, so much of that change preceded the new clock. Seven of the ten points games ended when the last remaining team secured the objective. Five saw both teams earn a point. Four saw a change of score leader.

Only League Games, Reed Crossing and Valley Seals had simultaneous occupancy after the first minute. With both generals' dispatches disabled, six did. Treat North Market open as a movement and playback check. Its 0.95 seconds of overlap tell us very little about responding to a change of control. Salt Plain's two variants also produce the same result on this seed. Inspect the actual assignments and later contributions before drawing conclusions about either general.

## Reproduce

Run the commands below from the repository root. The tool plays both report-limited and full-board generals, then repeats the report-limited game without dispatch. At 20 ticks per second, `first` records first entry for each side. A value of −1 means no entry. `changes` counts reversals of the displayed score lead, ignoring intervening ties. `earnedAfterMinute` is in area-ticks. A group needs one continuous second of meaningful presence after an accepted new secure or relief order to count as arrived. A pivotal group meets that requirement and removing its current occupants would remove its team's claim for at least a second. It is a local counting test, not a counterfactual game.

```sh
pnpm v3:catalog:check
pnpm v3:contest:check --reference --seeds 8 v3_district
pnpm v3:contest:check --seeds 4 --reorder v3_district
pnpm v3:contest:check --seeds 5 --trace v3_district

set -- neon_long_orchard_wooded neon_long_orchard_clearing \
  neon_salt_plain_standard neon_salt_plain_swapped \
  neon_north_market_peer_40v40 neon_north_market_peer_open_control \
  neon_lantern_relay neon_league_games neon_reed_crossing neon_valley_seals
pnpm v3:contest:check --reference "$@"
pnpm v3:contest:check --streak "$@"
pnpm v3:contest:check --trace "$@"
```

The reorder check compares first arrivals, clock, score, shared ticks, winner and order outcomes. A raw state hash includes array indices, which change when a file is reordered. The replay check still compares hashes for the same serialized setup. Neither comparison swaps physical starts or proves the absence of bias across all games.
