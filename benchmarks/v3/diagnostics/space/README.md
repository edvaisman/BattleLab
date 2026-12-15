# Making room in Grand Siege

Use `?mission=siege_10k#setup=7` for the eight-minute roster. It matched the validated owner export. The older setup number preserves the same input under current browser rules. The paired recordings use the public scenario without player orders. The separate departure controls issue explicit orders. The longer comparison uses `?mission=grand#styles=Daring.Cautious.4` and a different roster.

## What changed

The [individual review](../intent/review/README.md) found that a group could be trying to reform on top of its neighbor. Reaching a post with the group's center alone tells us very little about where its members can stand. The [protocol](protocol.md) was recorded in 3287d10 before changing movement. Rule 8 at fbe34e4 and rule 9 at dcfaf88 use the same occupant test, geometry, time limit, movement speeds, stock and scoring.

* On a wide straight approach each wing stages on its own half. The group keeps its full width until close enough to start interleaving its files. A closed entrance still blocks passage. Both stages share the existing passage width calculation.
* A follower allows for the extra rows of the group ahead. Movement orders read the same start-of-tick shape before the guides move. Rank stays fixed by deployment and ID. A relay gets credit for its game reach in this ordering. It can start playing from farther away than an ordinary group.
* Inside, a group short of its post can keep moving toward that post if an active friendly follower needs the same space. The existing decision loop evaluates the two groups' widths and extra rows along the approach. A brief regroup behind can still take up space. A hold, wait or return behind makes no request. The request ends at the inner half-radius or near the post. The regular order validator, player orders, recovery and withdrawal still apply.
* Mission → Groups shows the post, narrowing or widening, the queue point and the assigned entrance lane as applicable. There is no added per-person search, checkpoint payload or Worker message in play. The measurement grids below run offline.

## The owner's eight-minute setup

Use **Show places** at 1:00 or 2:00 to see the two groups approaching. Compare again at 4:00 and 6:57.90. Gold marks a contested place. Each gold line connects it to the assigned person. White marks the other places for that group. **Show people** returns to actual positions. **Find crowding** focuses the group with the most contested returns in rule 9 at the chosen time, including specialist groups. Ties go to the first group in roster order. The eight individual samples are exact ticks with display coordinates rounded to 1/16 of a board unit. Play switches to group movement. The two maps use the same camera and clock.

| Ordinary visitors on seed 1000001 | Rule 8 | Rule 9 |
|---|---:|---:|
| Contested returns, paired | 13.45% | 6.68% |
| Shared places, paired | 32.92% | 22.54% |
| Mixed with another friendly group, paired | 32.06% | 24.73% |
| Mean gap per person, paired | 5.27 | 4.37 |
| Gap of four or more, paired | 38.48% | 37.43% |
| Full-game active person-seconds | 1,278,507 | 1,042,612 |
| Distinct visitors who reached the objective | 4,000 | 3,974 |
| Distinct visitors who reached the inner half-radius | 1,521 | 1,186 |
| Formed group observations | 1,429 of 3,564 | 1,438 of 2,671 |
| Regroups still formed five seconds later | 9 of 33 | 15 of 34 |
| Expired regroups | 18 | 7 |
| All groups on both sides at the entrance, person-seconds | 166,095 | 106,468 |

The garrison held both games. Visits to the inner half fell by 335 on this seed. At 7:59.50 there were 662 visitors and 2,229 garrison inside the objective, compared with 1,226 and 2,248 on rule 8. The two visiting vanguards were already out of play. There were fewer people left to crowd the courtyard. Matching observations reduces this bias but cannot eliminate it. A late empty gate alone would be weak evidence of progress.

Garrison members had more shared places (7.79% to 9.80%) and more contested returns (2.07% to 2.46%) on matched observations. Visiting members were also more likely to find **their own group** nearest an assigned place when four or more units away (12.17% to 15.03% of all matched member observations). That matters because the fraction with large gaps improved by just over one percentage point. Keeping friendly groups apart leaves a second problem of how people move within a group.

The first visiting relay markers occurred at 181.35 and 183.60 seconds, previously 238.95 and 249.30. The 20 support pieces used 90 markers together. None entered the scoring circle. Every specialist group used markers and recorded zero generic close actions.

## How to interpret the evidence

* The [paired file](1000001.json) compares 2,671 matching group-seconds and 1,040,819 member observations per arm among ordinary visitors. Sample each whole second after stepping. Exclude seated, withdrawn, routing and inactive members. At the same group and second use the smaller active membership to weight **both** within-group rates. This does not imply that the same people remain. Keep unmatched counts, the first 120 seconds, later observations, both teams, individual groups and each run's own regroup windows separate.
* A **contested return** is a member at least four units away whose nearest other active person strictly within one unit of the assigned place belongs to another friendly group. Any passerby can count. A **shared place** is strictly within one unit of another friendly group's assigned place. **Mixed** means actual people from different friendly groups within 1.6 units. Counts can overlap. Cap a member's distance at 50. Store flags before rounding coordinates.
* A lasting regroup uses the existing test of at least 65% cohesion and mean reachable place error below four for the 100 ticks after rejoining. Timeouts count unsuccessful expiry. Orders can also be interrupted or end before the five-second observation.
* The [motion report](matched.json) weights each matching group once, including specialists and the garrison. Across 8,009 observations the mean group distance went from 2.91 to 2.81. The earlier comparison used a different set of matching groups. The [full run](classic9.json) and [long control](contrast9.json) also give the whole-game denominators, timestamps, per-group counts and board samples.
* Gate time sums active, unseated occupants from both sides within ten units of the wall and thirty of the entrance center each second. Inner visits count distinct active members within half the objective radius on a whole-second sample. No claim about game balance, history, physical device performance or release readiness follows from these runs.

## Development cases

Each pair runs from rule 8 to rule 9. The first four rows use the eight-minute setup. The final row has twelve minutes and different commanders.

| Seed or setup | Contested returns | Gate person-seconds | Inner visits | Lasting regroups | Expiries |
|---|---:|---:|---:|---:|---:|
| [1000001](1000001.json) | 13.5% → 6.7% | 166,095 → 106,468 | 1,521 → 1,186 | 9 → 15 | 18 → 7 |
| [1000002](1000002.json) | 14.2% → 5.9% | 203,454 → 99,890 | 729 → 1,438 | 9 → 22 | 17 → 3 |
| [1000003](1000003.json) | 13.8% → 5.9% | 195,965 → 97,330 | 1,096 → 1,470 | 12 → 21 | 16 → 2 |
| [1000004](1000004.json) | 14.2% → 6.1% | 199,274 → 103,699 | 832 → 1,551 | 7 → 21 | 21 → 2 |
| [Daring and Cautious](contrast.json) | 15.4% → 6.9% | 212,129 → 110,339 | 1,706 → 1,614 | 6 → 25 | 63 → 13 |

An early fold and a longer wait both cut inner visits on the first seed. Steering from a once-per-second occupancy grid improved access but left only three or five lasting visitor regroups. Giving the clearance request priority over recovery reduced opportunities to recover. Letting relay groups stay on the outer apron delayed their first action. Reading a leader's width after it had moved made spacing depend on the order in which the guides advanced. The chosen approach uses the existing decision cadence and the same pose for every guide.

## Reserved seeds

Each of these four seeds ran once on each rule after the movement candidate was frozen. The earlier cases were used to choose the controller. These four measure sensitivity on the same map. They cannot establish that a different map or composition will behave the same way.

| Seed | Contested returns | Gate person-seconds | Inner visits | Lasting regroups | Expiries |
|---|---:|---:|---:|---:|---:|
| [1000011](1000011.json) | 14.86% → 7.37% | 201,877 → 117,949 | 846 → 1,093 | 10 → 11 | 16 → 11 |
| [1000012](1000012.json) | 12.81% → 6.09% | 157,636 → 106,531 | 1,600 → 1,426 | 11 → 22 | 15 → 2 |
| [1000013](1000013.json) | 14.95% → 7.96% | 195,759 → 117,555 | 1,281 → 1,087 | 9 → 25 | 18 → 3 |
| [1000014](1000014.json) | 14.53% → 7.09% | 196,455 → 109,388 | 1,078 → 1,227 | 1 → 19 | 23 → 5 |

For pooled rates, multiply each archived rate by its member count, sum those products over the four runs and divide by the sum of the member counts. Use the same slice and team for every term. Use raw sums for counts. Visitors and garrison below exclude specialists.

| Matched visitor observations | Rule 8 | Rule 9 |
|---|---:|---:|
| Person-seconds | 4,173,022 | 4,173,022 |
| Contested returns | 14.29% | 7.13% |
| Shared places | 32.97% | 23.50% |
| Mixed with another group | 30.97% | 25.00% |
| Mean gap | 5.64 | 4.42 |
| Large gaps | 40.16% | 37.42% |
| Contested returns through two minutes | 4.63% | 1.06% |
| Contested returns after two minutes | 22.25% | 12.14% |
| Large gaps through two minutes | 23.25% | 27.55% |
| Large gaps after two minutes | 54.12% | 45.57% |

The strongest improvement appears after two minutes. Early on, the share with a large gap and a member of **the same group** nearest the assigned place rose from 13.80% to 19.02%. On the garrison side, shared places increased from 7.80% to 9.77%, contested returns from 2.25% to 2.54% and mean gap from 0.99 to 1.32.

Across full games, lasting visiting regroups rose from 31 of 134 to 77 of 146. Timeouts fell from 72 to 21. The unmatched regroup windows cover 216,861 and 220,158 person-seconds. Their contested shares fell from 32.09% to 15.23%. Across all phases active visiting observations fell from 5,230,994 to 4,182,077 person-seconds. All teams together used 751,727 and 451,423 person-seconds at the entrance. Distinct ordinary visitors on the objective fell from 16,000 to 15,879, with inner visits nearly even at 4,805 and 4,833. The garrison held in all eight games. This is evidence for less interference among visiting groups. A win-rate or balance claim needs separate trials.

## Who occupied a returning member’s place?

The [rule 9 inspection](places9.json) records 12,586 assignments. Tap a person or destination in the close-up viewer to see the distance and, for a gap of four or more, the group of the nearest other occupant within one unit. The four extra samples show the two visiting vanguards on approach. At one minute the west and east means were 0.20 and 0.14 across 600 people each. At two minutes they were 11.31 and 8.57 across 384 and 390. Neither group was still in play at the late screenshot times.

These counts exclude the extra samples. Read the last active tick, then take the official result one tick later. Each person can appear in several attempts. Compare with the [rule 8 archive](../intent/review/README.md). The last four columns divide the large gaps by who was nearest the assigned place. The percentages use **all** observed members in that row.

| Rule and result | Attempts | Observations | Gap ≥ 4 | Same group | Other visitor | Garrison | Clear |
|---|---:|---:|---:|---:|---:|---:|---:|
| 8 unresolved | 24 | 6,822 | 3,944 | 1,019 | 2,220 (32.54%) | 303 | 402 |
| 9 unresolved | 9 | 3,424 | 1,549 | 271 | 656 (19.16%) | 231 | 391 |
| 8 rejoined | 9 | 2,107 | 701 | 218 | 349 (16.56%) | 31 | 103 |
| 9 rejoined | 25 | 7,188 | 2,507 | 440 | 864 (12.02%) | 603 | 600 |

These are different attempts. An occupant may be passing through. Of 25 immediate recoveries under rule 9, 15 held for the next five seconds. Among all 34 orders, seven expired. The main comparison above pairs groups over the whole clock to limit selection effects.

## Player orders and recovery

In a separate test, two groups of 250 received explicit orders to leave. The [initial short test](initial-traffic.json) passed the existing threshold of 80% back through the entrance. It ended before anyone reached the final exit. In the [initial extended test](initial-traffic-extended.json), 414 reached the exit and 86 still had an active departure order after 520 seconds. Retain this unsuccessful run from 6a908fa.

In a4cc6aa, friendly groups approaching a wide entrance briefly leave a crossing to its center return lane. This uses the actual position of departing members. A group narrow enough to use the lane directly requires no detour. An active player order remains authoritative. The [short game](gate-traffic.json) ended with 500 back across the entrance and zero at the exit. With the [longer clock](gate-traffic-extended.json) all 500 reached the exit. The [sealed entrance](gate-sealed.json) admitted nobody. The [switch](gate-switch.json), [river](gate-river.json), [extended river](gate-river-extended.json) and [village](village.json) checks also passed.

A production Worker replay exposed a difference of about seven quadrillionths of a board unit in a waypoint at tick 3,530. The two browser engines rounded a two-term norm differently. Rule 9 now evaluates that distance with the same scaled operations in V8 and JavaScriptCore. The [continuation check](continuation.json) replaces the Worker at tick 647 and compares the entire state digest with the reference at tick 9,600. The [interface check](browser.json) covers touch controls, orders, export, recovery and both 10,000-person setups. An early heavily contended Chromium check timed out on a tap. Both engines completed the full rerun with the original timeouts. The offline viewers were checked in both engines at five widths from 320 to 1,380 pixels. No physical-device trial was performed.

## Reproducing the inspection

Use pinned dependencies in clean checkouts and fresh output paths. For the older game, in a disposable worktree at fbe34e4 copy the current `intent.ts`, `space.ts` and `paired-space.ts` into `tools/v3-panel/` and run the first recording command with `r8` in the filenames. Bring the resulting files to the same directory as the rule 9 observations. Use `--seed 1000011` or the other seed numbers for the extra pairs and `--commanders` separately for the longer setup.

```sh
pnpm install --frozen-lockfile
mkdir -p test-results/r9
d=test-results/r9
node --import tsx tools/v3-panel/intent.ts --out "$d/r9.json" --html "$d/r9.html" --positions "$d/r9.positions" --places --space "$d/r9.space" --check
node --import tsx tools/v3-panel/space-report.ts "$d/r8.space" "$d/r9.space" "$d/pair.json"
node --import tsx tools/v3-panel/compare.ts --space --left "$d/r8.html" --right "$d/r9.html" --before "$d/r8.positions" --after "$d/r9.positions" --html "$d/space.html" --out "$d/matched.json"
node tools/v3-panel/compare-smoke.mjs "$d/space.html" --space
node --import tsx tools/v3-panel/places.ts "$d/places9.json"
node tools/v3-panel/place-view.mjs "$d/places9.json" "$d/returns.html"
node tools/v3-panel/places-smoke.mjs "$d/returns.html" --rule9
pnpm v3:cases --cases gate-traffic,gate-traffic-extended,gate-sealed,gate-switch,gate-river,gate-river-extended,village --out "$d/controls"
pnpm v3:build
V3_SMOKE_RESULT="$d/browser.json" node tools/v3-smoke.mjs --root --webkit
node --import tsx tools/v3-panel/continuation.mjs "$d/continuation.json"
```

For this owner-requested private Sites snapshot, run `node tools/v3-panel/package-static.mjs "$d" "$d/dist"` in the recorded GitHub checkout after the candidate build and both offline viewers. Use a fresh output folder. Copy its contents to the existing Site's static `dist/` and preserve the Site identity and audience. The package includes the original game, licenses, asset notices, `space.html`, `returns.html` and a file hash manifest in `build.json`. The game still computes locally. No server-side play or public release is implied.
