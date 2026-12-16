# V3.12 command and recovery checks

The control rows below describe the menu at `4918a9d`. For the revised scoring rules, matched Market District and comparisons with the original clocks, see [Control games](control-games.md).

The launcher, editor, Worker and local fallback use the same validated setup. A fresh match uses dated observations, including matches picked from the short menu and V3 catalog. In **Mission → Setup**, either general can use the whole board for comparison. A direct import keeps its original rules. Use **Try current rules on a copy** to compare an older game. **Save earlier run** exports the previous setup and orders. The last eight alternatives are kept in the current tab only.

## Reproduce

Run from the repository root after `pnpm install --frozen-lockfile`. The observer reads completed simulation ticks with no injected losses, direct changes of morale or test orders. Write to an untracked directory.

```sh
d=$(mktemp -d)
pnpm v3:rally:check --out "$d/bellstone.json"
pnpm v3:rally:check --board v3_bellstone --authored --out "$d/wards.json"
pnpm v3:rally:check --board v3_district --authored --out "$d/plazas.json"
pnpm v3:rally:check --board v3_ridge --authored --out "$d/ridge.json"
pnpm v3:rally:check --board neon_salt_plain_standard --authored --out "$d/control.json"
pnpm v3:rally:check --board v3_grand --authored --out "$d/hold.json"
pnpm v3:rally:check --board v3_grand --authored --no-dispatch --out "$d/hold-control.json"
pnpm v3:catalog:check > "$d/catalog.txt"
pnpm v3:catalog:check --seeds 4 neon_b2_sahel_caravan neon_late_roman_couriers_junction > "$d/couriers.txt"
pnpm v3:setup:check --all > "$d/matchups.txt"
```

Supply `--file "$setup"` instead of a board for an exported setup. Add `--current-copy` to explicitly try the current command and rally rules. A file-based run reads the setup and dated orders from disk. It leaves the source untouched. `--no-dispatch` keeps reviews, ordinary behavior and dated orders but suppresses new army-general orders. It is an offline comparison switch. Match simulation stops at the real outcome. The 45-minute diagnostic limit fails the check and awards no win.

## What the counters establish

- Each **break** starts a separate episode. Recovery, re-formation and actual return are distinct ticks. An episode can end without a return. The side totals count group events. They are different from the on-screen numbers of people.
- A **later action** means the group's close-action or spent-token counter increased after the return and before the next break, permanent exit or finish. A change of status alone does not qualify. A group can legitimately have no later action.
- A **review** is one evaluation. A **replan** requires at least one accepted order. A **changed assignment** has a different task, post, partner, destination or release state when the tick finishes. One review can assign several groups.
- **Moved** means the group's centroid displaced at least half a world unit under that assignment, rounded to the nearest unit. **Acted** requires a subsequent counter increase before reassignment or retreat. These observations establish what happened next. Only matched runs can show whether changing dispatch affected play.
- `episodes` and `deliveries` are the underlying per-event records. Elapsed wall time depends on hardware and competing jobs. Use the state digest for same-build reproduction. Never compare digests as a substitute for movement or outcome.

## One run of each setup

All rows use the launcher defaults and seed for that map in the ordinary CPU simulation. A and B follow the scenario order. Columns for changed assignments, movement and actions count **deliveries**. A group can receive several orders. Repeated breaks count separately.

| Setup | Result | Tick | Breaks | Returned | Acted after return | Changed orders | Moved | Acted |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Bellstone, untimed | A, last standing | 2,944 | 10 | 9 | 7 | 110 | 110 | 26 |
| Bellstone, wards | A, occupation | 5,643 | 14 | 13 | 9 | 10 | 10 | 6 |
| Salt Plain, timed | B, capture | 1,115 | 6 | 1 | 0 | 7 | 7 | 7 |
| Market District | A, plazas | 1,434 | 15 | 4 | 3 | 4 | 4 | 3 |
| The Ridge | A, capture | 2,150 | 4 | 0 | 0 | 12 | 12 | 9 |
| Hilltop Fortress, Grand Siege | B, denial | 14,400 | 12 | 2 | 2 | 26 | 25 | 25 |
| Same game, dispatch disabled | A, capture | 8,313 | 8 | 2 | 2 | 0 | 0 | 0 |

Ridge is an adverse example. Two episodes reached their retreat limit under continued pressure. Two were unresolved at the finish. On Salt Plain one group returned at tick 934, then became too small to stay at tick 974 without a new action. A return does not guarantee useful participation.

On the standard 12-minute Grand Siege seed, disabling both generals' dispatches changed the winner. That isolates the combined effect of the orders on this setup. It does not attribute the outcome to one general or establish balance. With dispatch enabled, seven episodes reached their retreat limit, two ended in another break, two hit the repeat limit and one remained unresolved at the deadline.

An additional eight-minute, 10,000-person owner setup used an explicit current-rules copy with both generals limited to reports. Both sides reviewed 96 times. A issued 11 changed assignments and B issued five. Fifteen were followed by measurable movement and 14 by an action. Three of four breaks returned and all three later acted. The matched dispatch-disabled run produced no changes from army generals and two returns from six breaks. B held in both games. Keep this setup separate from the standard 12-minute launcher game. The original file and individual trace are private.

## Time off the objective

In 89abbb1 both Sahel Caravan and Late Roman Couriers finished with an empty objective. The game counted a normal draw after 8,400 and 9,600 ticks respectively. A tired group kept moving while trying to recover. Each completed run also sent riders farther toward the same edge, even when the assigned position was in the other direction.

On the current command rules a tired group without pressure can rest where it is. Regrouping on timed boards uses the previous movement and the assigned position. Neither decision changes stamina, scoring or positions directly. Earlier rules retain their original movement.

The eight runs above use the published map seed plus offsets zero through three. Rest alone still left the objective empty for 1,119–2,353 consecutive ticks after someone had arrived. With both changes, all eight runs ended in a capture and recorded zero empty ticks after the first arrival. The two default seeds finished at ticks 3,980 and 4,332 respectively. The automated tests also require each group to participate and at least one tired group to recover energy and take part again. Both sides need not be present at every tick. These results establish participation on those inputs only.

## Other controls

The catalog check opens every current V3 menu item, reloads the share link and verifies both directions of each paired comparison. It checks a saved state and the following 101 ticks, or the remaining ticks of the game when shorter. It requires a real result by the authored deadline and bounded recovery. The separate start test reconstructs every member’s intended position from formation slots and seeded offsets. It checks the resulting coordinates for obstacle displacement and overlap within 0.001 world units. These tests cover the default placements. User edits can change the available space.

The nine maps yielded 440 last-side-standing pairings with the map's own seed, including reversed unequal rosters. All finished without a timer or control zones. The longest lasted 21,679 ticks, about 18 minutes at 20 Hz. This checks completion. It cannot establish fairness.

For the Salt Plain last-side-standing comparison, run `--board neon_salt_plain_standard --seed 480601` without `--authored`. Repeat for each seed through 480632 with all four combinations of `--mirror` and `--swap-labels`. The mirror reverses starting X and heading. The swap relabels formations without reordering them. Map the winner back to physical spawn after the label swap. In 128 trials, zero of 64 label swaps changed the physical winner. Mirroring changed 14 of 32 outcomes. Terrain, processing order, heading and random variation remain separate questions. These controls do not rule out the earlier processing-order concern in #46.

## Candidate and browser checks

```sh
pnpm typecheck
pnpm test
pnpm v3:verify
pnpm build
VITE_BUILD_REVISION=$(git rev-parse --short HEAD) pnpm v3:build
pnpm v3:setup:smoke --webkit
pnpm v3:take-command:smoke --webkit
pnpm v3:smoke
```

Use Playwright's installed browsers or define `CHROMIUM_PATH` and `WEBKIT_PATH` for matching executables. Mobile viewports and software rendering do not qualify a physical phone or embedded launch.

For the owner-only static package, `pnpm v3:package "$viewers" "$d/candidate"` requires a fresh output directory and the original offline `returns.html` and `space.html` from the [rule 9 study](../space/README.md). The command checks the compiled revision against Git, retains notices, omits source maps and records file hashes and current game rules in `build.json`. The archived viewers keep their original data. Packaging performs no upload.
