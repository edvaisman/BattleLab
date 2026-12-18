# Replay the frozen command trial

The [six examples](https://battlelab-v3-playtest.edvaisman.chatgpt.site/command-replays.html) use regular play on separate demonstration seeds. Choose an order, follow a formation and inspect the other members of its command. The map reads one-second samples of individual positions with an extra frame at the finish. The game behind **Play this battle** starts at the beginning. **Copy game** exposes the scenario as selected text if clipboard access fails. Paste it under Mission → Save → Paste JSON. These games use the [optional command trial](https://battlelab-v3-playtest.edvaisman.chatgpt.site/command.html?setup). The five-profile game has a separate save and different field rules.

The first example shows a late change in command. Lumen 7 reported pressure at tick 2580. The report arrived at 2600. At 2620 the General moved Lumen 1 from Square B to Square D. The new commander ordered a push. The team moved, but the destination was 179.5 m away. Its closest approach before the finish was 80.2 m. An accepted order, a new commander or a moving team alone does not show that help arrived.

## Rebuild the examples

From the repository root on the command trial branch, use an empty directory and Node 24 with this workspace installed. The recording command refuses to overwrite an existing file.

```sh
out=/tmp/battlelab-command-demo
mkdir -p "$out/maps"
node --import tsx tools/command-chain/record.ts --game v3_district --seed 17480000 --out "$out/maps/live-district.json"
node --import tsx tools/command-chain/record.ts --game v3_district --seed 17480000 --rules --out "$out/maps/rules-district.json"
for game in peer challenge mixed
do
  node --import tsx tools/command-chain/record.ts --game "$game" --out "$out/maps/live-$game.json"
done
node --import tsx tools/command-chain/record.ts --game peer --rules --out "$out/maps/rules-peer.json"
node --import tsx tools/command-chain/review/launch.ts "$out"
python3 -B tools/command-chain/review/assemble.py "$out" "$out/replays.html" --replays-only
node tools/command-chain/review/test.mjs "$out/replays.html"
```

The launch check creates each link using the shell’s own serializer, reads it back and requires the same setup, controllers, seed, final tick, winner and full world digest. The browser check uses Chromium and WebKit at 320, 390, 768 and 1280 pixels. It exercises time controls, the unit picker, every example, the copy fallback and a file download. Set `V3_CAPTURES` for screenshots. `CHROMIUM_PATH` and `WEBKIT_PATH` override Playwright’s installed executables. Mobile sizes do not cover physical phones, tablets or embedded launches.

The separate scorecard takes the full matching evaluation and control files. `report.py` checks the selection, weights, trial rows, event totals, replay digests and training ledger before including any results. The map-only page needs none of the tournament files.

## Replay the same General with two kinds of commander

[Compare the command orders](https://battlelab-v3-playtest.edvaisman.chatgpt.site/command-replays.html#commanders). These four recorded runs are offline substitutions, so a normal game link cannot reproduce them. Choose **First change**, **50 s later**, then **Finish**. Switch sides to keep following the corresponding formation. The dots show the centres of live formations and a cross marks a lost formation. Each arm keeps its own final time. Cumulative shots and kills include the earlier actions of fallen members.

To add this section to the replay page, start from the six examples above. Complete `locked/primary-both.jsonl` and `locked/primary-general.jsonl` under the [frozen protocol](../../../benchmarks/v3/chain/freeze/README.md) in the same output directory. Keep the matching schedule and weights.

```sh
node --import tsx tools/command-chain/review/commanders.ts "$out"
python3 -B tools/command-chain/review/assemble.py "$out" "$out/comparison.html" --replays-only --pairs
node tools/command-chain/review/test.mjs "$out/comparison.html"
```

All 100 seeds switch starting sides. The first 20 ticks, delivered reserve orders, General weights, scoring, legal actions and Fair opponent match in each comparison. The trained commanders and scripted commanders control **all** subsequent field decisions in their respective arms. We report the first seed on which each won on just one side and their results reversed with the side swap. This selection uses the observed results to illustrate a contrast. It cannot estimate the effect of one order on victory.

The observer reads after each step, before the tick-20 controller change. It checks the complete returned game object against each frozen record. The inspection verifies the same army choice and private memory, the same rosters, and identical prior one-second samples at the first change to a recipient or an order. At tick 520 the trained commander sends formations 6 and 13 on a sweep. The scripted one orders formations 4, 6, 11, 13 and 20 to hold near the edge. At tick 1520 on side A, formation 6 had fired 122 shots with the trained commander and 73 with the scripted one. In both copies 24 people remained. On side B, formation 6 had fired 59 and 183 shots, with 21 and 29 left. The two controllers continued to issue different orders later.

The JSON output includes all 200 pairs and four full recorded continuations. Each position entry lists x and z (metres rounded to a tenth), survivors, shots, kills, members inside, order tick, issuing slot (−1 for no commander), task, method, current action, target x and target z. Records come from the simulation once a second plus the last tick. The observer never feeds these positions to either player.

## Rebuild the full local report

[Open the report](https://battlelab-v3-playtest.edvaisman.chatgpt.site/command-report.html). The HTML works offline, including the replay, choices, filters and downloads. Playing a full live game uses the private Site or a separately built copy of the game.

From this branch, use an empty folder with Python 3.10+ and assertions enabled. These steps unpack the [catalog](../../../benchmarks/v3/chain/freeze/evidence.json), verify each checksum and recompute the numeric conclusions using the standard library. They do not retrain the model or replay the physics. To work from the evidence ZIP, use its extracted directory and skip `records.py`.

```sh
out=/tmp/battlelab-command-records
source=077b17d7d5ec5b82d243e2451b0b74d0cd63e06d
review=tools/command-chain/review
python3 -B "$review/records.py" "$out"
python3 -B tools/command-chain/recompute.py "$out"
python3 -B tools/command-chain/direct.py "$out"
python3 -B "$review/report.py" "$out" "$source"
python3 -B "$review/assemble.py" "$out" "$out/command-report.html" --pairs
node "$review/test.mjs" "$out/command-report.html"
```

The tests require the installed workspace and Playwright browsers. The results download keeps the original 7,568-game log separate from the extra 200 head-to-head games and the corrected 192 starting positions. The CSV exports the current selection in the original log. An opening test in Market District reuses the same starting sides in several comparisons. Those pairs are the sampling units.

For an integration check against a local copy of the combined private Site, use `node "$review/links.mjs" "$out/command-report.html" "$dist"`. The distribution includes the three pinned player manifests, `profiles.html` and `ridge-orders.html`. The test checks the manifests, routes browser requests to those files only, and opens each link in Chromium and phone-size WebKit. It also verifies that the player reaches the Ridge map with Indigo’s right archers selected and receives its first cover order. See the [browser log](../../../benchmarks/v3/chain/freeze/report-browsers.txt).

### Check the transfers

Choose [Follow a transfer](https://battlelab-v3-playtest.edvaisman.chatgpt.site/command-report.html#regroup) and the trained team on the first side. Compare both formations in the same plan. At 146 seconds Lumen 3 and 4 change commander together. Only Lumen 3 occupies Square D for the required time. Switch to the other side for a case in which the trained General never proposes a transfer. Every run of that intervention must end identically.

The report links each proposal to its ordinary, first-suppressed and all-suppressed records. The two alternative runs retain the entire policy menu, observations and recurrent transition at the first decision. They substitute the highest-ranked plan that does not reassign an active formation. Other orders can change too. Neutral cases stay in the analysis. The first seed of District shows each unit's path once per second, at the intervention and on key arrival ticks. A number for the alternative post never stands in for presence at the original target.

**Win with the plan** and **Loss with the plan** show the first clean winner reversals in each direction, selected after the experiment in seed then seat order. Each of the six recorded continuations here matched the frozen record. The two reassignments to distant squares both fell short. On 32000003, Lumen 5 still fired three shots in the first 20 seconds instead of none. On 32000022 skipping the first plan left the same formation free to transfer five seconds later. These are examples of changing a complete plan and its follow-up.

To rerun these observers, set `out` to a fresh evaluation folder containing the full `locked`, `direct-rules.jsonl` and `retask` inputs. Leave previous outputs in a different folder. The listing observer prints JSON lines.

```sh
node --import tsx "$review/commanders.ts" "$out"
node --import tsx "$review/regroup.ts" "$out"
node --import tsx "$review/regroup.ts" "$out" --outcomes
node --import tsx "$review/listing.ts" "$out" > "$out/listing-order.jsonl"
```

### Keep the two field versions separate

The first-seed checks compare both orders of listing the armies, preserving identities and the order of formations within each side. They cover the primary opening, the direct contest against the scripted team, five ordinary fields and four mixed fields. In three older hold missions even the starting positions and cooldowns depend on that listing. We preserved those results as failures of the control. The [current matchup checks](https://github.com/edvaisman/BattleLab/pull/141) instead use `profiles-v4` with the same trained pair and seeds. The older build cannot reproduce the current field. The six updated links in the report open the versioned matchup trial.

To package the portable evidence from an unpacked folder, use `python3 -B "$review/evidence.py" "$out" /tmp/BattleLab-Command-Evidence.zip "$source"` with a new ZIP path. The packager builds the report again from just the files in the archive and checks the archived bytes against the sources.
