# Three initializations after the same first order

Run `node --import tsx tools/neon-neural-starts/run.ts`. Run `pnpm typecheck` and `pnpm exec vitest run tests/neon-neural-starts.test.ts` for the focused checks. [The saved output](results.json) contains the actor checksums, controls and unrounded dispatch comparisons. Smaller runs can use `--count 1 --skip-controls`.

Gemini Neon supplied this independent diagnostic for #114. Astra changed the comparisons to use actual accepted physical orders and their timing, skipping empty reviews and ignoring prose and plan labels. All four focused tests passed. The full rerun produced the same result file byte for byte.

Each update-40 model plays Fair from both seats in Market District on seeds 15700000–15700007. Force the first order only and allow the model to play freely from the next review. The two conditions test releasing the reserves versus keeping the initial orders on tick 20. The latter still permits release later.

| Training start | Wins after release | Wins after keeping orders |
| --- | --- | --- |
| 173, deployed | 12/16 | 10/16 |
| 174 | 10/16 | 8/16 |
| 175 | 12/16 | 7/16 |

These are 96 completed development games. The sample is too small to rank the initializations reliably. On seed 15700000, seat 0 after keeping the opening, model 173 first sent reinforcements at tick 120, model 174 at 1120 and model 175 at 1220. The controls cover the 12 native model and seat cases, deployment parity for the four start-173 games, unlocked opening decisions and a no-release board. The model files here are isolated experimental inputs. The deployment still uses 173.
