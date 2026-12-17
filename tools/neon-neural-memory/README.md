# When recurrent memory changes a command

This development study compares the same frozen update-40 actor against Fair with the same seed and seat. Carry uses the previous hidden vector. Reset supplies a zero vector at every choice. Single reset does so at the first differing choice only. Delayed reset uses the next **actual choice**. The sham serializes and restores the hidden vector unchanged.

## Selected example and one fresh reversal

| Salt Plain | Carried | Reset once | Changed choice | First different formation center | First different score |
| --- | --- | --- | --- | --- | --- |
| 15200030 A, selected | Win 67–1 at 1754 | Win 66–1 at 1734 | 1220, sp_a4 → sp_a1 | 1225, sp_a1 | Same until the shorter game ended |
| 15201003 B, from the fresh block | Loss 21–57 at 2061 | Win 0–78 at 2104 | 820, sp_b3 → no assignment | 825, sp_b3 | 1656, 0–57 vs 0–58 |

Scores are in A–B order. In the second example B lost while ahead on points. A was the only remaining side. Reset delayed the finish, B survived and A did not. At 820 carrying memory responds to Squad 3 and issues an order. Resetting favors the proposal for Squad 4 by 0.000041. It receives no assignment. The next accepted order on the reset path is for Squad 2 at 920. The two entries at index 4 in the command traces therefore refer to different ticks. The engine's finish reason was `alone` in each case.

For both examples, always clearing memory changed the first logit at tick 320. The chosen index stayed unchanged until the tick in the table. Replaying only that switch in memory reproduced every formation center and score at every tick of the always-reset game, plus accepted orders and the official finish. **The final internal states still differ.** Subsequent memory inputs follow different rules. Delaying the reset to tick 1420 and 920 respectively gave the original orders and finish. The earlier logit changes by themselves did not move a formation.

On 15200030 the actor had four proposals at 1220. The top two logits were 4.020859 and 4.018010. Zero memory reversed their order. Each move passed dispatch. It changed which group received an order at that tick. Both versions issued nine orders in total.

## Frequency on separate seeds

| Game and first seed | Seed pairs | Different commands | Different winner | Carry W–D–L | Reset W–D–L |
| --- | ---: | ---: | ---: | ---: | ---: |
| Salt Plain 15201000 | 12 | 2 of 24 | 1 | 12–0–12 | 13–0–11 |
| Market District 15201000 | 2 | 1 of 4 | 0 | 2–0–2 | 2–0–2 |

The selected game is excluded. The second trace explains the sole winner reversal found in this small block. It shows that memory can matter on an individual seed. The data do not establish a systematic advantage for either controller.

## Checks

```sh
pnpm typecheck
pnpm exec vitest run tests/neon-neural-memory.test.ts
node --import tsx tools/neon-neural-memory/run.ts --scan
pnpm v3:neural:inspect --game neon_salt_plain_standard --seed 15201003 --side 1 --tick 820
node --import tsx tools/neon-neural-memory/run.ts > /tmp/memory.json
cmp /tmp/memory.json tools/neon-neural-memory/results.json
```

The [full evidence](results.json) includes seeds and outcomes, the clock of each reset, traces at the choice, actual assignments, displacement measured after 100 ticks or at game end, and full-precision command hashes. Digests of orders differ from the initial submission, which rounded destinations to two decimals. The duplicate and sham checks include the full simulation digest. For the ordinary deployed comparison the audit excludes only the offline fingerprint on a snapshot copy, and checks each review. Inputs, proposals, choices up to the intervention and command history must match. The reset must execute exactly once. No engine or weights changed.

Original submission `e7696fe` from `8be7222`. Actor SHA-256 `52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90`.
