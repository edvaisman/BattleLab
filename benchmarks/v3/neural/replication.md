# Additional checks after the main comparison

This is a follow-up prompted by the large gaps between the initial and trained policies and the identical openings within each layout. It is separate from the [original protocol](protocol.md). The main actor, engine and test split are frozen. There is no further model selection or deployment from these checks.

## Is a second training run likely to give the same result?

Keep all training games, batches, optimizer settings and the 40-update budget of the deployed checkpoint fixed. Vary only the random seed for initialization and action sampling. Compare the original run (173) and two other starts (174 and 175). Do not screen new checkpoints. For every start, compare both the untrained actor and update 40 with the same Fair opponent using the same six-decimal export.

Use both controller seats of **24 new seeds starting at 21000000** on Market District, Salt Plain and wooded Long Orchard. Preserve the ordinary setup and team listing. Report each start separately, including negative results. Three starts provide a check on reproducibility and cannot establish a population estimate. The original start was selected using development games, so it has an advantage over the two unscreened runs.

The initialization seeds differ. Each run uses the same training worlds in the same order. The sampler keys draws by the sum of the initialization seed and the game index, then by side. Thus a given game has a different stream in each run, but adjacent runs reuse streams on different games. Treat the three runs as a sensitivity check.

## Does the reserve opening explain the wooded result?

Run release-only and reset-memory controls on the 100 wooded Long Orchard pairs already used for the main comparison. Label these comparisons exploratory because the layout was chosen after observing its score. Keep this evidence separate from the District controls specified before testing. The original benchmark remains unchanged.

## What if the deterministic General sees the entire board?

As a secondary comparison, replace only the Fair opponent with the existing Full board General. Keep the five original layouts and the same 100 paired world seeds per layout. This means 1,000 additional games starting at seed 20000000. Run the frozen update-40 actor through the same reports-only interface and hold both army listings fixed. The deterministic opponent now sees additional information. Keep these results separate from the comparison with equal information. Record the difference between neural scores against Fair and against Full board, paired on layout, world and seat. Do not select a new actor.

```sh
pnpm v3:neural:evaluate --run full --out tmp/secondary --workers 4
```

## Can Neural beat the opening rule directly?

The existing controls ask how each player performs against Fair. A direct game asks a different question. In this exploratory test, pit update 40 against the deterministic release-only rule on Market District and wooded Long Orchard. Both can issue the same initial reserve release. Only Neural can subsequently change the General's assignments. Keep the frozen actor and ordinary in-game rules. Exchange players for both seats with the same listing on **100 fresh seeds per map starting at 22000000**. Use official W–D–L, a half point per draw and a paired 95% interval separately for each map. Do not combine these games with the results against Fair, the training restarts or #111's development seeds.

Check both starting seats against a copy using the release rule at tick 20. Compare the accepted recipients and goals, then check that the simple player issues exactly those orders and no more. Report any opening mismatch. The offline sampler returns the ordinary greedy result for Neural and the fixed rule for its opponent. The rule ranks the release plan first at tick 20 and keep first thereafter, independent of the learned weights. The shared engine still moves the groups, fights and scores the game.

```sh
pnpm v3:neural:evaluate --run direct --out tmp/head-to-head --workers 4 --check-openings
pnpm v3:neural:evaluate --check-openings
```

The first command replays the head-to-head comparison into a new directory. The second verifies the published runs, including a fresh check of the openings. See [results by side](README.md#can-neural-beat-the-opening-rule-directly).

## Results on the two additional starts

The selected model's District score reproduced on fresh game seeds. Changing the **training seed** had a much larger effect. Neither of the other starts learned the same opening by update 40. Keep the selected model fixed for testing. These results give no assurance that rerunning training from another initialization will produce another 81% General.

Each cell shows wins, draws and losses in 48 games against Fair. The change in score is in percentage points, with a paired 95% interval that resamples the 24 world seeds. Those intervals describe variability across worlds within one run. They do not measure uncertainty over training runs.

| Start | Game | Before training | Update 40 | Score change (95% interval) | Initial → trained opening |
| --- | --- | ---: | ---: | ---: | --- |
| 173 | Market District | 22–0–26 | 39–0–9 | +35.4 (+16.7 to +52.1) | Center → release |
| 173 | Salt Plain | 9–0–39 | 30–0–18 | +43.8 (+31.3 to +56.3) | Center → keep |
| 173 | Long Orchard, wooded | 7–0–41 | 44–1–3 | +78.1 (+66.7 to +88.5) | Center → release |
| 174 | Market District | 13–0–35 | 28–0–20 | +31.3 (+12.5 to +50.0) | Keep → keep |
| 174 | Salt Plain | 22–0–26 | 26–0–22 | +8.3 (−8.3 to +25.0) | Keep → keep |
| 174 | Long Orchard, wooded | 20–0–28 | 28–0–20 | +16.7 (−4.2 to +37.5) | Keep → keep |
| 175 | Market District | 31–0–17 | 25–0–23 | −12.5 (−25.0 to 0) | Align → keep |
| 175 | Salt Plain | 12–0–36 | 30–0–18 | +37.5 (+22.9 to +52.1) | Center → keep |
| 175 | Long Orchard, wooded | 20–0–28 | 19–0–29 | −2.1 (−16.7 to +12.5) | Center → keep |

All 48 games used the listed first plan ID per model and map. Align has two possible edges. The recorded plan ID alone cannot distinguish them. The original model also benefited from the development selection process. Starts 174 and 175 used the same number of updates without that screening. The two new runs used 1,920 self-play games each, bringing the total across the three trajectories to 8,640 games. The exact repeat and resume checks are excluded from that count.

## Wooded opening and memory checks

On the original 100 world seeds, releasing the one reserve and holding orders won 170 of 200 against Fair. The deployed policy won 171. The command sequence changed in all 200 games. Fourteen losses became wins and 13 wins became losses. The difference was +0.5 percentage points, with a paired 95% interval of −4 to +5. Resetting memory affected orders in two games and no winners. This shares the District pattern. A simple opening accounts for most of the observed advantage against Fair.

The [per-seed data](replication.jsonl) cover all 1,264 supplemental games, with [aggregates and model hashes](replication.json), plus the training ledgers for [174](ledger-174.json) and [175](ledger-175.json). Run `pnpm v3:neural:replicate` to check the archived rows and ledgers.

## Reproduction

Complete the 100-update training run in `tmp/mixed` using the [training guide](../../../tools/neural/README.md). For the additional runs use the same interpreter and mixed curriculum.

```sh
tmp/trainer/bin/python -B tools/neural/train.py --seed 174 --out tmp/rep-174 --batch 48 --steps 40 --workers 2
tmp/trainer/bin/python -B tools/neural/train.py --seed 175 --out tmp/rep-175 --batch 48 --steps 40 --workers 2
pnpm v3:neural:replicate --runs tmp --out tmp/extra --workers 4
pnpm v3:neural:replicate --out tmp/extra
```

The command checks all three training logs, freezes the six actors and runs 1,264 games. The result directory includes the frozen files, ledgers and raw rows for each comparison. The combined report uses 632 matched pairs. The opening and memory differences subtract each control score from the deployed actor's score on the original matched seeds. Each training difference subtracts the initialization score from that run's update 40 score on the new matched seeds.

## After the same opening, how does Neural compare with active Fair?

This exploratory follow-up separates later decisions from the first reserve release. Freeze the actor, engine and maps before running. Use 100 fresh seeds starting at 23000000 on each of Market District and wooded Long Orchard. Exchange controllers under the usual fixed team listing. Keep these 400 games separate from the original comparison with Fair, the comparison to the fixed rule, and #115's development cases.

Start both sides with the ordinary deployed actor. Require the same complete tick-20 snapshot in both arrangements, including both recurrent states, orders, random state and all positions. Verify the opening released every eligible reserve through ordinary dispatch. Immediately after that tick, have one side use the existing Fair General. Clear just that side's neural-only fields and preserve shared review counts, expectations, commands and field state. The first subsequent review occurs at tick 120. Assert the correct controller and reports-only view on every review. Include the opening orders in the totals.

Use the official match result with a half point per draw. Report paired intervals, results by seat and accepted orders separately on each layout. Neither side may sample or use Full board. Both continue to use their own proposal sets. This compares the complete controllers after the opener and cannot distinguish better proposals from better ranking. The switch is offline only. Do not represent it as a portable game or a setting in the application.

```sh
pnpm v3:neural:evaluate --run continuation --out tmp/continuation --workers 4 --check-openings
```

## How much does a fixed release followed by Fair achieve against ordinary Fair?

The switch experiment above found that active Fair beat Neural on Market District once both sides released reserves. This motivates one further **exploratory comparison on already examined worlds**. Test a fixed release followed by the ordinary Fair planner against an unmodified Fair General. It is an offline control. It uses no learned scores, hidden information or sampling.

Reuse the 100 original paired seeds starting at 20000000 on each of Market District and wooded Long Orchard. These 400 games let us compare the same side against the same opponent under three alternatives. One uses the selected actor from the start. One releases reserves and then keeps. The new one selects a release by plan ID for the first review only and then passes the existing expectations, locks and executed assignments to active Fair. Only this side gets the opening intervention. Both use Fair at all later reviews. Independently verify that the first review matches the trained player's orders, destinations, plans and field state, apart from its private ranking and memory. Verify the opponent's first review in full.

Report W–D–L by seat and map and the paired difference in score between Neural and that rule. Resample entire world seeds for the interval. This is a comparison with one specified rule on two selected games. There is no further training, model selection, game setting or automatic change of default.

```sh
pnpm v3:neural:evaluate --run assisted --out tmp/assisted --workers 4 --check-openings
```

For a full rerun use `--run all` instead of `--run assisted` with a fresh destination. Evaluating the recorded rows without `--run` uses the saved Fair baseline to report paired differences. The opening check compares both candidates' complete game states after normalizing the acting side's scores, score explanation, alternative, model marker and hidden state. Accepted orders, goals, expected claims and the opponent record must match without normalization.
