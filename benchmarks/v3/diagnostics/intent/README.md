# From group intention to individual action

Freeze the eight-minute case as the public `siege_10k` preset with mission defaults,
setup revision 7, seed 1000001 and no orders. A local file can be compared by
deep equality after schema validation. Do not publish the attachment.
Keep the longer Daring/Cautious game (setup revision 4) as a separate control.

Before changing the controller on 0485c90, record the following measures.

* Keep the same radius, scoring threshold, deadlines, stock, speeds and roster.
  Reproduce the HUD at 8358 and 9590. Inspect where living members stand at
  each sample. Count inner half-radius visitors, those waiting at the gate,
  first visits and those still present. Avoid increasing arrivals by sending
  specialist groups into the jam. Show ordinary and specialist counts separately.
* Require zero generic close actions by relay and support groups. Check each
  side for real marker activity. Require a current, eligible participant for
  an action. Group guarding alone must not drive a repeated action clip.
* Count completions, expiry, and uninterrupted five-second recovery using the
  old criterion (cohesion ≥ 0.65 and mean reachable slot error < 4). Include
  the moving stages. Show unfinished intervals and the error over the whole
  game. Count congestion and recovery alongside objective progress.
* Check player overrides, stale contacts, role exhaustion, small boards, open
  and shut gates, other terrain, snapshot replay and browser playback.
  No target for outcome or casualties. A diagnostic seed cannot establish
  balance, historical realism or hardware performance.

## Rule 8 observations

Use `?mission=siege_10k#setup=7` for the eight-minute setup and current
rules. The validated input matched the export byte for byte after canonical
serialization. The [old run](classic7.json) used 0485c90. The [new run](classic8.json)
used 8e18cd9. Both reached 9,600 ticks with the garrison holding. No balance
constant, starting unit, stock setting, seed, time limit or victory threshold
was changed for this comparison.

| Eight-minute game | Rule 7 | Rule 8 |
|---|---:|---:|
| Ordinary visitors ever in objective | 3,973 | 4,000 |
| Ordinary visitors ever in inner half | 330 | 1,521 |
| All active people at gate, person-seconds | 320,300 | 166,095 |
| Ordinary visitors in inner half at 7:59.50 | 49 | 406 |
| Total visitors inside the circle at 7:59.50 | 2,210 | 1,226 |
| Garrison inside the circle at 7:59.50 | 3,353 | 2,248 |
| Generic close actions by specialists | 145 | 0 |
| Garrison relay markers used | 0 | 11,700 |
| Regroups started / completed / still formed five seconds later | 60 / 23 / 0 | 60 / 34 / 34 |
| Regroup timeouts | 33 | 19 |
| Mean distance from assigned places over matched observations | 4.19 | 3.44 |

The original HUD showed 2,993 and 3,980 present at 6:57.90, with 2,117
and 3,460 inside. At 7:59.50 it showed 2,820 and 3,849 present. Both
pairs and both inside counts agree with the baseline. At 6:57.90 gate
occupancy changed from 705 to 16. At 7:59.50 it changed from 356 to 16.
The new game also has fewer people left at that point (1,865 and 2,658).
Changes in crowding can reflect departures as well as easier movement.
The 20 support pieces used 101 markers and none entered the circle.

A visit counts a distinct active, unseated person observed in a group still
in play once per whole second. Inner means radius 33, half the scoring
radius, not half the area. The gate measure sums those observations within
10 units of the front line and 30 of its midpoint. It includes people posted
there and people passing through. It cannot establish individual wait time.
The [matched analysis](matched.json) pairs 8,934 same-group, same-second
observations. Both groups must still have people and neither can have a
withdrawal order. It uses recorded positions rounded to sixteenths. The
per-run files also include unpaired observations and unrounded inputs.

### Remaining failures

Visiting ordinary groups completed only 9 of 33 attempts. Eighteen expired.
Garrison groups completed 25 of 27. In the separate
[12-minute Daring/Cautious control](contrast8.json), the garrison held.
In the [earlier game](../assembly/R7fit.json) the visitors won at 468.95 s.
The longer rule 8 game logged 163 attempts, 61 completions, 60 lasting
five seconds, one cut short by the deadline and 63 expiries. Only **six**
lasting recoveries belong to ordinary visiting groups. Avoid comparing
raw totals across different lengths or drawing balance conclusions.

A separate trial allowed an extra step toward a nearby player. On the
eight-minute case it reduced lasting ordinary visitor recoveries from nine
to four and reduced their end occupancy in the inner half from 412 to 222.
Keep the turn in place and leave destination changes to group decisions.

### Repeat

Use Node 24 and frozen dependencies in each checkout. For the earlier run,
copy the current observer alone into a worktree at 0485c90. Create
`test-results` first. Use fresh output paths. In the older checkout run

```sh
node --import tsx tools/v3-panel/intent.ts --out test-results/classic7.json --positions test-results/bodies7.json --html test-results/classic7.html
```

Bring the generated recording and position file into the new checkout's
`test-results` folder. Then run

```sh
pnpm v3:behavior
node --import tsx tools/v3-panel/intent.ts --check --out test-results/classic8.json --positions test-results/bodies8.json --html test-results/classic8.html
node --import tsx tools/v3-panel/intent.ts --commanders --out test-results/contrast8.json
node --import tsx tools/v3-panel/compare.ts --classic --left test-results/classic7.html --right test-results/classic8.html --before test-results/bodies7.json --after test-results/bodies8.json --out test-results/matched.json --html test-results/behavior.html
node tools/v3-panel/compare-smoke.mjs test-results/behavior.html --classic
pnpm v3:build
node --import tsx tools/v3-panel/continuation.mjs test-results/continuation.json
```

The live check compares behavior with the frozen baseline. The recording
comparison additionally verifies hashes, starting positions and scores.
Its five stills use observed positions at the exact tick, rounded to
sixteenths. The animated arrows interpolate group samples at half-second
intervals. An offline observer has no authority to resume a simulation.
The Worker test seeks, takes one step, replaces the production Worker at
tick 647 and plays to the end. It compares the last published groups and
mission with a replay from the last automatic save and checks the replay
digest against Node. Browser tests require Playwright Chromium and WebKit.
None of these tests certify handset performance or embedded launch.
