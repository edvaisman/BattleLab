# Additional checks after the main comparison

This is a follow-up prompted by the large gaps between the initial and trained policies and the identical openings within each layout. It is separate from the [original protocol](protocol.md). The main actor, engine and test split are frozen. There is no further model selection or deployment from these checks.

## Is a second training run likely to give the same result?

Keep all training games, batches, optimizer settings and the 40-update budget of the deployed checkpoint fixed. Vary only the random seed for initialization and action sampling. Compare the original run (173) and two independent starts (174 and 175). Do not screen new checkpoints. For every start, compare both the untrained actor and update 40 with the same Fair opponent using the same six-decimal export.

Use both controller seats of **24 new seeds starting at 21000000** on Market District, Salt Plain and wooded Long Orchard. Preserve the ordinary setup and team listing. Report each start separately, including negative results. Three starts provide a check on reproducibility and cannot establish a population estimate. The original start was selected using development games, so it has an advantage over the two unscreened runs.

## Does the reserve opening explain the wooded result?

Run release-only and reset-memory controls on the 100 wooded Long Orchard pairs already used for the main comparison. Label these comparisons exploratory because the layout was chosen after observing its score. Keep this evidence separate from the District controls specified before testing. The original benchmark remains unchanged.
