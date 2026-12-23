# Training two command levels in live battles

[Neon Build III](https://github.com/edvaisman/BattleLab/issues/162), delivery 39, based on `1c587ced27ea657899011214b81c74894fd81dfc`. This experiment is offline. The original five model files and [results](RESULTS.json) are preserved. Two independent runs, one on the source engine and one on the integration engine, reproduced the original five packed files byte for byte.

## What learned

The General has 32,243 parameters and a recurrent memory of width 40. Field commanders use a separate 13,587-parameter network with a memory of width 24 per command. Both score legal orders using the existing observations. The policy pair has 45,830 parameters and fits in about 62.5 KB of JSON after per-tensor signed 8-bit quantization and base64 encoding. Two critics used only while training have 5,474 and 4,962 parameters. They predict discounted return and win probability.

Each run takes 230 simulated games. First measure the prior, imitate scripted decisions in 24 games and train three generations of live self-play. Each generation plays 30 collection games including mirror play, earlier checkpoints, a fixed opponent and a higher-temperature opponent. It gets a fresh update using PPO and plays 12 development games. Each slot receives the change in shared potential between its decisions plus the terminal outcome at the end. The collector independently checks every step against the potential just before the next choice. The largest cumulative discrepancy was 2.23 × 10⁻¹⁶ or less. The trainer uses a discount of 0.99 per decision. The critic baseline reduces variance but does not identify which subordinate caused a shared reward.

| Run | Choices by both sides, including evaluation | Choices during collection | Used for imitation | Used for self-play updates | Selected |
|---|---:|---:|---:|---:|---|
| Delivered | 9,099 | 4,811 | 547 | 2,647 | Generation 2 |
| Sampling correction | 8,950 | 4,696 | 547 | 2,540 | Generation 3 |

Only the last two counts before the selection column contribute gradients. The much larger figure including evaluation overstates the experience available for training. Both runs tied at five wins in twelve development games in every generation, including imitation. The old selection rule can replace a tied model when its rounded margin is equal. No candidate earned a change to the game default.

## Audit the exploration probabilities

During training a player drawing a legal action from a menu of size K uses `0.9 × softmax(logits / 1.15) + 0.1 / K`. The original update evaluated the new policy using ordinary softmax over higher precision weights. Its reported probability could differ from the behavior that generated the action even before learning began.

On the [same 2,647 original choices](../../benchmarks/v3/neon/exploration/original-alignment.json), the mean absolute error of the pre-update probability ratio from one was 0.099824. For 196 choices it was already outside the 0.8–1.2 clipping band. Matching the exploration rule reduced the error to 0.006596. Also starting from the actual quantized model brought it to 0.000010 with zero choices outside. A small residual comes from reconstructing the stored observations and log probabilities at limited precision. Being outside the band alone does not imply PPO clipped the gradient.

`--match-sampling` uses both changes, including the derivative through the uniform mixture. The [new run](../../benchmarks/v3/neon/exploration/matched.json) has its own [audit](../../benchmarks/v3/neon/exploration/matched-alignment.json). Its archived generation 2 and 3 files are under `benchmarks/v3/neon/exploration/`. The generated `artifacts/promoted-best-int8.json` in that run is identical to its generation 3 file. The experiment does not change inference for a player.

## What happened in play

The original assessment sampled one seat per seed. On the twelve original tests, swapping just the General won eight games, just the commanders seven, both six. Clearing both memories every review won nine. On the opposite seats the paired and cleared variants each won six. See [the original losses](FAILURE_CASES.md).

We tested fourteen team configurations in all 52 seat assignments. Totals below are wins against the original pair. Each column holds the opponent and the order menus constant. A seed and its reverse are related.

| Policy | Published 12 | Reversed 12 | New small 24 | New Supply Lines 4 |
|---|---:|---:|---:|---:|
| Original pair against itself | 8 | 4 | 12 | 2 |
| Imitation | 7 | 6 | 12 | 2 |
| Delivered generation 2 | 6 | 6 | 12 | 2 |
| Delivered generation 2 with memory cleared | 9 | 6 | 12 | 2 |
| Corrected generation 3 | 7 | 6 | 12 | 2 |
| Corrected generation 3 with memory cleared | 8 | 6 | 12 | 2 |

On the 28 fresh comparisons all fourteen configurations produced the same winner on each assignment. Comparing the two **third generations** changed eight command histories and four final troop counts. No winners changed. Memory and sampling can alter decisions here. The evidence for winning more often is weak. Further tests should vary the situations and objectives.

## Reproduce

Use the repository's Node dependencies and Python 3 with NumPy. Give each run a new output folder. Omitting `--out` creates a temporary folder. Original development seeds are in 102,000,000–102,849,999, with test seeds in 102,850,000–102,999,999. The independent test driver uses 68,920,000–68,920,013 for new starts.

```sh
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1
python3 -B tools/v4-s3-t10/train.py --gradcheck
python3 -B -m unittest discover -s tools/v4-s3-t10
pnpm exec vitest run tests/v4-s3-t10-selfplay.test.ts
python3 -B tools/v4-s3-t10/run_experiment.py --out out/original
python3 -B tools/v4-s3-t10/run_experiment.py --match-sampling --out out/matched
node --import tsx tools/neon/experience.ts > out/original-games.jsonl
node --import tsx tools/neon/experience.ts --matched > out/matched-games.jsonl
python3 -B tools/neon/experience_report.py
python3 -B -m unittest discover -s tools/neon -p 'test_experience.py'
```

The report reads [416 original games](../../benchmarks/v3/neon/experience-runs.jsonl.gz) and [312 sampling comparisons](../../benchmarks/v3/neon/matched-runs.jsonl.gz). The driver pins every file before use and compares the predecision state, opening, full command history and survivors. The report checks the corresponding model identities, memory resets, paired seeds and legal end states. The CLI only writes the archives when given a file and cannot replace an existing archive.
