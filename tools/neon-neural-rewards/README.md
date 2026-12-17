# Which decisions receive self-play credit?

Six complete games on four development layouts produced 190 decisions. Replaying the worker’s actions in fresh games reproduced **every observed input, logit, recurrent vector, choice time, assigned reward and game result**. The largest absolute differences in memory, logits and rewards were zero. The audit also rebuilt each categorical draw with the side’s own seed. Replaying the correct choices with an incorrect sampling seed failed at tick 320. Swapping two rewards failed at tick 20. A duplicate rollout agreed.

| Map | Seed | Decision count A / B | First ticks | Last ticks | End tick | Assigned sum A + B |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Salt Plain | 15400000 | 14 / 12 | 20 / 20 | 2020 / 1520 | 2041 | 0 |
| Salt Plain | 15400001 | 11 / 14 | 20 / 20 | 1520 / 1520 | 1594 | 0 |
| Market District | 15400000 | 22 / 26 | 20 / 20 | 2420 / 3520 | 3714 | 0 |
| Court | 15400000 | 25 / 21 | 520 / 920 | 3520 / 3320 | 3600 | −0.01875 |
| Court | 15400001 | 21 / 15 | 520 / 920 | 3320 / 3020 | 3600 | −0.01875 |
| Bellstone | 15400000 | 9 / 0 | 320 / — | 3420 / — | 4960 | +1.23490 |

The worker samples both sides with the same actor. At 20-tick intervals and on the last tick it assigns opposite changes in potential plus a terminal win, loss or draw reward to each side’s most recent choice. No choice means no training row. On Court, B's first choice came 400 ticks after A's. A change worth +0.01875 to B before its first choice was left unassigned. At Bellstone, B had no choices in this entire game. Its −1.23490, including the loss, had no row to receive it. The two potential changes balance before credit assignment.

Uneven **last** choices have a different effect. On Salt Plain 15400000 the final change reached A’s choice at 2020 and B’s at 1520. The undiscounted sums canceled, while the sums discounted back to the first choices differed by 0.025245167 in total. This diagnostic uses γ = 0.995 per 100 ticks, adjusted for gaps. The learner uses bootstrapped generalized advantage estimation with λ = 0.96. The diagnostic discounted sum omits those value estimates.

## Reproduce

```sh
pnpm typecheck
pnpm exec vitest run tests/neon-neural-rewards.test.ts
node --import tsx tools/neon-neural-rewards/run.ts > /tmp/rewards.json
cmp /tmp/rewards.json tools/neon-neural-rewards/results.json
```

The CLI needs local child process pipes for the real TypeScript worker. [Results](results.json) include the sequence of chosen indices, number of options, tick and observed and reconstructed reward for both seats in each game. A zero-decision path contributes no loss, and early unallocated changes are recorded separately. This study checks the worker under the frozen policy, separately from the 100-update training log. No training behavior or model was changed.

Submitted tip `4bdca6e` from `06716af`. Actor SHA-256 `52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90`.
