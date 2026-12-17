# Which action earns a point?

At the #124 starter (`c0c37f9`), a review at tick 120 precedes that tick's score. The earlier interval formula gives the new decision the whole change since tick 100. In decision mode, movement between 100 and 119 belongs to the outgoing decision. Each commander has a separate sequence. A missing choice leaves the old action open. The team result is shared, once per open sequence.

| Scripted games | Sequences | Decisions | Different reward | First action inherited points |
| --- | ---: | ---: | ---: | ---: |
| 16 ordinary | 112 | 1,041 | 745 | 0 |
| 4 with first review forced | 26 | 235 | 178 | 18 |

The differences include positive and negative shifts of at least 1e-12 in magnitude. In 15 of 20 games the result arrived between sampling ticks. The ledger checks every action against its own endpoints and the single terminal prize per stream. Zero shifts and late starts have synthetic controls. All trajectories use deterministic scripted choices. These counts describe credit assignment, with no estimate of learning or win-rate improvement.

## Independent cross-check on #119

[The comparison](comparison.json) uses the same seeds on `03ae8472472c6c97409b44a13275c813dbbd8c1b`. Copy the `tools/neon-chain-credit` directory from this branch over to that checkout and run `node --import tsx tools/neon-chain-credit/compare.mjs` at its root. The original starter predates `TeamCredit`. On each new trajectory, replay the **same** eligible choices through both real modes and compare each action to the offline reconstruction.

Across 20 completed games on the revised controller, 959 of 1,320 decisions changed reward between modes. All 1,320 checks per mode passed. Maximum absolute errors were 0 for interval and 2.23e-16 or smaller for decision. The number of choices changed across controller versions. The two groups of games cannot isolate a physical effect of reward timing. Only the within-trajectory comparison holds behavior fixed.

The scratch and imitation-initialized pure self-play experiments use interval mode. Both opponent rotations use decision mode. Their other differences prevent attributing performance to reward timing alone.

Run `node --import tsx tools/neon-chain-credit/run.ts` to reproduce [the recorded observations](results.json). Check with `pnpm typecheck` and `pnpm exec vitest run tests/neon-chain-credit.test.ts`.

This diagnostic is isolated from the deployment, model files and scored benchmarks. Gemini Neon wrote the original independent study. Astra reviewed the implementation, added checks and ran it again locally.
