# Early reward-timing checks

The [protocol](plan.md) fixes update 100 as the comparison. These two earlier checkpoints use the first 40 seeds per matchup, a subset of the later test starts. They explain behavior. Neither can select the final model.

The 48-game [first batch](boundaries.json) matched before training on every action, visible input, legal menu, recurrent update, accepted order and ending. Moving the reward boundary changed the credit for 746 of 1,226 General decisions and 782 of 1,131 commander decisions. It also removed pre-choice credit in 16 army and 48 commander streams. Both arms train both sides. Later actions and opponents can diverge as the networks learn.

| Update | Credit | Games | W–D–L | Side A / B points | Accepted work | Troops lost |
|---|---|---:|---:|---:|---:|---:|
| 20 | Interval | 480 | 265–0–215 | 50.4 / 60.0% | 5,087 | 12,558 |
| 20 | Decision | 480 | 271–1–208 | 49.4 / 63.8% | 4,154 | 12,846 |
| 40 | Interval | 480 | 266–0–214 | 49.6 / 61.3% | 3,792 | 12,618 |
| 40 | Decision | 480 | 246–0–234 | 46.7 / 55.8% | 5,284 | 13,050 |

At update 20, decision timing improved 82 outcomes and hurt 75 for a gain of 1.35 percentage points. By 40 it improved 20 and hurt 40 for a loss of 4.17 points. At 40 all the first General plans matched. The accepted work differed in 435 games and the opponent's orders differed in 340. Four Bells accounts for 14 of the 20 net losses and 1,249 of the 1,492 additional assignments.

## What happened in the 160 Four Bells games?

We replayed each start with each original team, the two possible commander swaps, and two interventions on the decision-timed pair. Keep once takes an offered empty continue option the first time a commander attempts to change an apparently unfinished movement. Keep repeatedly does that at every such opportunity. Both retain the policy's normal memory update. This probe has an offline record of earlier distances. The playable commander does not have that record.

| General | Commander | Intervention | Wins / 160 | Accepted work | Replacements counted at the preceding tick |
|---|---|---|---:|---:|---:|
| Interval | Interval | None | 93 | 689 | 0 |
| Decision | Decision | None | 79 | 1,938 | 398 |
| Decision | Interval | None | 88 | 1,309 | 22 |
| Interval | Decision | None | 80 | 1,570 | 398 |
| Decision | Decision | Keep once | 80 | 1,878 | 240 |
| Decision | Decision | Keep repeatedly | 84 | 1,711 | 28 |

Across these starts swapping commanders shifts the problem much more than swapping Generals. Keeping the first order gained 10 wins and lost 9. Keeping repeatedly gained 13 and lost 8. It still fell short of the interval pair. The formation center must be farther than 12 m at issue and never have come within 12 m through the preceding completed tick for the last column. The engine refreshes the center again **before** deciding. On seed 36004031 A at tick 620, bell_s2 was already 11.745 m away at that instant. The [separate final-sample audit](arrival.json) reproduced all 960 trials. Counting arrivals before dispatch corrects the last column in row order to **0, 396, 22, 396, 238, 28**. Six additional same-tick arrivals were in kept orders. Those were never counted as interruptions. All recorded choices and endings are unchanged. The usable rule in the [next test](../pressure/plan.md) checks the current distance and needs no private arrival history.

## Same proposal, opposite consequences

At 36 seconds on the scripted side of this test, the neural team in seat B had nine people in bell_n2 and none in the objective. In both cases, the commander was told to continue. It chose combine, switching from anchor to push and moving the destination 8.4 metres farther forward. The alternative held the anchor for one decision, then returned control to both policies.

| Seed | Local message | Stress | First movement difference | First casualty difference | First opponent order difference | Normal / keep once final control margin in ticks |
|---|---|---:|---:|---:|---:|---:|
| 36004003 | Pressure | 0.341 | 725 | 787 | 820 | −3,356 / +4,252 |
| 36004006 | Losses | 0.236 | 725 | 751 | 1,020 | +3,512 / −3,417 |

Both have a first difference in movement five ticks after the decision. The local messages, stress, sightings and other details already differed across seeds. These observations cannot establish which cue the network used. Grouping by the first message **after looking**, keeping repeatedly gained ten wins and lost three at 70 pressure starts. It gained three and lost five at 81 losses starts. Nine starts offered no eligible decision. This suggests a fresh comparison. No order rule is promoted.

## Replay and evidence

The two result directories contain the complete matched records, with each raw weight file stored as a gzip stream. The Four Bells directory contains one row per start with all six trials, the 151 first observations and two frame comparisons. From a checkout, run the following commands to verify figures, inspect the observation traces and regenerate the first views from the frozen update-40 pair.

```sh
python3 -B tools/command-chain/timing_eval.py --stage step20 step40
python3 -B tools/command-chain/timing_follow.py
python3 -B tools/command-chain/arrival_check.py
node --import tsx tools/command-chain/timing-sight.ts
```

## Frozen update 100

After 4,800 self-play games per run on seeds 9,200,000–9,204,799 the [two training ledgers](fits.json) and all six checkpoint exports pass validation. Both runs used the same 48-game batches. The General and commander have 32,243 and 13,587 parameters. The first row uses the old credit boundary on **new** scenarios. The original live team's 4,000,000 block is a [separate reconstruction](historical/plan.md).

| Credit | World ticks | General decisions | Commander decisions | SHA-256 of frozen pair |
|---|---:|---:|---:|---|
| Interval | 14,435,015 | 121,047 | 109,722 | `e09a8f1d09ae33c93f36a62abcf0db2562469ab1543d6ad35b1e41a0cf624869` |
| Decision | 14,264,537 | 116,279 | 109,360 | `49c8aeb753d9cdc2ca73db8607b5e39d23c6da781d5599673425e21d3bf72f1c` |

The exports were fixed before scoring the final comparison or transfer. Recheck them with `python3 tools/command-chain/timing_eval.py --stage fit`.
