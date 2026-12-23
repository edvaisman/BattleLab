# Does giving decisions credit at the right instant help the team?

**Keep the released team. Use correct accounting in future experiments.** Moving a reward back to the decision that could actually have earned it fixes a real training error. With the same starting weights and training schedule, the corrected team scored **3.65 percentage points lower** here. The gap is conditional on this particular pair of training runs. Even a perfect test of those weights cannot estimate how much the optimizer varies across random starts.

## How it was measured

A review can issue a new order inside the simulation step. The old interval rule credited the entire change since the previous sample to that newest order. The decision rule settles progress through the preceding tick on the previous decision, then measures the new step. The first decision starts with no inherited progress. A General and a field commander can still each earn team credit for their own time on duty.

In the [first identical batch](boundaries.json) of 48 games, 746 of 1,226 General choices and 782 of 1,131 commander choices had different rewards. In 16 General and 48 commander histories the old rule even included an effect from before their first action. Idle reviews, forced openings and 40 off-cycle finishes were covered. Both paths used the same choices and worlds before the first optimizer update. After updating, each side learned from its own decisions.

We trained both levels together in self-play for 100 updates of 48 games each. The [plan](plan.md) fixed the schedule and the final checkpoint. [Earlier measurements](early.md) at updates 20 and 40 had opposite signs. For the main test there are 120 pairs of seats on each of six matchups. Each team plays all 1,440 starts. A draw is half a win.

| General | Commander | Won / drew / lost | Score | Seat A / B | Accepted assignments | Transfers | Friendly losses |
|---|---|---:|---:|---:|---:|---:|---:|
| Released | Released | 775 / 2 / 663 | 53.89% | 49.9 / 57.8% | 17,879 | 94 | 38,692 |
| Interval | Interval | 788 / 0 / 652 | 54.72% | 51.5 / 57.9% | 12,610 | 39 | 37,886 |
| Decision | Decision | 735 / 1 / 704 | 51.08% | 48.2 / 54.0% | 16,681 | 250 | 39,255 |
| Decision | Interval | 743 / 1 / 696 | 51.63% | 46.5 / 56.7% | 15,888 | 274 | 39,213 |
| Interval | Decision | 764 / 1 / 675 | 53.09% | 50.0 / 56.2% | 10,082 | 44 | 38,758 |

The corrected pair improved 176 results, worsened 229 and tied 1,035. A 95% paired bootstrap interval is **−6.11 to −1.11 percentage points**, keeping seats together within each matchup. Friendly order histories differed 1,436 times and opposing histories 1,300 times. Changing just the General gave −3.09 points relative to the interval team, changing just the commander gave −1.63. Pairing them adds 1.08 points relative to the sum of those two effects. These are interacting specialists. For instance, on Four Bells the corrected commander with the corrected General added 11 wins against the scripted team but lost 23 against the released neural team compared with giving that General the interval commander.

## The General that nearly always pressed

| Board | Rival | Interval wins | Decision wins | Difference in score | Extra assignments |
|---|---|---:|---:|---:|---:|
| North Market | Scripted | 130 | 121 | −3.75 pp | +238 |
| North Market | Released | 120 | 116 plus 1 draw | −1.46 pp | +289 |
| Salt Plain | Scripted | 158 | 151 | −2.92 pp | −224 |
| Salt Plain | Released | 119 | 108 | −4.58 pp | −33 |
| Four Bells | Scripted | 125 | 124 | −0.42 pp | +1,883 |
| Four Bells | Released | 136 | 115 | −8.75 pp | +1,918 |

Four Bells accounts for 3,801 of the net 4,071 additional assignments. When this General had a choice there it picked Press 5,381 times, Continue 40 times and Protect zero times. The interval General made 1,225, 4,865 and 454 such choices. Swapping commanders still left the decision General pressing 5,455 times in 5,501 choices. The released General has its own strong preference, choosing Protect 5,596 times and Press 48 times. The counts exclude reviews without a choice. Changes in survival and opportunity alter the denominators.

The policy swap establishes that the General matters, but many actions change together. In a [separate experiment](repeat/plan.md) we test the much narrower question of what happens if it leaves an order alone at the first repeated Press. The [historical reconstruction](historical/) asks about the specific archived training process that originally produced the released weights.

## Verify

Run `python3 -B tools/command-chain/timing_eval.py --stage fit step20 step40 primary` from the repository root. The verifier reads the [training evidence](fits.json), checks each exported weight set, rebuilds the [primary comparison](primary/result.json) from 7,200 game receipts and checks the released self-play mirrors, first General choice under each commander swap, seat pairing and opponent schedule. No update to a live policy is needed.
