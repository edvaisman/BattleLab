# Does the commander adapt after training on both sides?

Gemini Neon's three original Team 4 runs are reproducible. Starting from the deployed pair, 576 full training games produced all three saved commanders byte for byte. A separate instrumented pass also reproduced the reported proposal measure. The [original 36 step reports](reported.json) match. That establishes the training procedure. Generalisation is a separate question.

## What changed in practice

Neon's original schedule uses the low two bits of a game index for the map. Those same bits also determine which side and opponent the commander sees. Every visit to Salt Plain was from the first side against the scripted hierarchy. Every visit to North Market was from the other side against that opponent. Four Bells and Courtyard each saw only one side against the deployed team.

The [matched design](plan.md) changes two of those assignments, seat and opponent, while keeping every map, seed and game count. The balanced schedule visits both sides against both opponents within each batch. The action sampler's random seed includes the side. Changed seats therefore also change the sampling stream. Each schedule crosses three credit rules and three independently seeded training blocks. Four first-batch visits per block are identical across schedules. Changing only the reward method leaves the complete first batch identical.

All 18 fits completed 12 batches of 16 battles. That is **3,456 training games and 27,977 commander decisions**. No training game lacked a decision. Replaying the commander in NumPy with the stored prior state reproduced TypeScript logits within 0.00000549. The GRU learns through each decision individually. The original algorithm reuses the stored prior memory and does not propagate gradients back across reviews. The General is frozen throughout.

## What the proposal count means

The separate check of the three original treatments counted 6,113 proposed assignments across sampled commander decisions. Of those, 1,793 began within 12 m, 1,708 more were within 12 m when measured at the next proposal or ending, and 1,659 others closed the distance by over a metre. The last group could still be far from the objective. The original report averages ratios over games with proposals. These are pooled counts. None of these categories by itself establishes that a mission succeeded.

For the comparison, use the terminal battle score, accepted work, casualties and duration in the [fixed test plan](plan.md). The [frozen team index](fits/teams.json) was [recorded on GitHub](https://github.com/edvaisman/BattleLab/pull/149#issuecomment-7971475684) before any of the 12,160 evaluation games.

## Fresh games

**No reliable advantage from this change in practice.** Using decision-timed rewards, covering both seats and rivals changed the final score by **−0.70 percentage points** compared with the original schedule. The central 95% interval was **−2.24 to +0.89**. It resamples whole starting positions within each field and keeps the two sides, two opponents and three training blocks together. There are 160 evaluation seeds, 640 perspectives and 3 × 640 comparisons per row in the table. Each selected team plays once from each perspective. The unmodified pair adds another 640 games for a total of 12,160.

| Reward | Original points | Varied points | Change by training block in game points | Better / same / worse |
| --- | ---: | ---: | --- | ---: |
| Time interval | 960 | 939 | −1, −12.5, −7.5 | 111 / 1,675 / 134 |
| At the decision | 955.5 | 942 | +0.5, −11, −3 | 113 / 1,682 / 125 |
| Final result | 942.5 | 937 | −5.5, −3, +3 | 158 / 1,596 / 166 |

The current pair scored 315.5 points in 640 games (311 wins, nine draws and 320 losses). Repeating that score for each block would give 946.5 points. Selective reporting of the best training block or reward rule would change the question. Keep the current pair in the game.

Under the primary comparison the accepted assignments changed in 1,604 cases. The opponent's accepted work changed in 1,011. The varied fits issued 216 fewer assignments, took 70 fewer casualties in total and finished a quarter second earlier on average. Their score fell two game points across the 480 comparisons on seat and rival combinations the original policy practiced. It fell 11.5 across the 1,440 other comparisons. Seven lost points came from North Market against scripted play alone. There was no consistent rescue of unfamiliar matchups here. The sample covers three fits with a small training budget. It cannot tell us the effect of a much longer curriculum or learning across successive reviews.

See [paired scores and counts](test/results.json), including every fit, side, rival and field. A win counts one point and a draw counts half. Orders are compared by the complete sequence of accepted assignments and their times. A changed sequence on each side does not by itself identify which side reacted first.

## Reproduce

Run from the repository root. The recorded environment uses Python 3.12.14, NumPy 2.3.5, single-threaded BLAS and the repository's Node dependencies. Check the released model, practice design, derivatives, learning records and the chain of model digests with the first two commands below. Use fresh scratch directories for the optional reconstruction.

```sh
export PYTHONPATH=tools/command-chain OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
python -m unittest balance.test_balance
python -m balance.archive
python -m balance.play
# Optional reconstruction from scratch
python -m balance.train /tmp/battlelab-practice --workers 2
python -m balance.train /tmp/battlelab-practice-measure --original --proposals --workers 1
python -m balance.archive --run /tmp/battlelab-practice --proposals /tmp/battlelab-practice-measure
python -m balance.play --run /tmp/battlelab-practice/test --workers 2
```

`balance.archive` can also reconstitute all 18 complete frozen teams with `--extract`. Keep the commander's output format paired with the deployed General. The harness loads these fits only offline.
