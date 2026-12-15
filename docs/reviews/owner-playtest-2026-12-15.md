# Owner feedback: Grand Siege, 15 December 2026

The owner supplied eight screenshots and a scenario export after the rules/AI status review, judged the behavior still unsatisfactory, and requested the [next-session priorities](../plans/v3-behavior-priorities.md) in GitHub. This record preserves visible observations and a reproducible input. It does not claim a reproduced failure or identify the executable that produced the screenshots.

## Provenance and replay limits

- Scenario copy: [owner-grand-siege-2026-12-15.battlelab.json](fixtures/owner-grand-siege-2026-12-15.battlelab.json), unchanged bytes from the supplied JSON, **7,228 bytes**.
- SHA-256: `f7383651552ab160c0182fffd0505d429a21d1d073d082c4eb71492ca463792f`.
- The original filename was `grand-siege-10-000.battlelab (1).json`. It contains the scenario setup and an empty exported order tape, not a checkpoint or recorded positions.
- Scenario `siege_10k`, seed `1000001`; large hilltop fortress, terrain seed `10000`; 21 formations, 5,000 people on each side.
- Mission version 3, policy 1, exported revision 7; hold objective at `(0, -92)`, radius 66; 480-second horizon, 20-second sustain requirement, stock 100, contested opening, no district.
- The images show a phone browser at a `chatgpt.site` address. They do not show a source commit, executed rules revision, browser version or device model. Do not infer those values from the address bar, exported revision or the most recent GitHub commit.
- Screenshot originals remain in the owner's supplied attachments. Their names end in `.png`, but their bytes are WEBP, 709 by 1,536 pixels. They are not converted or republished by this documentation update.

The currently paused repository head was `b8c5e9bf49c4229db785a3094619db1dec49c660`, rules revision 9. It is a candidate for a new pinned reproduction, not evidence that this is the build pictured. Older setup inputs can run under a newer controller.

## Visible record

Top counts are copied as displayed. They are not inferred casualty totals.

| Attachment | Simulation time | Top red / blue | Inside objective red / blue |
| --- | --- | --- | --- |
| 1000105336.png | 05:13.2 | 2,478 / 3,245 | 1,888 / 2,638 |
| 1000105337.png | 05:18.5 | 2,457 / 3,245 | 1,820 / 2,668 |
| 1000105338.png | 05:26.7 | 2,410 / 3,245 | 1,676 / 2,673 |
| 1000105339.png | 05:32.1 | 2,379 / 3,245 | Partly obscured |
| 1000105340.png | 05:37.8 | 2,342 / 3,243 | Partly obscured |
| 1000105341.png | 06:07.8 | 2,083 / 3,136 | Partly obscured |
| 1000105342.png | 07:55.8 | 1,415 / 2,645 | 684 / 2,239 |
| 1000105343.png | 08:00.0 | 1,382 / 2,635 | Conclusion panel |

### Review targets

1. **Formation integrity and readability.** Concentrated clusters, thin streams and intermingling coexist with broad regular ranks. Late views show a curved blue concentration around or intersecting a narrow red formation within a wider blue grid. Determine actual group membership, intended shape, assignments, traffic and contact before classifying a deviation as erroneous.
2. **Specialist participation.** Siege-engine models appear outside the wall in early and later wider views. Their location alone cannot prove inactivity, range failure or an incorrect order. Inspect actions, ammunition, target eligibility and the group's task.
3. **An inspectable individual.** `Archers #4916`, East archers of the Besieging Host, displays HP 71/71, stamina 100%, ACTIVE and kills 0 at 05:32.1, 05:37.8 and 06:07.8. Displayed morale is 17.3, 17.3 and 17.4. Explain the unit's real participation and the meaning of those values. Zero kills does not mean zero shots or no useful contribution.
4. **Detached groups and command intent.** The 06:07.8 view shows blue members/banners beyond the main objective. Check whether they are withdrawing, repositioning, performing an assignment or misrouted.
5. **Outcome explanation.** The final panel reports a garrison win because defenders met the denial condition at the eight-minute deadline. It does not report annihilation of the attacking force. Evaluate the objective and behavior separately from that result.

A still image does not establish motion, firing frequency, permanent idleness, collision violations, order ownership or a root cause. Do not tune an expected winner to match the owner's dissatisfaction.

## Final displayed accounting

| Side | Active | Falling back | Withdrew | Lost | Total |
| --- | --- | --- | --- | --- | --- |
| Besieging Host | 991 | 391 | 198 | 3,420 | 5,000 |
| Fortress Garrison | 2,455 | 180 | 165 | 2,200 | 5,000 |

The top-bar counts, 1,382 and 2,635, equal active plus falling back. Both final rows reconcile to the initial 5,000. This arithmetic check does not establish that every underlying state transition was correct.

## Next-session reproduction

Load the preserved setup in a pinned V3 build and record the executed rules/policy, scenario hash, seed, settings, runtime and any subsequently issued orders. Compare the reported times using actual position/action/order traces and classify a mismatch before claiming the original run was reproduced. Retain input revision separately from executed revision. Capture member 4916, the siege train, both vanguards and any detached defending groups.

Use the existing diagnostics and offline observer to distinguish assigned-place motion, individual travel, friendly contention, legitimate role behavior and failed orders. Keep these observations in the broader behavior plan; do not let the familiar fortress become the sole acceptance scene. No simulation rerun or behavior fix is claimed by this record.
