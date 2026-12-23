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

## Results on 768 fresh seeds

The larger sample repeated **one half** of the early result. Keeping the trained commander's paired opening helped on Salt Plain. The scripted opening did **not** improve North Market overall. Both teams kept the released General and every subsequent policy decision. The only substitution was the first disputed commander vote. The rival and initial seat were fixed within the comparison.

Each row covers 128 seeds played from both sides. W/D/L is from our perspective. Change is the scripted vote minus the learned vote in percentage points, with a draw worth half a win. The 95% intervals resample both sides of each seed together. Better, same and worse count changes in game result.

| Rival | Field | Learned W/D/L | Script W/D/L | Change [95% interval] | Better / same / worse |
|---|---|---|---|---|---|
| Fair | North Market | 149/0/107 | 139/0/117 | −3.91 [−10.16, +2.34] | 39 / 168 / 49 |
| Fair | Salt Plain | 197/0/59 | 139/0/117 | −22.66 [−28.91, −16.41] | 19 / 160 / 77 |
| Scripted command | North Market | 143/0/113 | 135/0/121 | −3.13 [−9.38, +3.13] | 35 / 178 / 43 |
| Scripted command | Salt Plain | 176/0/80 | 148/0/108 | −10.94 [−18.36, −3.52] | 31 / 166 / 59 |
| Released neural | North Market | 128/0/128 | 128/0/128 | 0 [−5.08, +4.69] | 44 / 168 / 44 |
| Released neural | Salt Plain | 128/0/128 | 96/1/159 | −12.30 [−17.58, −7.03] | 29 / 166 / 61 |

The primary contrast, North Market change minus Salt Plain change against Fair, was **+18.75 points** [10.16, 27.73]. The corresponding differences were +7.81 [−1.95, 17.19] against scripted command and +12.30 [5.08, 19.53] against the released pair. These are differences across fields, each with its own setup, orders and seed block. They cannot isolate a terrain effect.

| Rival | Field | Seat 0 wins | Seat 1 wins | Extra losses per battle | Extra withdrawals | Control margin change in seconds |
|---|---|---|---|---:|---:|---:|
| Fair | North Market | 53 → 31 | 96 → 108 | +1.32 | +0.004 | +5.45 |
| Fair | Salt Plain | 100 → 77 | 97 → 62 | +4.17 | +0.027 | −29.33 |
| Scripted command | North Market | 45 → 31 | 98 → 104 | +0.50 | 0 | +6.45 |
| Scripted command | Salt Plain | 87 → 72 | 89 → 76 | +2.59 | +0.004 | −17.71 |
| Released neural | North Market | 55 → 46 | 73 → 82 | +0.19 | 0 | +6.47 |
| Released neural | Salt Plain | 42 → 42 | 86 → 54¹ | +2.32 | +0.004 | −19.63 |

¹ One additional draw. Each seat has 128 starts. The last three columns are per game across both seats. Control margin is our objective ticks minus theirs, converted to seconds. Its direction differs from the change in wins on North Market. Optimizing this proxy alone could reward a worse opening.

### What the troops did

All 1,536 first disagreements were at tick 20, for the first commander with two formations. All **changed the accepted work, movement before the next review and subsequent movement history**. No change in initial objective occupation was measured. Repeating the original choice matched every baseline. The 24 direct checks against normal play and both views of every neural mirror passed. The [full report](report.json) includes seat totals, movement, methods, jobs and exceptions. The [ledger](data/manifest.json) covers 6,590 offered options including the repeat.

* **North Market** offered all five choices on all 768 starts. The General was deploying. The trained commander paired the two formations, while the script left them on existing orders. Keeping existing orders cost 16 fewer people and gained a win for seat 0 on 55,000,006. On 55,000,005 the same change cost 11 extra people and a win. Pushing both formations instead scored 444 wins and one draw versus 420 wins for pairing across the three rivals. That is an exploratory comparison selected after seeing five options. It needs separate testing.
* **Salt Plain** offered three choices on 545 Protect starts and five on the other 223. On Protect the script anchored both formations. This earned 255 wins versus 360 with pairing. The same change saved 18 people and a win on 55,010,002 for seat 1, yet cost three extra lives and a win on 55,010,001. With Continue as the army directive, the script retained the existing orders and earned 128 wins and one draw versus 141 wins with pairing.
* Each field had 768 distinct observations. Across the whole menu they led to just nine different sets of work on North Market and eleven on Salt Plain. The small variety of jobs matters for generalization. No new rule or model has been put into ordinary play on this evidence.
