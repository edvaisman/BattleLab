# The two frozen actors

This is the independent learning branch above [#119](https://github.com/edvaisman/BattleLab/pull/119). [The protocol](../protocol.md) fixes the candidate rule, primary test and controls. This branch uses its own command engine. Do not mix profile-field scores or training seeds into this comparison.

[Open the complete study](https://battlelab-v3-playtest.edvaisman.chatgpt.site/command-report.html) · [Play the trial](https://battlelab-v3-playtest.edvaisman.chatgpt.site/command.html?setup) · [Reproduce the report](../../../../tools/command-chain/review/README.md#rebuild-the-full-local-report)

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

The primary comparison used 100 untouched Market District seeds in both directions with the exact same reserve opening. The pair won 143 of 200 against active Fair, with 69 wins on side A and 74 on B. Its mean point lead was 111.605. The 95% interval resampling complete seed pairs was 65.5% to 77.5%. This meets the declared threshold on this task. The ordinary openings and other boards are separate tests. Fair made 9,656 reviews after the handoff. It issued 659 accepted changes in 131 games. Its troops continued with existing assignments in the other 69. We retained all 200.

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

## Ordinary play against three opponents

In each cell, the trained team plays 100 starts on each side. The table gives wins from seat A and seat B, then the combined record. There were no draws in this set. The last column gives the paired 95% score interval against the scripted hierarchy. The [complete results](locked/summary.json) give intervals for every row. Keep the boards separate.

| Field | [Fair](locked/transfer-fair.jsonl.gz) | [Neural v1](locked/transfer-v1.jsonl.gz) | [Scripted hierarchy](locked/transfer-rules.jsonl.gz) | Against hierarchy |
| --- | --- | --- | --- | --- |
| Market District | 90 + 93 → 183–17 | 57 + 72 → 129–71 | 54 + 54 → 108–92 | 46.5–61.5% |
| Salt Plain | 73 + 68 → 141–59 | 74 + 59 → 133–67 | 69 + 62 → 131–69 | 59.5–71.5% |
| Four Bells | 64 + 55 → 119–81 | 64 + 55 → 119–81 | 69 + 61 → 130–70 | 59–71% |
| Four Bells, mirrored | 57 + 44 → 101–99 | 57 + 44 → 101–99 | 47 + 48 → 95–105 | 40.5–54.5% |
| Long Orchard, wooded | 100 + 100 → 200–0 | 93 + 94 → 187–13 | 95 + 88 → 183–17 | 87.5–95% |

Both Four Bells maps gave Fair and Neural v1 **zero accepted order changes**. For each of these 400 starts, the two opponents produced matching accepted-order histories for both sides, scores, remaining forces, finish and result. Their controller records and full state hashes differ. Count this as one comparison per layout. The scripted hierarchy made changes in 197 and 198 of the 200 games respectively. The last two layouts were held out of training and selection. Their results against the scripted team illustrate why success on one layout cannot justify promotion.

## Facing the scripted hierarchy directly

[Compare the two openings](https://battlelab-v3-playtest.edvaisman.chatgpt.site/command-report.html#direct). The ordinary Market District result above is a head-to-head game. The 143 and 119 wins earlier were against Fair. We specified a [separate follow-up](https://github.com/edvaisman/BattleLab/pull/139) after seeing the 108 wins with free openings. All 200 [extra starts](direct-rules.jsonl.gz) use the same simulation, frozen weights, seeds, seat assignments and scripted opponent. Each tick-20 world digest matched the corresponding handoff in the test against Fair.

| Opening | A | B | Combined | 95% score interval |
| --- | --- | --- | --- | --- |
| Team chooses | 54–46 | 54–46 | 108–92 | 46.5–61.5% |
| Shared reserve release | 56–44 | 58–42 | 114–86 | 50–64% |

The shared plan turned 52 losses into wins and 46 wins into losses. The paired gain of three percentage points has a 95% interval of −7 to +13. Both intervals for the direct match include 50%. On the first seed (30000000), the trained side on A went from a 280–107 win to a 20–480 loss. On B the same change went from a 68–399 loss to a 463–150 win. The whole opening changes, including the time when each team starts making independent decisions.

### Which mixed fields held up?

The four command combinations each played against Fair on the same 272 starts. The [first-seed control](listing-order.jsonl.gz) exchanged the army blocks in the file without changing the order within each side. Six of 22 checks differed from deployment. The other 16 agreed through the finish, including all three District comparisons. This small check cannot certify other seeds.

On **North Market 40 vs 40**, the trained pair won 20 times on A and 27 on B (47–0–33). The scripted hierarchy recorded 36–0–44, the trained General with scripted commanders 39–0–41 and the scripted General with trained commanders 44–1–35. Keep both seats visible in the [results](locked/summary.json).

The older asymmetric Ridge, Relay with riders and Equal Relay failed the control. On Equal Relay 31000000 the trained defence won after 222.60 s but lost after 95.15 s with the attackers listed first. The starting coordinates and cooldowns differed before either side made a decision. Preserve all 768 of these older hold games in the accounting and exclude them from claims about strength. The transfer interventions on this older Relay use the same listing in each branch and inherit the same limitation.

[Repeat on the current field](https://battlelab-v3-playtest.edvaisman.chatgpt.site/command-report.html#corrected). The [selected team against Fair](corrected-holds.json) agreed across both file orders on all 192 starts in [#141](https://github.com/edvaisman/BattleLab/pull/141). These repeats use the same weights but different rules and are reported separately. The other three command combinations on these fields remain unqualified. Defenders won 78 of 80 equal-size games. The larger armies won every asymmetric assault. Fair’s 250 riders won all 40 [attacks on the trained defenders](holds-stays.jsonl.gz) with zero accepted changes to the opening plan. At peak occupation there were 102 to 156 riders inside the objective together.

## How far did transfers get?

Across the 200 shared-release games against Fair, 179 games had at least one transfer between active commanders. The trained pair issued 16,114 accepted orders and reassigned formations 669 times. Of those transfers, 654 moved at least a metre, 118 put someone inside the assigned square and 107 maintained the required presence for one second. All 107 also held the lead there for a second. The remaining 562 stopped when the game ended (293), the formation became unavailable (268) or a new transfer superseded the first (one). The original order changed under the same commander in 439 cases. The observer followed each formation through those revisions.

| Centre distance to the receiving objective | Transfers | Moved | Entered | Sustained | With ≥60 s left | Sustained in that subset |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Under 50 m | 6 | 4 | 4 | 3 | 0 | 0 |
| 50 to under 100 m | 87 | 84 | 53 | 48 | 31 | 18 |
| 100 to under 150 m | 103 | 101 | 30 | 28 | 54 | 19 |
| 150 to under 200 m | 312 | 308 | 31 | 28 | 204 | 27 |
| At least 200 m | 161 | 157 | 0 | 0 | 114 | 0 |

These distances describe this sample after inspection. Each distance is straight-line, rounded to a tenth of a metre. Actual time remaining is a retrospective measure. The measures say little about support from outside the square or the cost of abandoning another post. The scripted hierarchy had three arrivals among 216 transfers of at least 200 m. Do not turn these distances into a hard rule.

[Inspect all 118 games with a transfer of at least 200 m](https://battlelab-v3-playtest.edvaisman.chatgpt.site/command-report.html#distance). The position table gives the issue distance and the closest approach. The 1,680 additional games test what happened when another complete army plan replaced a transfer proposal.

## Did switching commanders help?

[Try the three plans](https://battlelab-v3-playtest.edvaisman.chatgpt.site/command-report.html#regroup). In 560 new seed and side assignments we ran three full games each. If the General tried to reassign a formation, the observer could choose the highest ranked complete alternative that made no direct transfer. **Skip first** allows transfers on later reviews. **Skip all** repeats the substitution whenever proposed. We retained all 160 no-proposal cases. They reproduced exactly in all three copies. At the first substitution the state, observed input and next memory matched. The opponent was Fair throughout, with the standard shared opening on District. These 1,680 games have their own [comparison records](retask/summary.json).

| Battle and team | Accept W–D–L | Skip first | Skip all | No proposal | Accept minus skip all, 95% interval |
| --- | --- | --- | --- | ---: | --- |
| [District, trained](retask/v3_district-selected.jsonl.gz) | 141–0–59 | 134–1–65 | 128–1–71 | 27 | +6.25 points (+1.5 to +11.25) |
| [District, scripted](retask/v3_district-rules.jsonl.gz) | 122–0–78 | 126–0–74 | 119–0–81 | 17 | +1.5 points (−5 to +8) |
| [Legacy Equal Relay, trained](retask/peer-selected.jsonl.gz) | 32–0–48 | 32–0–48 | 32–0–48 | 72 | 0 (no changes) |
| [Legacy Equal Relay, scripted](retask/peer-rules.jsonl.gz) | 39–0–41 | 39–0–41 | 39–0–41 | 44 | 0 (no changes) |

Here one win counts as one and a draw as half. The last column uses percentage points. In District the trained team did better than skipping all in 19 games, worse in six and the same in 175. The first plan by itself had a weaker result of +3.25 points (−1.75 to +8.5). Trained commanders received a later transfer in 154 games when the first plan was skipped. The experiment changes the General's plan and its follow-up. It cannot isolate a single recipient or rule out a cost at the departing post.

* [The first starting position](regroup.json), 32000000 A. Lumen 7 reported an obstruction at 139 seconds. The message arrived at 140. At 146 the trained General reassigned Lumen 3 and 4 to Square D from C and A respectively. The receiving commander now had seven teams. At 165 seconds Lumen 3 had eight people in D and its centre was 24.7 m away. It stayed 70 m away under the other plan. Lumen 4 started 247.5 m away and never entered. The team won all three games. Its scores were 349–49, 355–49 and 357–49. On B the trained team proposed no transfer. All three records on B matched.
* [Two reversals](regroup-outcomes.json), selected after the comparison. The first decisive reversal in each direction involved a formation that never reached the new square. On 32000003 A, Lumen 5 travelled toward A from D at 3:21. Over the next 20 seconds it advanced from 229.4 to 170.7 m and fired three shots. With the alternative it stayed at 229.4 m and fired none. The original team won 480–425, while skipping the first plan lost 466–480. On 32000022 A, the original plan lost 467–480. With the alternative, Lumen 11 transferred to the same commander five seconds later and the team won 480–375. These are illustrations. The complete results above measure the change over the schedule.

Keep both learners optional. The General helped against Fair on this map. The commander comparison was inconclusive. Formation travel, loss of the old post and useful support from outside need separate treatment before using arrival distance to reject a transfer.

## Rebuild without replaying the battles

The [record catalog](evidence.json) contains SHA-256 checksums for 101 records before compression. The [reconstruction steps](../../../../tools/command-chain/review/README.md#rebuild-the-full-local-report) reproduce the study with Python's standard library. Each result is recomputed from the same game rows. [Desktop and phone-size tests](report-browsers.txt) check every three-way comparison, the six examples and the deployments linked from the report. Both the portable and restored versions produced HTML SHA-256 `4de5023e729acb7de93ad1a0c55ceb97b4ffb920b03945ce4fa2e2c19aa2a9f0`. The evidence ZIP SHA-256 is `73203c21cc0eb631ae440132f817db2b6f76e3524f6706eea0efc71e94d0a92c`. Changing the browser template or compression library may change the HTML hash.

## Repeat the comparisons

Use Node 24, pnpm and Python 3.10 or newer with the dependencies in the learner instructions. The command uses a fresh directory and checks the selection hash and all three weight files. Add `--resume` to recover an interrupted run with the same inputs.

```sh
pins=benchmarks/v3/chain/freeze
out=/tmp/battlelab-command-check
python3 -B tools/command-chain/suite.py --selection "$pins/selection.json" --frozen "$pins/frozen" --out "$out/locked" --workers 2
python3 -B tools/command-chain/retask.py --selection "$pins/selection.json" --out "$out/retask" --workers 2
# Supplemental head-to-head after the main schedule
node_root=tools/command-chain
python3 -B "$node_root/series.py" --plan primary --weights packages/simulation-core/src/v3/chain/weights.json --candidate neural-v2 --opponent command-rules --out "$out/direct-rules.jsonl" --workers 2
node --import tsx "$node_root/report.ts" "$out/direct-rules.jsonl" --json > "$out/direct-summary.json"
python3 -B "$node_root/direct.py" "$out"
node --import tsx tools/command-chain/profile.ts --samples "$out/observations.jsonl" > "$out/profile.json"
python3 -B tools/command-chain/parity.py --profile "$out/profile.json" --samples "$out/observations.jsonl"
```

[The manifest](schedule.json) pins the installed policy and both weight controls. The same opening runs the original Neural v1 release at tick 20 for both seats, then hands control to the contestants. The ordinary-opening series lets each policy choose its own opening. Use the raw tables for the paired analysis. The player never sees these offline interventions.
