# Does practice from both sides change the commander's choices?

The Team 4 training script cycles over four boards. It takes the learner's seat from the lowest bit of the same game index and chooses a rival using the next bit. That couples Salt Plain to seat A against the scripted chain, North Market to B against the scripted chain, Four Bells to A against the deployed neural team and Courtyard to B against the deployed neural team. These are 48 games per board in each fit, with no other combination on that board. This is a limit on coverage. Each of the three treatments had the same schedule.

## Before running the comparison

Rebuild all three submitted 12-update commanders and check their published training results. Freeze the General for every trial. The original commander will start every fit. Keep the same released opponent, legal menu, reports, plays per update, runner, memory, Adam settings and sampled-action generator as the supplied procedure. If numerical differences prevent an exact reproduction, identify them before interpreting results.

Fit three independent blocks, starting at 19,250,000 (submitted), 53,050,000 and 53,051,000. Use 12 updates × 16 battles per fit, three reward methods, and two schedules on the same starts. That makes 18 fits, including the three replays. Use interval credit as the historical control, decision credit as the corrected treatment, and only the terminal result as a second control. Do not choose a checkpoint. Use update 12 of each.

For the original schedule retain the supplied index arithmetic. For balanced practice use the four visits per board within each batch. Use all four combinations of learner seat and rival exactly once. Rotate which visit gets the original combination by update number. Keep the board and world seed of every game, and keep the sampler seed formula, which includes the learner's seat. Verify the seat × opponent counts in every batch. Compare the first batch before any learning. Require identical choices, inputs, endings and first-update training data across reward treatments, except reward fields and returns. Across schedules compare the four unchanged visits. Keep no-decision games in the accounting.

## Fresh test

Use 53,060,000 plus 1,000 per board in the order Salt Plain, North Market, Four Bells and Courtyard. For each board, use 40 starts, both candidate seats, against the scripted command chain and released neural-v2. The same world and opponent are used for both seats. This is 640 games per team, including the unmodified team, or 12,160 games in all. No training result changes the test. Check the two unmodified mirrors. Keep all ties and official time limits. Count wins as 1, draws as ½ and losses as 0.

The primary contrast is balanced minus original practice under **decision** credit, averaged across the three paired fits. Report each fit separately. Resample 40 whole starting seeds within each board, keeping both seats, rivals and all three training blocks together. Report the central 95% percentile interval from 10,000 samples, random seed 53060. This interval describes starts given the three fits. Three fits do not characterize all training randomness.

Report the combinations excluded by the original schedule separately from the ones used. Compare all three reward methods, the deployed team, accepted work, losses, terminal scores and game duration. Keep exploratory differences separate from the primary estimate. No changes to the live game or promotion.
