# Can a commander carry out a change of intent?

In the first two training ledgers, just 4 of 3,120 sampled decisions with alternatives followed an explicit press instruction. There were 2,133 instructions to protect. Those counts reflect the sampling rule and our earlier choices. They exclude reviews with no eligible commander. They cannot tell us how often a General had an opportunity to press, or whether pressing would have helped.

This follow-up uses only the deployed neural-v2 pair. It is separate from model selection, evaluation and transfer. Keep the original schedule and the final weights frozen. Do not train on these games.

## Measure availability, preference and execution separately

1. Count the deployed General's actual reviews across the natural game. Among multi-option reviews count offers of a press, offers of both press and protect for at least one shared sector, the instruction taken and the chosen sector. Count first reviews separately from later ones. Check that one-option reviews never hide a press opportunity. Subdivide by field and opponent.
2. At the **first** review at or after tick 120 where the General actually selects press or protect and can legally request the other for the same commander, save the pre-review world. Both plans must leave membership intact. Keep ineligible games.
3. Replay the original and the other stance from the exact same world. Require the original final digest and orders to match. Check identical inputs, scores and next General memory before changing the chosen index. Both sides keep all budgets, local options, legal observation boundaries and the same trained policies throughout. Check other commanders' work, the enemy's accepted orders and both rosters at issue time. Any subsequent response is part of the effect.
4. Compare the field commander's new accepted work, including actual partner, target and method. Track the assigned formations' first different motion and any change in their objective presence before the next review. Forwards is measured along the army's approach to the objective, toward the opposite side of the field. Record the displacement of the same roster over that interval, plus changes in control, losses and outcomes to the official finish. A movement change need not improve the result. A commander may use the same tactic for two missions.
5. Report both the benefits and costs of requesting a press instead of protection, and separately the effect of changing the General's own decision. These are exploratory checks on the first comparable opportunity per game, with both seats retained. No policy is tuned on the outcomes.

## Fixed schedule

Use the same setup and opponents as the field experiment. Start at 35,000,000 and add 1,000 per matchup in this order. On North Market, Salt Plain and Four Bells play the scripted hierarchy and neural-v2, 24 pairs per matchup. On common-release District play Fair for 8 pairs. Play 6 pairs on live Ridge against Daring and 6 on live Wooded Valley against Balanced. This is 328 starts, including 72 v2 mirror pairs whose original outcomes must agree. Keep these distinct from the 33 and 34 million series for qualification.
