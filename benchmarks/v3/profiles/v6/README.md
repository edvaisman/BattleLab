# Hold field verification

[Compare the recorded defences](https://battlelab-v3-playtest.edvaisman.chatgpt.site/relay-review.html) · [All 40 defences](relay.csv) · [Results](fields.json) · [Raw records](fields.json.gz) · [Protocol and earlier results](../README.md#can-the-same-command-help-and-hurt)

## Simultaneous recovery

Keep `profiles-v4` for the playable releases. `profiles-v6` is an explicit experiment from [276bc76](https://github.com/edvaisman/BattleLab/tree/276bc76da8cec45e40dca16747d41389a1137699). It keeps v4's moving withdrawal and uses a common list of active threats at the start of each rally step. A reforming enemy starts affecting nearby recovery checks on the following tick. The army and commander views, orders, budgets, weights and equipment are unchanged. The stationary defence from v5 stays separate.

Equal Relay, 31000000, Fair attacking against a scripted General with trained commanders exposed this dependency after the earlier deployment repair.

* At tick 1223 the two groups were 12.41 m apart. Five attackers in `side0_4` had recovered for 39 ticks. Six defenders in `side1_3` had recovered for 139 ticks. Neither was under current pressure.
* At 1224 the defenders re-formed. When listed first on v4 they immediately interrupted the attackers. In the other order the attackers got their 40th quiet tick. Motion first differed at 1225, condition at 1264, aim at 1404 and an order at 2020. The defence won at 224.60 or 239.75 s.
* On v6 both interruptions occurred at tick 1225 and both finishes at 224.60 s. The paired frames, first differences and exact raw finishes live under `race`. The original failed v4 row stays in the archive. Its seat has no v4 score in the summary.

## Counts and interpretation

One start comprises the board, seed, side and controller. We exchange the two complete army blocks in the file, preserving IDs and order within each army. The second listing is a physical check, never an additional outcome. Compare positions, velocities, health, stamina, ammunition, attack cooldowns, aim, survival and control through the match, then check orders, membership, plan, learned scores and memory at reviews. Raw digests include array indices and the rule version. Compare them only for the same version and listing.

* The [predeclared procedure](https://github.com/edvaisman/BattleLab/pull/141) repeats the existing 16/40/40 seed sets starting at 31000000, each on both sides. Use a scripted team, trained General alone, trained commanders alone and the frozen pair against Fair. All four use the Balanced menu and normal openings. The deployed pair's v4 controls must match both archived player digests in [192 rows](../v4/trained/holds.json). The six new native player links must also match their own v6 game and listing. The repaired version passed 768/768. Across the 767 previously valid controls, the decisions, accepted-order histories, transfers, finish times and winners agreed across versions.
* The 5,000-person asymmetric Ridge and the timed rider attack use the older continuous hold rule. They differ from the equally sized armies in the 3,000-person profile league and the six profile transfers. Every controller combination lost as the defender on these two fields. The 250 Fair riders never accepted a new order against any defending controller. These cannot establish relative strength.
* `shift` covers 32000000–32000039, both sides, scripted team and trained pair. In each game either retain the plan, replace just the first plan moving an already deployed formation or replace all such plans. Take the highest-ranked alternative without such a transfer, keeping the original observation, scores and recurrent transition. This can change the full directive. Matched prefixes are checked separately per listing. In each field there were 480 paths, each with two listings. All 80 trained starts and 77 scripted starts had no intervention. Their end states and histories must match exactly across all arms. The three active scripted cases were defenders on 32000019, 32000022 and 32000025. Suppressing a transfer could delay it until the next review. Winners stayed fixed. The decisions, accepted orders and finishes agreed between versions in all 480 paths.
* `first-choice` is exploratory and repeats 40 of those ordinary starts with the scripted General and learned commanders defending. The alternative changes just the first commander disagreement. Later decisions are free to react. In all 40 cases it is the first slot at tick 20, `combine` to `drive`, under `press`. We check both prefixes, at most one switch per path, both accepted recipients, both original full-game digests and all counterexamples. The map uses the first loss by seed order and the first change from a win to a loss. Neither is a new independent strength sample.
* `replays` contains the two pairs of maps. Each point is a stable person ID, horizontal and vertical offsets from the objective in decimetres, and state (0 ineligible, 1 outside, 2 scoring). Scoring uses full precision before rounding. IDs 0–39 attack and 40–79 defend. Each block of ten belongs to one squad. The two ordered squads have IDs 40–59. The renderer uses the actual simulation frames through the earlier finish. No observer measurements go back to either side.

## Recheck locally

Use Node 24 and Python 3 from the repository root. The first three checks use the committed data. The last command exercises the standalone map, both switches, time selection, zoom and the score panel in Chromium and WebKit.

```sh
python3 -B tools/profiles/field_roles.py
python3 -B tools/profiles/test_field_roles.py
python3 -B tools/profiles/relay.py /tmp/BattleLab-Relay-Review.html
node tools/profiles/relay-test.mjs /tmp/BattleLab-Relay-Review.html /tmp/relay-captures
```

Regenerate the simulation evidence into a fresh directory. After setup this runs locally without training or another league. The hold commands run two full simulations per control. Each of the three plan arms is run even when no plan changes.

```sh
set -eu
d=$(mktemp -d)
for version in current sync
do
  out="$d/field-$version"
  mkdir "$out"
  field=""
  if [ "$version" = sync ]; then field="--rally"; fi
  for role in pair rules general commanders
  do
    for board in peer challenge mixed
    do
      node --import tsx tools/profiles/field-roles-cli.ts "$board" "$role" $field > "$out/$board-$role.jsonl"
    done
  done
  for role in pair rules
  do
    node --import tsx tools/profiles/field-roles-cli.ts shift "$role" $field > "$out/shift-$role.jsonl"
  done
done
out="$d/field-sync"
node --import tsx tools/profiles/field-order-links.ts --rally > "$out/player.jsonl"
node --import tsx tools/profiles/rally-order.ts --recovery-race > "$out/race.json"
node --import tsx tools/profiles/relay-choice.ts --relay-first > "$out/first-choice.jsonl"
node --import tsx tools/profiles/relay-maps.ts --relay-maps "$out/first-choice.jsonl" > "$out/replays.jsonl"
python3 -B tools/profiles/field_roles.py --collect "$d" --out "$d/result"
python3 -B tools/profiles/field_roles.py --out "$d/result"
python3 -B tools/profiles/relay.py --records "$d" "$d/BattleLab-Relay-Review.html"
cmp "$d/BattleLab-Relay-Review.html" /tmp/BattleLab-Relay-Review.html
```

## Browser boundary

Versions in [the browser records](web.jsonl) correspond to a separate checkout at `276bc76`. The [map reader](reader.jsonl) is a standalone page added to the private playtest. Its SHA-256 is `bae6027de3119a79761727bb970c0ae23f93b8d439c1dfa49a891e4f31dccc20`. The optional v6 game was packaged locally. Existing hosted game bundles, default selection and old links stay on their published versions.

Use a checkout at `276bc76` to reproduce the local player. Set `trial` to a new folder and `viewers` to the existing folder containing the archived `space.html` and `returns.html`. Use the built-in static asset packager. The portable game SHA-256 is `c9d3caf09355de882c4f72a677b298fd6dd5e197d4a2fb79af22a834ceae36c5`.

```sh
export VITE_BATTLELAB_TRIAL=matchups VITE_BUILD_REVISION=276bc76
pnpm v3:build
pnpm v3:package "$viewers" "$trial/dist"
node tools/profiles/offline.mjs "$trial/BattleLab-Matchups.html" --matchups
node --import tsx tools/parity/matchup-check.mjs "$trial" "$d/field" --rally --hold-links="$out/player.jsonl"
node --import tsx tools/parity/matchup-check.mjs "$trial" "$d/default" --offline
node --import tsx tools/parity/matchup-check.mjs "$trial" "$d/swapped" --opposite
```

The hosted cases run from the exact packaged bytes in an isolated browser route. The desktop runs use a Worker. The phone layout uses the local backend. All 12 v6 launch and resume checks and four v4 controls in the same build restored the exact saved state, selected unit and order. Machine policy blocked Chromium file URLs. Chromium used an intercepted local HTTP or HTTPS route. WebKit also opened a local file. Physical devices and the embedded viewer remain unchecked.
