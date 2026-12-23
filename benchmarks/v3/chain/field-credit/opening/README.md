# The first disputed order

[What we set out to measure](plan.md) · [Field trials](../../../../../tools/command-chain/opening/trial.ts) · [Formation forecast](../missions/plan.md)

Run from the repository root with the existing training environment, Node with tsx, and Python with NumPy and CPU PyTorch. Every intervention applies at one review. The game then continues normally to its official ending. Every legal choice receives a full continuation. The weight file in the game is read only.

```sh
export PYTHONPATH=tools/command-chain PYTHONDONTWRITEBYTECODE=1
export OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
python -m opening.test_opening
pnpm exec vitest run tests/chain-opening.test.ts
# Recreate the full ledger in a fresh working directory
python -m opening.collect --run /tmp/field-openings --workers 2
python -m opening.score --archive /tmp/field-openings
# Recheck the archived ledger and the bootstrap without simulation
python -m opening.score
# Once the formation forecast has been selected and frozen
python -m opening.predict --archive
python -m opening.predict
```

## What the checks cover

* The first disputed order belongs to **one** commander. A forced vote still computes the original policy output and carries the same memory forward. The replays compare the prefix, the decision inputs, the memberships, all other votes and the actual simultaneous work. First repeat the learned vote and require the same ending, motion and order history.
* The unmodified game is a second control on the first two offsets of all six matchups. A custom measuring callback identifies itself as the neural team for both sides. Against a scripted opponent this leaves one different field in the stock snapshot, the policy fingerprint of that side. Compare both original digests. Check and normalize that field only on a detached copy, then require the full state to match. The other rivals must match the original digest directly.
* Positions are samples of formation centers every quarter second. Early motion and time inside are restricted to the chosen commander's formations for the five seconds through the tick before the next review, or less if the battle ends. Inside is measured in person-ticks. Movement covers all formations. The score margin is in control ticks, twenty per second. Casualties and withdrawals count different people.
* The predictor is evaluated on **the same legal menus**, after selection elsewhere. It receives the pre-order features for formations and possible work, with all future labels blank. The ordinary pick is used for the threshold check. The script, opponent, seed and endings are excluded from inference. Python and the browser evaluator must choose the same intervention. We hash the picks before looking up any result. Exact overlap uses the float32 observation with member and plan order removed.
* The examples in the automated tests are outside the new starts. On North Market, seat A at 19,020,000 loses after the scripted choice and wins after the learned choice. On Salt Plain, seat B on that seed has the same inputs, assignments and initial movement against two rivals. The same proposed order wins against Fair and loses against the scripted opponent.
