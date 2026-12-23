# What happened when we ordered an attack?

On each of the 42 previously explored games in the [plan](pressure-plan.md), the selected update-5 General had a legal option to press at least once. It never chose it. We replayed the first, second and every later opportunity independently from the unaltered game. In each new world, only one decision changed. The same team could react freely thereafter.

| Observation | All switches | First opportunity in each game |
| --- | ---: | ---: |
| Alternatives played to the end | 488 | 42 |
| Different accepted work at issue | 430 | 42 |
| Different friendly formation center before the next review | 329 | 35 |
| Different friendly objective occupation before the next review | 105 | 0 |
| Different opposing orders at the next review | 21 of 461 | 6 of 42 |
| Better result | 8 | 4 |
| Worse result | 8 | 8 |
| Unchanged result | 472 | 30 |
| Net change in friendly casualties across branches | −149 | +85 |

A General can be too hesitant in one situation and right to wait in another. The first-available rule cost four net wins. The 488 branches reuse 42 histories. Six games offered at least one way to improve, eight offered a way to do worse, and the other 28 kept the same result for every single switch. In 19 cases pressing replaced a transfer. Those are bundled changes. Even among the 240 switches from protection to pressure in the same sector there were four gains and five losses. This is a reason to study timing, not to force more attacks.

The default five-second window ends before the next review. A game ending sooner contributes its observed portion. The `firstMove` and `firstInside` fields count ticks from the intervention, with −1 for no detected change. The complete [decisions](pressure.jsonl) and [totals](pressure.json) retain games with unchanged results. A different accepted order on a later review can have several causes.

## Reproduction

Run from the repository root after installing the locked dependencies. `python3 -B tools/titan-trial/pressure.py` checks the archive. Append `--run /tmp/new-battlelab-pressure` to generate new games in an empty directory. Each original must repeat exactly including its trace. Each switch must match the original world before the decision, the General's legal input, scores and outgoing memory, and the concurrent opponent review. The runner stops if an input, finish, or archive changes.

## A second wide pair

The [matched second wave](swaps.md) reproduced all 36 finishes. On the thirty starts against five profiles the first wide pair won 14 and the second won 20. Average control margin rose from −0.01 to +21.74 seconds. Accepted orders rose from 1,457 to 1,685. On the six comparable starts against the released team, the first won one and the second won two. These are development games. The [wave summaries](waves.json) separate them from fresh comparisons. Verify with `python3 -B tools/titan-trial/waves.py`. For new simulations first run `python3 -B tools/titan-trial/series.py wave2 /tmp/new-battlelab-wide`.

For the frozen comparison, `python3 -B tools/titan-trial/series.py fresh /tmp/new-battlelab-wide --workers 3` records all games to their official finish. `python3 -B tools/titan-trial/fresh.py --write` computes the planned report. Without the flag it independently checks that report. The paired bootstrap draws the same starts with replacement within each field for every team, holding both seats together. The uncertainty describes variation across seeds on these four fixed fields. Model selection and other battlefields would add uncertainty.
