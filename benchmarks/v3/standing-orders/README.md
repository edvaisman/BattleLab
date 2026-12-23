# Can you trust a standing order to send help?

Out of 64 battles the instruction rescued four losses, cost two wins and left the winner unchanged 58 times. **Only one of 15 newly transferred formations reached its assigned post.** Starting a transfer and getting the intended relief to the front are two different tests.

## Try two neighboring seeds

From the private playtest, keep the trained plan at 0:46. Choose **Set a standing order** and **Compare both battles**. Leave the default of reinforcing any command under pressure within 60 seconds. Leave local help off if offered. Follow the Center Spears.

* [Ridge 56000002, side 0 against Daring](https://battlelab-v3-playtest.edvaisman.chatgpt.site/desk.html?field=v3_contested_ridge&side=0&start=920&seed=56000002&rival=daring-v1) changes a 0–120 loss into a 120–113 victory, at the price of 198 extra casualties. The first movement difference is at 0:51.25. Control differs at 0:57.10, casualties at 0:57.20, the opponent's orders at 1:06 and later friendly orders at 1:11. The spears come no closer than 30.47 m to their new post.
* [Ridge 56000001, same side and rival](https://battlelab-v3-playtest.edvaisman.chatgpt.site/desk.html?field=v3_contested_ridge&side=0&start=920&seed=56000001&rival=daring-v1) turns a 120–100.55 win into a 75.45–120 loss and costs 195 extra casualties. The spears get within 27.99 m.

Both times pressure on the left was observed at 0:47, delivered at 0:48 and acted upon at 0:51. Both replace Protect center with Reinforce left. The commander gives the spears Brace. At 1:06.60 they are no longer available in either case, with more than 100 members still present in each. An unavailable formation may be routing or reforming. The comparison tests the complete instruction. Several friendly orders change together, and the sequence alone cannot tell us what prompted a later enemy decision.

## All starts

The [plan](plan.md) fixed the rule and the full set of starts before running them. We used both seats on each of 32 seeds. Each pair has a normal ending and a second ending with the instruction. All eight repeat controls matched. There were no draws.

| Group | Starts | Normal wins | With order | Rescued | Lost wins | Changed transfers | Arrived |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Contested Ridge | 16 | 10 | 9 | 1 | 2 | 6 | 0 |
| Wooded Valley | 16 | 9 | 11 | 2 | 0 | 4 | 0 |
| Open Steppe | 16 | 10 | 11 | 1 | 0 | 4 | 1 |
| Mixed Crossing | 16 | 8 | 8 | 0 | 0 | 1 | 0 |
| **Total** | **64** | **37** | **39** | **4** | **2** | **15** | **1** |
| Against Daring | 32 | 18 | 19 | 2 | 1 | 7 | 1 |
| Against Balanced | 32 | 19 | 20 | 2 | 1 | 8 | 0 |
| Side 0 | 32 | 12 | 12 | 2 | 2 | 9 | 0 |
| Side 1 | 32 | 25 | 27 | 2 | 0 | 6 | 1 |

The observed gain is 3.13 percentage points. The 95% interval from 10,000 paired seed resamples within field and rival spans −4.69 to +10.94 points. A loss of strength is still plausible. The two Wooded Valley rescues are opposite seats of the same seed. The mean change per battle was 4.88 fewer casualties, 1.58 fewer withdrawals and 5.23 seconds more control margin. Ridge lost 71.8 seconds in total while Wooded Valley gained 295.2. Keep the current default and model.

## Where help breaks down

* A relevant report arrived in 62 starts. In 47 there was at least one review without a legal response. One of those later secured a transfer after waiting 40 seconds.
* There were 16 matching orders. The trained General would have sent the same order once. The other 15 changed a transfer. Other assignments changed in 14. Fourteen had different sampled movement, later enemy and friendly orders, losses and scores. In case 61 an order changed at 1:46 without a measured difference in movement through the finish at 2:44.60.
* The 15 transferred formations all started more than 12 m from the assigned point. Of the 14 misses, 12 became unavailable, one received a new order and one reached the end of the battle. Thirteen of the 15 were Center Spears on Brace. None of those 13 arrived.
* The sole arrival was a Push on Open Steppe. The Center Spears started 12.45 m away and crossed the 12 m threshold half a second later. The final result was still a loss. Arrival alone would be a poor reward.

The [follow-up](contact/plan.md) keeps the transfer fixed and varies only the commander's legal tactic. It tracks progress toward the **same original destination** as well as the new assignment, time on the objective, casualties, blocked hits and the final result. This can distinguish giving a closer destination from actually gaining ground.

## Check the evidence

[Every paired ending](outcomes.jsonl) · [Counts and intervals](result.json) · [Player instructions](../../../tools/field-lessons/desk/standing.md).

Run from the repository root. The first two commands verify the saved evidence. The last two replay all starts and compare the regenerated archive byte for byte. Use a new output directory to force every match to run.

```sh
python3 -B tools/field-lessons/desk/standing.py
python3 -B tools/field-lessons/desk/test_standing.py
node --import tsx tools/field-lessons/desk/standing-games.ts /tmp/battlelab-standing
python3 -B tools/field-lessons/desk/standing.py --archive /tmp/battlelab-standing
```
