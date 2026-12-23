# What should the commander do with reinforcements?

Send the **same** formation to the **same** commander at the **same** time. Let the commander change one decision. Does the formation do its job? Does its army win?

## Play both battles

[Battle A, seed 56000000](https://battlelab-v3-playtest.edvaisman.chatgpt.site/desk.html?field=v3_contested_ridge&side=0&start=920&seed=56000000&rival=daring-v1) · [Battle B, seed 56000001](https://battlelab-v3-playtest.edvaisman.chatgpt.site/desk.html?field=v3_contested_ridge&side=0&start=920&seed=56000001&rival=daring-v1). These links open the private playtest on Contested Ridge. In either battle take side 0 against Daring at 0:46.

1. Keep Protect right. Choose **Set a standing order**. Leave the default of reinforcing any command under pressure for 60 seconds. Leave local help off.
2. Choose **Compare both battles**. This compares the standing order with ordinary play. Check the report and the Center Spears' transfer from center to left at 0:51.
3. Choose **Try a different tactic**. Try **Place arrivals**. This second comparison keeps the transfer in both runs. The original here means the left commander's trained choice, **Combine arms**.
4. Use either score to watch that battle. Open **Did the formations get there?** to jump to the assignment and **What did the troops do?** to inspect the same time window. Scroll to the first changed enemy and friendly orders. Save the commander notes to keep the results.
5. Choose **Back to standing order** to recover the first two endings. Try **Drive forward**, then return to the 0:46 pause. The game retains your original plan and undo history.

The choice appears after the General actually sends help and the receiving commander has more than one legal tactic. Expired requests, plans without transfers and a forced choice have no such menu. Both replays are completed before the comparison appears. This exercise never picks a tactic using a later result.

## Two neighboring starts

In A the Left Outriders report pressure at 0:50. The message reaches headquarters at 0:51. In B they report at 0:47 and headquarters receives it at 0:48. At the next review in each battle the General changes Protect center to Reinforce left. The receiving commander originally chooses Combine arms. Five tactics are legal. On these two reviews they differ in the assignment to just one formation.

The scores below are exact seconds of control for our army and its opponent. The small labels in the player show whole seconds. Losses are army casualties, listed separately from withdrawals.

| Left commander | Center Spears | A score | A losses / withdrew | B score | B losses / withdrew |
| --- | --- | ---: | ---: | ---: | ---: |
| No instruction, no transfer | Original army plan | 33.75–120 | 1,041 / 37 | 120–100.55 | 761 / 0 |
| Combine arms | Brace | 111.6–120 | 962 / 0 | 75.45–120 | 956 / 0 |
| Place arrivals | Advance | 120–93.85 | 826 / 0 | 3.8–120 | 823 / 0 |
| Hold near edge | Brace | 111.6–120 | 962 / 0 | 75.45–120 | 956 / 0 |
| Drive forward | Advance | 120–109.85 | 975 / 27 | 120–94.35 | 730 / 0 |
| Spread out | Sweep | 105.5–112.9 | 975 / 42 | 120–76.25 | 692 / 0 |

**In A, the army benefits while the formation suffers.** Place arrivals sends the Center Spears to a post 14.61 m away, compared with 32.57 m for Combine arms. They come within 12 m at 0:52.50. In the first 14.6 seconds of work, their closest approach to the *original* post improves by only 1.33 m, from 30.58 to 29.25 m. They travel 17.21 m instead of 13.52 m. They blunt zero hits instead of 258 and have 116 present instead of 149 by the end of that common window. Their army finishes with 136 fewer casualties.

The first different positions are at 0:51.25. Casualties and control first differ at 0:56.65. The enemy issues different orders at 1:11 and our next different order comes at 1:16. These are observed timings. The comparison does not establish why the opponent responded. Hold near edge changes the accepted post but leaves sampled movement, casualties, control and the ending unchanged.

**In B, arrival is misleading.** With Place arrivals the new post is only 9.46 m away at issue. The formation already counts as arrived. Its army loses badly. Drive forward sends it toward a post 35.52 m away. The formation becomes unavailable before reaching it, yet the army wins with 226 fewer casualties than Combine arms. In the common 10.1 seconds the two closest approaches to the original post differ by less than a centimetre.

Both games come from the [registered series](../plan.md). These are the first two changed transfers in schedule order. They are teaching examples selected after seeing the outcomes. They provide no estimate of the advantage of switching tactics in general.

## What stays fixed

The Worker checks the order history through the pause, the report, the chosen General directive, accepted transfer and membership, the recipient's observation, prior state, menu, scores, normal memory update, simultaneous enemy orders and accepted orders of other commands. Only the receiving commander's legal choice is substituted. Subsequent decisions use the same trained policies with their own evolving observations. Targets, assigned methods, partners and other work for this command can change together. The engine, equipment, visibility, command budgets, learned parameters and ordinary games are untouched.

The additional ending starts from the same pause. Opening the menu again reuses the two original replays. Changing tactics requires one new ending. Private model inputs stay in the Worker. Every command carries a version, so stale controls cannot resubmit a vote. An independent [field comparison](https://github.com/edvaisman/BattleLab/blob/4c5f9d03143d260ab07fa0ba4ee89c53a16382b5/benchmarks/v3/standing-orders/contact/plan.md) supplies [A](00.json) and [B](02.json). The raw distances in these files cover the first 20 seconds or an earlier interruption. Compare approaches to the same point over the shorter shared interval. A different formation can be affected elsewhere after this review.

From the repository root, check both completed examples and all eight alternative endings against the player. The checker also rejects invalid, repeated and stale selections, verifies previous replay hashes and restores the original pause. The agreement check uses the other side on seed 56000003. There the General had already chosen to send the very same formation and the player can still try a different tactic. Run the browser check after a candidate build with the field desk enabled.

```sh
node --import tsx tools/field-lessons/desk/receiver-check.ts benchmarks/v3/standing-orders/receiver/00.json benchmarks/v3/standing-orders/receiver/02.json
node --import tsx tools/field-lessons/desk/receiver-agreement.ts
pnpm exec vitest run tests/v3-receiver-tactics.test.ts
node tools/field-lessons/desk/smoke.mjs --commander
```
