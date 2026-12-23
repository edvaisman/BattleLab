# Repeated self-play at three policy sizes

The [plan](plan.md) is fixed. The first runs are in progress. There are no qualification scores here yet.

This test starts with random weights. The General learns which army order to choose. A separate policy learns to choose a tactic for each command, using different memory for each one. Each choice comes from the game's existing legal list. The policy attends to its own formations and available options, updates its GRU and scores each option using both its encoding and the updated state. The trainer also fits a critic at each level. Only the actors are exported.

The training objective, sampling, neural layers, legal observations and engine step are shared with the existing learner. The [study's driver](../../../../../tools/command-chain/scale_study/fit.py) keeps both optimizers and the full ledger together in one replaceable file. The policy hash at each step must match the next step's input. All actor scores are checked by the independent TypeScript and PyTorch implementations. A separate check compares the carried state across successive decisions. Weight hashes cover the full-precision actors during optimization and the six-decimal exports separately. The deployed parser still rejects wider layers.

## Engineering checks

* The original rollout and the explicit small adapter returned identical full histories on eight unused pilot games, one visit to each training schedule position, including 239 votes.
* On six development games the evaluation worker matched the original timing worker on every common field, including accepted work, opponent replies, final state and both levels' decision counts. Repeating each run also matched. Clock readings are excluded.
* The large pair's discarded practice batch contained 779 General and 661 commander decisions. The maximum difference between the two implementations' scores was below 0.00000065. This checks the arithmetic. Strength is measured on held-out games.
* In the first scheduled batch of the first block the two small runs produced identical initial actors, orders and results over all 48 games. Both made 890 General and 716 commander decisions. Changing only the reward boundary changed both levels' returns and the next pair's weights. The medium and large runs had 844 / 695 and 875 / 708 decisions on the same worlds.

Training time in the ledger counts wall time inside an update with concurrent work. Decision times in the replay worker include scheduling noise. Do not treat either as a phone frame-rate estimate. Repeat counts use successive choices in the same slot. At headquarters this requires the same directive, focus and transfers. For local commands it requires the same duty and tactic. The separate accepted-order hash covers the actual sequence of recipients, ticks, destinations, methods and partners.

## Reproduction

Install the locked Node dependencies. Use CPU PyTorch, one thread and float64 as in the timing study. Check out the same simulation revision. Split blocks or teams across processes with distinct output folders for each pair. Reusing the same root for a pair resumes the last atomic checkpoint. Avoid running the same pair twice concurrently.

```sh
set -e
export PYTHONPATH=tools/command-chain
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1
out=$(mktemp -d)
python3 -B -m scale_study.test_design
python3 -B -m scale_study.test_evaluate
pnpm exec vitest run tests/chain-scale-study.test.ts
python3 -B -m scale_study.audit
python3 -B -m scale_study.fit "$out" --block -1 --team large --until 1
python3 -B -m scale_study.audit --pilot "$out"
python3 -B -m scale_study.fit "$out" --workers 3
python3 -B -m scale_study.models --archive "$out"
python3 -B -m scale_study.models
```

For a new reproduction, compare the policy SHA-256 values before using any evaluation results. Use a clean checkout with the generated teams and matches directories absent when producing a new archive. Timings vary and the tools refuse to replace different evidence. Record the digest of the complete team index externally before opening the evaluation worlds. Supply that recorded digest as `PIN` below. The worker replays the first seed in both seats for each matchup. The clock itself is outside all policy and equality checks.

```sh
python3 -B -m scale_study.evaluate --run "$out" --pin "$PIN" --workers 3
python3 -B -m scale_study.evaluate --archive "$out" --pin "$PIN"
python3 -B -m scale_study.score --write
python3 -B -m scale_study.evaluate
python3 -B -m scale_study.score
```
