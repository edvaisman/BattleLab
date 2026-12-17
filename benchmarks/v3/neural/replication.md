# Additional checks after the main comparison

This is a follow-up prompted by the large gaps between the initial and trained policies and the identical openings within each layout. It is separate from the [original protocol](protocol.md). The main actor, engine and test split are frozen. There is no further model selection or deployment from these checks.

## Is a second training run likely to give the same result?

Keep all training games, batches, optimizer settings and the 40-update budget of the deployed checkpoint fixed. Vary only the random seed for initialization and action sampling. Compare the original run (173) and two independent starts (174 and 175). Do not screen new checkpoints. For every start, compare both the untrained actor and update 40 with the same Fair opponent using the same six-decimal export.

Use both controller seats of **24 new seeds starting at 21000000** on Market District, Salt Plain and wooded Long Orchard. Preserve the ordinary setup and team listing. Report each start separately, including negative results. Three starts provide a check on reproducibility and cannot establish a population estimate. The original start was selected using development games, so it has an advantage over the two unscreened runs.

The initialization seeds differ. Each run uses the same training worlds in the same order. The sampler keys draws by the sum of the initialization seed and the game index, then by side. Thus a given game has a different stream in each run, but adjacent runs reuse streams on different games. Treat the three runs as a sensitivity check.

## Does the reserve opening explain the wooded result?

Run release-only and reset-memory controls on the 100 wooded Long Orchard pairs already used for the main comparison. Label these comparisons exploratory because the layout was chosen after observing its score. Keep this evidence separate from the District controls specified before testing. The original benchmark remains unchanged.

## What if the deterministic General sees the entire board?

As a secondary comparison, replace only the Fair opponent with the existing Full board General. Keep the five original layouts and the same 100 paired world seeds per layout. This means 1,000 additional games starting at seed 20000000. Run the frozen update-40 actor through the same reports-only interface and hold both army listings fixed. The deterministic opponent now sees additional information. Keep these results separate from the comparison with equal information. Record the difference between neural scores against Fair and against Full board, paired on layout, world and seat. Do not select a new actor.

```sh
pnpm v3:neural:evaluate --run full --out tmp/secondary --workers 4
```

## Reproduction

Complete the 100-update training run in `tmp/mixed` using the [training guide](../../../tools/neural/README.md). For the additional runs use the same interpreter and mixed curriculum.

```sh
tmp/trainer/bin/python -B tools/neural/train.py --seed 174 --out tmp/rep-174 --batch 48 --steps 40 --workers 2
tmp/trainer/bin/python -B tools/neural/train.py --seed 175 --out tmp/rep-175 --batch 48 --steps 40 --workers 2
pnpm v3:neural:replicate --runs tmp --out tmp/extra --workers 4
pnpm v3:neural:replicate --out tmp/extra
```

The command checks all three training logs, freezes the six actors and runs 1,264 games. The result directory includes the frozen files, ledgers and raw rows for each comparison. The combined report uses 632 matched pairs. The opening and memory differences subtract each control score from the deployed actor's score on the original matched seeds. Each training difference subtracts the initialization score from that run's update 40 score on the new matched seeds.
