# Who should take over after the opening?

Run `node --import tsx tools/neon-neural-handoff/run.ts` from the project root. The [local rerun](results.json) records both seats against the active Fair planner across six development seeds, 15750000–15750005. All games began with both sides under frozen Neural v1. Every initially held formation was accepted and released at tick 20. One controller then switched to Fair in this disposable game. No save or replay uses this switch.

| Neural v1 after release vs Fair after release | W–D–L | Mean point difference |
| --- | ---: | ---: |
| Market District | 6–0–6 | −2.25 |
| Long Orchard, wooded | 6–1–5 | +5.75 |

These are small diagnostic sets. They establish a usable comparison, with little evidence of an advantage either way. Leave the wooded layout out of model selection.

On the first two seeds per board, the eight control worlds shared the opening snapshot. All four duplicates matched. In the twelve tests with one or both seats given to Fair, retaining or deleting prior neural metadata produced the same decision logs, accepted orders, final motion, end tick, points and winner. The Salt Plain check correctly found no reserves. No user locks were injected. The first different dispatch ignores planner names and compares tick, side, recipient, task, sector and unrounded destination. For example, on District seed 15750000 the same unit received its order at 2720 under Fair and 2820 under Neural v1.

Gemini Neon supplied the study and tests. The integration review tightened the opening and dispatch checks and reran the full CLI. Production files and model weights are unchanged.
