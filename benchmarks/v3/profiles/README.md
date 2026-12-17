# General profiles and counterplay

See [the declared tests and seeds](protocol.md) before reading the scores. Each game lasts up to 420 seconds on the Ridge. A side wins there after 120 seconds of cumulative control. Times in the tables use 20 ticks per second. Profile preferences change the ranking of legal options shared by all five armies. All matches use local execution. The rule-based comparisons use no learned weights.

## First complete trial

[Field v2](v2/field.json) at `1f4539c` is the build from Sites version 9. [All six Ridge starts](v2/initial.csv) count once within the [80-game schedule](v2/league.csv). All [six transfers](v2/transfer.csv) used the same field. Side A took 44 of the 80 games. Daring won 22 of its 32, Economical 17, Balanced 14, Disciplined 14 and Maneuvering 13. Treat these as development observations. Shield recovery, progress reporting and relief were still faulty.

- [The two complete exchanges](v2/ordinary.json) include the contact, when it reached headquarters, alternatives, commanders, recipients and subsequent effects. Inspect [seed 18100000](v2/exchange-18100000.json) or [18100002](v2/exchange-18100002.json). Removing the opening screen changed the other side's response. Removing the second screen altered movement but did not switch the next army plan. [The separate matched test](v2/causality.json) measures the public objective signal, the cover order and the null continuation.
- [Comparisons with the same initial information](v2/styles.json) include a direct test of the cautious pair. On seed 18100000 against Balanced, at tick 1720, Disciplined asked its left archers to support a push while Economical retained the current plan. Positions differed by 3.64 m five seconds later.
- [Recovery and order checks](v2/recovery.json) match [all 86 replays](v2/verified.csv), 10,916 actual acceptances and every [roster permutation](v2/listings.json) in the twelve initial and transfer runs. Of 95 attempted handovers, [24 completed](v2/handover.json) with ready replacements. A receipt labelled as a repeat can restore a lost partner or adjust a target. Comparing the live order immediately before and after each dispatch found no unchanged acceptances. See [equipment, drill and naming controls](v2/roles.jsonl).
- [Matchups](v2/league.json), [losses and reserve use](v2/league-seats.csv), [travel](v2/league-moves.csv), [formation outcomes](v2/league-groups.csv) and [cases to inspect](v2/league-inspect.json) retain early endings, changes of mind and incomplete orders. A formation already present earns no new arrival. An attempted transfer may contribute later under a different order. Do not infer that every missed transfer is an idle formation.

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
node --import tsx tools/profiles/league.ts --out "$out" --version "$rev" --phase transfer
node --import tsx tools/profiles/league.ts --out "$out" --version "$rev" --phase listing
python3 -B tools/profiles/qualify.py "$out" transfer "$out/results"
node --import tsx tools/profiles/replays.ts "$out" listing
python3 -B tools/profiles/check_results.py "$out" --initial
node --import tsx tools/profiles/league.ts --out "$out" --version "$rev" --phase league
python3 -B tools/profiles/qualify.py "$out" league "$out/results"
node --import tsx tools/profiles/replays.ts "$out" league
python3 -B tools/profiles/check_results.py "$out"
node --import tsx tools/profiles/report.ts "$out" "$out/review.html" league
node tools/profiles/test-review.mjs "$out/review.html"
```

The [portable setups](v2/replays) regenerate full play. Use Mission to load the file or paste its contents. The HTML review links each actual record back to the same setup. In the experiment directory `*.json.gz` contains every accepted order and the following movement. The independent replay reader restores a structured checkpoint immediately before, on or after a review and checks the exact final digest.
