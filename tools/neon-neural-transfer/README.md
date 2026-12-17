# Roster sensitivity in two development games

Use a constant seed, board, within-team formation order and controllers. Swap only which team's formation block is listed first. Compare outcomes by stable group ID. The [96 matched rows](roster-order.jsonl) are separate from the strength benchmark in #99. Each row compares two full games. The actor is update 40 at `58c0dff` with file SHA-256 `52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90`.

## Results

For seeds 15000000–15000011 each mixed matchup uses both controller seats. An identical matchup uses one seat. The table counts pairs with a different result in each column. A difference in the timing, post, group, task, destination or partner of an accepted command counts even when the number of orders matches.

| Board | Controllers | Pairs | Final tick | Final whole points | Accepted orders | Winner | Largest timing gap in ticks |
|---|---|---:|---:|---:|---:|---:|---:|
| Reed Crossing | Neural / Fair | 24 | 23 | 20 | 24 | 0 | 1,018 |
| Reed Crossing | Fair / Fair | 12 | 10 | 10 | 12 | 0 | 170 |
| Reed Crossing | Neural / Neural | 12 | 11 | 11 | 12 | 0 | 1,332 |
| Valley Seals | Neural / Fair | 24 | 5 | 24 | 22 | 5 | 257 |
| Valley Seals | Fair / Fair | 12 | 3 | 12 | 11 | 2 | 257 |
| Valley Seals | Neural / Neural | 12 | 2 | 12 | 11 | 3 | 97 |

Reversing the listing changes the winner with both controllers set to Fair on Valley Seals seeds 15000003 and 15000011. A duplicate setup gave identical digests. Moving a formation in a legal setup produced a detectable difference.

## Earliest observed difference

On Reed Crossing seed 15000000 with Fair on both sides, `nk_sundisk` sees a different front at tick 352. Presence differs at 396, the reconstructed post-step Fair view at 420, the recorded decision at 520, and credited control ticks at 537. The first different accepted command is at **1220**. It sends `nk_lotus` in one run and `nk_reed` in the other. The winner and 14–120 final score match despite the end ticks of 2947 and 2936. Neural on seat 0 shows the same first sight and accepted-order differences. Its control ticks first differ at 529.

The spatial grid checks a cell's army mask, then visits at most six people for sight before the visitor checks each member's team. In a crowded mixed cell this lets the listing order determine who is visible. In [#102](https://github.com/edvaisman/BattleLab/pull/102) a one-tick, disposable control applies the individual army filter first. Both sight digests then agree at 352. This explains the first difference for this case. The other divergences still need separate analysis. The production engine and rule-only baseline are unchanged.

## Reproduce

```sh
node --import tsx tools/neon-neural-transfer/run.ts --trace neon_reed_crossing 15000000 fair-vs-fair 0
node --import tsx tools/neon-neural-transfer/run.ts --trace neon_reed_crossing 15000000 neural-vs-fair 0
node --import tsx tools/neon-neural-transfer/run.ts --study --maps neon_reed_crossing,neon_valley_seals --seeds 12 --start 15000000
pnpm exec vitest run tests/neon-neural-transfer.test.ts
```

The study reports final whole points. The detailed trace also detects fractional control ticks. A post-step observation reconstructed at a review tick includes any just-completed changes. Do not interpret its timestamp as an independent record of the exact pre-dispatch input.
