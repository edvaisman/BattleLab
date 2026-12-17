# Four Bells opening choices

On **1,551 of 1,632 reviews** the deployed General had only one option, keep. It chose keep on all 81 remaining reviews too. On these layouts no reserve is held back. The two edge moves and the center move are offered only on the first review. Later proposals depend on report responses and the conditions for moving a group. Keep-only reviews skip inference. The actor still passed up useful moves in some games.

## Matched alternatives

Each row includes both seats against Fair on the same twelve development seeds (15300000–15300011). At tick 20 an offline sampler forced one legal option. All four arms had identical initial logits and the same GRU output. Later decisions used the ordinary greedy actor. Listing, side, seed and starting allocations stayed fixed. Wins gained and lost are relative to keeping the opening on that same seat and seed.

| Layout | Opening | W–D–L | Won on A / B | Wins gained / lost | Mean points margin | Arrived / led |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Standard | Keep | 12–0–12 | 6 / 6 | 0 / 0 | 0 | 0 / 0 |
| Standard | Near edge | 13–0–11 | 8 / 5 | 8 / 7 | +7.21 | 58 / 58 |
| Standard | Far edge | 16–0–8 | 8 / 8 | 10 / 6 | +34.71 | 66 / 66 |
| Standard | Center | 14–0–10 | 8 / 6 | 7 / 5 | +32.67 | 88 / 88 |
| Mirrored | Keep | 12–0–12 | 9 / 3 | 0 / 0 | 0 | 0 / 0 |
| Mirrored | Near edge | 4–0–20 | 3 / 1 | 1 / 9 | −47.42 | 52 / 52 |
| Mirrored | Far edge | 12–0–12 | 7 / 5 | 6 / 6 | +7.33 | 60 / 60 |
| Mirrored | Center | 15–0–9 | 5 / 10 | 8 / 5 | +54.42 | 88 / 87 |

On standard 15300000, moving to the near edge on A turned a 15-point loss into a 231-point win. Forcing it on B turned a 15-point win into an 11-point loss. Center improved the total on both boards but won only 5 of 12 on mirrored A, down from 9. This small development sample cannot establish a best opening. The frozen policy and benchmark are unchanged.

Normal dispatch accepted **576 out of 576** recipients of the three forced openings. Every group center moved over one meter within 100 ticks. This measures displacement after an order. The existing plan may also have involved movement. Arrival and lead count newly assigned groups meeting the smaller of the zone quorum and a fifth of original strength rounded up for 20 consecutive ticks. Lead requires their army to lead that zone for the same window. These counts **include wing jobs** and omit pre-existing assignments. They cannot be compared directly with secure and relieve counts in the benchmark. At least one assignment reached sustained presence in 143 of 144 forced games.

## Reproduce

```sh
pnpm typecheck
pnpm exec vitest run tests/neon-neural-bells.test.ts
node --import tsx tools/neon-neural-bells/run.ts --rows /tmp/bells.jsonl
cmp /tmp/bells.jsonl tools/neon-neural-bells/games.jsonl
```

Use `--count 1` for the example. [The raw rows](games.jsonl) include every review tick, each scored choice with plan index and unrounded logits, first-review destinations, accepted orders, movement and results. An entry in `reviewTicks` absent from `choices` means only keep was available. Separate copies of greedy play reproduced all 48 keep games. Every review and terminal state agreed with ordinary deployed play after excluding only the offline fingerprint from the state comparison. The single-lock and all-lock controls cover both seats on both boards at the first seed. Locked groups received no AI assignments. The all-lock games had no alternatives on any review.

The original patch came from Neon’s `42cbf19` on `e37fa29`. The actor is the frozen update 40, SHA-256 `52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90`.
