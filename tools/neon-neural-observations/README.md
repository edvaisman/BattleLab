# What information reached the General?

This is an offline audit of [Neural v1](https://github.com/edvaisman/BattleLab/pull/99), in both seats against Fair on development seed 15000000. The [raw results](observations.json) use the selected update 40, SHA-256 `52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90`. The original Gemini handoff used an earlier development actor with SHA-256 starting `23afade1`. Timing and decisions can differ between the two.

## Findings

The tested hidden changes left the recorded plans, feature digests, GRU input and output, logits, selection and accepted assignments unchanged. On-time reports changed features, memory and logits on all four board and seat combinations. A changed score need not change the preferred plan.

- At tick 20 an opposing formation moved 4 m along one axis and 2 m along the other. Every member was more than 129 m from friendly positions on Salt Plain and more than 328 m away on Market District, before and after the change. The audit checks the distances from centers and individual members. The maximum sight distance is 68 m. The full-board observer detected each move. The policy saw no difference. Repeating from a tick-19 checkpoint produced the same policy decision.
- A report in transit matched an absent report. At age 119 it affected features. At 120 it expired. A dispatch affected features even at age 180 and disappeared at 181. A message from the opposing side or an unavailable source matched its clean control. The lock and reassignment checks use controls with the same lock or assignment and no injected message. Inputs are compared at the first later decision with a long enough prefix to reach both age limits.
- The comparisons use the real controller. An offline sampler runs separately to inspect its input. Recording a game with a sampler is forbidden. Before comparing all other fields of each decision, the test requires the sampler to be marked offline and the deployed controller to have its own fingerprint. The sampler only receives the side, tick, observation, prior memory and ordered plan IDs. A deliberately leaky diagnostic closure can read a captured world reference. It serves as a negative control. The browser does not install that closure.

## Continuation after a player order

At tick 50 the player queued a hold for tick 51. The audit verifies delivery and a nonempty recurrent state at the tick-100 checkpoint. It then finds an actual choice, even if several reviews have only a keep option. A duplicate, recovery through `resumeMission`, a fresh replay through scenario JSON and rewind with a new branch all reached the same state 20 ticks after that choice. A missing decision, failed perturbation or failed recovery aborts the run.

| Board | Neural seat | Choice tick | Accepted group | Final tick | State digest |
| --- | --- | ---: | --- | ---: | --- |
| Salt Plain · 80 | A | 320 | sp_a4 | 340 | `a0671a1ba96c86c5` |
| Salt Plain · 80 | B | 320 | sp_b3 | 340 | `17d4c11173c0c119` |
| Market District · 2,000 | A | 620 | Kept plan | 640 | `f57509fb42d7325b` |
| Market District · 2,000 | B | 620 | Kept plan | 640 | `67d4c870baa335cb` |

These are controlled examples. The synthetic messages and positions are injected in disposable worlds after a common prefix. They are absent from the portable order tape. Each message test checks an uninterrupted step and a checkpointed step with the same injection. A private contact, a public score change or a real collision may alter a later decision through an authorized channel. The audit makes no claim that every possible game is leak-free.

## Reproduce

```sh
pnpm typecheck
pnpm exec vitest run --maxWorkers=1 tests/neon-neural-observations.test.ts
node --import tsx tools/neon-neural-observations/run.ts > /tmp/observations.json
cmp /tmp/observations.json tools/neon-neural-observations/observations.json
```
