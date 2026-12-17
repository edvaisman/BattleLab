# Can team listing alone change the outcome?

In [#100](https://github.com/edvaisman/BattleLab/pull/100) swapping the two roster blocks without changing anything within either team changed who won ten Valley Seals comparisons. Here, **both sight experiments removed all ten reversals**. They changed the result of eight Valley Seals games even with the original listing. A change to sight would need a new rules version, fresh replay evidence and a new strength comparison.

## Method

The [96 matched comparisons](visibility.jsonl) use 12 development seeds from 15000000 through 15000011 on each of two maps. Each seed has Fair vs Fair, Neural vs Neural and Neural vs Fair in each seat. Each comparison plays two games, first with A listed before B, then B before A. Run all three query modes for 576 full games. The trained actor is the update-40 export from #99, SHA-256 `52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90`.

- **Current** wraps the production query to count visits. All 192 runs matched [the independent #100 rows](../neon-neural-transfer/roster-order.jsonl) on final state digest, both order histories, winner, tick and points.
- **Filter sight** visits a mixed cell until it finds six members of the requested army or runs out of entries. The current query instead cuts off the list at six before the visitor checks team membership. Both retain the original cell and member order.
- **Two lists** builds separate stable slices of each cell by team. It visits at most six entries in the requested slice. It includes the same routing members as the original grid and lets sight apply life state and visibility checks after the cap. It retains stable agent storage. Rebuilding costs two passes over the roster and a pass over the grid in addition to the existing rebuild.

The interventions apply only to six-entry single-army sight queries in these disposable worlds. Other queries, including movement and projectiles, use the original function. A test verifies visit order for other caps and mixed masks. The two experimental methods matched one another on the full state and order histories for each corresponding roster. Across different listings the serialized state necessarily includes different indices. The comparisons there use stable group IDs, exact sight and contact values, presence, assignments, public points, accepted orders with destinations and partners, finish tick and result. An identical-listing control reproduced the full digest.

## How often the two listings differed

The first observed change with the current engine was in field sight in all 96 comparisons. It first appeared at ticks 343–361 on Reed Crossing and 391–421 on Valley Seals. In the Reed Crossing Fair control at seed 15000000, `nk_sundisk` saw a different front at 352 and the first different accepted command arrived at 1220. The two alternatives eliminated the measured difference throughout every pair. Neither had a surviving example of a later disagreement on these fields.

| Game | Pairing | Pairs | Different accepted orders | Different end ticks | Different points | Different winner | Winner differences with either experiment |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Reed Crossing | Neural vs Fair | 24 | 24 | 23 | 20 | 0 | 0 |
| Reed Crossing | Fair vs Fair | 12 | 12 | 10 | 10 | 0 | 0 |
| Reed Crossing | Neural vs Neural | 12 | 12 | 11 | 11 | 0 | 0 |
| Valley Seals | Neural vs Fair | 24 | 22 | 5 | 24 | 5 | 0 |
| Valley Seals | Fair vs Fair | 12 | 11 | 3 | 12 | 2 | 0 |
| Valley Seals | Neural vs Neural | 12 | 11 | 2 | 12 | 3 | 0 |

**Counterexample to preserving balance.** At Valley Seals 15000008, with Neural on B, side A originally won 91–4 and 50–24. Each alternative gave B a 50–47 win in both listings. The same happened with two Fair controllers. Reed Crossing still awarded every victory to B. Equality across storage orders says little about equality of the starting seats. The experiment does not establish invariance to changing order within a team or to all other maps.

## Work and limits

| Query | Sight calls in 192 games | Grid entries inspected | Entries in requested army | Other army | Peak inspected per cell |
| --- | ---: | ---: | ---: | ---: | ---: |
| Current | 327,655 | 36,949,200 | 34,267,986 | 2,681,214 | 6 |
| Filter sight | 317,234 | 37,037,177 | 33,921,540 | 3,115,637 | 16 |
| Two lists | 317,234 | 33,921,540 | 33,921,540 | 0 | 6 |

Different trajectories account for different query totals. The last two rows have matching trajectories. The extra typed arrays take 218,368 bytes on Reed Crossing and 218,240 on Valley Seals. In 400 ticks on Reed Crossing, both alternatives supplied 18,707 matching entries. The single list inspected 19,252, reaching 14 per cell. Two lists inspected 18,707 with a maximum of six.

The 20-tick Hilltop Fortress probe made 58 sight calls but encountered no entries. Extending the 10,000-member probe to 1,200 ticks produced 3,480 queries and 328,898 matching visits per mode. All three inspected the same number. Two lists added 1,128,576 bytes and 1,200 index rebuilds. These are work counts. Timing on a loaded machine and a contact-free opening cannot establish a frame-rate improvement.

## Reproduce

```sh
pnpm typecheck
pnpm exec vitest run --maxWorkers=1 --testTimeout=120000 tests/neon-visibility.test.ts tests/neon-neural-transfer.test.ts
node --import tsx tools/neon-neural-transfer/cell-control.ts
node --import tsx tools/neon-neural-transfer/cell-control.ts --smoke v3_grand 1200
node --import tsx tools/neon-visibility/confirm.ts
```

The last command checks the saved results and prints counts. To replay everything in the order used for collection, run the Fair control first and reuse it in the larger matrix. A plain `--run` also recomputes all 96 comparisons without a cached Fair file.

```sh
node --import tsx tools/neon-neural-transfer/cell-control.ts --study --out /tmp/fair-sight.json
node --import tsx tools/neon-visibility/confirm.ts --run --fair /tmp/fair-sight.json > /tmp/sight.jsonl
cmp /tmp/sight.jsonl tools/neon-visibility/visibility.jsonl
```
