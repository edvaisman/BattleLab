# Did early training help the larger pair?

Gemini Neon’s second team supplied the 232,646-parameter checkpoints and 45 development games. Astra replayed all 45 with the selected pair, then ran three controls on the same starts. Every original winner, reason, end tick, control clock, casualty count, and both sides’ General counts matched. Twelve of 180 games are mirrors of the pair being tested. Exclude those from this table. Each row plays Fair, five profiles and the released pair in both seats on each of three starts.

| Pair | Wins, draws, losses | North Market wins | Salt Plain wins | Banner 250 wins | Press chosen / offered | Reviews calling reserves / eligible |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Before this training | 24, 0, 18 | 5 | 12 | 7 | 4 / 437 | 17 / 49 |
| 60 games, selected | 25, 0, 17 | 6 | 12 | 7 | 0 / 488 | 29 / 45 |
| 120 games | 28, 1, 13 | 9 | 12 | 7 | 0 / 520 | 26 / 42 |
| Released neural-v2 | 30, 0, 12 | 10 | 13 | 7 | 23 / 463 | 15 / 18 |

The delivered best file matches update 5 exactly. The team had already undergone earlier training before this experiment. Relative to that starting point, the selected team changed accepted work in 26 games, earned two new wins and lost one. The last checkpoint changed work in 36. Most of the difference in wins is on North Market. On this Banner start the 250-person army won every game against the 40-person army. Swapping the tested side simply gives everyone seven wins and seven losses there. The setup uses explicit `profiles-v8` everywhere to match the supplied games. The unversioned small-board launcher can produce different choices.

The initial telemetry counted all nonempty transfer lists. Every transfer opportunity on these 168 non-mirror trials was a reserve call. There was **no opportunity** to shift an active formation between commanders. An observed choice to reinforce alone cannot establish a willingness to move deployed troops. The replay tool checks the actual source, destination and accepted transfer list. It separates returning groups, reserves, active moves and same-sector assignments.

There are only **three distinct scenario starts**. These development comparisons cannot establish general strength or a clean effect of size. Retain both checkpoints and the current player. See the [press experiment](pressure-plan.md) for how to test the lack of attacks.

## Reproduce

Run `python3 -B tools/titan-trial/curriculum.py` from the repo root to verify the [180 games](curriculum.jsonl) and [table](curriculum.json). Add `--run /tmp/titan-curriculum` for a new directory or a resumable simulation. The submitted [45 cases](source/curriculum-reported.json) exclude wall time. The source weights are losslessly compressed with SHA-256 checked after expansion in [model.ts](../../../tools/titan-trial/model.ts). All actors get their own legal observations and recurrent states. Assert that replaying the deployed mirror from the other seat keeps the exact digest.
