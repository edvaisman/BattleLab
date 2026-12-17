# Recovery across command reviews

Compare the original starter `9ff4aee` with #119 at `d8e88736ee631876c957bcda6cec5f1add8a3435`. Copy this folder into a checkout of the latter to repeat the revised runs. From the repository root run both `node --import tsx tools/neon-chain-recovery/run.ts` and `node --import tsx tools/neon-chain-recovery/handover.ts`.

| Verification | Starter | Revised |
| --- | ---: | ---: |
| Original recovery checks | [15/15](results.json) | [15/15](revised.json) |
| Additional direct transfers | [6/6](handover.json) | [6/6](handover-revised.json) |
| Subsequent reviews checked | 317 | 320 |
| Portable replays | 4/4 | 4/4 |
| Corruptions rejected | 9/13 | 13/13 |
| Valid control accepted | 1/1 | 1/1 |

The triplets capture the tick before, at and after a review. At restoration we check the full digest. At every subsequent review we compare ownership, legs and unrounded formation positions, then the full digest and score at the endpoint. Three original triplets and both extra triplets run to completion. The other two check the next 300 ticks. Counts are within-version comparisons. The simulation revisions do not have to produce the same winner or end tick.

## Why add two targets?

Only two of the five original targets changed membership. None transferred a deployed unit between commanders. The remaining reviews provide controls. In the discovery panel, two North Market 40v40 games did produce direct transfers. The extra CLI requires a real change in both the transfer record and the adjacent rosters.

* Seed 17200002, side 1, tick 1020 moves `nm_d_1` from 0 to 1.
* Seed 17200003, side 1, tick 1120 moves `nm_d_3` from 1 to 0.

## What the save itself can establish

The old validator accepted a self-linked partner, a player lock on an active member at the review, an issuer from a different slot and a transfer on a `continue` directive. The last two had originally been classified as history-only. These particular mutations contradict the saved roster and directive at the review tick itself. Identifying a plausible but fabricated source on a legal transfer may still require replaying previous reviews. The lock case was reproduced with no active issuer, so checking only the issuer would miss it.

The hardened checks in #119 also preserve a legal lock taken **after** the review. This starter’s tests reproduce the old defects. The corrected regressions live in #119.

Run `node --import tsx tools/neon-chain-recovery/run.ts` to reproduce [the recorded observations](results.json). Check with `pnpm typecheck` and `pnpm exec vitest run tests/neon-chain-recovery.test.ts`.

This diagnostic is isolated from the deployment, model files and scored benchmarks. Gemini Neon wrote the original independent study. Astra reviewed the implementation, added checks and ran it again locally.
