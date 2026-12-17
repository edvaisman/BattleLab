# Does crowd separation explain the District reversal?

[The original measurement](https://github.com/edvaisman/BattleLab/pull/110) found a winner change on Market District 15500001 when the two teams were listed in reverse order. Changing the sight lists left this case unresolved. In this follow-up the first change in motion occurs **nine ticks before** the sight difference at 682.

On tick 673, members 3 and 6 of `side0_2` start 0.00009757 m apart. At this distance the crowd code picks a separation angle from the person's dense array index. Reversing team blocks moves member 3 from 53 to 1053 and changes the direction from 261° to 253°. Their final positions for that tick differ by 5.23 mm across the two listings.

## Matched games

Each cell gives A's and B's final points. Neural played against Fair. Only team listing changed within a pair.

| World | Neural seat | Current A first | Current B first | Experiment, either order |
| --- | --- | --- | --- | --- |
| 15500001 | A | 480–0 | 378–90 | 480–0 |
| 15500001 | B | 480–468 | 392–480 | 480–468 |
| 15500000 | A | 480–60 | 480–60 | 480–60 |
| 15500000 | B | 50–480 | 50–480 | 50–480 |
| 15500002 | A | 480–389 | 480–389 | 480–389 |
| 15500002 | B | 40–434 | 40–434 | 40–434 |

All 12 current end digests reproduce #110. On the isolated engine, all six normal listings retained the original final digest and accepted orders. The two listings then matched on motion through the end, accepted orders and targets, points, finish tick and winner in all six comparisons. Both 15500001 seats triggered the correction twice per game. The other four cases had zero triggers. The Salt Plain no-overlap and duplicate checks passed. Both the real threshold case and an exactly coincident synthetic pair retained their normal motion after reversal.

## Reproduce

Use the repository's Node 24 and installed dependencies. Run at the repository root.

```sh
pnpm typecheck
pnpm exec vitest run tests/neon-neural-overlap.test.ts
node --import tsx tools/neon-neural-overlap/run.ts > /tmp/district-overlap.json
```

[Raw results](results.json) include the actor and engine hashes, controls and 24 District games. The CLI can split by `--seeds 15500001` and `--seeds 15500000,15500002 --skip-controls`. The study checks the exact engine file and changes the overlap direction key only in a temporary copy. It builds a dense index at setup by traversing A then B, preserving the order inside each team. The extra array costs four bytes per person. Motion comparison uses formation ID and member ordinal. Raw digests across listings can differ because of array order.

This covers team-block reversal on the tested games. Reordering people or formations within an army changes their keys. Other order effects, including the sight budget on crowded maps, are outside this experiment. A live change could alter the outcome of an old reversed-list replay and would need its own engine version and compatibility tests. No production engine, trained weights, scoring or replay format changed.
