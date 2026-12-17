# The two frozen actors

This is the independent learning branch above [#119](https://github.com/edvaisman/BattleLab/pull/119). [The protocol](../protocol.md) fixes the candidate rule, primary test and controls. This branch uses its own command engine. Do not mix profile-field scores or training seeds into this comparison.

## What runs

Open a command mission in the V3 build and select **Neural v2 · Commanders** for either side. Keep Fair as the ordinary default. The General decides where to focus and which formations go to each commander. Each commander chooses among feasible packages of concrete orders for its current formations. Existing rules handle the bodies, equipment, fatigue, combat and player overrides. A malformed model falls back to the scripted hierarchy for the whole pair. A saved learned battle must match the policy fingerprint and memory dimensions.

The [General and commander](../../../../packages/simulation-core/src/v3/chain/network.ts) use separate parameters and private recurrent state. The army has 32,243 parameters and a 40-value memory. The field actor has 13,587 parameters and a 24-value memory for each commander. Commanders share weights. The observations contain 32 context inputs, 40 values per friendly formation and 56 per legal proposal. The actors pool the variable numbers of groups and proposals by learned attention. A gated recurrent unit updates memory. A shared scoring layer ranks each proposal against the same state. There is no network per historical alias or individual soldier.

The [deployed pair](../../../../packages/simulation-core/src/v3/chain/weights.json) contains 45,830 parameters, 431,117 JSON bytes and 158,654 bytes when compressed. The [live parity sample](profile-live-parity.json) covers 21 army and 35 commander decisions on both sides. Python and TypeScript chose the same options before rounding and matched exactly after rounding. [The local timing sample](profile-live.json) excludes observation construction, physics and rendering. It ran under concurrent simulation load.

## Play the separate build

Use the optional command trial to compare both controllers through the same browser shell. Open Market District with **Neural v2 · Commanders** and the rules team, press **Go** and pause once the first second has elapsed. In the Mission panel, inspect the General's reserve decision and a commander’s recipients. The setup allows another opponent or a seat swap. This is an ordinary game. The common-opening intervention belongs only to the offline comparison.

The trial has its own storage prefix even if it shares a browser origin and rules revision with the profile game. The two archives can coexist without replacing a saved battle. For the regression, build each package with its manifest and supply both static directories in order.

```sh
node tools/parity/trial-recovery.mjs /path/to/profile-build /path/to/trial-build
```

The integration check used profile build `84f9f22` and trial `fdb4f56`. It saved separate seeded court games, resumed each through Continue and compared its seed, tick, controller and world digest to the original. Chromium with a Worker and phone-sized WebKit with local playback agreed on both digests. The test uses a custom seed because authored cards can fix the seed. These automated checks do not cover physical phones or embedded launches.

### Replay and browser evidence

The [replay viewer](https://battlelab-v3-playtest.edvaisman.chatgpt.site/command-replays.html) uses the results of six regular games. Try the opening example at 2∶11. Lumen 1 changes commander and sets out for Square D. It never gets closer than 80.2 m before the battle ends. [All six launch links](replay-links.json) were restored from their URLs in the real scenario loader and played to the recorded [final step, winner and world digest](replays.txt). The [viewer instructions](../../../../tools/command-chain/review/README.md) include the recording and packaging commands. Chromium and WebKit at 320, 390, 768 and 1280 pixels exercised all six examples, the selected-text copy fallback and time controls.

The [web build](web.txt) passed all four launcher combinations, eight early parity checks and four full replay checks in Chromium and WebKit using Worker and local playback. The Salt Plain trial ended at tick 2164 in all four. [The two saves](save-recovery.txt) remained independent in each browser. The [portable build](portable.txt) matched all 16 of these browser checks, including every digest and the full Salt Plain game. The full type check and 661 tests in 139 files passed on the trial branch at `0df5597`. The standalone HTML has SHA-256 `05425ee5b06a857a89df19feed2fd5ddf25d142d57cf2c310a3f0239fa8b65f6`.

## Selection before the test

The [training ledger](training.json) covers 300 updates in four runs with 14,400 complete games, 12,400 in self-play. The 11,520 distinct training worlds include the repeated schedule only once. The 7,406 full games used to construct the separate preference experiment and 6,586 selection games are outside that count.

The [confirmation](selection.json) ranked eligible self-play candidates on fresh development games. Update 100 of the mixed run, trained from scratch on the first 4,800 games of that run, scored 66.96%. The separate supervised control scored 68.99% and the scripted control 63.89%. Neither was eligible for the self-play slot. The chosen pair used the earlier 20-tick distribution of feedback. [The credit test](credit-impact.json) quantifies why the revised learner also supports feedback at the exact decision boundary. Later runs with that correction did not replace the selected pair. These observations cannot identify the effect of that correction in isolation.

The primary comparison used 100 untouched Market District seeds in both directions with the exact same reserve opening. The pair won 143 of 200 against active Fair, with 69 wins on side A and 74 on B. Its mean point lead was 111.605. The 95% interval resampling complete seed pairs was 65.5% to 77.5%. This meets the declared threshold on this task. The ordinary openings and other boards are separate tests.

## Which level helped?

All [nine sets of game records](locked) use the same tick-20 reserve release and the same 100 seeds, each played from both sides. Both seats switched to the stated players before the next review. The opponent after that switch was active Fair in every game. Here **held** counts only transfers that began outside, then reached the required strength at the receiving objective for twenty consecutive ticks. A formation can do useful work without holding it. There were no draws.

| After the opening | Wins / 200 | Wins on A / B | 95% score interval | Transfers | Held |
| --- | --- | --- | --- | --- | --- |
| [Both trained](locked/primary-both.jsonl.gz) | 143 | 69 / 74 | 65.5–77.5% | 669 | 107 |
| [Trained General, scripted commanders](locked/primary-general.jsonl.gz) | 144 | 70 / 74 | 66.5–77.5% | 815 | 136 |
| [Scripted General, trained commanders](locked/primary-commanders.jsonl.gz) | 111 | 50 / 61 | 49.5–62% | 754 | 157 |
| [Both scripted](locked/primary-rules.jsonl.gz) | 119 | 54 / 65 | 52.5–66.5% | 1,182 | 257 |
| [Imitation only](locked/primary-teacher.jsonl.gz) | 120 | 54 / 66 | 53.5–66% | 1,182 | 307 |
| [Untrained pair](locked/primary-untrained.jsonl.gz) | 113 | 54 / 59 | 50–63% | 0 | 0 |
| [Both trained, memory cleared on every decision](locked/primary-memoryless.jsonl.gz) | 138 | 69 / 69 | 62.5–75% | 592 | 81 |
| [Neural v1](locked/primary-v1.jsonl.gz) | 94 | 45 / 49 | 43.5–50% | 0 | 0 |
| [Fair mirror](locked/primary-fair.jsonl.gz) | 100 | 50 / 50 | 50–50% | 0 | 0 |

Replacing the scripted General with the trained one gained 12.5 percentage points with scripted commanders (paired 95% interval +4.5 to +20.5) and 16 points with trained commanders (+8.5 to +23). Replacing the scripted commanders with trained ones cost four points with the scripted General (−12 to +4) and half a point with the learned General (−7.5 to +6.5). The evidence for improvement is at the army level on this task. Intervals compare full seed pairs. These secondary checks overlap.

The trained pair scored 12 points above the scripted hierarchy against the common opponent (+3.5 to +20.5). Its advantage over imitation alone was 11.5 points (+4 to +19). Clearing memory changed the orders in 197 games, including 18 wins only with memory and 13 wins only without. The 2.5-point advantage (−3 to +8) is inconclusive. Retain the memory control.

Run from the repository root to compare any two of these commanded starts.

```sh
cases=benchmarks/v3/chain/freeze/locked
node --import tsx tools/command-chain/report.ts "$cases/primary-both.jsonl.gz" --compare "$cases/primary-general.jsonl.gz"
```

## What the commanders changed

[All 200 paired starts and the first reversal on both seats](commander-pairs.json.gz) use the two locked Market District arms. The [interactive comparison](https://battlelab-v3-playtest.edvaisman.chatgpt.site/command-replays.html#commanders) includes the match log, each recorded order, the active task and position samples. [Reproduction instructions](../../../../tools/command-chain/review/README.md#replay-the-same-general-with-two-kinds-of-commander) explain how we chose the example and checked the records.

With the trained General, the trained commanders changed the accepted order sequence in 200 of 200 starts. They won 33 games the scripted commanders lost and lost 34 the scripted commanders won. The remaining 133 had the same winner. The total was 143–57 with learned commanders and 144–56 with scripted ones. The difference of −0.5 percentage points has a paired 95% interval from −7.5 to +6.5. This comparison cannot establish a net gain from training the lower level.

At 26 seconds on seed 30000003, the General chose to protect Square A in all four games. Both starting sides reproduced the same contrast between a sweep and holding near the edge. From side A the trained-commanders team won 480–295 while the scripted-commanders team lost 168–480. From side B it lost 298–437 while the scripted-commanders team won 480–415. Later orders diverged too. The order example describes how play changed, without attributing the match result to a single decision.

## Repeat the comparisons

Use Node 24, pnpm and Python 3.10 or newer with the dependencies in the learner instructions. The command uses a fresh directory and checks the selection hash and all three weight files. Add `--resume` to recover an interrupted run with the same inputs.

```sh
pins=benchmarks/v3/chain/freeze
out=/tmp/battlelab-command-check
python3 -B tools/command-chain/suite.py --selection "$pins/selection.json" --frozen "$pins/frozen" --out "$out/locked" --workers 2
python3 -B tools/command-chain/retask.py --selection "$pins/selection.json" --out "$out/retask" --workers 2
node --import tsx tools/command-chain/profile.ts --samples "$out/observations.jsonl" > "$out/profile.json"
python3 -B tools/command-chain/parity.py --profile "$out/profile.json" --samples "$out/observations.jsonl"
```

[The manifest](schedule.json) pins the installed policy and both weight controls. The same opening runs the original Neural v1 release at tick 20 for both seats, then hands control to the contestants. The ordinary-opening series lets each policy choose its own opening. Use the raw tables for the paired analysis. The player never sees these offline interventions.
