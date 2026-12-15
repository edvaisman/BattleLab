# Individual places in the eight-minute Grand Siege

This review follows the [original rule 8 comparison](../README.md).
The live game, version, stock, movement parameters and victory conditions
are unchanged from a0ac383. A separate worktree records the analysis.
All files use the public scenario. The uploaded export stays private.

### Two groups at 6:57.90

| Visiting group | Active people | Mean distance to assigned place | Gap ≥ 4 | In another visitor group's vicinity¹ |
|---|---:|---:|---:|---:|
| West vanguard | 151 | 8.75 | 129 | 13 |
| East vanguard | 162 | 3.67 | 65 | 30 |

¹ Among large gaps only, count the nearest other active, unseated person
strictly within one board unit of the **assigned place**. Count the person
even if they are passing through. Each place contributes at most once.
The west vanguard never met the recovery condition during eight attempts.
The east vanguard completed six of nine attempts. A group can recover with
some members still far from their assignments.

For all 33 ordinary visiting attempts, sample one tick before the attempt
ends and record the official result on the next tick. The four additional
samples are the two vanguards at ticks 8358 and 9590. The table below
excludes those four samples and counts observations, not unique people.

| Next tick | Attempts | Observations | Gap ≥ 4 | Same group | Other visitors | Garrison | Nobody that close |
|---|---:|---:|---:|---:|---:|---:|---:|
| Reassembled | 9 | 2,107 | 701 | 218 | 349 | 31 | 103 |
| Unresolved | 24 | 6,822 | 3,944 | 1,019 | 2,220 | 303 | 402 |

Other visitors are closest to 32.5% of **all** observations at unresolved
endings and 16.6% at successful endings, when the assigned person is at
least four units away. Counting only large gaps gives 56.3% and 49.8%.
These differences are a reason to test reservation of space between
friendly groups. They do not establish causation. Several observations can
come from the same person, elapsed times vary, and group sizes differ.
An interrupted attempt or the end of a game can also leave a group
unresolved. Keep the current success threshold during any comparison.

The group replay uses the most recent group report. This inspector
recomputes each reachable assignment from the exact observed tick, so
small differences are expected between the two displays. Distance is
Euclidean. Only the group mean caps individual contributions at 50.
Statistics use unrounded coordinates. The diagram stores hundredths and
recomputes a selected member's approximate gap from them. The lines are
offsets between observed and assigned places. They do not specify paths.

### Extra seeds

After the original comparison, freeze rules 7 and 8, vary only the public
scenario seed, and play both versions of 1000002, 1000003 and 1000004.
The seed order was chosen before running these checks. The initial seed
1000001 was already used in development. This is a sensitivity check
over one layout. It cannot qualify balance or replace reserved holdouts.

Each arrow goes from rule 7 to rule 8. The inner count covers distinct ordinary visiting members. Both versions ended in a garrison hold at 480 seconds for all four seeds.

| Seed | Visitors in inner half | Gate person-seconds | Lasting recoveries | Expiries |
|---|---:|---:|---:|---:|
| 1000001 | 330 → 1,521 | 320,300 → 166,095 | 0 → 34 | 33 → 19 |
| 1000002 | 295 → 729 | 291,256 → 203,454 | 0 → 31 | 36 → 17 |
| 1000003 | 300 → 1,096 | 308,884 → 195,965 | 0 → 35 | 38 → 16 |
| 1000004 | 255 → 832 | 300,054 → 199,274 | 0 → 31 | 41 → 21 |

The archived JSON files include per-group measurements and all observed
attempts. The three pairs used the same observer with the seed supplied
before validation. The new `--seed` option exposes that input for repeats.
The stock `--verify` command still requires the original case.

### Reproduction

With frozen dependencies, create a fresh results directory. Run

```sh
mkdir -p test-results/places
node --import tsx tools/v3-panel/places.ts test-results/places/places.json
node tools/v3-panel/place-view.mjs test-results/places/places.json test-results/places/places.html
node tools/v3-panel/places-smoke.mjs test-results/places/places.html
```

For an immediate offline view use the archived `places.json` here as the
input to the second command. The generator checks the source digest,
sample times, group ownership, distinct member and slot IDs, arithmetic
and rounded distances. The browser test selects every sample, checks the
canvas and exercises touch input at five viewport sizes in Chromium and
WebKit. The offline diagram contains no executable game state.

For each of 0485c90 and a0ac383, copy this branch's
`tools/v3-panel/intent.ts` into the same path in a clean disposable worktree.
Substitute the other two seed values in the same command.

```sh
node --import tsx tools/v3-panel/intent.ts --seed 1000002 --out test-results/seed-1000002.json
```

The four `gate-*` controls and village together used the source at 8e18cd9.
Run from that pinned commit with `pnpm v3:cases --cases gate-traffic,gate-river,gate-sealed,gate-switch,village --out test-results/controls`.
The closed case admitted zero visitors. The river case expired.
`browser.json` and `continuation.json` record Linux Chromium and WebKit
checks for the built candidate. The same game ended on tick 9600 with the
same replay digest in both browsers after replacing the Worker at tick 647.
These wall times include competing tests on a shared CPU quota. They do
not measure phone frame rate or real-device compatibility.
