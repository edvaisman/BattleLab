# Which accepted orders had a physical effect?

For both seats of seeds 16000000–16000003, play Neural v1 against Fair on Market District and Salt Plain. The tracker consumes accepted orders and following formation states without importing either policy. The full 16 games are in the command-line experiment. Tests use a short prefix for District.

Distance thresholds use unrounded positions. A job can make progress without changing its movement leg if that leg was established at acceptance. The tracker identifies the first gain of at least 0.5 m toward the destination. An objective arrival requires enough members inside for 20 uninterrupted ticks. Scoring also requires leading there. Both use the same per-formation threshold as the match evaluator. Changes in method count as changes even with the same target and task. The trace alone does not establish causality.

* All four cross-checks against the original match evaluator matched the winner and accepted, objective, arrival and scoring counts.
* The repeated stationary order recorded zero progress and zero arrivals. A real hold on `sp_a3` interrupted the order from tick 320 on the following tick.
* On District, `side0_18` made its first measurable progress at tick 30, advanced 186.37 m toward its target and reached sustained scoring at tick 1793.
* On Salt Plain, `sp_b1` received an order at tick 1520 and immediately routed or entered rally. It showed no movement or change in leg.

The counterfactual test on #119 separately compares two worlds differing at a single commander decision.

Run `node --import tsx tools/neon-chain-execution/run.ts` to reproduce [the recorded observations](results.json). Check with `pnpm typecheck` and `pnpm exec vitest run tests/neon-chain-execution.test.ts`.

This diagnostic is isolated from the deployment, model files and scored benchmarks. Gemini Neon wrote the original independent study. Astra reviewed the implementation, added checks and ran it again locally.
