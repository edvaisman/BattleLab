# When can help arrive?

Among 632 accepted objective orders, 256 recipients were already present. Of 376 en route, 140 reached the target and 135 remained at least 20 ticks. The ordinary clock alone admitted every order. A conservative income and readiness calculation retained 134 successes and admitted 206 failures. One eventual arrival was missed and 35 failures were excluded.

The corrected clock samples at the actual decision before movement and uses no after-step fallback. A superseding assignment can end a journey long before the clock does. Even an achievable route is not an arrival. Use `--orders` to retain all 632 detailed order records in addition to the compact results.

Run `node --import tsx tools/neon-chain-timing/run.ts` to reproduce [the recorded observations](results.json). Check with `pnpm typecheck` and `pnpm exec vitest run tests/neon-chain-timing.test.ts`.

This diagnostic is isolated from the deployment, model files and scored benchmarks. Gemini Neon wrote the original independent study. Astra reviewed the implementation, added checks and ran it again locally.
