# One decision, two endings

Start in the browser with **Make a live decision** on the Supply Lines page, or append `?fieldcall=edge` to the game URL. Choose **Play to the decision**. Watch the reports from your own headquarters. The simulation pauses one tick before a commander reviews the situation. Give the order and resume, or choose **Let them decide**. At the end, choose **Replay the same decision** and try the other option. The two scores and the survivors in the selected formation are from your runs. Other orders can change those results.

Under the question, **Start a different decision** opens the other decisions, including [four direct command exercises](west.md). In ordinary cumulative field battles under profiles-v8, select a formation you control in the Command panel to ask its commander for one tactic. A direct player order still takes priority. Requests use the existing command review, up to five seconds later. An officer can decline a request, for example if the formation changes hands, goes into recovery or the tactic is unavailable. The latest request to the same commander takes precedence. Check the reply, then check what the troops actually do.

## Three single requests

Scores are Vermilion against Indigo. The last column counts soldiers still alive in the specified formation, out of 200. The autonomous run is first.

| Link | Time | Decision | Autonomous | Player request | Surviving spears |
|---|---:|---|---:|---:|---:|
| `?fieldcall=edge` | 0:26 | Hold the near edge of the eastern post | 309–460 | 460–386 | 48 → 124 |
| `?fieldcall=link` | 0:56 | Send archers to cover the center | 460–444 | 394–460 | 67 → 59 |
| `?fieldcall=wing` | 0:31 | Coordinate the right wing on the ridge | 19–120 | 32–82 | 41 → 24 |

In the eastern battle, seed 88851001, the original trained General orders the right to protect the post in both runs. The opposing Disciplined General makes the same decision in each at that instant. The right spears still brace. The difference is where. Asking the commander to hold the near edge moves their target 17.28 metres toward home, from (94.12, −2.16) to (94.12, 15.12). The right outriders keep their screening target. The first detectable movement difference is at 27.25 seconds. The first difference in numbers on the field is at 41.6 seconds.

Indigo actually holds the east longer after the request. At two minutes Vermilion trails 221–269 with the order and 203–325 without it, with 175 and 105 right spears alive respectively. At 124.65 seconds the ordered side holds all three forward posts and its depot, scoring 6.6 points a second to Indigo’s 0.6. In the other run it holds only the center and its depot. From the first changed move onward both armies can adapt. The comparison isolates the initial decision. It does not measure the effect of each subsequent action separately.

In the center battle the player changes the archers' accepted order to cover. Vermilion takes the center while the autonomous run still has Indigo there at 72.6 seconds. This short-term success ends in defeat. In the ridge battle, the request buys time but costs more of the right spears.

## A second request

Open `?fieldcall=wait`. Choose **Play to the decision** and **Ask for cover**, then resume. At 56 seconds the center commander declines because the spears and archers are still carrying out orders from 41 seconds. The game pauses on the reply. Choose **Ask again** and resume, or **Leave it to them**. At the end, choose **Replay the same decision**, make the first request again and try the other response.

| Your response to the refusal | Score | Center spears alive | Army still on field |
|---|---:|---:|---:|
| Leave it to them | 457–460 | 68 | 894 |
| Ask again | 460–400 | 80 | 914 |

The second request is a fresh player order at tick 1121. The world stays physically identical through 1219. At 1220 (61 seconds), both Generals still make the same choices across the two runs. Only the second request gives the Right Archers a new cover order. Their target moves 13.44 metres forward, from (13.86, 31.92) to (13.86, 18.48). The first motion difference over a centimetre is at 61.25 seconds, the first difference in field strength at 62.4, and in accumulated control at 80.45. Later decisions can change on both sides. [Replaying the two orders](second-request.json) matched the final digest, and restoring during the wait matched the review.

This is the positive case found while investigating refusals below. It was selected after observing the outcome. The guide uses actual orders and the ordinary review clock. It contains no winning answer, and does not act for the player on a refusal.

## What the experiments establish

Neon delivered 13 deliberately selected decision points in Build II package 18. We recovered the same observation and memory at the choice, reproduced all 26 two-minute state digests, then played both branches to completion. Six of the 13 comparisons reversed the direction of the raw control margin difference. Two changed the winner, in opposite directions. These are examples of sensitivity, not prevalence in a random sample. The original experiment alters one choice inside a controlled test. The three corresponding browser cases issue a dated player order. No test harness runs inside the game.

The two Supply Lines requests reproduce the lab cases through their outcomes. The recorded command is part of the replay, so a whole-game digest differs from the offline test. The wing case comes from a profiles-v4 example, replayed here under profiles-v8. Compare it within the current rules. The original ridge scores were 15–120 and 112–120.

The start definitions contain the battle, participants, formation, timing and proposed order, without result data. The bookmark runs on the normal simulation. Saving the order in a portable replay reproduces each requested ending exactly. The current commander's model and other officers read the same permitted observations at the review. A request can replace only a legal tactic. The General and opposing council keep their choices and each network keeps its own recurrent state at that review.

## Do the same orders help on other starts?

We tried each of the three requests from both sides of eight new starts apiece. Each comparison begins with the same game and opponent. The formations trade sides with the player. The only intervention is asking for the tactic at the same moment as in the demonstration. Seeds 68900000 through 68900023 rotate through edge, center and wing in that order. Two sides of a seed share conditions.

| Request | Accepted and changed play | Loss to win | Win to loss | Margin improved | Margin worsened |
|---|---:|---:|---:|---:|---:|
| Near edge | 16/16 | 4 | 0 | 9 | 6 |
| Center cover | 0/16 | 0 | 0 | 0 | 0 |
| Coordinate wing | 16/16 | 3 | 4 | 10 | 5 |

One wing start (68900002) turned a win into a loss from **both** sides. Even when a request improves the margin more often than it hurts, the size of the setbacks matters. The near edge is a candidate for further study. Six worse margins and eight independent starts give little basis for a standing order.

### The missing center order

Why did every new center start decline the same request at 56 seconds? We recovered the original 17 pre-decision states, including the playable case. We inspected the chosen officer's legal options at each review and separately recomputed the list with one condition changed. The inspection never submits a hypothetical order.

* Ten declines came during the twenty seconds allowed for a previous order. At the review, the free archers had been on task for five seconds in seven cases and fifteen seconds in three. Moving the last assignment back to twenty seconds without changing the General's instruction made all ten eligible.
* In six cases the General had ordered protection. Only the archers could move. Near and combine would give them the same cover order, and the commander discards duplicate orders. Making the assignment older did nothing. A hypothetical switch to reinforcement made combine available in all six.

We tried asking once per review for up to four more reviews, stopping at acceptance or loss of authority. Nine requests got through, three at 61 seconds, one at 71 and five at 76. In five the original formation became unavailable and two ran out of attempts. Those seven finished with identical scores, winners, durations and army counts to the unprompted runs.

Only three outcomes flipped. On 68900004 the first side went from losing 457–460 to winning 460–400 after asking again for the 61-second review. On 68900019 it went from winning 460–420 to losing 215–460. On 68900001 it was the second side that lost a win. The player should be told what prevented the order and have a fresh choice. No request silently repeats in the live game.

[Both sides of every start](repeated-calls.jsonl.gz) · [Legal options and single-condition checks](center-menus.jsonl.gz) · [Dated retries and outcomes](center-orders.jsonl.gz)

## Reproduce from the repository root

Use the frozen project dependencies. Redirect each TypeScript command to a fresh file to retain its rows. These runs can take several minutes.

```sh
node --import tsx tools/neon/counterplay.ts
node --import tsx tools/neon/live-calls.ts
node --import tsx tools/neon/repeat-calls.ts trace
node --import tsx tools/neon/repeat-calls.ts
node_modules/.bin/vitest run --config tools/neon/menus.config.ts
node --import tsx tools/neon/ask-again.ts
node --import tsx tools/neon/second-request.ts
python3 -B tools/neon/decisions.py
python3 -B -m unittest discover -s tools/neon -p test_decisions.py
```

[Neon's original choices](lab-calls.json) · [Full endings](counterplay.jsonl) · [Player orders and replays](live-calls.jsonl) · [Objective and order history](call-traces.jsonl.gz) · [Model assignments](../../../tools/neon/README.md)

The trace records changes of ownership, changes of scoring phase, terminal states and command reviews. It is an offline analysis, so both sides' histories can be inspected independently of what an officer knew. Ticks are twentieths of a second. On Supply Lines, divide trace rates by 20 for points per second. The trace's `guard` is the number alive in the selected formation. The army counts are soldiers present on the field.
