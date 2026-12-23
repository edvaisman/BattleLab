# When the player hands command back

Neon's Commander School learns from six types of drill. The test below asks a more practical question. If I tell a group to stop for eight seconds, will its commander take it back, get it to the right place and help the army control it?

## What the soldiers did

We played 112 pairs to the end. One run had no interruption. In the other the first group on the player's roster received a hold at 11 seconds and release at 19 seconds. All 112 groups honored the entire hold and were on their commander's roster at the review at 21 seconds. All later moved at least five metres. **Only 37 were present for a full second with their side leading at the assigned objective**, down from 52 without the interruption.

| During the rest of the game | Uninterrupted | After release |
|---|---:|---:|
| On the roster at the first review | 109 | 112 |
| Received a new order at that review or later | 66 | 86 |
| Moved at least five metres | 109 | 112 |
| Reached the assigned objective | 84 | 85 |
| Present with their side leading | 52 | 37 |
| Army wins / draws / losses | 46 / 2 / 64 | 36 / 1 / 75 |

The interruption removed 24 successes on that last local measure and added nine. Of 26 released groups that received no fresh order, 22 reached their post and 12 were present while their side led. Rewarding commanders for sending fresh orders could penalize useful follow-through. The next field question is whether enough support reaches the post **together** after a delay. The comparison does not identify a specific cause for every loss.

## Which commander was in charge?

Each row covers the same eight starts from both sides, with the test team against scripted opposition. We used Four Bells, Court, Lantern Relay and Salt Plain twice each, seeds 68910000–68910007. The scripted opponent follows the command hierarchy. Original means the existing neural pair. School means the frozen model from Build II delivery 14. Both opponent and test team use normal delayed reports. A win by either seat is counted from the test team's perspective.

| General | Field commanders | Wins before → after | Reached after | Present and leading before → after |
|---|---|---:|---:|---:|
| Scripted | Scripted | 8 → 9 | 12 | 9 → 6 |
| Scripted | School | 8 → 4 | 12 | 5 → 4 |
| School | Scripted | 5 → 5 | 13 | 9 → 8 |
| School | School | 6 → 4 | 13 | 5 → 5 |
| Original | Original | 8 → 5 | 12 | 8 → 5 |
| Original | School | 7 → 5 | 12 | 6 → 4 |
| School | Original | 4 → 4 | 11 | 10 → 5 |

The school pair got to the assigned objective in 13 of 16 interrupted games and won four. The scripted pair reached it in 12 and won nine. These small, related comparisons give no reason to replace the default.

**Measurement.** We compare the same group from identical world snapshots at tick 219. After tick 380, before the first rout or elimination, require at least the smaller of the scenario quorum or one fifth of initial strength rounded up at its assigned post for 20 consecutive ticks. A new assignment resets the count. The second measure also requires its side to be ahead there for all 20 ticks. Neither alone proves that this group caused the lead. A group still at the post can qualify. A new order can come later than arrival.

## Reproducing Neon's training exercise

The [frozen model](school-14.json.gz) holds 32,243 values for the General and 13,587 for a shared field commander, with recurrent widths of 40 and 24. The 1,200 training situations were generated drills covering crossing defense, relief, screening, withdrawal, supplies and interrupted orders. Self-play against evolving opponents remains a separate experiment.

The original exercise erases the chooser's previous memory on one call and selects the next legal option in a circle. That can disrupt a General or a field commander. We reproduced all [24 reference outcomes](school-14-reference.jsonl) including final digests. On six starts in the first seat, scripted won one, each mixed assignment won two and School won three. The [112 player interventions](school-14-runs.jsonl.gz) above leave the networks intact and use normal, dated commands under profiles-v8. They answer a different question. We replicated every final digest when adding the position measurements.

```sh
node --import tsx tools/neon/school.ts reference
node --import tsx tools/neon/school.ts
python3 -B tools/neon/school_report.py
python3 -B -m unittest discover -s tools/neon -p 'test_school.py'
```

The first command compares live results with the supplied reference file. The second produces one JSON record per pair. The last two check the archived records and reject missing starts, switches of side or group, a false hold, an early arrival and credit after a rout.
