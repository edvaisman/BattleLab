# The western post

Choose **Start a different decision → The western post** on the live map or use one of the query strings below. All four exercises run Supply Lines with 1,500 troops on each side. Vermilion plays Balanced against Daring. Start with **Play to the decision**. The map opens on your army, its last delivered report and the five public scoring posts. **Full field** widens the view. **Focus posts** restores the closer view.

A direct order puts the formation under your control until you hand it back. The General keeps command of the others. No action is scheduled by the story. You can leave the decision alone. After the battle choose **Replay the same decision** to compare actual scores and survivors. These controlled starts are teaching examples selected for their outcomes.

## Two formations at once

At 0:26 in `?fieldcall=west` or `?fieldcall=relief`, give the cavalry a post, give the spears a post, do both, or choose **Delegate both**. An order to one formation leaves you free to direct the other before you choose **Continue**.

| Your orders | The western post | Cavalry / spears left | Hold the line | Cavalry / spears left |
|---|---:|---:|---:|---:|
| Delegate both | 460–427 | 61 / 60 | 394–460 | 61 / 56 |
| Cavalry west | 460–384 | 35 / 60 | 460–415 | 75 / 67 |
| Spears center | 460–455 | 59 / 7 | 439–460 | 49 / 0 |
| Cavalry west and spears center | 452–460 | 4 / 5 | 451–460 | 72 / 32 |
| Cavalry center | 173–460 | 0 / 116 | 391–460 | 3 / 87 |
| Both to the center | 223–460 | 32 / 60 | 343–460 | 20 / 56 |

The cavalry start with 100 people and the spears with 200. On the first start (101000002), orders entered at tick 520 reach both formations at 521. At the next review the cavalry are moving differently from the delegated run. At 41 seconds a different report is visible to Indigo HQ. At 46 seconds the autonomous opponent continues in the delegated game, protects the center against cavalry west and presses the center against the two orders. In both directed cases it assigns its own center spears to secure and archers to support. The log shows a changed observation and response. It does not establish that any single report alone caused that response.

At 90 seconds the two orders together put Vermilion just 10 points behind (217–227), against 76 behind with both delegated (175–251). The two orders lose the battle. Giving just the western order wins both examples. On the second start (101850001) that one order turns defeat into victory. A higher score than charging the center is a weak test of a diversion. Removing one order can beat both.

## Make the second decision yourself

In **Cavalry in reserve** (`?fieldcall=reserve`, 101000003), choose **Hold here** at 0:20 and **Continue**. At 1:05 you can ride east, hand back command or keep holding. Alternatively send them east at the first pause or delegate.

In **Back to the depot** (`?fieldcall=depot`, 101000001), choose **South depot** at 0:35. At 1:15, decide whether to take the center. Giving the direct alternative at the first pause skips the second decision. A separate player order to that group in the meantime cancels the follow-up prompt.

| Decision | Cavalry score | Riders left | Depot score | Spears left |
|---|---:|---:|---:|---:|
| Delegate | 359–460 | 47 | 432–460 | 46 |
| Go directly to the post | 460–251 | 40 | 448–460 | 0 |
| Delay, then go | 460–405 | 49 | 315–460 | 59 |
| Keep the first order | 388–460 | 100 | 315–460 | 175 |
| Delay, then hand back | 414–460 | 54 | 315–460 | 136 |

## Fresh starts

Six new seeds (68930000–68930005), both seats, Balanced against Daring on the first three and Disciplined on the last three. Each of the six alternatives ran to the end of the same battle from the same pre-order snapshot. The two seats are related. Six seeds cannot establish a general ranking.

| Order | Wins in 12 | Mean score difference | Riders left per battle | Spears left per battle |
|---|---:|---:|---:|---:|
| Delegate both | 6 | +7.25 | 56.7 | 67.2 |
| Cavalry west | 4 | −49.00 | 43.2 | 69.1 |
| Spears center | 5 | +0.75 | 59.9 | 7.1 |
| Cavalry west and spears center | 3 | −16.50 | 45.6 | 8.5 |
| Cavalry center | 6 | −37.75 | 1.9 | 121.2 |
| Both to the center | 3 | −93.33 | 21.2 | 49.4 |

The strongest signal is the cost of leaving a direct order in place. Directing the spears to the center cost 722 more spear lives across these 12 battles than delegating. Test a player-approved handback or retreat when the formation takes losses. Keep the player in charge of any change to an active order.

## Verification

Neon supplied [Build III team 9](hunt.json) in drop 38, SHA-256 `0e16090392e0827ade7d0e92b46b6832d35fc64351a93f70876354778bce8732`. The 15 original comparisons reproduced in full, including all 45 endings and the V3 preservation check. Five changes in relative score reversed between 90 seconds and the end. Two changed the winner compared with autonomy. The candidate, baseline and simpler version all had to finish, with no refused orders or failed information checks. The runner is imported only by tests and tools. All actual player actions use normal dated orders.

The additional [84 cavalry and spear trials](west-orders.jsonl.gz) contain the pre-order digest, exact order tape, checks at six times, opposing HQ report identities, accepted responses and final physical outcome. The [10 timing trials](timed-orders.jsonl) also test keeping the first order and handing it back. The CLI reopens a checkpoint with the second control pending and verifies both two-order plans by replaying the exported scenario. The browser sees no outcome data from these files.

```sh
node --import tsx tools/v4-s3-t9/run_counterplay_hunt.ts out/hunt
node --import tsx tools/neon/west.ts > out/west.jsonl
node --import tsx tools/neon/timing.ts > out/timing.jsonl
python3 -B tools/neon/orders_report.py
```
