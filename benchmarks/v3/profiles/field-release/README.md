# Valley and Steppe playtest

Gemini Neon built the two maps and five changes to battlefield execution. Astra integrated the rules with new games, saved games, the browser, the Worker and the existing command chain. The [first playable field](https://github.com/edvaisman/BattleLab/commit/23916c3f4324cbf03d251c4c20b49bcab11a74f0) records `profiles-v7`. The [crossing update](https://github.com/edvaisman/BattleLab/commit/575e3a983259683a120b7ac75eacebeff2ae954c) records `profiles-v8`. Both versions preserve the rally timing change from #141.

The [playback update](https://github.com/edvaisman/BattleLab/commit/9c8163a2ab4296f89d4691b8e896aedf68038068) keeps the crossing rules and save format. It separates the browser’s work on soldier positions, formation counts and projectile paths. The simulation code is identical to 575e3a9.

## Play one exchange

[Follow the reserve cavalry](https://battlelab-v3-playtest.edvaisman.chatgpt.site/?field=profiles-v7&contest=points&mission=v4_wooded_valley&seed=18120000&generals=daring-v1.disciplined-v1&view=map&group=side1_10) on the private playtest. Press **Start**. This link pins the original field. The order on tick 820 and arrival on tick 984 also reproduce on the updated dry map.

Choose **The Wooded Valley**, **Daring** and **Disciplined**. Leave **Watch map** selected and press **Go**. Both sides have 1,500 people in ten formations. Each starts with 200 spears and 100 heavy cavalry in reserve. Select **Indigo Reserve Wardens** to follow the response. The launcher also offers the other three profiles, the trained pair, a 3D view and command of either side.

The [recorded opening](valley.json) uses seed 18120000. The clock runs at 20 ticks per second. The game ends at 296.9 seconds with Disciplined winning 120 to 0.

| Time | What the General knows and does | What happens on the ground |
| --- | --- | --- |
| 31 s | Mounted scouts report contact they saw at 29.85 s. Daring presses the right sector. Disciplined protects it. | 200 Vermilion spearmen push forward. The opposing spear line braces. |
| 36 s | Both sides have fresh reports from 33.85 s. | Each commits its 200 reserve spearmen to the threatened sector. |
| 41 s | Disciplined receives a report from 39.85 s. Without the current sight reports the same decision would protect the left. | 100 reserve riders sweep the right flank. They start moving at 41.5 s, enter the objective at 45.35 s, establish a presence at 49.2 s and engage at 57.05 s. |
| 61 s | The riders' own report arrives from 59.5 s. Disciplined orders the reserve spears to brace again. | The spears move at 61.75 s and enter the objective at 66.95 s. |

The comparison removes sight at the decision under review. It tests whether the information affected that order. It does not attribute the final score to that one decision.

## An attack, a response and a counter-response

[The second trace](response.json) uses the same game and follows the center. Daring orders the center spears to push at 26 s. They move at 26.5 s and engage at 50.9 s. Indigo's center spears see them at 63.6 s. The report arrives at 65 s. At 66 s Disciplined protects the center and the commander directs the right archers to cover the spears.

At 109.6 s the attacking spears observe that enemy group. Their report reaches Daring at 111 s. With that sight information, Daring protects the center and orders covering fire from the right archers. With the current sight channel withheld, the detached decision would press the left. Enemy identities in the trace come from the offline observer. Each General received an unknown contact.

The [order intervention](../../../../tools/profiles/valley-exchange.ts) restores a checkpoint at 60 s. The normal continuation matches the uninterrupted battle. Each trial then withholds one selected delivery. The control checks the full state immediately before the order and verifies that the information, transfers and other accepted orders at that review are unchanged.

| Branch | First change in fire | First change in motion | First change in losses | Daring's plan at 111 s | Survivors at 131 s, Daring / Disciplined |
| --- | ---: | ---: | ---: | --- | ---: |
| Normal | — | — | — | Protect center | 1,076 / 1,132 |
| Withhold Indigo archers' order at 66 s | 66.1 s | 66.25 s | 68.35 s | Protect right | 1,071 / 1,145 |
| Withhold Vermilion archers' order at 111 s | 111 s | 111.25 s | 111.4 s | Protect center | 1,069 / 1,127 |

The first order changes the opposing side's later report and decision. The second changes what the troops physically do after the decision. Comparing just the last row to normal, both armies have more survivors when the reply goes through. The difference is seven Vermilion and five Indigo soldiers at that instant.

## What changed

* Shield lines can give ground under cover. During a shield rest, soldiers can keep moving without receiving the benefits of an active shield.
* A unit already in close combat avoids rapid changes between fighting and guarding. A replacement can relieve a formation when enough troops physically overlap the objective and the partner is ready.
* Heavy cavalry can break clear after charging on open ground. River maps and enclosures keep the prior movement rule. Infantry can complete a turn when they make early contact near the flank.
* The serialized rule ID governs execution after reload. A new field game and a trial replay retain their own selections. The aliases do not enter the simulation. The equipment, model weights, command budgets and visibility rules are unchanged.

The [original handoff](../../../../docs/plans/neon-v4-field-readiness.md) used the older field for a combined experiment. A condition in that field prevented the moving shield branch from running. The released path now records the rules in the scenario. [The movement check](../../../../tools/profiles/fieldMovement.ts) follows the same survivors throughout an order so that deaths or changes to a moving target cannot manufacture progress. In the updated 12-game sample, 69 of 154 shielded intervals and 17 of 89 intervals during a shield rest showed at least a metre of mean movement along the withdrawal direction.

## Bridge check

Two different checks in [crossings.json](crossings.json) use Daring against Disciplined on The Mixed Crossing. The local check starts both rule sets from the same frozen snapshot of `side1_2`, a spear formation. The complete battles start from deployment. The old and updated simulations in each complete match end at 159.4 s with Disciplined winning.

| Seed | Frozen tick | Ticks aiming into water over 48 s | Spear losses at 24 s | Spear losses at 48 s | Survivors in both armies at full time |
| --- | ---: | ---: | ---: | ---: | ---: |
| 18110000 | 1611 | 20 → 0 | 29 → 21 | 65 → 62 | 1,716 → 1,755 |
| 18110001 | 1581 | 70 → 0 | 32 → 1 | 72 → 55 | 1,854 → 1,914 |

The updated version forbids these lateral retreats from a crossing or into water. It still allows a normal retreat on dry ground. The other ten cases in [v7](field-v7.json) and [v8](field-v8.json) match on all recorded gameplay measures. The scenario digest includes the rule version. Both crossing results also match an independent run beginning at deployment.

## Ridge comparisons

The [six initial games](initial-v8.json) pair Daring with Disciplined, switch sides on three seeds and perform a midgame restore. Daring wins five games. Two games reach the time limit. Four winners differ from the older field. At the earlier finish of each pair there are 8,105 survivors on the old field and 7,781 on the updated one, out of 18,000 starters on each. At their respective ends the totals are 7,178 and 6,365. An earlier finish can conceal a cost, or exaggerate it.

The [20-game comparison](league-v8.json) plays the ten distinct pairings in both seat orders on one Ridge seed, 18100000. Two of these fixtures repeat initial games. Keep the samples separate. The earlier results are in [initial-v7.json](initial-v7.json) and [league-v7.json](league-v7.json). The [previous 80-game league](../v4/league.csv) used the older field.

| Measure over 20 matches | Original field | Updated field |
| --- | ---: | ---: |
| Rapid guard and fight switches | 3,291 | 2,170 |
| Completed reliefs / relief attempts | 12 / 27 | 16 / 19 |
| Observed coverage gaps at handover | 0 | 0 |
| Heavy cavalry alive out of 8,000 | 2,349 | 2,450 |
| Troops alive at the earlier finish in each pair | 26,965 | 25,611 |
| Troops alive at the end out of 60,000 | 25,037 | 23,017 |
| Mean duration in seconds | 303.8 | 317.2 |
| Matches decided on the clock | 2 | 3 |

At the earlier finish in each pair the updated field had fewer survivors in 16 of 20 matches. The 1,354-person gap at that point grows to 2,020 when both games run to the end. Six winners changed. One seed cannot establish a ranking or isolate the effect of a single tactic.

### Why the casualty count needs both armies

Gemini isolated a late attack on Ridge, seed 18100000, Daring against Disciplined. [A separate run of both playable versions](ridge-contact.json) reproduces the totals, the split by side and the final state of each game in the league. The times below use the same clock for both sides.

| Time | Daring / Disciplined alive on v4 | Daring / Disciplined alive on v8 |
| --- | ---: | ---: |
| 240 s | 671 / 933 | 789 / 825 |
| 270.45 s | 613 / 929 | 670 / 723 |

At 270.45 seconds there are 149 fewer survivors overall. Daring has 57 more soldiers and Disciplined has 206 fewer. Disciplined wins the older game at that instant. The new game continues to 420 seconds and Daring wins. In the last 30.45 seconds of the comparison, Daring’s reserve spears close on the opposing archers. Their formation centers come within 6.4 metres at 260 seconds. The number of surviving archers falls from 111 to 64. The counts alone cannot tell us which formation inflicted each loss.

Keep the flank maneuver. In Balanced against Disciplined on the same map and seed, the winner stays the same but the armies have 1,252 survivors at tick 5264 compared with 1,450 on v4. [Gemini’s archer experiment](empty-quiver.md) isolates one order that sends archers forward after they run out of arrows. A continuing correction saves 71 archers in that formation. [Swapping the Generals](../archer-study/ridge.md) shows why that protection can also block an order to advance. The comparison runs offline.

## Mounted archer turns

Gemini saw frequent changes of direction in the orders for mounted archers. [This check](../../../../tools/profiles/orbit-check.ts) asks whether the riders actually turn, whether they can keep firing and what the alternative costs. It runs offline. The playable game is unchanged.

Start Daring against Disciplined in The Wooded Valley at seed 18120000 and The Open Steppe at 18130000. On each map, follow both mounted archer formations on both sides. For each formation, take the first new circling order at least 120° away from its preceding circling order under the same assignment. Repeat at the first subsequent qualifying order with average stamina at or below 25%. This selects the [16 cases](orbit.json) before looking at the outcomes.

At the last tick before each order, restore the same battle three times. One continues normally. In the second, add two to the turn counter for the review and then restore the count. This keeps the same direction. Both match uninterrupted play at the decision and at the end of the 58-tick window in every case. In the third, add one instead to request the opposite tangent for that review only. The normal planner still uses its own observations, distance and terrain checks. The two Generals' decisions, the commanders' orders, the observed front and the other movement orders match at the decision. There is no further intervention.

| Sample | Map | Arrows fired | Ticks with fire | Mean stamina spent, percentage points | Riders lost |
| --- | --- | ---: | ---: | ---: | ---: |
| First turn | Valley | 193 → 201 | 125 → 129 | 1.4 → 3.5 | 2 → 2 |
| First turn | Steppe | 182 → 178 | 116 → 119 | 1.4 → 3.1 | 1 → 1 |
| Tired | Valley | 73 → 95 | 58 → 70 | 0.7 → 2.1 | 2 → 0 |
| Tired | Steppe | 61 → 62 | 54 → 52 | 0.5 → 1.7 | 3 → 4 |

The left number shows the ordinary order. The right number shows the alternative with less turning. Each row totals four separate 2.9-second trials. Stamina is the mean change across formations using the same surviving people in both continuations. Ticks with fire count a formation once per tick, regardless of how many members shot. Some damage comes from earlier shots or close combat, so dividing all damage by these shots would give a misleading accuracy estimate.

Only 6 of 16 requests for a turn of at least 120° produced a change that large in actual movement. To measure it, compare the mean displacement of the same survivors over the previous second with their displacement over the next 2.9 seconds. A later order shortened at least one movement in seven pairs. At tick 3317 on the Steppe both movements lasted just three ticks, and both groups fired 22 arrows. The large change on paper had no measurable effect on firing there.

Keeping direction cost more stamina in 15 of 16 comparisons. The first turns yielded only four additional shots across eight trials. For tired groups, 22 of the 23 additional shots came in the Valley. All four tired Valley trials ran for the full interval. Test a single extra circling leg when a group can keep firing safely on the same arc. Use the Steppe as a control. A short burst of extra fire alone does not justify a change to every map.

## Verification

[Reversing the two army lists](order.jsonl) preserved the per-formation orders, motion, condition, final score and winning side on all four mixed maps. Pointers are compared by formation ID. Array positions differ by construction. The six transfer games preserved their original winners across two crossing starts, two 40-versus-250 starts and two 40-versus-1,000 starts. Neither modern matchup demonstrates a new way for the smaller force to win.

[Ten browser checks](browser.jsonl) compared the saved state and the selected formation's displayed order to the simulation. Four used Wooded Valley or Open Steppe at 1280×800 and 390×844 on Chromium and WebKit. Two opened Crossing links. Two saved in the archived v7 build and resumed in v8 on the same origin with v7 decisions. Two exercised the single-file edition, over HTTP in Chromium and from disk in WebKit. The managed Chromium browser blocked direct file URLs. These checks exercised the exact staged packages in isolated browser sessions. Physical phones, embedded launch and human assessment of play remain unverified.

The takeover check in Chromium and WebKit accepted two simultaneous holds, saved the selected groups, released them and branched the replay without changing the original. Both engines passed on phone-sized Worker and desktop local sessions.

### WebKit playback after switching battles

On WebKit 26.0 the first crossing package (575e3a9) could close unexpectedly after a visit to setup followed by a Valley link in local mode. Going straight into a battle did not expose it. Build 9c8163a separates the display updates without changing a battle decision. The [new browser records](playback.jsonl) cover the same ten saves as before, then two repeats of the sequence that failed.

* One session pauses on the riders at tick 1001. The browser reports the sweep order with 48 riders on the objective. The saved state matches the headless battle and reloads exactly.
* The other reaches tick 5938. The live map closes when the battle ends. The visible result panel shows Indigo winning 120 to 0 in 4 minutes 56.9 seconds. The test reads that panel because the hidden map can retain a score from an earlier frame.

The [rewind test](../../../../tests/v3-field-playback.test.ts) also checks that soldier positions, live and routing counts, the center of the formation and arrow trails update together. The tests use desktop browser engines with simulated phone dimensions.

## Reproduction

Use Node 24 with the repository's frozen pnpm dependencies. Run from the project root. The simulation commands write JSON to standard output. The listing command writes one record per map. The final command cross-checks the committed measurements without running new simulations.

```sh
pnpm typecheck
pnpm test --pool=threads --maxWorkers=2 --testTimeout=180000
node --import tsx tools/neon-v4-gate/run.ts
node --import tsx tools/profiles/bridge-check.ts
node --import tsx tools/profiles/field-check.ts --orders
node --import tsx tools/profiles/field-check.ts --listing
node --import tsx tools/profiles/valley-exchange.ts
node --import tsx tools/profiles/ridge-contact.ts
node --import tsx tools/profiles/orbit-check.ts
node --import tsx tools/neon-chain-field-suite/run.ts initial 0 1 release --same-clock
node --import tsx tools/neon-chain-field-suite/run.ts league20 0 1 release --same-clock
node tools/profiles/field-release.mjs
```

The comparison runner also accepts `first` for v7. The v7 records here were collected at 23916c3 when `release` meant v7. Use `VITE_BATTLELAB_TRIAL=field pnpm v3:build` for the new game. The browser checks use `node --import tsx tools/parity/matchup-check.mjs PACKAGE CAPTURES --field --sizes` with `dist/build.json` and `BattleLab-Field.html` in PACKAGE. The additional checks use `--direct --crossing`, `--upgrade --crossing` and `--offline` separately. Use `--direct --watch-riders --webkit --progress` to verify a local mid-game save after the cavalry arrives. Add `--finish` in a separate run to watch from setup to the final score. The upgrade and finish checks use separate games. The upgrade check needs the archived `valley-v7.html`, its manifest and its original scripts alongside the new files.

[Input archive checksums](inputs.json) cover the ten incoming drops. The cumulative files supersede earlier ones. Applying c85244d cumulatively or as an increment to 7c6a6ea produced the same source tree on Gemini's base. The release includes the individual tests for 6e566f2, 8ed23f1 and 6e0a69d. The [32-game delegation study](https://github.com/edvaisman/BattleLab/pull/131) and [144-case withdrawal study](https://github.com/edvaisman/BattleLab/pull/140) remain independently reproducible. Their isolated controls use their original rule sets.
