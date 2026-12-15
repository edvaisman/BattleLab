# When should a group resume moving?

See the [criteria](../../protocol.md#200-person-split-control-and-crowded-reassembly). The observer in `tools/v3-panel/reassembly.ts` reconstructs the standard 10k scenario with Daring and Cautious. Both profiles are published presets. The normalized setup matched a privately supplied scenario before execution. These records contain aggregate observations from that generated board. Save files stay outside the repository.

| Run | Completed / attempts | Left early without rejoining | Mean slot error | Seconds summed over groups with offset > 15 | Largest offset | End |
| --- | --- | --- | --- | --- | --- | --- |
| [Rule 6](R6full.json) | 4 / 55 | 43 | 4.95 | 566 / 6,224 | 53.34 | Capture at 312.70 s |
| [Keep the recovery criterion active](R7latch.json) | 6 / 48 | 0 | 5.01 | 757 / 6,058 | 56.85 | Capture at 302.25 s |
| [Also brake the guide](R7brake.json) | 15 / 66 | 0 | 4.51 | 75 / 8,567 | 22.33 | Capture at 425.45 s |

Rule 6 uses 96ed621. These two changes are incremental diagnostics from the same input. The middle row still uses the old revision tag. The third predates separate timeout and interruption counters, so authoritative hashes change when those counters are included. All rows use the same arithmetic for assembly, occupancy, tokens, spacing and the clock. An early exit is an uncompleted reform ending before 150 ticks, excluding elimination, withdrawal or the end of play. Completed reforms require at least 0.65 cohesion and under four units of mean error on the actual exit tick. Neither a changed order nor more time spent trying counts as success.

The guide was still moving at 22% of pace even when the column stopped. Throttling outward travel reduced displacement in the crowd. The residual long distances all belong to a small, slow group that was moving ahead of its guide. The fraction of sampled groups assembled dropped from 60% to 58%. The longer game puts more observation weight on late crowded conditions. These changes alone do not settle the broader behavior question.

The unopposed text files give lateral offset on either side, tick, group and guide z, order, error / cohesion / energy / speed, cumulative completed reassemblies and any visible opposing contact. At offsets 12, 15 and 18 the original controller resumed before it met the completion criterion. The new controller closes all three splits within the original timeout. A 32-unit split remains unfinished at the deadline.

A further turn diagnostic starts 600 people already aligned but at an angle to their guide. Fields are initial angle, tick, order, actual and target angle, mean error, cohesion, rejoined count and approximate travel per member. A 90-degree mismatch originally failed after 160 ticks. Test fitting the orientation of the real occupied slots with no snaps, rearrangement of ownership or out-of-sight input. Require the group to settle within the existing limit at 45, 60 and 90 degrees, keep the guide turn rate bounded, travel less than before in the 60 and 90 degree controls and retain the timeout for the 32-unit split. At 10k retain the original predeclared diagnostic gates and check the tradeoffs against the brake change.

## Aligning the guide to the people

A group should be able to catch its guide up to its members while regrouping. The [translation change alone](R7catch.json) allowed the guide to use ordinary walking speed in that phase. It led to 22 completed attempts of 98, an average error of 5.15 and 184 distant observations of 13,302. This run ended with the garrison winning at the deadline of 720 s. The aggregate error missed the target.

[Adding a planar least-squares orientation fit](R7fit.json) used only occupied slots at the beginning of a regroup. This completed 32 of 87, with mean error 4.66 and zero distant observations of 9,392. The visitor won at 468.95 s. All 5,000 visitors entered and both participant counts exceeded half the roster. The proportion of groups assembled was 57%, below the original 60%. The remaining problems include 52 timed-out recoveries. Compare the time courses and retain the failures. The winner varies with these choices and is not a selection criterion.

The [turn diagnostic](rotation-fit.txt) measured 5.82 units of per-member travel for the 60-degree case, previously 9.24. At 90 degrees a group that failed to settle in 160 ticks now settled by tick 91. Fitting uses observed positions and a bounded correction to the guide's heading. An unrelated or reversed pattern cannot order the group to turn around. Tests inspect actual positions, replay and unchanged slot ownership.

When a visible banner draws multiple groups to its exact center, their requested destinations can overlap. For a separate test, keep a group already in its assigned circle from requesting the same central point as the observed banner. Compare with the fitted controller. Require the same participant, entrance, spacing and ledger controls, lower mean error and fewer timeouts per attempt. Do not read unobserved group dimensions or change player commands. Keep the fitted controller if the new rule fails these criteria.

## Rejected variation

[Stopping short of a shared banner](R7room.json) reduced mean slot error to 3.97 but increased the fraction of attempts that timed out from 52/87 (59.8%) to 51/73 (69.9%). This misses the declared requirement. For that comparison only, when already inside its assigned circle, with a visible banner and outside a gateway, a contesting group offset its goal from the visible banner toward its own center by the smaller of the current distance, one quarter of the zone radius or half its own scaled depth. The resident side of a hold game retained its original behavior. The garrison won at 720 s. Keep the fitted controller and investigate how to disentangle crowded destinations in a future comparison. A favorable aggregate result cannot substitute for the missed timeouts criterion.

## Matching the two game clocks

The rule 7 game runs 156.25 seconds longer. The original full-game comparison measures all eligible observations until each game's own finish. For an additional, exploratory comparison, take the first 312 whole seconds shared by both recordings. For every second, keep a group's observation in both games only if it has people in each and neither has a withdrawal order. Give each of these 6,224 pairs the same weight. Exclude the starting frame and the fractional end. This comparison conditions on survival and withdrawal. The games have already influenced which pairs can be seen.

| Measure at the shared cutoff | Rule 6 | Rule 7 |
| --- | --- | --- |
| Mean recorded distance from place | 4.9504 | 3.7233 |
| Observations at the assembly threshold | 3,738 to 3,751 | 4,040 to 4,051 |
| Regroups started | 55 | 45 |
| Reassembled by the cutoff | 4 | 20 |
| Attempts still underway | 0 | 2 |

The [paired counts](matched.json) allow for rounding of recorded distances to 1/16 and cohesion to 1/1000. The possible classifications are bounded at the two thresholds. The unrounded mean of distances can differ from the recorded mean by up to 1/32. The population is different at the full-game endpoints, where the share meeting the threshold falls from 60% to 57%. The two 600-person vanguards still have only 11 and 13 recorded seconds at the threshold out of 312 apiece under rule 7. Use this comparison to locate problems. One paired game cannot determine how often to expect the same improvement.

## What happened at the assigned places

[This additional observer](../../../tools/v3-panel/occupancy.ts) reran all 87 intervals against the archived digest. It read the actual positions and assigned destinations at the start of the attempt and on its last active tick, before another order could take effect. The [measurements](occupancy.json) use uncapped distances at those instants. The controller samples periodically and caps each distance contribution at 50. One timeout had already fallen below four units at the last tick. That alone does not establish that both criteria held during a decision.

| Median across attempts | 32 completed | 52 timed out |
| --- | --- | --- |
| Distance between the member and destination centers at the end | 0.20 | 0.16 |
| Final mean individual distance | 3.86 | 7.63 |
| Final mean after aligning centers on paper | 3.87 | 7.63 |
| Final RMS distance after the best rigid translation and rotation | 4.67 | 8.85 |
| Mean displacement of surviving members over the attempt | 2.05 | 1.90 |
| Mean displacement of those members' destinations | 9.48 | 8.53 |

Two attempts were interrupted and one was still underway when the game ended. The two vanguards accounted for 30 of the 52 timeouts. At the last active tick of timed-out attempts, 8,636 observations had a gap of four or more. A person from another group was within one board unit of the requested place in 7,469 cases. The corresponding completed count was 3,346 of 4,452. The same person can appear in many attempts. Several people can be near one destination, so the two occupancy categories can overlap. Proximity cannot establish why a person stopped.

The rigid fit is a geometric diagnostic on the current assignments. It never moves anyone. RMS gives extra weight to larger errors and differs from the arithmetic mean used in the controller. The displacement figures measure straight-line changes between endpoints for the same survivors. Paths can be longer. Even completed regroups often move the requested places much farther than people move. Check persistence and actual individual convergence before rewarding additional reassemblies.

## Replay both versions together

Use clean worktrees of `b3e1733` (rule 6) and `d888624` (rule 7) with the frozen dependencies. In each root, run the following with distinct output filenames. The scenario is built from public presets. It does not need a player upload.

```sh
node --import tsx tools/v3-panel/reassembly.ts --out run.json --check --html run.html
```

Run the next commands in the current branch with fresh output paths. The comparison reads the inert JSON from each HTML file. It verifies motion stream hashes, equal initial conditions, positions, sample spacing and endpoint scores. The output includes its own offline controls. Playwright browsers are needed for the last command.

```sh
node --import tsx tools/v3-panel/occupancy.ts --out occupancy-check.json
node --import tsx tools/v3-panel/compare.ts --left ../rule6/run.html --right ../rule7/run.html --out matched-check.json --html compare.html
node tools/v3-panel/compare-smoke.mjs compare.html
```
