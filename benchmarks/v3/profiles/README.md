# General profiles and counterplay

See [the declared tests and seeds](protocol.md) before reading the scores. Each game lasts up to 420 seconds on the Ridge. The first side to reach 120 seconds of cumulative control wins. At the time limit the higher score wins. Times in the tables use 20 ticks per second. Profile preferences change the ranking of legal options shared by all five armies. All matches use local execution. The rule-based comparisons use no learned weights.

## Play the repaired field

[Start the 3,000-person battle on the map](https://battlelab-v3-playtest.edvaisman.chatgpt.site/?field=profiles-v4&contest=points&mission=v3_contested_ridge&seed=18100002&generals=disciplined-v1.daring-v1&view=map&group=side1_5) or [inspect any pairing, order or transfer](https://battlelab-v3-playtest.edvaisman.chatgpt.site/profiles.html#league) on the private playtest. Use **Mission** to choose a General for each side and **Lead** for player command. Load a [complete replay](v4/replays) there by file or paste. The live battle uses `84f9f22`. Its scenario, terrain and simulation sources match [the recorded field](v4/field.json) at `a930987`. All five profiles have revision 1. The shared field uses rules 12 and `profiles-v4`. The later default at `9937ea6` also [reproduced these outcomes](v4/restored.json) after checkpoint recovery. Branches for older fields and the experimental v5 remain separate.

This review records the [six starts](v4/initial.csv), [six transfers](v4/transfer.csv) and [every finish](v4/verified.csv). All 86 restored outcomes matched after a restart at tick 819, 820 or 821. All 9,808 accepted orders had the expected recipient and changed a live instruction, partner or target. Of 128 [relief attempts](v4/handover.json), 58 completed with ready replacements, 52 were superseded, 13 lost the link, four ran out of time and one lost the outgoing formation. On the Ridge alone, 56 of 126 completed. [Browser checks](v4/league-browsers.txt) cover all 86 setups, both arms of each matched comparison, desktop and phone sizes in both engines. The standalone field book SHA-256 is `4af0ebf1be96c4437d0c4b74860ccba3ffda5111d42aca3ad33d80cd06b96720`.

### Results on the Ridge

The [80 games](v4/league.csv) include the [original six](v4/initial.csv) once. We reused the six exact traces and filled the other 74 starts after the shared repairs. The four seeds run both ways in each pairing. Do not pool earlier versions. Read each cell as wins, draws and losses for the row General. Losses in people are per battle, and reserve times are medians for the first deployment.

| General | vs Balanced | vs Daring | vs Disciplined | vs Maneuvering | vs Economical | Overall | People lost | Reserve |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Balanced | — | 0–0–8 | 3–0–5 | 5–0–3 | 5–0–3 | 13–0–19 | 917.6 | 36 s |
| Daring | 8–0–0 | — | 4–0–4 | 5–0–3 | 6–0–2 | 23–0–9 | 844.2 | 1 s |
| Disciplined | 5–0–3 | 4–0–4 | — | 6–0–2 | 4–1–3 | 19–1–12 | 846.9 | 36 s |
| Maneuvering | 3–0–5 | 3–0–5 | 2–0–6 | — | 2–0–6 | 10–0–22 | 965.3 | 31 s |
| Economical | 3–0–5 | 2–0–6 | 3–1–4 | 6–0–2 | — | 14–1–17 | 864.1 | 36 s |

Daring swept Balanced yet split with Disciplined. Side A won 35 games and B won 44. The target settled 73 games and the clock decided six on points. Economical and Disciplined tied 96–96 on 18100003. These are [observations on one field](v4/league.json). The draw and all interrupted orders count.

[Change just one General](v4/styles.json) on 18100000. At one second Daring sent the reserve cavalry, which was 7.05 m from its Balanced counterpart five seconds later. Maneuvering pressed the left, leaving the right archers on their previous assignment. The archer positions differed by 21.85 m after five seconds. Disciplined and Economical both set a more distant cover point than Balanced, separating those formations by 1.31 m in ten seconds. In their direct comparison with Balanced as the common opponent at 96 seconds, Disciplined sent mounted archers to screen a left push. Economical continued the plan. The two formations were 3.91 m apart five seconds later.

### Did the formations carry out the orders?

* All [1,600 formations](v4/league-groups.csv) fired, made contact or recorded a kill. All 320 initial reserves deployed. At [9,924 side reviews](v4/followthrough.json) the ledger accounted for every formation once, including reserves and unavailable units. The 218 changes of commander between reviews included 213 direct transfers and five returns through reserve. Seventeen deployments followed recovery.
* The [550 releases and transfers](v4/league-moves.csv) include 210 already present, 164 sustained arrivals, 11 shorter entries and 165 with no entry under the original order. No commitment fell outside its estimated window. Among the 165 misses, 151 were reserve orders. All 151 entered under the very next order with the same commander and objective. Of those, 143 sustained entry before the original deadline. The other 14 misses were transfers of active troops. All 14 fought, and two entered under the next order. The original misses retain their classification.
* [Across both sides](v4/league-seats.csv), no alternating press and protect sequence had a leg below 20 seconds. There were 122 reversals of at least 5 m each way within 50 seconds. Eight of 3,571 wing orders began outside and ended without entry or engagement. The longest quiet spell by the idle measure was two seconds. [One order](v4/league-inspect.json) outside the objective produced less than a metre of movement and no fighting. Balanced ordered its reserve cavalry to hold the near edge at 6020 with 34 ticks left on 18100000 against Maneuvering. It moved 0.37 m. This was a local order, separate from the commitment count.
* **Withdrawal still exposes troops.** In 162 of 1,600 cases a formation withdrew or recovered for at least 40 seconds. Against Economical on 18100003, Daring's third spear formation spent 122 seconds in that state. Between the reviews at 2920 and 5220, strength fell from 122 to 47 with no additional kills despite six messages. It was contesting again at the next review. Test a shielded withdrawal that maintains movement. [The stationary response](#why-the-stationary-defence-stayed-in-review) increased losses.

The [two crossings and four banner games](v4/transfer.csv) used the same rules. All mounted groups reached the objective in the banner games, including five without a direct combat event. Forty modern defenders fired 766 and 755 shots against 250, then 277 and 311 against 1,000. In both latter games none of the survivors remained in the fight. See [both sides](v4/transfer-seats.csv) and [formation records](v4/transfer-groups.csv). The results describe this capture mission and these starts only.

### What could the commanders see?

The [transfer observations](v4/transfer-reports.json) retain 126 reviews where a sighting reached command. Its role was always unknown. The commander has the reported position and friendly state, including local pressure. It cannot look up enemy equipment, remaining rounds or an unseen unit. Taking away the sighting and reported enemy presence in a separate copy of the planning input changed 28 choices. Withholding friendly dispatches too changed 47. These are overlapping counts from rescoring. Only the actual orders ran in those matches.

At 18130000, the side attacking the forty defenders saw contact at tick 392. At 420, with two dispatches and the delivered report, it protected the left. Without the sighting it would protect the center. Removing both report channels left the current plan in place. Under the actual left commander, group 4 screened, entered at 533, fought at 544 and fired 84 times before its orders changed at 920. Group 6 screened too and entered at 802 without firing. The encounter exposed enemy fire through its effects on friendly troops. The General never received a label identifying modern weapons.

## Earlier field before the repairs

[Field v2](v2/field.json) at `1f4539c` is the build from Sites version 9. [All six Ridge starts](v2/initial.csv) count once within the [80-game schedule](v2/league.csv). All [six transfers](v2/transfer.csv) used the same field. Side A took 44 of the 80 games. Daring won 22 of its 32, Economical 17, Balanced 14, Disciplined 14 and Maneuvering 13. Treat these as development observations. Shield recovery, progress reporting and relief were still faulty.

- [The two complete exchanges](v2/ordinary.json) include the contact, when it reached headquarters, alternatives, commanders, recipients and subsequent effects. Inspect [seed 18100000](v2/exchange-18100000.json) or [18100002](v2/exchange-18100002.json). Removing the opening screen changed the other side's response. Removing the second screen altered movement but did not switch the next army plan. [The separate matched test](v2/causality.json) measures the public objective signal, the cover order and the null continuation.
- [Comparisons with the same initial information](v2/styles.json) include a direct test of the cautious pair. On seed 18100000 against Balanced, at tick 1720, Disciplined asked its left archers to support a push while Economical retained the current plan. Positions differed by 3.64 m five seconds later.
- [Recovery and order checks](v2/recovery.json) match [all 86 replays](v2/verified.csv), 10,916 actual acceptances and every [roster permutation](v2/listings.json) in the twelve initial and transfer runs. Of 95 attempted handovers, [24 completed](v2/handover.json) with ready replacements. A receipt labelled as a repeat can restore a lost partner or adjust a target. Comparing the live order immediately before and after each dispatch found no unchanged acceptances. See [equipment, drill and naming controls](v2/roles.jsonl).
- [Matchups](v2/league.json), [losses and reserve use](v2/league-seats.csv), [travel](v2/league-moves.csv), [formation outcomes](v2/league-groups.csv) and [cases to inspect](v2/league-inspect.json) retain early endings, changes of mind and incomplete orders. A formation already present earns no new arrival. An attempted transfer may contribute later under a different order. Do not infer that every missed transfer is an idle formation.

## Field repairs and the private playtest

[Field v4](v4/field.json) at `a930987` is the battle revision on Sites version 10. Gemini's approach and guard repairs run alongside the progress correction. No training or profile scoring changed. The [first six games](v4/initial.csv) split three each, with five reaching 120 points and one ending on time at 99–115. The [same three transfers](v4/transfer.csv) ran twice each. At the Crossing, side B reached 120–0 both times. Both larger armies captured the banner on both seeds. Forty defenders had 960 shots in all four games. They had 27 and 34 survivors against 250, and 14 and 15 against 1,000. Survivors include troops no longer fighting.

* In [one ordinary exchange](v4/exchange-18100000.json), Daring on side B committed heavy cavalry and sent mounted archers forward at one second. A scout saw contact at tick 676. Disciplined received it at 700 and at 720 coordinated spears, foot archers and a mounted screen. Daring's scout observed a change at 796, which reached the General at 820. Daring switched riders from a sweep to holding the flank. Covering foot archers entered at 842 and fought at 1129. [A second seed](v4/exchange-18100002.json) retained the exchange. Suppressing the first screen changed the response plan. Removing the answering screen changed movement without switching Daring's next army plan.
* In the [separate checkpoint comparison](v4/causality.json) the reserve join changed the public control signal and the response. Withholding only the new cover order changed the movement of the responding archers. By tick 1215 they fired 108 shots and scored five kills with the order and none without it. Identical continuations matched.
* Check the [twelve initial and transfer replays within the full list](v4/verified.csv) covering 896 acceptances, [team listing swaps](v4/listings.json) and [six equipment, doctrine and naming checks](v4/roles.jsonl). Across [those same starts](v4/fields.csv) guard and recovery switches within 65 ticks fell from 562 on v2 to 128 on v4. Stale partner references while the owner was active fell from 42 formation ticks to zero. We count references, not wasted actions. Guard and contest switches still occur.
* On those initial and transfer fixtures [six of twelve relief attempts completed](v4/handover.json), including four of ten on the Ridge. On swapped 18100002 the support closed from 48.4 m to 11.9 m. It already had people on the objective. At tick 6603 the outgoing unit yielded without a gap in coverage. Three attempts were superseded and three lost their link. In a [different start](v4/18100000_daring-v1_disciplined-v1.pressure.json), the third Daring spear formation lost 113 of 147 people while attempting to recover under pressure. Eight reviews included messages about losses. In detached planning copies, allowing a fresh assignment did not directly retask that formation. Across the six games [111 spear recovery intervals](v4/intervals.json) lasted at least 180 ticks under pressure and included incoming damage. The formations lost 3,274 of 6,299 spear losses inside these intervals and dealt no damage during them. This describes the exposure, not the avoidable cost. Counters start at the first complete recovery step. See [the counts for all roles](v4/exposure.csv). Test local protection during a failed withdrawal before interpreting strengths.
* [All sixteen production paths](v4/browsers.txt) reproduced Node at ticks 2, 20 and 21 on all four boards in Chromium and WebKit with both Worker and local execution. [Twelve observations per browser and size](v4/browser.csv) cover the standalone HTML on Linux, AMD EPYC 9V74, four CPU quota, 16 GiB RAM under concurrent simulation load. At the start 3,000 people were represented, 3,000 simulated individually and zero in aggregate. The active camera and deaths affect submissions. Chromium on SwiftShader submitted 2,573–3,000 at 1280 by 800 and 1,399–1,508 at 390 by 844. Median smoothed draw intervals were 3,191 and 893 ms. WebKit submitted 2,394–2,719 and 1,332–1,452 at 576 and 169 ms. Its renderer label is a browser string. The slowest local test ran at 0.49× speed. These are cloud tests. Physical phone, iPad and embedded ChatGPT remain unverified.

[The live map](https://battlelab-v3-playtest.edvaisman.chatgpt.site/?field=profiles-v4&contest=points&mission=v3_contested_ridge&seed=18100000&generals=disciplined-v1.daring-v1&view=map&group=side1_8) on Sites version 11 uses `84f9f22` with the same v4 simulation and Worker. Start with Indigo Left Wardens. [In both packaged browser tests](v4/map-exchange.jsonl) the visible order changed from Sweep to Hold near edge. The Indigo Left Archers had Cover. The reserve cavalry is a different unit. [The production Worker, fallback, replay and human controls](v4/map-browsers.txt) passed in both engines.

In [four automated map tests](v4/map-samples.jsonl), 3,000 individually simulated people appeared as 3,000 opening markers. The covered 3D canvas submitted no new characters. Changing speed and returning to 3D preserved the paused tick. Twelve independent readings per condition yielded playback from 0.97× to 1.02× at 1× speed. Median time between changes to the displayed clock was 216 and 179 ms in Chromium and 114 and 111 ms in WebKit, desktop then phone size. This measures the HUD, not a hardware frame rate. The local packaging trial `map-rc2` differed byte-for-byte only in the build labels. The final standalone file has SHA-256 `c69d85a7a05af0310eedc240e88c3ff096fe9f643c6d3dc695b76adafa06a26d`.

The optional `tools/profiles/frozen.py` runs one development block with the selected #139 weights on seed 8952000. All five opponents occupy each seat once. It calls the existing sampler and greedy learner evaluation. It cannot train or select weights. The [v4 development block](v4/frozen.json) with `mixed-100` SHA-256 `2c6ea1df59ce1f4fe5e8bdd0042277c5872f47d100d0181f336f881376d912fd` took 541 General and 483 commander choices. The pair won four of ten, splitting each matchup except Daring, which won both times. Daring ran up a 120–0 score in one seat. This is a failure to investigate. One seed cannot establish comparative strength. Keep these observations outside the 80-game schedule and sealed benchmarks.

### Try the frozen team on this same field

[Pick the teams](https://battlelab-v3-playtest.edvaisman.chatgpt.site/matchups.html?setup) or [compare the two choices](https://battlelab-v3-playtest.edvaisman.chatgpt.site/ridge-orders.html). The separate owner trial uses [60ecb83](https://github.com/edvaisman/BattleLab/tree/60ecb839edcc24f542005ee74c772e30c014e003). Watch map follows the first reserve of the trained side. Watch 3D, both player roles and saved games remain available. Changing the opponent or swapping sides on the Ridge keeps the ten original starts reproducible.

Both reserves entered at one second in all ten games. In 531 later General decisions with multiple choices, 36 allowed reassignment. The team chose Protect on all 36. The [menus](v4/trained/offers.jsonl.gz) include 56 single transfers and one double transfer. We replayed the **first two games in sampler order**, changing only the first such decision to the highest ranked legal transfer. The [recordings](v4/trained/responses.jsonl.gz) include the common prior state digest, identical legal input and General memory, actual recipients, and each subsequent second. Later orders follow normally. Each change concerns the entire team plan.

| Opponent and trained side | Information delivered | Commander's execution | Original → alternative score for trained side |
| --- | --- | --- | --- |
| Daring, B | The right outriders saw contact at 39.85 s, received at 41 s | The right commander took the reserve spears, screened with outriders and advanced heavy cavalry. The spears moved differently at 41.25 s and first entered the circle 0.9 s sooner. | 0–120 → 120–17 |
| Balanced, A | Pressure on the left at 49 s, delivered at 50 s | At 51 s the left commander took the center spears. Twenty seconds later they had 128 inside the circle versus zero. The trained army lost 122 fewer people but gave up more points. | 111–113 → 108–120 |

These are the on-screen scores with 20 ticks per point. Raw totals stay in the files. A transfer can turn a game either way. This comparison does not justify automatically transferring when the team gets a report.

The [ten player replays](v4/trained/replays.jsonl) restored at ticks 819, 820 or 821. We compared each final world using the sampler's mode and controller labels on a private copy, after verifying the original deployed fingerprints. Every simulation value and choice count matched. Reversing the [order of the armies](v4/trained/rosters.jsonl) preserved normalized motion, orders and results in both examples and six District controls. Those six also matched #139 exactly with their original menus.

[Browser checks](v4/trained/web.jsonl) used Chromium and WebKit in desktop and phone layouts. Both opened and resumed each [separate save](v4/trained/saves.txt) without disturbing the other two builds. The hosted desktop games used Workers. A direct WebKit file launch used the local fallback. Its first test timed out waiting for a Worker. We verified the actual local save against the same simulation. The [comparison checks](v4/trained/reader.txt) cover widths 320–1280. Physical devices and embedded launch remain untested.

Reproduce from this review branch with Node 24 and Python 3. The first four commands emit JSON lines for `replays`, `offers`, `responses` and `rosters` respectively. The viewer reads the committed files, checks the totals and numerical claims, and never injects actions into a live game.

```sh
node --import tsx tools/profiles/matchups.ts
node --import tsx tools/profiles/matchup-options.ts
node --import tsx tools/profiles/matchup-choice.ts
node --import tsx tools/profiles/matchup-rosters.ts
python3 -B tools/profiles/decisions.py /tmp/BattleLab-Ridge-Orders.html
node tools/profiles/decisions-test.mjs /tmp/BattleLab-Ridge-Orders.html /tmp/reader-captures
```

For the exact playable build use a checkout at `60ecb83`. Build `VITE_BATTLELAB_TRIAL=matchups VITE_BUILD_REVISION=60ecb83 pnpm v3:build` and package the normal static output under `$trial/dist`. Build `node tools/profiles/offline.mjs "$trial/BattleLab-Matchups.html" --matchups` on that same checkout. The portable page SHA-256 is `779e23a075336cdbec22474fdd8cd9d6cf51ed12fed8f361e27586051a740103`. Put it beside the reader for offline launch links. From the current checkout run `node --import tsx tools/parity/matchup-check.mjs "$trial" /tmp/trial-captures --all`. Repeat with `--opposite --review` in place of `--all` for the other side. The three-build check is `node tools/parity/trial-recovery.mjs "$profileDist" "$commandDist" /tmp/saves "$trial/dist"`. Browser executables can be supplied through `CHROMIUM_PATH` and `WEBKIT_PATH`.

### Does the order of listing the armies change the winner?

In the frozen command trial the order of the two army blocks in the file changes the random draws at deployment on the older hold fields. With the trained defenders on Equal Relay, seed 31000000, the defence won at 222.60 s with its own block first. Listing the attackers first gave them the win at 95.15 s. [Play the defenders on the corrected field](https://battlelab-v3-playtest.edvaisman.chatgpt.site/matchups.html?field=profiles-v4&mission=relay&engine=command&generals=fair.neural-v2&opponent=peer&seed=31000000&view=map&group=side1_1) or [swap the controllers](https://battlelab-v3-playtest.edvaisman.chatgpt.site/matchups.html?field=profiles-v4&mission=relay&engine=command&generals=neural-v2.fair&opponent=peer&seed=31000000&view=map&group=side0_1).

With `profiles-v4` and the original trained defenders, both listings gave them the win at 222.75 s. We repeated all 192 starts against Fair on the affected boards, once in each order. The two physical runs for every row in [the results](v4/trained/holds.json) agreed on positions, velocity, condition, observed targets, objective progress, assignments, accepted commands, winner and finish. The check matches formations by ID. The full state digest includes array positions. The new version also changes tactical options. Comparing versions cannot isolate the effect of a single repair.

| Field | Trained side attacking W–D–L | Trained side defending W–D–L | Fair order changes against the trained defence |
| --- | --- | --- | ---: |
| Ridge with outriders, 3,000 vs 2,000 | 16–0–0 | 0–0–16 | 32 |
| Relay, 250 riders vs 40 | 40–0–0 | 0–0–40 | 0 |
| Equal Relay, 40 vs 40 | 1–0–39 | 39–0–1 | 216 |

In the [40 rider attacks by Fair](v4/trained/holds-stays.jsonl), all 932 reviews retained the opening plan. The engine recorded no unassigned work on 362 reviews and no eligible change on 570. The first rider still entered after 12.35–39 seconds. Peak presence ranged from 102 to 156 people. The trained defenders issued 831 accepted orders but lost all 40 games. On Equal Relay only seeds 31000008 (trained attack) and 31000020 (Fair attack) gave the attackers a win. These results reveal a strong dependence on the starting side. Keep them separate from the five-style league on the symmetric Contested Ridge and its three transfer boards.

[Six launch links](v4/trained/holds.json) round-trip through the shell and reproduce the exact original finish and digest for the corresponding file order. [Twelve browser checks](v4/trained/holds-web.jsonl) verify the start, first orders, selected formation and recovery on the desktop Chromium Worker and phone-size WebKit fallback. Use the unmodified trial from above, a new output directory and Node 24.

```sh
d=/tmp/battlelab-hold-check
mkdir "$d"
for b in peer challenge mixed
do
  node --import tsx tools/profiles/field-order.ts "$b" > "$d/$b.jsonl"
done
node --import tsx tools/profiles/field-order-links.ts > "$d/links.jsonl"
python3 -B tools/profiles/field_order.py "$d/links.jsonl" "$d/peer.jsonl" "$d/challenge.jsonl" "$d/mixed.jsonl" > "$d/holds.json"
node --import tsx tools/profiles/field-order-stays.ts "$d/holds.json" > "$d/holds-stays.jsonl"
cmp "$d/holds.json" benchmarks/v3/profiles/v4/trained/holds.json
cmp "$d/holds-stays.jsonl" benchmarks/v3/profiles/v4/trained/holds-stays.jsonl
node --import tsx tools/parity/matchup-check.mjs "$trial" "$d/browser" --hold-links="$d/links.jsonl"
```

### Can the same command help and hurt?

[Compare the two defences on a common clock](https://battlelab-v3-playtest.edvaisman.chatgpt.site/relay-review.html). Both have a scripted General and trained commanders against Fair. Before contact the General calls for a push. On every Equal Relay start the first commander chooses to pair two squads at different depths. At the first disagreement with the scripted choice we sent both squads forward in a copy. Both accepted their orders at 1 s. Their centres first moved differently at 2.25 s in all 40 cases. This intervention changes spacing **and** coordination. It leaves the scores and memory calculated for that decision intact. All later decisions remain live.

* On the first loss, 31000003, the attackers held a 15–13 advantage inside at 52.40 s. They captured the objective at 82.35 s with 26 attackers and no eligible defenders inside. In the copy, four attackers faced 13 defenders there at that moment. The defence won at 233.40 s.
* On the first harmful change, 31000002, the original defence won. The change instead let the attackers sustain control for 30 seconds and win at 83.65 s. Across [the same starts](v6/relay.csv) the change rescued ten losses and one draw and cost 13 wins. Keep both tactical options.

| Equal Relay defence over 40 starts | Wins | Draws | Losses |
| --- | ---: | ---: | ---: |
| Scripted General and commanders | 40 | 0 | 0 |
| Trained General only | 39 | 0 | 1 |
| Trained commanders only | 24 | 1 | 15 |
| Both trained | 39 | 0 | 1 |
| Trained commanders only, first differing choice replaced | 22 | 0 | 18 |

This is an inspection of existing starts. The two hybrid teams are offline controls. The [hold records](v6/fields.json) and [verification procedure](v6/README.md) cover four teams on all three earlier hold boards. They stay separate from the profile league and the frozen training results. Reversing army order on v4 passed 767/768, including all 192 with both networks. On the failed hybrid defence, one group could notice an enemy recovering a tick early. The [explicit recovery test](v6/README.md#simultaneous-recovery) held the active groups fixed within that step. All 768 corrected starts matched across listings. The other 767 retained the same recorded decisions, accepted orders and finishes across versions. The published players keep v4.

On a separate set of 80 Equal Relay starts the trained pair never proposed a direct transfer. For the scripted team, three were eligible and all three defences won under all interventions. This board gives no estimate of the value of the trained General's transfers.

## A delayed counter-response

[Open the later order](https://battlelab-v3-playtest.edvaisman.chatgpt.site/profiles.html#counterplay) on the v4 map. On both ordinary exchange seeds the first Indigo screen at tick 20 made Vermilion protect the left instead of sending a reserve at 720. Both sides received a delayed sighting before they changed their orders. Taking out only the answering mounted screen at 720 made no difference to Indigo’s immediate decision at 820.

[We followed both copies to tick 2420](v4/reaction.json). The diagnostic compares the first different view, changed accepted orders and army decision separately. The experiment omits one accepted screen order. All other orders at the intervention, the previous physical history and the issuing side’s input must agree. The first independently removable changed instruction on the original side is withheld in a separate copy. This test excludes transfers, reliefs and orders that another new recipient needs as a partner. Times and combat effects stop before either arm replaces the instruction. The original arm agrees with the full saved reviews throughout.

* On **18100002**, the first changed Indigo orders came at tick 1420. At 1520 (76 seconds) neither side actively held the ridge. Daring pressed the centre. In the copy without Vermilion’s earlier screen order, Indigo held the ridge and Daring kept the previous plan. In separate rescoring, exchanging only the current public possession information reversed both choices. Exchanging only the cumulative point totals left both unchanged. They saw different contacts and had different losses, so the change cannot be attributed to a particular sighting.
* The centre commander ordered **Indigo Right Archers** to provide advancing cover. They already had 142 people on the objective. Removing only their new instruction in a fresh copy changed motion at 1525, shots at 1529 and kills at 1544. By 2319, before the next order, their centres were 17.92 m apart. With the instruction they fired 278 more shots and inflicted 48 more casualties. [The packaged game](v4/map-reaction.jsonl) showed **Protect the objective** then **Advance** in Chromium with a Worker and in phone-sized WebKit with local simulation. Both showed 150 on the objective before the switch and 142 at the later review.
* On **18100000**, the first changed orders came at 1220. Daring’s focus changed at 1620. Exchanging the public information did not explain this difference. Withholding only the changed archer instruction at 1420 separated the archers by up to 4.04 m. Keeping that order cost them nine kills over this window. Changing an order need not make the outcome better.

Run `node --import tsx tools/profiles/reaction.ts "$out" "$out/results"` after creating the ordinary Ridge traces, before building the field book. The map sample uses `node tools/profiles/map-play.mjs game.html /tmp/orders --reaction` with the archived `84f9f22` package. The tests make no changes to live play.

## Why the stationary defence stayed in review

[Field v5](v5/field.json) at `7a71a4d` includes Gemini’s #138. It was tested separately from the published live map. Daring took [all six Ridge starts](v5/initial.csv), compared with three in v4. All twelve initial and transfer battles [reproduced after a restart](v5/verified.csv) and [with the army listings exchanged](v5/listings.json). The [equipment and drill controls](v5/roles.jsonl), [counterplay](v5/ordinary.json) and [dispatch intervention](v5/causality.json) still worked. Of 12 relief attempts, [six completed](v5/handover.json), four were superseded, one detached and one ran out of time. [Rapid switches between guarding and recovery](v5/fields.csv) across the eight mixed games rose from 128 to 174. No additional strength league ran on this rejected field.

The [13 missed deployments and transfers](v5/initial-moves.csv) on the Ridge all received a revised order. Eleven subsequently entered the objective under the same commander and ten stayed for a second in time. The remaining two were already fighting. The original receipts retain their misses. The following order has its own entry, engagement and sustained presence fields.

The [144 paired starts](v5/withdrawals.csv) come from the original six Ridge and two Crossing games. The instant of enrolment uses only current facts. A shielded infantry formation has been withdrawing for 119 ticks, still feels pressure and took a hit within 45 ticks. Resume the exact state on either field and follow it across changes of intent. [Both armies](v5/withdrawals.json) can respond in the first test. In a [separate control](v5/withdrawals-single.json), only the enrolled formation can use the new response. This uses a temporary copy of the source. Eight identical continuations per test reproduce the original result. Starts may overlap, so these means describe windows, not independent games or unique casualties.

| Rules enabled after the fork | Full 24 seconds | Ended early | More lost | Fewer lost | Same | Mean losses v4 → v5 | Mean kills v4 → v5 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Both armies | 134 | 10 | 92 | 30 | 12 | 15.14 → 21.66 | 1.30 → 5.76 |
| Just this formation | 136 | 8 | 84 | 39 | 13 | 15.12 → 21.61 | 1.28 → 5.32 |

Other formations also responded in 125 of the 134 full windows in the first test, zero in the second. In the [single-formation results](v5/withdrawals-single.csv), switching actions increased from 3.48 to 6.25 times per complete window. In an exploratory split by initial visible distance, the 64 starts at 12 m or farther lost 19.33 instead of 15.25 and averaged 0.47 kills instead of 0.64. In 72 closer starts the cost was 23.64 instead of 15.00, with 9.64 kills instead of 1.85.

For example, on Ridge 18100000 with Daring on A, the centre spears at tick 1211 moved 7.64 m and lost 28 over the next twelve seconds in v4. With just their reply enabled they moved 1.57 m and lost 44. Neither dealt damage. At tick 2822 the next spear formation in close combat lost 27 instead of 18 but killed 16 instead of zero. The useful close response is worth preserving. At range the next candidate should keep moving out of danger.

### When is it worth turning back?

The two follow-ups changed only the enrolled unit in a temporary copy. [Close only](v5/withdrawals-close.json) requires the existing melee test for the local response. [Brief reply](v5/withdrawals-brief.json) adds a 48-tick deadline for that response, down from 240. This deadline limits when a response may be proposed again. A normal action already in progress keeps its usual duration. Both trials reproduced all 64 more distant starts without extra losses or kills. Neither is a new game setting.

Of the 144 starts, 136 lasted the full 24 seconds in **every** version. [Comparing these same starts](v5/withdrawals-common.json) leaves 72 at less than 12 m. Travel is distance from the starting position in any direction. The last column counts changes in local action, including returns to recovery.

| Response at close range | Own losses | Enemy losses | Travel | Changes |
| --- | ---: | ---: | ---: | ---: |
| Continue recovery as in v4 | 15.00 | 1.85 | 12.90 m | 3.13 |
| Stationary defence as in v5 | 23.64 | 9.64 | 8.83 m | 4.61 |
| Require melee | 23.71 | 9.61 | 9.21 m | 4.29 |
| Require melee and shorten the reply | 18.94 | 3.39 | 12.58 m | 5.74 |

The brief reply moved almost as far but took more casualties in 46 of those 72 windows and fewer in 13. One more close start lasted 24 seconds with the brief reply, but ended early under the longer defence. Including that start gives 47 worse and 13 better. Neither variant reliably restored a safe retreat. Fresh profile setups use v4. Explicit v5 saves still load. The next question is whether a shield line can keep moving under cover without losing its rest or protection.

For the exact hashes use the archived field at `4ebe942`. Set `lab` to the absolute path of the current `tools/profiles` directory before checking out the archived field in its own working directory. The analysis scripts below come from that directory. Work from the archive root with the dependencies installed. Start `out` with a copy of `benchmarks/v3/profiles/v5/field.json` saved as `$out/field.json`. Each probe has its own folder.

```sh
node --import tsx tools/profiles/withdrawal.ts "$out/windows"
python3 -B "$lab/windows.py" "$out/windows" "$out"
for probe in field close brief
do
  python3 -B "$lab/isolate.py" "$out/$probe" --control "$probe"
  python3 -B "$lab/windows.py" "$out/$probe" "$out" --reference "$out/windows" --control "$probe"
done
python3 -B "$lab/compare_windows.py" "$out/results"
python3 -B "$lab/test_qualify.py"
```

## Reproduce

Run from the revision containing the tools and matching runtime. Check `field.json` against the recorded rules hash before comparing. Use a fresh output directory per runtime. Reuse the initial six in that same directory. The `listing` phase runs the roster controls on all twelve fixtures. Inspect the initial gate and fix execution failures before running the remaining league fixtures.

```sh
out=/tmp/battlelab-profiles
rev=$(git rev-parse HEAD)
node --import tsx tools/profiles/league.ts --out "$out" --version "$rev" --phase initial
node --import tsx tools/profiles/exchange.ts "$out"
node --import tsx tools/profiles/counterplay.ts "$out/control"
node --import tsx tools/profiles/roles.ts > "$out/roles.jsonl"
python3 -B tools/profiles/qualify.py "$out" initial "$out/results"
node --import tsx tools/profiles/reaction.ts "$out" "$out/results"
node --import tsx tools/profiles/league.ts --out "$out" --version "$rev" --phase transfer
node --import tsx tools/profiles/league.ts --out "$out" --version "$rev" --phase listing
python3 -B tools/profiles/qualify.py "$out" transfer "$out/results"
node --import tsx tools/profiles/pressure.ts "$out"
node --import tsx tools/profiles/replays.ts "$out" listing
python3 -B tools/profiles/check_results.py "$out" --initial
node --import tsx tools/profiles/report.ts "$out" "$out/initial.html" initial
node --import tsx tools/profiles/league.ts --out "$out" --version "$rev" --phase league
python3 -B tools/profiles/qualify.py "$out" league "$out/results"
python3 -B tools/profiles/test_qualify.py
python3 -B tools/profiles/followthrough.py "$out"
node --import tsx tools/profiles/replays.ts "$out" league
python3 -B tools/profiles/check_results.py "$out"
node --import tsx tools/profiles/report.ts "$out" "$out/review.html" league
node tools/profiles/test-review.mjs "$out/review.html"
```

The [portable setups](v4/replays) regenerate full play. Use Mission to load the file or paste its contents. The HTML review links each actual record back to the same setup. In the experiment directory `*.json.gz` contains every accepted order and the following movement. The independent replay reader restores a structured checkpoint immediately before, on or after a review and checks the exact final digest.
