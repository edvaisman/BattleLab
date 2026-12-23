# One archer post, two very different outcomes

[Play Contested Ridge](https://battlelab-v3-playtest.edvaisman.chatgpt.site/desk.html?field=v3_contested_ridge&side=0&start=920&seed=19000002&rival=daring-v1). Leave the recommendations alone, choose **Finish battle** and send. Open **What did memory change?**, select **1:26 · Left commander** and choose **Try Spread out**. Compare with [Wooded Valley](https://battlelab-v3-playtest.edvaisman.chatgpt.site/desk.html?field=v4_wooded_valley&side=1&start=720&seed=19010002&rival=balanced-v1) where you reinforce left at 0:41 and revisit the left commander at 1:36.

Both commanders switch between the same two legal choices. In each, the only changed assignment is for 150 foot archers to cover from a post **96 cm farther left**. Both games preserve the real recurrent update, equipment, troop abilities and legal information. A second independent continuation recovers each original ending. These examples came from [the memory study](https://github.com/edvaisman/BattleLab/blob/4e1d6b2720b7c446636fa063f3838f05f72c64a7/benchmarks/v3/titan-trial/neon-field/memory-results.md). They are excluded from [the prospective test](plan.md).

## Why it mattered on the Ridge

The Left Archers are linked to the Left Spears in both runs. The local order is to support that line. The [support routine](../../../../packages/simulation-core/src/v3/support.ts) places a firing position at a working distance behind the moving spears, using the order's lateral position within a 12 m limit. The archers can occupy that position even though their nominal destination lies farther behind the line. Read [the two trajectories](ridge.json) from the same initial world.

| Clock | First measurable differences |
| --- | --- |
| 1:26 | The narrow post is at x = −32.53 m. The wider post is at x = −33.49 m. Both posts have z = 48.64 m. The actual local destination in each case uses the order's x position but z = 36.50 m behind the spears. The formation anchors already differ. |
| 1:26.10 | The wider formation has expended 1,038 shots since the start. The narrow formation has expended 1,037. |
| 1:26.25 | First five-tick position sample that differs. The archer centers are about 17 cm apart. |
| 1:27.45 | The opposing Left Spears have 170 people left against the narrower post and 171 against the wider one. At this instant the two archer groups have both fired 1,070 shots. |
| 1:31 | The narrower formation has now fired 20 more shots in total. |
| 1:46 | First different opposing assignment. Both commanders also replace the tested order at this review. |
| 1:51 | First difference in later friendly assignments. |
| 2:17.25 | The opponent's accumulated control differs for the first time. |

Hold near edge wins 120–105.85 with 912 casualties. Spread out loses 61.90–120 with 1,010 casualties. We can trace an intervention through different support positions, firing times, losses and later decisions. These runs do not isolate a particular arrow as the cause of the outcome.

## Why it did so little in the Valley

[The Valley archers](valley.json) have no partner in either game. They use the same clear line to a visible position at (−36.72, −21.80) m, regardless of the new post. Both assignments are replaced 20 seconds later. There is no difference in their recorded movement legs, any formation's anchor, sampled centers, shots spent, numbers alive, follow-up orders, opponent assignments or control. Both lose 115.65–120 with 973 casualties. The changed order remains in the records, so the entire internal states are distinguishable.

## Reproduction

```sh
node --import tsx tools/field-lessons/desk/memory-opponents.ts
node --import tsx tools/field-lessons/desk/spacing/examples.ts benchmarks/v3/standing-orders/archers
node --import tsx tools/field-lessons/desk/spacing/run.ts /tmp/archer-posts
python3 -B tools/field-lessons/desk/spacing/verify.py --partial /tmp/archer-posts
```

The first command also checks the opposite direction against [Balanced on the same Ridge seed](https://battlelab-v3-playtest.edvaisman.chatgpt.site/desk.html?field=v3_contested_ridge&side=0&start=920&seed=19000002&rival=balanced-v1). Keep the recommendations, finish and test Continue with the left commander at 1:31. This changes a different assignment and reverses a loss into a win.

The independent observer runs on the unmodified simulation. It reads the accepted work and existing movement leg without calling a planner. For original runs repeated from a saved review, the raw state and trajectory receipts must match exactly. The direct game also stores separate model IDs on the two seats, while the exercise stores its common adapter ID on both. The unadjusted hashes in the first native control therefore differ. We check the two expected IDs and normalize only those two labels on a detached copy. Everything else in the state digest must then agree, and the real native world must still have its original digest. Both receipts are recorded.

A frame index identifies a formation for counts of shots or lives, an army for control, and a flattened series of alternating x and z coordinates for centers and anchors. Times use 20 ticks per second. Centers are sampled every five ticks, the other physical counters every tick. First differences stop at the shorter of the two games. The later movements and endings follow the ordinary policies. The supplementary field test records all eligible and ineligible starts in fixed order.
