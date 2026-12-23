# Which archer order changed the battle?

[Try the decision on Contested Ridge](examples.md). At 1:01 the General could protect the left or press the center. The chosen plan changed **two** accepted orders. The Right Archers' post moved by 28.80 m. The Left Archers kept an old cover order instead of getting a fresh one, only 0.96 m away laterally.

The center commander had a legal choice of Drive forward and Spread out under either plan. Both choices sent the Right Archers to cover the Reserve Spears. Each changed only their target depth among the work accepted at this review. That allowed us to try both choices with each General decision. We used the released policies for all other decisions and repeated every crossing from a saved state.

| General at 1:01 | Center commander | Left Archers | Right post z (m) | Result | Own losses | End |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| Protect left | Drive forward | Fresh cover | −0.64 | Won 120–112 | 941 | 6:36.05 |
| Protect left | Spread out | Fresh cover | 28.16 | Won 120–112 | 941 | 6:36.05 |
| Press center | Drive forward | Keep cover | −0.64 | Lost 0–120 | 678 | 3:15.30 |
| Press center | Spread out | Keep cover | 28.16 | Lost 0–120 | 678 | 3:15.30 |

## Why the large number was misleading

For each General choice, changing the Right Archers' target alone left all the measured person-level arrays identical through the official finish. That includes motion and steering, identity, stamina, health, ammunition, targets and attack cooldown. Their actual movement leg never differed. At the start both posts led to the same position 132.84 m down the z axis, a working distance behind the Reserve Spears. In [the support rule](../../../../packages/simulation-core/src/v3/tactics.ts#L440-L458), the partner sets this depth once the gate passes. The requested depth helps decide whether to follow. The requested x coordinate can steer the formation sideways. Orders and state records still differ. A changed order can have no measurable effect on the field.

With either right post, changing the General produced the same sequence.

| Time | First measured difference |
| --- | --- |
| 1:01.00 | Protect left renews the Left Archers' 0:36 order. The target x goes from −32.53 to −33.49 m. The movement leg changes from (−23.03, 39.09) to (−23.99, 38.11) m. One archer's x coordinate differs immediately by less than a millimeter. |
| 1:01.25 | The formation's replay marker first differs. |
| 1:01.70 | 134 left archers are inside the circle under Protect, 132 under Press. |
| 1:05.45 | The formation has used 62 arrows under Protect and 25 under Press. |
| 1:06.00 | The next different friendly orders appear. |
| 1:06.05 | An opposing Center Spears soldier's health first differs. |
| 1:06.15 | Center Spears is the first formation with a different survivor count. |
| 1:31 and 1:36 | First different opponent orders, then first different friendly assignments after the opponent change. |
| 2:09.50 | The cumulative control clocks first disagree. |

The difference begins with the left formation. The experiment cannot separate the lateral adjustment from renewing the order, the General's other state, or downstream choices. The left commander had only one legal response under each directive. These are four alternatives on one deliberately selected start. None contributes to the separate 64-start estimate.

## Reproduction

The [trace](archers.json) contains five comparisons. The first two hold headquarters fixed, the next two hold the Right Archers' post fixed, and the last compares the original pair. The experiment verifies the initial observation, vote, memory update, legal menu, neighboring commands, accepted work, simultaneous enemy orders and agreement with the two recorded endings. Each branch starts from tick zero and repeats after restoring tick 1219. Physical measurements are offline and never enter a policy.

```sh
base=benchmarks/v3/standing-orders/local
code=tools/field-lessons/desk/local
out="$(mktemp -d)"
node --import tsx "$code/archers.ts" "$base/examples/08.json" "$out/archers.json"
cmp "$base/archers.json" "$out/archers.json"
python3 -B "$code/archers.py"
python3 -B -m unittest discover -s "$code"
```
