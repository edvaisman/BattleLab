# Can a bigger network predict which order will win?

**Keep the deployed team.** On 1,440 fresh starts this forecast improved 13 results, hurt 13 and left 1,414 unchanged. It mostly rewrote one type of opening order on one map. Increasing capacity to 3.25 million parameters did not improve its tuning error. These are offline estimates alongside the same frozen General and commander.

## What we tested

The [plan](plan.md) fixed the data split, selection rule and evaluation before fitting. The inputs are 32 legal context values, the commander's 24 private memory values, 40 features per member and 56 per alternative. The attention network compares actions using the same weights for every option. Opposing records and true ending scores appear only in supervision. It estimates final score, normalized control margin and relative surviving field strength. The intervention threshold of 0.05 is measured in their weighted sum, not win probability.

Each of the 3,054 fitting menus came from playing all of a commander's alternatives, with only that one choice changed. All options for the same seed stay together. No identical feature set crosses splits. The 751 tuning menus chose the checkpoint. The 753 retrospective and 144 transfer menus came from the same earlier project and are descriptive. Fresh match results below are separate.

| Forecaster | Parameters | Selected pass of 16 | Squared error on differences, tuning |
| --- | ---: | ---: | ---: |
| Width 56 | 43,627 | 1 | 0.166720 |
| Width 138 | 231,981 | 1 | 0.166959 |
| Width 304 | 1,066,131 | 4 | 0.167060 |
| Width 536 | 3,247,627 | 4 | 0.166831 |
| Small, prior memory zeroed | 43,627 | 1 | 0.166751 |
| Small, outcomes shuffled within each training menu | 43,627 | 1 | 0.166150 |
| Predict equal value for every choice | 0 | — | 0.166302 |

Both simple controls beat the best eligible model at predicting differences. The selected model agreed with 50.87% of non-tied pairs on the retrospective set, averaging within each informative menu first. The experiment therefore provides little evidence of useful prediction. The [TypeScript reader](parity.json) and PyTorch nevertheless made identical intervention decisions on 1,648 menus and ordered all 6,156 comparisons alike. Largest output discrepancy was below 0.00000017. Reversing the member and option order preserved predictions.

## Changing orders in 5,760 fresh games

Each team played both seats on North Market, Salt Plain and Four Bells against the scripted chain and the deployed neural team. The commander's General, legal choices, budgets, opponent, starting units and combat rules stay fixed within a comparison. Draws earn half. Intervals resample whole seat pairs within each matchup.

| Commander under the deployed General | W–D–L | Changed accepted work vs deployed | Total own losses | Score difference in percentage points, 95% interval |
| --- | ---: | ---: | ---: | ---: |
| Deployed | 775–1–664 | 0 | 38,757 | reference |
| Scripted | 618–3–819 | 1,440 | 41,849 | −10.83 [−13.44, −8.16] |
| Forecast at every eligible decision | 774–2–664 | 480 | 38,753 | −0.035 [−0.694, +0.660] |
| Forecast until the first override | 777–1–662 | 480 | 38,768 | +0.139 [−0.208, +0.556] |

The scripted comparison replaces only field command. It does not test the complete scripted hierarchy. The two forecast variants match the deployed team exactly when they make no change. The single intervention helped five starts and hurt three. Subsequent changes helped ten and hurt twelve relative to the single intervention. The full [paired ledger](primary/result.json) includes seat scores, map and rival results, official endings, losses and order counts.

## What triggered 1,440 opening changes?

Replaying all 3,840 eligible opening votes showed that the model agreed with the deployed commander on both North Market and Salt Plain. On every Four Bells start it changed **three** one-formation assignments at one second. Those 1,440 changes account for 98.4% of all 1,463 interventions. On each it replaced a wing sweep with a push to secure the objective. The commanded coordinates, post and partner were identical.

[Inspecting the four changed input columns](primary/opening.json) shows why the model kept doing this. The two tactic indicators and two execution-method indicators were the only differences. Its estimated advantage averaged 0.050657, barely above threshold. Swapping only the tactic indicators reversed the preference every time. Averaging the effect of removing feature groups in every order assigned 0.029457 to tactic, 0.021200 to method and zero to other features. These artificial inputs measure sensitivity inside the predictor. The battle branches used real orders.

## Transfer to six other matchups

**The forecast lost eleven net games on Market District.** In 400 paired starts it won 285 times against 296 for the original commander. All 25 changed outcomes came from just two matchups. These transfer matches were held apart from the main test. The larger battles each have just eight pairs of seats, with few opportunities for this estimator to intervene.

| Field | Opponent | Starts | Original wins | Forecast wins | Gained / lost | Orders changed in | Change in own casualties |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Mirrored Four Bells | Scripted hierarchy | 128 | 72 | 72 | 2 / 2 | 128 | +24 |
| Wooded Long Orchard | Scripted hierarchy | 128 | 124 | 124 | 0 / 0 | 0 | 0 |
| Market District | Fair | 96 | 72 | 61 | 5 / 16 | 96 | +2,498 |
| Contested Ridge | Daring | 16 | 9 | 9 | 0 / 0 | 1 | +6 |
| Wooded Valley | Balanced | 16 | 11 | 11 | 0 / 0 | 1 | 0 |
| Mixed Crossing | Disciplined | 16 | 8 | 8 | 0 / 0 | 0 | 0 |

On Market District **all 173 interventions chose Combine**. Every first intervention replaced Sweep. In 95 starts that occurred at 26 seconds under Protect. In one it occurred at 41 seconds under Continue. There were 51 starts with a single change and 45 with further changes. We replayed all 96 from the same opening with only the first substitution. The [transfer results](transfer/result.json) include both seats, every official ending and model usage. No experimental prediction changes ordinary play.

The [next experiment](../missions/plan.md) removes the proposed tactic name, joins each proposed order to its actual recipient, predicts what happens over five and thirty seconds, and allows only one intervention per army per thirty seconds.

## What the first change cost on Market District

[All 96 starts](district/result.json) against Fair used the same opening reserve handoff. Holding the first change fixed and letting the ordinary team resume separated its effect from later substitutions. The first change cost **nine net wins**. The commander changed an accepted order history on every start. In the 51 starts without a second change, both intervention runs matched exactly on gameplay.

| Decisions overridden | Won / lost | Seat 0 / 1 wins | Gains / losses vs prior row | Additional casualties vs prior row | Mean change in control margin |
|---|---|---|---|---:|---:|
| None | 72 / 24 | 34 / 38 | — | — | — |
| First only | 63 / 33 | 26 / 37 | 7 / 16 | +2,429 | −55.84 s |
| All | 61 / 35 | 25 / 36 | 1 / 3 | +69 | −1.23 s |

The first change cost 9.38 percentage points [−18.75, −1.04]. The remaining changes together cost 2.08 [−6.25, +2.08]. These descriptive 95% intervals resample the 48 seeds as pairs. We chose the question after seeing this field in the transfer test. The estimates are conditional on this forecast, its threshold and these starts.

On **53,032,000** both seats had the first commander switch from Sweep to Combine at 26 seconds. Seat 0 turned a win into a loss with 734 casualties instead of 549. Seat 1 turned a loss into a win with 757 instead of 799. Later changes kept those results. This evidence argues against a blanket instruction to pair up. The [formation study](../missions/plan.md) gives the model the actual work assigned to each formation and tests it on new starts.

## Reproduce

Run from the repository root with project dependencies installed, Python 3.12.14, NumPy 2.3.5 and PyTorch 2.9.1 CPU. All code here is analysis-only. Use a new scratch directory.

```sh
export PYTHONPATH=tools/command-chain OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
python -m forecast.source
python -m forecast.score /tmp/battlelab-forecast
python -m forecast.play
python -m forecast.district
node --import tsx tools/command-chain/forecast/opening.ts
python -m unittest forecast.test_forecast
```

To refit every model and replay from scratch use `python -m forecast.train /tmp/battlelab-forecast`, then `python -m forecast.score /tmp/battlelab-forecast --archive`, `python -m forecast.play --run /tmp/battlelab-forecast --workers 3` and `python -m forecast.district --run /tmp/battlelab-forecast/district --workers 2`. The machine-readable evidence includes [selection](selection.json), [checkpoint](checkpoint.json) and [retrospective scores](scores.json). Changing the numerical environment can change the fit.
