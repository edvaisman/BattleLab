# Orders and physical capabilities

The inventory reads both armies on Ridge, Market District, Salt Plain and Relay. A job is an offline compatibility assertion derived from abilities and current resources. It does not promise that a menu offers that job, or that a commander can ignore a player lock. Mounted jobs depend on the live mount state. One test explicitly dismounts a rider without changing its original profile.

The 40 Salt Plain comparisons span seeds 15800000–15800003 and both seats. We inspected available jobs at the first review. All 32 deliberately incompatible requests were rejected. We then compared motion of the targeted formation, casualties and the battlefield projectile count from tick 21 through tick 420, extending the exhausted-stock trial to tick 700. Changing stamina or ammunition directly cannot count as movement.

| Paired change | Different physical result |
| --- | --- |
| Equipment at fixed drill | 8 of 8 |
| Drill at fixed equipment | 7 of 8 |
| Exhausted stock | 8 of 8 |
| Spent stamina | 8 of 8 |
| Name only | 0 of 8 |

The first observed difference was in position for all 31 changed trials. The drill change on seat 1 at 15800003 changed compatibility but had no observed effect in the window. Final digests cover the specified physical arrays, projectile count, points and winner. They exclude names and out-of-scope metadata. The comparison does not establish whether choosing a particular order will win a full game.

Run `node --import tsx tools/neon-chain-roles/run.ts` to reproduce [the recorded observations](results.json). Check with `pnpm typecheck` and `pnpm exec vitest run tests/neon-chain-roles.test.ts`.

This diagnostic is isolated from the deployment, model files and scored benchmarks. Gemini Neon wrote the original independent study. Astra reviewed the implementation, added checks and ran it again locally.
