# Comparing orders for archers who have spent their arrows

**Release note, 18 December.** This document records the original plan. The [evening comparison](evening.md) adds a separately saved demonstration of Hold and the ordinary game. The main game still uses v8. The remaining experimental policies stay offline.

Plan for the four optional movement comparisons, set on 18 December 2026 before running the press-entry version. The first reversed Ridge result and a small set of single-order tests motivated this comparison. Treat those battles as examples. The score does not have to stay the same.

Use the same 3,000-person authored battles as the main 320-start experiment. Compare the first seed of each map (indices 0–79, including the original examples), then the fourth (240–319, a separate check). Each group covers Ridge, Crossing, Valley and Steppe with every distinct pair of the five profiles in both directions. This is an exploratory test on those four terrain layouts. The second group checks whether the pattern repeats and is separate from Gemini's 182-series replication.

| Version | Response in the existing clear-space branch |
| --- | --- |
| Original | Use the order's support point, even when that moves the archers forward. |
| Hold | Prevent forward movement. Leave lateral travel and retreats alone. |
| Outside | Gemini’s 24165c6 also sends the formation center at least eight metres beyond the home edge of the circle. The engine still counts individual people. |
| Press entry | Apply Hold unless the group has an active secure order to push under a press directive and has yet to meet its ordinary local threshold. In that case it can move to its assigned support point. Reassess on subsequent movement decisions. |

Keep all players, orders, combat, scoring, ammunition, command capacity and access to information on the same rules. Change no trained weights. Each movement variant applies to both armies for the entire battle. Run the original game and Hold independently in the main experiment. Run the exact Outside patch separately for the first 80 starts and check those results against the integrated option.

## Measurements

1. Compare surviving archers, other troops, control and people on the objective at the earliest finish among the four versions. This prevents a faster finish from masquerading as better protection. Also record each version at its own finish, including draws, time limits and changes in either direction.
2. At the first changed destination between Hold and Press entry, check the original order and verify both sides still have identical command decisions. Track the same archers in both versions for up to 20 seconds while the same order remains active in both. Use a fixed target based on the active people before the decision. Count entries, casualties and change in control margin over that shared interval. Selecting the first difference limits this comparison to actual opportunities. If several groups change at once, record all their IDs and follow the lowest ID. This compares whole rules, so it cannot isolate a single formation.
3. Keep the separate single-order comparison on all 320 starts, including opportunities where no movement changes. It selects the first fresh qualifying order before checking whether the rule would fire. This is the intervention that isolates one group. Do not treat the branches as independent observations or combine their win counts with the main comparison.
4. Judge the movement alternatives by how well units carry out legitimate orders, how many soldiers they expose, and whether the battle progresses. Do not reward a preferred General, require winner preservation, or assign artificial penalties to legal occupation of the objective. Keep every alternative out of the live game during the study.

## Follow-up on orders that have already been fulfilled

We observed a failure in one of the first Valley examples before adding this exploratory comparison. A formation had already met its target when the order was issued. It later fell below the threshold and repeatedly advanced under the old order. Keep the four original comparisons unchanged.

Compare Press entry with a fifth, separate rule on the same 160 starts. When a group meets the movement threshold under a push, record the tick that identifies that assignment. Keep the ordinary protection for the remainder of that push. A different order is eligible again. The offline observer reads the formation’s current assignment, strength and own headcount after each step. It uses no enemy data. The record is local to a single uninterrupted test. It is absent from game saves.

For each first changed destination, require the same assignment under both rules. Follow that order for up to 20 seconds. Compare casualties, presence and control. Include outcomes even if they disagree with the Valley example. Report the fourth seed separately. The result can suggest a next change but cannot qualify a saved game or a live release.
