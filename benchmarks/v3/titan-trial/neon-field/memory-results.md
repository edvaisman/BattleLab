# What did memory change in the rematch?

[Plan](memory-plan.md) · [Responses to earlier orders](observations.md) · [All 60 reviews](recall.jsonl) · [Counts](recall.json)

**One commander choice turned a win into a loss. Three others turned losses into wins.** In these examples a copy with less history sometimes proposed a better next move. The team kept its actual memory after choosing that move. Neither the copy nor the researchers controlled any later turn.

These are 30 selected starts from Neon Team 3, each with a transfer game and its no-transfer counterpart. The 60 later reviews were chosen by the earlier response study. Eight reviews offered no choice. At the remaining 52 we rebuilt 97 votes, with the same legal menus and current observations. Both unchanged controls and all 60 baseline histories matched. Three substitutions changed accepted work without a subsequent measured movement or enemy order difference. All twelve others produced both.

## How far back did a choice depend on its observations?

Each count is the minimum number of earlier inputs after which **every** longer, chronologically ordered suffix produced the full-history choice. A zero means that the choice was stable even starting without any earlier inputs. This test concerns a particular current decision. It cannot identify a stored fact, and it does not measure the entire capacity of the recurrent state.

| Leader | All votes | 0 | 1 | 2 | 3 | 4 | 5 | 6 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| General | 52 | 51 | 1 | 0 | 0 | 0 | 0 | 0 |
| Field commander | 45 | 31 | 8 | 2 | 2 | 1 | 0 | 1 |
| Changed choices only | 15 | 0 | 9 | 2 | 2 | 1 | 0 | 1 |

Scrambling time by reversing the order of past inputs changed four votes, one of them in the group of 15. No earlier match disappeared and then reappeared as we increased history in these 97 cases. The verifier also includes an artificial example in which this does happen. The longest observed case was the left commander in Wooded Valley, 19,010,003, Vermilion against Balanced, after reinforcement. At 3:16, the last five observations still gave Continue, while six through nine gave Combine arms. Switching to Continue changed movement and the opposing orders, saved eight casualties and still lost.

## Single-choice experiments

Wins, draws and losses are from the perspective of the army making the choice. The last two columns give aggregate changes for that army, alternative minus original. The two final rows exclude a previously known Daring example. Rows overlap.

| Subset | Games | Original W/D/L | Alternative W/D/L | Improved | Worsened | Same | Casualties | Withdrawals |
| --- | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: |
| All changes | 15 | 7/0/8 | 9/0/6 | 3 | 1 | 11 | −672 | −173 |
| General only | 1 | 1/0/0 | 1/0/0 | 0 | 0 | 1 | −101 | −28 |
| Commanders only | 14 | 6/0/8 | 8/0/6 | 3 | 1 | 10 | −571 | −145 |
| All except the known example | 14 | 6/0/8 | 8/0/6 | 3 | 1 | 10 | −609 | −173 |
| Commanders except that example | 13 | 5/0/8 | 7/0/6 | 3 | 1 | 9 | −508 | −145 |

The General case came at 1:01 on Ridge, 19,000,003, Indigo against Daring after reinforcing right. With its history the General protected the right. Without any earlier history it favored protecting the left. Changing that one choice improved control from 67.95–63.55 seconds to 95.40–53.15 seconds at the time limit. There is only one General intervention in this sample.

## Try it on the same Ridge against two different rivals

Open the [private exercise against Daring](https://battlelab-v3-playtest.edvaisman.chatgpt.site/desk.html?field=v3_contested_ridge&side=0&start=920&seed=19000002&rival=daring-v1) or [against Balanced](https://battlelab-v3-playtest.edvaisman.chatgpt.site/desk.html?field=v3_contested_ridge&side=0&start=920&seed=19000002&rival=balanced-v1). Leave the recommendations alone, finish and select **What did memory change?** Both openings leave the Center Spears at center at 0:51. Both left commanders have four previous decisions at 0:01, 0:31, 0:36 and 0:56. The rival changes the trajectory and the later menus are different.

- Against Daring, try **Spread out** at 1:26. One archer cover post moves 96 cm. Hold near edge wins 120–105.85, while Spread out loses 61.90–120 with 98 additional casualties. The first movement change appears at 1:26.25 and the first opposing order change at 1:46.
- Against Balanced, try **Continue** at 1:31 in place of Combine arms. The original loses 43.85–120. The alternative wins 120–114.85 with 275 fewer casualties. The first movement change appears at 1:31.25 and the first opposing order change at 1:56.

Timing alone does not establish why a rival responded. These are paired interventions in a game, selected for sensitivity. The observations are dependent across two paths from the same start. The direction of the four flips is too little evidence to remove memory or promote a new policy. The [separate scale study](../scale/memory-plan.md) tests behavior outside these selected reviews.

## Verification

```sh
python3 -B tools/titan-trial/neon-field/recall.py
python3 -B tools/titan-trial/neon-field/test_recall.py
```

To regenerate all inputs and outcomes on this revision, install the locked dependencies, then run the same program with `--run /tmp/field-memory` followed by `--archive /tmp/field-memory`. It reconstructs the original command histories, checks the full recurrent state, logits and final choice, then checks identical prefix, simultaneous opponent work and the actual changed assignment against the earlier probe. The archive command verifies both checked-in files byte for byte. The browser exercise lives separately in #157.
