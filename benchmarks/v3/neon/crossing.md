# The Last Crossing

Pick the 300-person map to learn, then try the grand convoy. You can let the two Generals play, issue a route for a single formation, hold it or hand it back. The large map shows both sides. Each computer opponent receives the same limited reports it would get in a normal command game. The new local standing orders know their own roles, aims and the public phase.

## Play

Launch from the build root. These links use the ordinary worker, terrain, movement, supply carriers, morale, combat and replay code. Press **Start** and select the formation to command. A number marks each supply column. G marks the rear guard. The bright line beyond the river is the crossing target. The dashed green line is the exit. The shaded area is where the rear guard can cover the retreat. Use **Full field** to include outlying groups.

| Total people | Add to the root URL | Orders |
|---|---|---|
| 300 | `?mission=v4_convoy_live_150&seed=80000000&view=map` | Pick a route for Column 3 yourself |
| 300 | `?mission=v4_convoy_live_150&seed=80000000&crossing=bridge&view=map` | Bridge at 2.05s |
| 300 | `?mission=v4_convoy_live_150&seed=80000000&crossing=east&view=map` | East ford at 2.05s |
| 3,000 | `?mission=v4_convoy_live_1500&seed=80000001&crossing=guard-hq&view=map` | Five opening routes, leave the guard to HQ or give it an order |
| 3,000 | `?mission=v4_convoy_live_1500&seed=80000001&crossing=guard-east&view=map` | Same five routes, then send the guard east at 181s |
| 3,000 | `?mission=v4_convoy_live_1500&seed=80000001&crossing=guard-west&view=map` | Same five routes, then send it west at 181s |
| 3,000 | `?mission=v4_convoy_live_1500&seed=68702000&crossing=guard-hq&view=map&hq=0` | Take the escort's seat and give the guard its own plan |
| 3,000 | `?mission=v4_convoy_live_1500&seed=68702000&crossing=guard-west&view=map&hq=0` | Same route at the old time |
| 3,000 | `?mission=v4_convoy_live_1500&seed=68702000&crossing=signal-west&view=map&hq=0` | West as soon as the three seconds of cover are complete |
| 3,000 | `?mission=v4_convoy_live_1500&seed=80000001&crossing=signal-east&view=map&hq=0` | East on that same signal, different battle |

## Give the order yourself

Start the slower crossing with `guard-hq`. On the expanded map choose **Escort HQ**, **Rear Guard**, **Take the route after cover**, then **West ford**. Resume and watch the three columns. The guard keeps its ordinary assignment while waiting. Change the route, use **Hold** or choose **Hand back** to cancel it. If the guard is already under direct orders, hand it back first. On a phone you can scroll the map panel for the full report and controls. The speed selector goes up to 4×.

The two headquarters views show friendly positions and the most recent delivered sighting. The ring marks uncertainty around the reported location. The time of observation, delivery and age tell you how stale the information is. The army's order and the selected commander's task appear below the live map when available. Set `hq=1` for the raiders. Switching to **All units** or leaving the expanded map restores spectator information. This is a learning aid on the map, with no secrecy guarantee outside it.

The replays contain ordinary dated orders. The game reevaluates each order as it arrives, including the orders you add. A future order is still due after a manual change. To play freely, use a setup without a scheduled order for that formation. Scrubbing backwards and branching replaces future orders. A route order asks for a crossing, preserving an ongoing transit through the water.

## Give a condition instead of a time

The same west order produced two different endings on 68702000. With the fixed clock the rear guard received its route at 181s while it was still covering the convoy. At the deadline only 73 of 259 surviving guards had made it out. A standing order armed at 2.05s let them finish their duty. The route order arrived at 182.15s, 1.15 seconds later than the fixed order. The escort won at 359.45s, just 0.55s before the deadline. At that instant 139 of 276 guards were across, a majority by one person. Waiting and taking the east ford on this start still failed.

In the [first five starts](guard-times.jsonl), 80000001 favored east, 68702000 favored waiting and going west, two others failed in both directions, and 68702002 lost a required group before this decision. This tests the timing of a player's plan. It does not establish that either ford is generally stronger.

### Six more grand convoys

On six fresh starts (68702100–68702105), all six escorts reached the withdrawal signal. The fixed comparison issues the route on tick 3620. The signal comparison issues it on the first tick after the guard finishes covering. All runs have the same split opening.

| Orders to the guard | Escort wins | Which starts succeeded |
|---|---:|---|
| Leave withdrawal to headquarters | 0/6 | None |
| East at 181 seconds | 2/6 | 102, 105 |
| East on the signal | 4/6 | 100, 101, 102, 105 |
| West at 181 seconds | 2/6 | 101, 104 |
| West on the signal | 3/6 | 101, 104, 105 |

The last three digits identify the start within the series. In 100 the signal came **earlier** than the scheduled time. In 105 it came later. The problem is choosing the right moment, which need not mean waiting longer. Neither direction succeeded on 103. The next question is whether the guard can identify a blocked exit in time to change course.

The [full comparison](guard-more.jsonl) includes the losing starts. We also [issued two orders before the signal](standing-more.jsonl) at tick 41. East on 100 fired at 3471 and 98 of 193 guards were out at victory. West on 105 fired at 3636 and 138 of 274 made it, a majority by one. Each reproduced the corresponding manual order, both checkpoint boundaries, portable replay, and precedence of a player hold.

The player tape records the plan once. A real withdrawal signal makes the latest uncancelled plan due at the next simulation tick. An intervening player order takes priority. A dead, retreating, locked or recovering formation cannot silently receive a route. The [two successful replays](standing.json) match the physical results of an immediate order issued at the actual signal. Their final hashes differ from the direct-order runs because the histories differ. From the start and across both saved boundaries, identical histories reproduce identical hashes. A separate same-tick hold took precedence.

```sh
node --import tsx tools/neon/guard-signal.ts > guard-times.jsonl
node --import tsx tools/neon/standing.ts guard-times.jsonl 0
node --import tsx tools/neon/standing.ts guard-times.jsonl 1
node --import tsx tools/neon/guard-signal.ts benchmarks/v3/neon/grand-controls.jsonl 5 10 > guard-more.jsonl
node --import tsx tools/neon/standing.ts guard-more.jsonl 4
node --import tsx tools/neon/standing.ts guard-more.jsonl 5
```

## What changes the outcome

The first task requires a majority of the surviving carriers in each column, at least a quarter of its original strength, across the line on dry land within the corridor. A routing person cannot deliver supplies. Cover requires a majority of the viable guard on the near bank for 60 continuous ticks after the last delivery. Then every surviving escort group needs a majority simultaneously beyond the exit. The raiders win by breaking a required group or delaying the withdrawal. These rules count people. No bonus is awarded for issuing a command or moving an icon.

At 3,000 people, five groups received their split routes at tick 41. Columns 1 and 2 and the archers used the west order. Column 3 and the mounted escort received east. The three columns qualified at 2940, 3178 and 3560. The guard completed cover at 3619. All three branches share the complete simulation state at that point, including casualties, commanders, positions and memory. The only scheduled difference is the order delivered one tick later.

| Choice | Result | Exit groups | Rear guard past exit / alive | Escort losses | Raider losses |
|---|---|---|---|---:|---:|
| Leave it to HQ | Intercepted at 260.25s | 5/6 | 0/74 | 529 | 443 |
| East | Escort wins at 353.85s | 6/6 | 126/250 | 353 | 545 |
| West | Time expires at 360s | 5/6 | 47/252 | 366 | 443 |

At 300 people the automatic opening won at 183.40s. The bridge order won at 164.30s. The east order lost at 240s. On the eight other starts automatic and bridge won eight each, east won once. All three grand routes failed on the next start, 68702000. Treat the 6.15-second escape as one concrete example. There is no reason to hardcode a compass direction.

## Reproduce

Run from the repository root with the frozen dependencies.

```sh
node --import tsx tools/neon/convoy.ts quick 0 8
node --import tsx tools/neon/convoy.ts grand 0 4
node tools/neon/smoke.mjs --convoy-only
node tools/neon/smoke.mjs --convoy-only --local
```

[Recorded runs](convoy.jsonl) include the nine small starts and the first large start. Each row contains the common snapshot digest followed by the actual outcomes. A true `replay` means each choice also ran from the beginning using the serialized scenario and matched its continuation, including the complete final fingerprint. Other starts only ran as continuations. Whole-world fingerprints include the future order list, so compare snapshots at the fork. These are crafted examples followed by new starts. This is a test of the player's orders and field execution. No neural policy has been selected on this result.

Gemini Neon contributed the real maps, initial mission monitor and validation runs in Build II lane 1. Integration replaces the independent win condition with one authoritative outcome, adds the exit, live headcounts, route orders, the mission-specific field logic, replay checks and player controls on top of the lane traffic work. The 10,000-person layout remains a stress fixture.
