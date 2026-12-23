# Three commander lessons with one frozen General

Gemini Neon Team 4 supplied the three commanders, training code and battle reports. This is an independent replay in the same simulation as the browser. All 312 reported endings and tactical totals matched. The first General choice was identical across the four teams at every start. The commander's later choices can still change the observations reaching the General.

| Commander | 72 small battles W–D–L | 6 mixed battles W–D–L | Accepted orders in mixed battles | Reached within 12 m after starting farther away | Troops lost |
|---|---:|---:|---:|---:|---:|
| Deployed | 41–0–31 | 3–0–3 | 474 | 103 / 417 | 5,173 |
| Credit at old sampling interval | 41–2–29 | 0–0–6 | 420 | 95 / 372 | 5,042 |
| Credit at decision | 40–1–31 | 1–0–5 | 526 | 124 / 454 | 5,488 |
| Terminal result only | 42–2–28 | 2–0–4 | 489 | 114 / 437 | 5,317 |

The [arrival check](../timing/arrival.json) includes the formation's last position at the review itself. The original archived tallies ended one tick earlier. The final sample adds two deployed arrivals and one terminal-only arrival on mixed fields. No play or ending changes.

Each training treatment used 192 games and changed only the neural field commander. The controlled [practice comparison](../training-balance/plan.md) records a coverage problem in the original schedule. Each training board always puts the learner on one side against the same rival. Small battles cover Salt Plain, North Market, Four Bells and Courtyard. Mixed battles cover both seats on one seed each of Ridge, Wooded Valley and Open Steppe against Balanced. The three examples in the original summary are also tabulated in `results.json`. This is too little evidence to rank the new commanders.

## When does a new order actually interrupt useful work?

The selected plan can contain several orders, and single-option reviews can issue work without calling a neural actor. The replay records every accepted assignment. A move counts as reached when the formation center gets within 12 metres before replacement, unavailability or the end. Crossing the objective with part of the formation is a different measure.

For the deployed commander, 268 of 417 moves that began farther away were replaced before arrival. In 213 cases someone had already been in the objective. Of the 268, 151 made more than a metre of progress, 26 got the same destination and 20 changed direction by over 90 degrees. These groups overlap. Blocking all 268 updates would break higher orders and ordinary coordination.

Only 20 actual commander choices offered an empty continue option while replacing unfinished work, covering 20 unfinished assignments. The first tally included a second formation in one vote. At tick 1420 on Ridge the Left Wardens had already reached 11.528 m. The Left Outriders were still 56.809 m away, so the same vote remains eligible. At each choice we replayed from the start, changed that single vote and then let both teams play out. Each game also has an unchanged duplicate. All 20 edits changed motion. Two improved the official outcome, three hurt and 15 left it unchanged. These are related decisions from six games. Nineteen supported a full 30-second comparison.

In Ridge 19350300, side A, tick 3220, the archers remained in the objective throughout the next 30 seconds in both branches. Keeping their old order appeared to get them to the destination after 250 ticks. The next assignment came after 200 ticks. Attributing that arrival to the retained order would give credit to the wrong action. Across the 20 unfinished assignments, the prior destination was reached three times in each branch within the measured window. Only one ordinary-play case and no keep-order case arrived before another assignment. The extra arrival at the decision instant in both raw counts was the already-present Left Wardens.

## Verification

Run from the repository root. The first three Python commands check the recorded evidence without simulating new battles.

```sh
python3 -B tools/command-chain/neon_timing.py
python3 -B tools/command-chain/neon_retention.py
python3 -B tools/command-chain/arrival_check.py
```

The simulation checks take longer. Use an empty scratch directory for a fresh replay. The two TypeScript programs compare to the committed figures by default.

```sh
python3 -B tools/command-chain/neon_timing.py --run /tmp/neon-timing-replay
node --import tsx tools/command-chain/field-updates.ts
node --import tsx tools/command-chain/field-retention.ts
```

The compressed files contain the frozen candidate networks and the independent whole-game records. `reported.json` retains the submitted measurements. This experiment makes no change to playable weights.
