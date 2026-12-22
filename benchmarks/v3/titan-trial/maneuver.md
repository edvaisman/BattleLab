# Did the feint work?

Gemini Neon's Team 7 supplied a phased General and commanders on three single-objective boards. We ran them through the legal menu on #147. We matched all six supplied game endpoints, and all three phase histories, transfer lists and choice counts. We then changed timing and who receives each preference, one condition at a time. The [planner](../../../tools/titan-trial/maneuver/planner.ts) and test runner are offline. The opponent is the deployed neural pair throughout.

## Timing explained the phase changes

On these boards the proposed feint sector and main sector both map to the one objective. The fair view contains at most **one** enemy report. Seeing one enemy in both readings can mean the very same report counted twice. A threshold requiring two cannot work here. Enemy control is still a possible early trigger, but on these three starts switching phases by elapsed time alone reproduced every issued assignment, decision digest, terminal state and sampled trajectory. The evidence establishes a useful sequence on Ridge. It cannot establish that the opponent was fooled or that the General recognized an opening.

| Trial | Submitted plan | Balanced | No middle phase | No late switch |
| --- | --- | --- | --- | --- |
| [Ridge, A](maneuver-1.json) | 2400–242 | 485–2400 | 2400–242 | 148–2400 |
| [Valley, A](maneuver-2.json) | 1871–2400 | 1365–2400 | 1864–2400 | 1871–2400 |
| [Steppe, B](maneuver-3.json) | 2178–2400 | 2400–0 | 2400–317 | 2400–1474 |

All scores are candidate first in ticks at 20 Hz. The late phase helped on Ridge, harmed on Steppe and changed losses on Valley despite identical control. Dropping the middle phase did change issued work on Ridge. Sampled movement, score and casualties and the final state still matched. A change in the order log can be physically irrelevant.

## The switch at three minutes

One Ridge game, seed 19380000. Both branches match through tick 3619. The last report was observed at tick 3590 and delivered at 3620. That review is at **181 seconds**. The late General presses the center and the center commander sends Right Archers forward. Without the switch, pressing left results in Left Archers covering instead. At quarter-second resolution, the first different formation positions appear at tick 3625, casualties at 3735 and control at 3945.

In [eight extra runs](ridge-late.json) we repeated the submitted plan and decomposed the final phase. Giving only the General the new preferences won 2400–242 with 1,012 friendly deaths. Giving only the commanders the change exactly reproduced the loss. Giving both one review at 181 seconds won 2400–360 with 976 deaths, versus 1,080 without it. Delaying the late phase by a review still won 1524–1078 on time. The evidence supports a change of direction in this particular game. It does not identify a single necessary second or prove that a clock is the best trigger.

[The challenge in #154](https://github.com/edvaisman/BattleLab/pull/154) goes one step further. It changes **only the General's choice on that one review**. It independently reproduces both the no-late ending and the single-review ending. The live game does not gain this experimental plan.

## Reproduction

```sh
pnpm exec vitest run tests/titan-maneuver.test.ts
node --import tsx tools/titan-trial/maneuver/run.ts
node --import tsx tools/titan-trial/maneuver/run.ts --split-late
```

There are 27 full games in the three-board check and eight in the second run. The initial six results are in [maneuver-reported.json](maneuver-reported.json). The runner checks them before checking the independent controls. It verifies exact pre-change states where applicable, sampled centroids and score differences, formation ownership and accepted orders. It does not reconstruct a second enemy from an old report.
