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

The replays contain ordinary dated orders. The game reevaluates each order as it arrives, including the orders you add. A future order is still due after a manual change. To play freely, use a setup without a scheduled order for that formation. Scrubbing backwards and branching replaces future orders. A route order asks for a crossing, preserving an ongoing transit through the water.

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
