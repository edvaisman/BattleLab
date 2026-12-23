# The Living Operation integration branch

This developer branch starts from private playtest 39. Preserve the published build while working here. The game still starts in its usual mode. A playable operation needs a connected path from setup through orders, execution and a genuine mission outcome.

## What is here

* [Source records](../../benchmarks/v3/neon/build3-sources.json) cover all twelve verified packages from [Neon Build III](https://github.com/edvaisman/BattleLab/issues/162). Package 42 supplied an inventory. Ten sets of optional systems and tests are joined here. Package 38 is in the starting build, and 39 is a separate offline learning experiment on #160.
* The shared simulation keeps the reusable collision result from the release. It includes each new optional stage once. Restore copies the extra state before the first mutation. Import collisions and the ambiguous Point2D export are resolved.
* Run `pnpm typecheck` and `pnpm exec vitest run tests/v4-s3-*.test.ts`. Use one worker for timing-sensitive tests on a busy machine.

## Before anyone plays

The isolated modules still need integration. See the reproduction steps on #162. The public player path needs enforced authority, replay of pending orders, complete rejection of malformed saves, and one victory decision. The deputy path must respect locked and opposing people. Ammunition must refer to actual carried equipment. A map gesture must change the real order tape or return an honest refusal. A campaign must carry people and stocks into the next battle and end on its declared objective.

Use this exact branch as the common base for the next cumulative patch. Keep the new entry opt-in. Keep older scenario IDs, player links, saved battles and disabled paths unchanged. Keep experiments out of ordinary AI selection until independently checked.
