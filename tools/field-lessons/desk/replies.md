# Test a reply

This exercise starts from a pair of endings. You can ask a General or a commander to make one different choice on a later turn, then watch both armies adapt. You can also look at the information each leader used. The battle is computed on your device. No prerecorded ending or enemy position is used to advise a live player.

## Two ways to play

Use **New battle → Ridge vs Balanced**. Choose **Reinforce right** at 0:46, leave all three commanders on their trained choices, set **Next pause** to **Finish battle**, then **Send orders**. After the first ending choose **Compare with trained plan**. In **Test a reply** choose the previous attempt at 1:06 and **General · Keep orders**. Click **Play to the end**.

At 1:06 Balanced protected the right. Two spear formations received brace orders. The outriders' screening order is present either way. Keeping orders removes both brace assignments. The first change in formation positions was sampled at 1:06.25. Your army's first changed orders came at 1:36 and the first difference in the control clock at 2:01.40. You won the test, having suffered 301 fewer casualties and 93 fewer withdrawals. This isolates the General’s choice. Either spear assignment could matter, as could the way the two work together.

For the second exercise choose **Ridge vs Daring** and repeat the same two opening decisions. At 1:11 choose **General · Keep orders** in the previous attempt. The cavalry hold order disappears. Your 1:16 order stays exactly the same. Your next difference is at 1:31. The test changes the cost of the win. The two orders five seconds apart are insufficient evidence of a direct response.

Back in the two original attempts, revisit **1:16 · You · Previous**. Open **What influenced these orders?** Inspect the center commander's memory. Removing it in a copy leaves Reserve Spears bracing but shifts their target about 3 m. You can select the matching **Spread out** tactic. That tests the actual assignment with the original information and the usual memory update. It does not measure the value of memory across battles.

| Rival | One change during Reinforce right | Your score | Your casualties | Withdrawn | Finish |
| --- | --- | --- | ---: | ---: | --- |
| Balanced | None | 87–120 | 1,043 | 93 | 6:56.25 |
| Balanced | Rival keeps orders at 1:06 | 120–80 | 742 | 0 | 4:39.80 |
| Daring | None | 120–100 | 813 | 0 | 4:53.10 |
| Daring | Rival keeps orders at 1:11 | 120–92 | 750 | 0 | 4:57.35 |
| Daring | Our General keeps orders at 1:16 | 120–109 | 732 | 0 | 4:40.55 |
| Daring | Our center spreads at 1:16 | 120–111 | 750 | 0 | 4:43.95 |

All examples use Contested Ridge, Vermilion and seed 19000000. Scores use whole seconds of control. The examples extend Gemini Neon's Team 3 transfer trial. These are selected cases, separate from any evaluation for promoting a policy.

## What changes in the simulation

1. The worker records only the detached, filtered input that a leader actually receives, plus their prior command state. Record both sides' accepted work, including the issuer, partner, method and coordinates. When two games have finished from the same pause, find the first later difference in opposing work and the first still later difference in friendly work. Stop at the earlier ending. Omit reviews where every choice was forced.
2. For each available review in each ending, reconstruct the original plan. Require an exact match to the accepted work. Generate all single substitutions from the real legal menus. Changes to the General rebuild the tactical menus. Every delegated choice and memory update still belongs to its usual policy.
3. In a separate check, remove the latest sighting and its derived counts, messages individually and together, both sources together or learned memory at each level and slot. Each test uses a fresh copy. A changed plan may leave the assignments unchanged. A single available menu choice matching the changes can be selected for play. No altered observation enters that game. The tests show sensitivity to the removed information, without revealing thoughts or proving which choice is best.
4. For a full continuation, create a separate world from the original snapshot. Replay the player's choice. Replace exactly one later vote at the requested side, review and slot. Check its original and replacement options and the accepted assignments. Verify that no measured difference preceded the intervention and no simultaneous opposing assignment changed. Then compare through the shared horizon.
5. Return to the original pair to explore a different question. Any subsequent undo restores the original live review. The game never exports the raw inputs or the learned memory to the page. As in any local replay, a human who has seen an ending may remember it.

## Reproduce

Use the [ordinary build and field command checks](README.md#rebuild). The additional tests use the same checkout.

```sh
pnpm exec vitest run tests/v3-field-reply.test.ts tests/v3-command-desk.test.ts
node --import tsx tools/field-lessons/desk/reply-check.ts
node tools/field-lessons/desk/smoke.mjs --balanced
node tools/field-lessons/desk/smoke.mjs
```

The independent full games are part of [the Team 3 study](https://github.com/edvaisman/BattleLab/pull/151). The browser smoke uses Chromium and WebKit, including emulated touch and narrow viewports. Add `--software-raster` for Chromium software rendering on a CPU host, or set `V3_CHECK_DIST` to validate the exact staged directory. This does not check a physical handset or an authenticated embedded launch.
