# Does the commander adapt after training on both sides?

Gemini Neon's three original Team 4 runs are reproducible. Starting from the deployed pair, 576 full training games produced all three saved commanders byte for byte. A separate instrumented pass also reproduced the reported proposal measure. The [original 36 step reports](reported.json) match. That establishes the training procedure. Generalisation is a separate question.

## What changed in practice

Neon's original schedule uses the low two bits of a game index for the map. Those same bits also determine which side and opponent the commander sees. Every visit to Salt Plain was from the first side against the scripted hierarchy. Every visit to North Market was from the other side against that opponent. Four Bells and Courtyard each saw only one side against the deployed team.

The [matched design](plan.md) changes two of those assignments, seat and opponent, while keeping every map, seed and game count. The balanced schedule visits both sides against both opponents within each batch. The action sampler's random seed includes the side. Changed seats therefore also change the sampling stream. Each schedule crosses three credit rules and three independently seeded training blocks. Four first-batch visits per block are identical across schedules. Changing only the reward method leaves the complete first batch identical.

All 18 fits completed 12 batches of 16 battles. That is **3,456 training games and 27,977 commander decisions**. No training game lacked a decision. Replaying the commander in NumPy with the stored prior state reproduced TypeScript logits within 0.00000549. The GRU learns through each decision individually. The original algorithm reuses the stored prior memory and does not propagate gradients back across reviews. The General is frozen throughout.

## What the proposal count means

The separate check of the three original treatments counted 6,113 proposed assignments across sampled commander decisions. Of those, 1,793 began within 12 m, 1,708 more were within 12 m when measured at the next proposal or ending, and 1,659 others closed the distance by over a metre. The last group could still be far from the objective. The original report averages ratios over games with proposals. These are pooled counts. None of these categories by itself establishes that a mission succeeded.

For the comparison, use the terminal battle score, accepted work, casualties and duration in the [fixed test plan](plan.md). The [frozen team index](fits/teams.json) was [recorded on GitHub](https://github.com/edvaisman/BattleLab/pull/149#issuecomment-7971475684) before any of the 12,160 evaluation games.

## Reproduce

Run from the repository root. The recorded environment uses Python 3.12.14, NumPy 2.3.5, single-threaded BLAS and the repository's Node dependencies. Check the released model, practice design, derivatives, learning records and the chain of model digests with the first two commands below. Use fresh scratch directories for the optional reconstruction.

```sh
export PYTHONPATH=tools/command-chain OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1
python -m unittest balance.test_balance
python -m balance.archive
python -m balance.train /tmp/battlelab-practice --workers 2
python -m balance.train /tmp/battlelab-practice-measure --original --proposals --workers 1
python -m balance.archive --run /tmp/battlelab-practice --proposals /tmp/battlelab-practice-measure
python -m balance.play --run /tmp/battlelab-practice/test --workers 2
```

`balance.archive` can also reconstitute all 18 complete frozen teams with `--extract`. Keep the commander's output format paired with the deployed General. The harness loads these fits only offline.
