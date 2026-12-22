# When should archers push again?

[Play the comparisons](https://battlelab-v3-playtest.edvaisman.chatgpt.site/archers.html#renewal). Choose the Valley example for a difference in losses or Ridge for a different winner. Every link starts a complete 3,000-person battle with the featured formation selected. A player intervention will change the run.

## Two versions of the same order

Only foot archers out of arrows clearing space under a direct push can change their forward target. In both versions they can still move sideways and retreat. The objective counts each eligible soldier. The formation's movement planner uses a separate threshold of 62% of its active people inside at once.

- `profiles-archers-repeat-v1` lets the group advance again whenever it falls below that threshold on the same push.
- `profiles-archers-once-v1` remembers reaching the mark for that accepted order. A fresh order can authorize a fresh push. Taking manual control clears the record. It uses the formation's own assignment and objective count and survives a checkpoint reload.

Standard play remains on its existing rules. The original hold-back trial remains playable. No weights, combat strengths or scoring rules change.

## What happened

Both blocks use four maps, every pairing of the five Generals and both seating orders. We measured the first affected formation in each changed battle for up to 400 ticks at 20 ticks per second. The losses below belong to those formations during that interval. The winner and time limit counts cover whole games.

| Starts | First affected formations | Losses with repeats | Losses with one push | Winner changes | Time limits, repeat to once |
| --- | ---: | ---: | ---: | ---: | ---: |
| 80 starts, seed offset 0 | 10 | 39 | 10 | 0 | 11 to 11 |
| 80 starts, seed offset 3 | 17 | 80 | 17 | 1 | 10 to 11 |

The 27 formations lost 92 fewer archers in total. Five lost fewer and 22 lost the same number. Their combined time inside the objective fell from 571,826 to 473,168 person-ticks. Across both armies at the earlier finish of each pair there were 336 additional survivors in total. The outcome depends on terrain, orders and timing.

- **Valley 18120000, Balanced vs Disciplined.** The second army's left archers satisfied the push at tick 7220. At tick 7714 only 44 of 73 were inside, two short of the mark. At tick 8113 repeating had 51 alive and 40 inside. One push had 63 alive and none inside. Disciplined won 71–96 in both games.
- **Ridge 18100003, Disciplined vs Balanced.** The first army's left archers met the mark at 5520, then fell below it at 5534. At 5933 all 149 remained alive under either rule. Repeating kept 103 inside against 91 after one push. Disciplined won 112–72 with repeats. Balanced won 54–77 with one push. Both games ran to the time limit. This comparison changes the rule for both whole armies. It cannot isolate the effect of a single formation on the final score.

## Separate checks

The 640 independent starts in `holdout-*.jsonl` compare ordinary play with holding archers back. Targets changed in 502 pairs and final states changed in 499. Three Crossing pairs converged. Winners changed in 90 pairs and time limits rose from 61 to 65. Both armies together had 56,194 additional survivors at the earlier finish in each pair, summed over the 640 pairs.

The 32 calibration starts in `calibration.jsonl` test five approaches. Time spent stalled outside under a push fell from 32,447 formation-ticks when held back to 9,818 when repeating or 10,053 with one push. The stalled cases remain an important limitation. These two samples use distinct seeds and are excluded from the 160 paired starts above.

## Reproduction

Gemini Neon supplied the raw results. The four holdout files combine the eight input files per map from the independent db46c03 study. The renewal and calibration files retain the 21e8ca2 delivery rows, with JSON whitespace normalized. The two shared modes in calibration matched the earlier study across all 64 common endpoints. Renewal indices 0–79 and 240–319 are the two delivered blocks. The first 20 overlap earlier repeated-push controls and are counted only once.

| Input | SHA-256 |
| --- | --- |
| 640-pair reference archive | `4f1e99953fdfe7332d49c04000c446728fb8f4da96ed621ed5fade4dd81f5ad6` |
| 21e8ca2 follow-up archive | `b824ed8f418f576a238be1cb36f3a8448d4da74dfb613988f05e0aca7622a5d2` |

From the project root, run `python3 -B tools/profiles/archer_evening.py OUT` to verify the rows and build the comparison. The existing CSV files describe the original 80 and 20 starts. The new paired rows are in [renewal.jsonl](renewal.jsonl).

Run `pnpm test tests/archer-fulfillment.test.ts tests/archer-playtest.test.ts` to simulate both featured battles, check the recovery boundary and round-trip all four sets of launch options. The offline study used a temporary record outside the game state. The new trial stores the completed order in the field state, so compare physical counts and scores to Neon and compare state digests across uninterrupted and resumed runs within each rule.
