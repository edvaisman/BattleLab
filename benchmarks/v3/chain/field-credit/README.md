# Can the field commander use a better order?

Keep the released neural-v2 team in play. The fixed-General experiment changed orders in 521 of 1,440 new games. Those changes gained 18 wins and cost 23. On this schedule the existing learned commander does substantially better than a scripted commander under the same General. Much of the difference comes from one field.

## What changed

Starting from the [locked plan](plan.md), Astra froze the 32,243-parameter General and the observation encoders and private recurrence of the 13,587-parameter shared commander. Only its final 3,553 parameters could change. Each observation comes from the legal reports. In each eligible world the test saved one real review, replayed it unchanged, and tried every other legal local choice to the real finish. Later decisions by both sides remained free. The learner compared the alternatives after subtracting their common mean. It received no extra reward for issuing more orders.

| Round | Starts | Legal menus | Other choices | Finishes including repeats | Menus with an outcome change | Selected epoch | Development wins / 576 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 1,776 | 1,551 | 3,106 | 6,433 | 296 | 1 | 314 |
| 2 | 1,776 | 1,569 | 2,988 | 6,333 | 265 | 18 | 308 |
| 3 | 1,776 | 1,582 | 3,083 | 6,441 | 282 | 22 | 310 |

The 19,207 finishes include 6,069 from self-play, counting alternatives and repeats. **5,328 starts** is the appropriate measure of starting diversity, with both seats included. In 626 starts no eligible choice arose. All 4,702 repeated original decisions matched. Every alternative changed accepted work. The movement check recorded a difference for 6,345 alternatives within its window. The [delay check](controls.json) followed 200 of the other alternatives longer. It found 89 motion changes and eight result changes. An immediate lack of visible movement does not establish an idle order.

The released team won 310 of the [576 development games](selection.json). Select round 1 with SHA-256 `a1cb4a75a7ea723b7b69d8d0cd7c094bb5e75184ac2554f2ca6960e5fe2c80d8`, [fixed before qualification](https://github.com/edvaisman/BattleLab/pull/149#issuecomment-7964030830).

## Held-out games

Each commander faced the scripted hierarchy and neural-v2 from both sides on 120 seeds per matchup. For the scripted commander comparison only, the General on our team stayed neural. Score a win as 1 and a draw as half. The central 95% intervals use 10,000 resamples of whole seed pairs within matchups. They measure variation across these evaluation starts, without estimating training-seed uncertainty.

| Commander under the same trained General | W / D / L | Score | Side A / B | Accepted work | Own losses |
| --- | ---: | ---: | ---: | ---: | ---: |
| Released | 772 / 0 / 668 | 53.61% | 48.61% / 58.61% | 17,458 | 38,767 |
| Round 1 | 767 / 0 / 673 | 53.26% | 48.33% / 58.19% | 17,488 | 38,807 |
| Scripted | 621 / 2 / 817 | 43.19% | 38.75% / 47.64% | 12,690 | 41,195 |

[Round 1 minus released](primary-candidate.json) was **−0.35 percentage points**, 95% interval **−1.18 to +0.56**. The planned positive lower bound was missed. [Released minus scripted](primary-rules.json) was **+10.42 points**, interval **+7.95 to +12.88**. Salt Plain accounted for 123 of those 150 net game points. North Market accounted for 26 and Four Bells for one. Against itself the released team scored 360 wins and 360 losses by construction. The matching digests check reproducibility.

## Same order, opposite effects

In [two development replays](dev/examples.json), the experimental commander picked Near edge in place of Spread. The General's order and the other simultaneous decisions stayed fixed. After this one change the released pair resumed. Across all [576 starts](dev-once.json) the first disagreement alone changed work in 208 games, gaining six and losing four.

* **Salt Plain, A, 19,503,009.** At 26 seconds under Protect, two squads switched from sweeping the wings to securing ground. Squad 4 first moved differently at 33.7 seconds. The other side sent a wing order in the original at 41 seconds and continued without new work in the alternative. At 51 seconds A issued a wing order in the alternative. A went from a loss with nobody present and 37 casualties to a win with 12 present and 27 casualties.
* **Salt Plain, A, 19,503,017.** At 21 seconds the same change moved Squad 1 immediately. One of its partners was already inside with six people. Both sides' accepted work differed at 26 seconds. A went from a win with six present and 32 casualties to a loss with none present and 37 casualties.

## Transfer

The [six transfer cells](transfer-candidate.json) have different opponents, objectives and sample sizes. Report each separately. Each entry uses both seats. District starts from the same reserve handoff. The three 3,000-person games use `profiles-v8`.

| Field and opponent | Pairs | Released wins | Round 1 wins | Gained / lost | Change in own casualties |
| --- | ---: | ---: | ---: | ---: | ---: |
| Four Bells mirrored, scripted | 64 | 68 | 69 | 1 / 0 | +5 |
| Long Orchard wooded, scripted | 64 | 122 | 122 | 1 / 1 | −106 |
| Market District, Fair | 48 | 72 | 59 | 10 / 23 | +4,504 |
| Contested Ridge, Daring | 8 | 5 | 12 | 7 / 0 | −1,252 |
| Wooded Valley, Balanced | 8 | 10 | 8 | 1 / 3 | +346 |
| Mixed Crossing, Disciplined | 8 | 8 | 8 | 0 / 0 | 0 |

On District A fell from 37 wins to 23 of 48, while B rose from 35 to 36. On Crossing B won every start under both commanders. The Ridge result and the District weakness motivated a [fresh, separately registered retest](confirmation/plan.md). Do not use those small cells to pick a team.

## Does the commander respond to the General?

The [separate study](duty/plan.md) kept the original team throughout. Of 3,860 later reviews with a press available, the General selected it 67 times. At the first comparable post-opening decision in each of 328 starts it always chose Protect. Asking the same commander to press instead changed 308 sets of accepted orders, 249 tactical choices, 124 movement traces and 58 objective-occupation traces during the first five seconds. The switch improved 19 results and harmed 25. Comparing the same menu with only the stated duty changed affected all 548 probes' scores and changed the highest-ranked action 135 times. [Counts by field and opponent](duty/report.json) show why rewarding a higher attack frequency would be risky.

The next behavioral test should teach a commander to recognize when closing in would pull an effective squad from the objective. Compare the same local choice with and without a covering partner and trace how long either can keep contributing after the opponent responds. Keep the [two-level timing comparison](timing/plan.md) independent.

## Reproduction

Use the locked pnpm dependencies and a CPU PyTorch environment for fitting. The run used float64 with one PyTorch thread. In the repo root, verify the compressed records, reconstruct each candidate from the named base, recompute the selection and estimates, then regenerate the two examples.

```sh
python3 -B tools/command-chain/field_verify.py
python3 -B tools/command-chain/field_duty.py
node --import tsx tools/command-chain/field-trace.ts | cmp - benchmarks/v3/chain/field-credit/dev/examples.json
```

To repeat the experiment in a new output directory, run the following. Repeating a command in that same directory resumes its fixed schedule. Keep the original simulation revision and the same toolchain for exact comparisons.

```sh
set -e
out=$(mktemp -d)
for round in 1 2 3
do
  python3 -B tools/command-chain/field_credit.py --round "$round" --out "$out"
  python3 -B tools/command-chain/field_fit.py --round "$round" --out "$out"
done
for team in released round1 round2 round3
do
  python3 -B tools/command-chain/field_compare.py dev --out "$out" --team "$team"
done
python3 -B tools/command-chain/field_compare.py select --out "$out"
python3 -B tools/command-chain/field_compare.py dev --out "$out" --team once
for team in released candidate rules
do
  python3 -B tools/command-chain/field_compare.py primary --out "$out" --team "$team"
done
for team in released candidate
do
  python3 -B tools/command-chain/field_compare.py transfer --out "$out" --team "$team"
done
python3 -B tools/command-chain/field_compare.py report --out "$out"
python3 -B tools/command-chain/field_duty.py --run "$out/duty"
```

Checks without new simulation verify archived information. Raw optimizer tensors and the full training observations are reconstructed by rerunning the jobs. The shipped pair, combat, scenario files, saves and replay versions stay unchanged.
