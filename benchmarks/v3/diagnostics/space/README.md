# Making room in Grand Siege

Use `?mission=siege_10k#setup=7` for the eight-minute roster. It matched the validated owner export. The older setup number preserves the same input under current browser rules. All recordings here use the public scenario and no player orders. The longer comparison uses `?mission=grand#styles=Daring.Cautious.4` and a different roster.

## What changed

The [individual review](../intent/review/README.md) found that a group could be trying to reform on top of its neighbor. Reaching a post with the group's center alone tells us very little about where its members can stand. The [protocol](protocol.md) was recorded in 3287d10 before changing movement. Rule 8 at fbe34e4 and rule 9 at dcfaf88 use the same occupant test, geometry, time limit, movement speeds, stock and scoring.

* On a wide straight approach each wing stages on its own half. The group keeps its full width until close enough to start interleaving its files. A closed entrance still blocks passage. Both stages share the existing passage width calculation.
* A follower allows for the extra rows of the group ahead. Movement orders read the same start-of-tick shape before the guides move. Rank stays fixed by deployment and ID. A relay gets credit for its game reach in this ordering. It can start playing from farther away than an ordinary group.
* Inside, a group short of its post can keep moving toward that post if an active friendly follower needs the same space. The existing decision loop evaluates the two groups' widths and extra rows along the approach. A brief regroup behind can still take up space. A hold, wait or return behind makes no request. The request ends at the inner half-radius or near the post. The regular order validator, player orders, recovery and withdrawal still apply.
* Mission → Groups shows the post, narrowing or widening, the queue point and the assigned entrance lane as applicable. There is no added per-person search, checkpoint payload or Worker message in play. The measurement grids below run offline.

## The owner's eight-minute setup

Use **Show places** at 1:00 or 2:00 to see the two groups approaching. Compare again at 4:00 and 6:57.90. Gold marks a contested place. Each gold line connects it to the assigned person. White marks the other places for that group. **Show people** returns to actual positions. The eight individual samples are exact ticks with display coordinates rounded to 1/16 of a board unit. Play switches to group movement. The two maps use the same camera and clock.

| Ordinary visitors on seed 1000001 | Rule 8 | Rule 9 |
|---|---:|---:|
| Contested returns, paired | 13.45% | 6.68% |
| Shared places, paired | 32.92% | 22.54% |
| Mixed with another friendly group, paired | 32.06% | 24.73% |
| Mean gap per person, paired | 5.27 | 4.37 |
| Gap of four or more, paired | 38.48% | 37.43% |
| Full-game active person-seconds | 1,278,507 | 1,042,612 |
| Distinct visitors who reached the objective | 4,000 | 3,974 |
| Distinct visitors who reached the inner half-radius | 1,521 | 1,186 |
| Formed group observations | 1,429 of 3,564 | 1,438 of 2,671 |
| Regroups still formed five seconds later | 9 of 33 | 15 of 34 |
| Expired regroups | 18 | 7 |
| All groups on both sides at the entrance, person-seconds | 166,095 | 106,468 |

The garrison held both games. Visits to the inner half fell by 335 on this seed. At 7:59.50 there were 662 visitors and 2,229 garrison inside the objective, compared with 1,226 and 2,248 on rule 8. The two visiting vanguards were already out of play. There were fewer people left to crowd the courtyard. Matching observations reduces this bias but cannot eliminate it. A late empty gate alone would be weak evidence of progress.

Garrison members had more shared places (7.79% to 9.80%) and more contested returns (2.07% to 2.46%) on matched observations. Visiting members were also more likely to find **their own group** nearest an assigned place when four or more units away (12.17% to 15.03% of all matched member observations). That matters because the fraction with large gaps improved by just over one percentage point. Keeping friendly groups apart leaves a second problem of how people move within a group.

The first visiting relay markers occurred at 181.35 and 183.60 seconds, previously 238.95 and 249.30. The 20 support pieces used 90 markers together. None entered the scoring circle. Every specialist group used markers and recorded zero generic close actions.

## How to interpret the evidence

* The [paired file](1000001.json) compares 2,671 matching group-seconds and 1,040,819 member observations per arm among ordinary visitors. Sample each whole second after stepping. Exclude seated, withdrawn, routing and inactive members. At the same group and second use the smaller active membership to weight **both** within-group rates. This does not imply that the same people remain. Keep unmatched counts, the first 120 seconds, later observations, both teams, individual groups and each run's own regroup windows separate.
* A **contested return** is a member at least four units away whose nearest other active person strictly within one unit of the assigned place belongs to another friendly group. Any passerby can count. A **shared place** is strictly within one unit of another friendly group's assigned place. **Mixed** means actual people from different friendly groups within 1.6 units. Counts can overlap. Cap a member's distance at 50. Store flags before rounding coordinates.
* A lasting regroup uses the existing test of at least 65% cohesion and mean reachable place error below four for the 100 ticks after rejoining. Timeouts count unsuccessful expiry. Orders can also be interrupted or end before the five-second observation.
* The [motion report](matched.json) weights each matching group once, including specialists and the garrison. Across 8,009 observations the mean group distance went from 2.91 to 2.81. The earlier comparison used a different set of matching groups. The [full run](classic9.json) and [long control](contrast9.json) also give the whole-game denominators, timestamps, per-group counts and board samples.
* Gate time sums active, unseated occupants from both sides within ten units of the wall and thirty of the entrance center each second. Inner visits count distinct active members within half the objective radius on a whole-second sample. No claim about game balance, history, physical device performance or release readiness follows from these runs.

## Development cases

Each pair runs from rule 8 to rule 9. The first four rows use the eight-minute setup. The final row has twelve minutes and different commanders.

| Seed or setup | Contested returns | Gate person-seconds | Inner visits | Lasting regroups | Expiries |
|---|---:|---:|---:|---:|---:|
| [1000001](1000001.json) | 13.5% → 6.7% | 166,095 → 106,468 | 1,521 → 1,186 | 9 → 15 | 18 → 7 |
| [1000002](1000002.json) | 14.2% → 5.9% | 203,454 → 99,890 | 729 → 1,438 | 9 → 22 | 17 → 3 |
| [1000003](1000003.json) | 13.8% → 5.9% | 195,965 → 97,330 | 1,096 → 1,470 | 12 → 21 | 16 → 2 |
| [1000004](1000004.json) | 14.2% → 6.1% | 199,274 → 103,699 | 832 → 1,551 | 7 → 21 | 21 → 2 |
| [Daring and Cautious](contrast.json) | 15.4% → 6.9% | 212,129 → 110,339 | 1,706 → 1,614 | 6 → 25 | 63 → 13 |

An early fold and a longer wait both cut inner visits on the first seed. Steering from a once-per-second occupancy grid improved access but left only three or five lasting visitor regroups. Giving the clearance request priority over recovery reduced opportunities to recover. Letting relay groups stay on the outer apron delayed their first action. Reading a leader's width after it had moved made spacing depend on the order in which the guides advanced. The chosen approach uses the existing decision cadence and the same pose for every guide.
