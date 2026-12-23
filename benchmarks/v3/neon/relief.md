# When to send help to the center

[Supply Lines](west.md) has five scoring posts. Pulling the center spears out saves people and can lose the battle. Sending support without tying down the first group worked better on these starts. All comparisons here use the ordinary player queue, the public clock and friendly reports. They are offline tests. The player still decides.

[Play the follow-up](standing.md) to set a single conditional order, compare it to leaving command alone, and see how much control each post gained or lost.

## Give the first group back

Six starts (68930000–68930005), each played from both sides. Balanced faces Daring or Disciplined. The player orders the center spears to the middle post at 26 seconds. A later release hands control back to the commander. It doesn't order a retreat.

| Player choice | Wins in 12 | Center spears left across all 12 | Army left |
|---|---:|---:|---:|
| No orders | 6 | 807 | 11,248 |
| Keep direct control | 5 | 85 | 10,969 |
| Hand back when at most 160 of 200 remain | 2 | 617 | 11,621 |
| Send them to the home depot at that loss | 2 | 336 | 11,178 |
| Hand back at 60 seconds | 3 | 606 | 11,678 |

The loss-based release saved more spears than keeping control in **all twelve**. Three wins became losses. This is why survival cannot be the only reward.

## Can someone get there in time?

On those same starts, send group 9 to the center when the incumbent falls to 160 or fewer. One version keeps direct control of group 2. Another gives it back immediately. A third waits until at least 100 reinforcements are in the post, assigned to it, released and not retreating. We keep refusals in the comparison.

| What happens to group 2 | Wins in 12 | Center spears left | Games with no survivors in group 2 |
|---|---:|---:|---:|
| Keep direct control | 10 | 253 | 5 |
| Give back immediately | 10 | 853 | 0 |
| Wait for 100 inside | 10 | 438 | 2 |

Reinforcements met the threshold in every game. The median delay after the loss signal was 38.125 seconds. In two games the commander could no longer take the group back because it was gone. Without the initial order to group 2, sending group 9 early or at the loss signal each won nine of the same twelve.

## Remove orders and change opponents

We added eight starts (68940000–68940007) against four opponents, each in both directions. Each row covers the same 16 assignments. Two starts per opponent are too few to identify a best play against that profile.

| Orders | Wins | Average score advantage | Center spears left | Army left |
|---|---:|---:|---:|---:|
| Neither | 10 | +14.50 | 1,204 | 15,503 |
| Group 2 only, at 26s | 7 | +8.00 | 200 | 14,890 |
| Group 9 only, at 26s | 12 | +38.94 | 1,309 | 15,505 |
| Group 9 only, on group 2 losses | 14 | +42.19 | 1,397 | 15,624 |
| Group 2 early, group 9 on loss | 13 | +65.69 | 354 | 14,953 |
| Same, hand group 2 back on loss | 13 | +59.25 | 1,248 | 15,610 |

Although the formation is called Reserve Spears, group 9 was **already deployed** in all 16 loss-triggered orders. Moving it from a different post gained 6,363 ticks of center control across the 16 games and cost 1,117 west and 2,790 east. This is a transfer with a real cost. The experiment tested a named formation on this scenario. A commander must reason about the available people and what they are protecting before generalizing it.

For two nearby examples, play Balanced on side 0 against Disciplined. In both, leave group 2 alone. In start 68940002 the signal came at 56.85 seconds. Sending group 9 turned 410–460 into 460–404. In 68940003 the signal came at 57.35 seconds and the same instruction turned 460–381 into 426–460. Against no intervention on all 16 assignments there were five improved outcomes and one worse.

## Reproduce

From the repository root, use the archived results or run the three simulations into a new scratch directory.

```sh
python3 -B tools/neon/handback_report.py
python3 -B tools/neon/relief_report.py
python3 -B -m unittest discover -s tools/neon -p test_relief.py
work=$(mktemp -d)
node --import tsx tools/neon/handback.ts > "$work/handback.jsonl"
node --import tsx tools/neon/relief.ts > "$work/relief.jsonl"
node --import tsx tools/neon/reinforcement.ts > "$work/reinforcement.jsonl"
```

[Handback](handback-runs.jsonl.gz) has 36 rows. [Relief](relief-runs.jsonl.gz) has 36 groups of branches. [Reinforcement](reinforcement-runs.jsonl.gz) has 24 single-order controls and 96 new games. The reports check the common state, player tape, timing and refusal rules. The two earlier tables reuse starts and do not add independent trials.
