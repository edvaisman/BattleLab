# Skipping one repeated attack helped against one rival and hurt against another

The corrected-clock General often asks the same front to press again. In 512 new Four Bells starts, letting the previous plan stand at the first such opportunity gave the army **11 more wins**. It improved 51 outcomes, hurt 40 and left 421 unchanged. The paired difference was **+2.15 percentage points**, with a 95% interval of **−1.37 to +5.86**. These games do not establish a dependable gain. Keep the existing behavior.

A repeat is the same directive and front as at the last non-forced army choice. Twenty-five seconds can pass between them. The commander still chooses a tactic, even when headquarters says Continue. The [registered procedure](plan.md) preserves the same observations and memory at that decision and permits all later reactions.

## Four Bells

| Opponent | Side | Starts | Eligible | Natural wins | Wait once wins | Better | Worse |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Scripted hierarchy | A | 128 | 119 | 65 | 78 | 17 | 4 |
| Scripted hierarchy | B | 128 | 124 | 54 | 57 | 15 | 12 |
| Released neural team | A | 128 | 110 | 64 | 70 | 12 | 6 |
| Released neural team | B | 128 | 123 | 59 | 48 | 7 | 18 |

The net gain against the scripted team was 16 wins. The net loss against the neural rival was five. A difference between seats accounts for much of that apparent disagreement. From A, waiting improved the score against both rivals. From B the neural rival cost 11 wins. These are descriptive splits. Neither a seat label nor the opponent identity belongs in the policy as a shortcut.

There were 476 opportunities. In 61 a dispatch had arrived since the prior decision. Waiting once changed the reporting army's accepted work immediately in 460 starts and at some point in 464. Movement differed in 450 starts, headcounts in 420, control in 411 and enemy orders in 376. Total accepted assignments fell from 6,908 to 6,355. Own losses fell from 14,166 to 14,106. The effect of the full change includes the opponent's response.

## Two almost identical requests

Both examples face the scripted hierarchy. Both open with Press at 1 second and face another choice at 26 seconds. No new dispatch has arrived. On each natural branch the commander orders a push to secure the first objective. Waiting leaves that review without a new assignment.

* **59,000,010 · A.** Waiting saves the battle. Formation index 0 loses the new push toward (−120, −5). Movement differs at 26.25 s, formation headcount at 29.8 s and control at 31 s. Friendly orders differ again at 51 s and the first different enemy work arrives at 61 s. A narrow loss, 9,228 to 9,600 control ticks, becomes a 9,601 to 4,517 win. A takes one more casualty.
* **59,000,009 · B.** Waiting loses the force. Formation index 4 loses the push toward (−120, 5). Movement differs at 26.25 s, headcount at 30.35 s and control at 31.4 s. Friendly work differs again at 41 s and opposing work at 51 s. A narrow win for B, 9,600 to 9,287, becomes defeat with nobody present at 111.2 s. B takes eight more casualties.

Friendly orders changed again before the first different opposing assignments in both examples. These later friendly decisions cannot be attributed to a changed enemy order. Both records are in [the first 128 starts](games-00.jsonl.gz), entries 20 and 19 with zero-based indexing.

## Other legal responses and maps

The following are game points. Draws earn half a point. Only Wait once on Four Bells was the primary comparison. Cover once substitutes Protect on that front. Space out skips every eligible repeat.

| Map | Starts | Natural | Wait once | Cover once | Space out |
| --- | ---: | ---: | ---: | ---: | ---: |
| Four Bells | 512 | 242 | 253 | 238 | 250 |
| Salt Plain | 256 | 137 | 139 | 138 | 140.5 |
| North Market | 256 | 133.5 | 134.5 | 134.5 | 134.5 |

On Four Bells, covering once changed work immediately in 464 starts but movement in only 250. Spacing out 1,449 orders reduced accepted work to 5,513 and still produced three fewer wins than waiting once. Fewer orders alone is a poor training objective. A better next test is whether a second push keeps a useful squad in contact with the objective, using the last order and the current location of the group.

## Verify

The [complete inventory](index.json) fixes the eight parts, participants, first-choice controls and all estimates. There are 1,024 starts, 4,096 primary endings across the four conditions, 48 exact duplicates and 12 checks reissuing the original selection. Each interval sample preserves the two seats of a map seed. Variation over independent training runs remains a [separate experiment](../../scale-study/plan.md).

```sh
python3 -B tools/command-chain/repeat/study.py
python3 -B tools/command-chain/repeat/test_study.py
pnpm exec vitest run tests/chain-repeat.test.ts
out=$(mktemp -d)
python3 -B tools/command-chain/repeat/study.py --run "$out" --workers 2
python3 -B tools/command-chain/repeat/study.py --archive "$out"
```
