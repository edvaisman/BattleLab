# Commander handoffs and human control

We observed 24 command-rules baselines on Salt Plain, Market District and Ridge, running each through its audit horizon. Nineteen produced an eligible transfer. For each, we queued a player hold one tick before, on, and one tick after the planned transfer, then restored local control. All 57 holds and all 57 releases succeeded. The 38 early and simultaneous holds prevented the planned transfer. A later hold left the already completed transfer on the record.

The [original implementation](results.json) at 148bf00 produced **six incorrect source labels** after a player release. On Ridge 16200001, seat 1, side1_6 was unavailable at 1020, released at 1040, then entered a different sector at 1120. The record named slot 2 as the donor. No commander controlled the unit at the last review. In [the fixed implementation](fixed.json) at 977fb0f all six say `-2` for re-entry. No other discrepancy remained. The 24 baseline summaries, physical movement deltas, report comparisons, and timing of transfers in the 57 disruption trials match across versions. All four intentionally corrupted controls were caught. The unchanged Salt Plain trajectory matched after recovery from both sides of the transfer.

During review we also corrected the checker. A group can legitimately return to the reserve between two reviews, as sp_b2 did at tick 1180 on Salt Plain. The checker now samples actual pre-review control and recognizes retreating units. We shortened the synchronous test fixture and kept the larger Ridge reproductions in the CLI.

To reproduce the second file, check out `977fb0f` separately with its dependencies, copy this folder and its test into the corresponding paths, and run the same CLI there. These cases describe the scripted hierarchy before further changes to live tactics.

Run `node --import tsx tools/neon-chain-audit/run.ts` to reproduce [the recorded observations](results.json). Check with `pnpm typecheck` and `pnpm exec vitest run tests/neon-chain-audit.test.ts`.

This diagnostic is isolated from the deployment, model files and scored benchmarks. Gemini Neon wrote the original independent study. Astra reviewed the implementation, added checks and ran it again locally.
