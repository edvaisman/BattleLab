# Predicting what an order changes

Can an offline value model identify useful alternatives to the deployed commander's choice using only what that commander knows? The goal is a prediction before the order. Full battlefield outcomes supply training labels. No live simulation state is advanced to score a candidate. Each actual battle still runs in the same engine.

## Source and separation

Use the [three rounds](../README.md) of already completed single-commander interventions, with candidate features regenerated or read from the original collection. Check them against the sealed ledger before fitting. All options on a menu share one vote, observation history and starting world. They differ at a single review. Every continuation plays freely with its original frozen policies. Outcome differences include later effects of that change.

Only legal commander input enters the model. Use the 32 context values, rows of 40 formation features and 56 candidate features from the engine, plus the commander's own 24 prior memory values. No scenario, seed, side label, opposing identity, previous model score, outcome or hidden map features. The arms predict terminal match score (1, ½, 0), normalized control margin and fielded-strength margin. Compare within a menu using the same utility as the earlier experiment, score plus 0.25 × control plus 0.1 × strength. Weight menus equally. Predict both absolute outcomes and differences between alternatives. Do not use a tick's incremental reward.

From all three rounds fit only the three ordinary small boards with seed offsets 0–63 (3,054 menus). Use 64–79 (751) to choose the pass and capacity. Reserve 80–95 (753) for a retrospective check and set aside all 144 District, Ridge and Valley menus for transfer. Keep both seats of the same seed together. Require zero identical input hashes across sets. These are existing training records in an adaptive collection process. Only the new game blocks below provide a fresh test.

## Capacity, controls and selection

Fit fresh models, widths 56, 138, 304 and 536, with the same data and maximum 16 passes. Mask padding. Let each proposed order attend to formation features. Give all alternatives the same scoring function with a pooled menu summary. Preserve the original commander and its private recurrence. Use training seed 53109 for each width. For each width choose the pass with lowest validation squared error on within-menu utility differences. Choose the width with the lowest such error, with ties to the smaller model. Use an independent shuffled-arm negative control at the smallest size, a smaller model without previous state, a mean prediction that sees no candidate differences, and the recorded choice. Check that group and candidate permutations cannot change mapped predictions. Verify exported numerical predictions and actual rankings against independent TypeScript inference.

Before fresh play, freeze the winning checkpoint even if the smaller models or recorded decisions already look better. Compare with zero, 0.05 and 0.15 minimum predicted improvement on retrospective menus. The primary rule is fixed at 0.05 regardless of that comparison. Retain the original if the predicted improvement is smaller. Bypass the value model on forced moves. Apply only to the commander. Its proposal must already exist. Keep the General, budgets, units, legal observations, combat and opponents fixed.

## Fresh games

Use the same six small-board and opponent combinations and the same ordering as the original field-credit test. Start at 53,020,000 and add 1,000 per combination. Run offsets 0–119 in both seats, 1,440 starts per team. Compare the deployed team, the same team with a scripted commander, the selected model on every eligible menu, and the selected model limited to the first change per battle. This last comparison measures downstream interference when recommendations accumulate. Require deterministic no-change cases and score every ending. Use the original command hierarchy. Do not run the training policy on the rival.

The primary measure is the difference in match score between every-change and deployed. Report changes by seat, board and opponent and a 95% percentile interval with 10,000 stratified resamples of seat pairs and bootstrap seed 53110. Compare assignments, casualties, authority and timing. Use the transfer fixtures on coordinates starting at 53,030,000, with scripted mirrored Four Bells and wooded Orchard, a common handoff on Market District, and the same opponents on Ridge, Valley and Crossing as the earlier trial. Use the deployed and every-change teams on transfer. Count every battle even if no eligible choice occurs.

No automatic promotion. An accurate prediction about one decision can be a poor policy when repeated. Check failures at the order level before considering any change in the game.
