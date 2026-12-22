# Does the Ridge result survive a retest?

The [transfer games](../transfer-candidate.json) raised a specific question. In eight Ridge pairs against Daring, the selected commander gained seven games without losing one. In Market District the same team lost 13 net wins in 48 pairs, with most harm on side A. These are exploratory findings from the original study. Test them once on new starts before interpreting them.

Freeze the released pair `2c6ea1df59ce1f4fe5e8bdd0042277c5872f47d100d0181f336f881376d912fd` and the first round `a1cb4a75a7ea723b7b69d8d0cd7c094bb5e75184ac2554f2ca6960e5fe2c80d8` from [selection](../selection.json). Use the existing head, released General and `field-worker.ts` exactly as in qualification. No adaptation after selection. Seed here means the existing engine seed for a fixed scenario. It does not randomize the authored terrain or spawn geometry.

| Field | Opponent | First seed | Consecutive seeds, both seats | Arms |
| --- | --- | --- | ---: | --- |
| Ridge | Daring | 39000000 | 64 | Released, candidate, first disagreement only |
| Ridge | Disciplined | 39001000 | 32 | Released, candidate |
| Wooded Valley | Daring | 39002000 | 32 | Released, candidate |
| Market District | Fair, common opening | 39003000 | 64 | Released, candidate |

Use `profiles-v8` on the three 3,000-person matchups and the same common reserve release on District. Each pair is one seed played in both seats. A win scores 1, a draw ½ and a loss 0. Keep all official outcomes. Require the first General instruction to match and check the complete result and accepted work in every game with no changed choice. Preserve one model per slot and identical order budgets and observation rights.

One primary test. For Ridge versus Daring, take the change in score from replacing the commander for the whole game, averaged over both seats. Compute the central 95% interval of 10,000 resamples of the 64 whole seed pairs (seed 3731). A lower bound above zero supports the gain against this style on Ridge. Report both seats, accepted work, losses and the count of better and worse results even if the result disappears. On the same starts change only the first disagreement with the released continuation. Verify the same first disagreement in both experimental arms and report the effect separately.

Secondary comparisons test another opponent on Ridge, another field against Daring and the separate District weakness. Include the same estimates for each board independently. No secondary promotion rule, pooled headline or retuning on these 896 games.
