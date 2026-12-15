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
