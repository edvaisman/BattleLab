# Partner loss during a player order

Repeat the same diagnostic on the starter and on [#119 after the partner changes](revised.json). For the second run copy this folder into checkout `03ae8472472c6c97409b44a13275c813dbbd8c1b` and execute the same CLI. Both versions use the rules hierarchy on both sides. No trained actor is required.

| Observation | Starter | Revised |
| --- | ---: | ---: |
| Natural seat runs on 20 worlds | 40 | 40 |
| Links flagged in five-tick samples | 8,841 | 2,208 |
| Flagged link and matching reason in natural seat runs | 0 | 0 |
| Hold probes with an eligible link, out of 9 | 8 | 7 |
| Player hold violations | 0 | 0 |
| Probes with a stale reason and a fresh movement leg | 3 | 0 |
| New legs on those links | 18 | 0 |
| Returned to a roster after release | 8 | 7 |

An observed link is a reference in an order. Even when a partner dies or leaves, the reference can remain in an obsolete order. A matching reason can also be old. During a disruption we separately check for a newly adopted movement leg with that reason, exact changes to destinations, facing and the first positive displacement. A fresh leg is evidence of replanning. No result here isolates the link’s contribution to a victory.

For Ridge seat 0, seed 17000000, `side0_1` was held on tick 26 through 145. `side0_3` retained its wing reason on 120 consecutive ticks but reissued its movement leg only at ticks 73 and 123. Seed 17000001 repeated this. The third Ridge hold starts at tick 126 after a legal intervention at 120. Together they produced six new wing legs and twelve support legs. The three original and revised worlds matched before their respective holds. None produced new legs on held links in the revised build. For the first case the partner returns at 220, the first review after release.

Lantern Relay no longer offered the probed link on the revised controller. On North Market an initial order still contains a reference, without a matching reason or a changed movement path. This limits claims about what every stored reference means. Odd groups, one-way support, within-formation drills and mutual cover between groups are distinct cases.

The fixture test for the old defect is specific to the starter. The production regression for the new behavior lives in `tests/command-chain.test.ts` on #119. The five forced tactics are labeled separately. They do not estimate how often the natural policy uses them.

Run `node --import tsx tools/neon-chain-pairing/run.ts` to reproduce [the recorded observations](results.json). Check with `pnpm typecheck` and `pnpm exec vitest run tests/neon-chain-pairing.test.ts`.

This diagnostic is isolated from the deployment, model files and scored benchmarks. Gemini Neon wrote the original independent study. Astra reviewed the implementation, added checks and ran it again locally.
