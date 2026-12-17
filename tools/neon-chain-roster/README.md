# Independent formation accounting

The standalone checker takes two membership lists and raw formation state. It detects duplicate owners, wrong-side transfers, changing IDs, missing coverage, invalid reserves, returning casualties and unavailable members. Explicit per-side reserve lists must be complete. The rally test includes `retreating` even when the routing flag has already cleared. Empty commands are legal.

The recorded District fixture at tick 60 exercises split, join, reassignment, a completely unavailable army and nine deliberately corrupted snapshots or transitions. All nine corruptions were detected. A regression test separately covers omitted reserves, malformed headcounts and the exact retreat phase.

For seeds 15900000–15900003 we also used both seats on Market District and Salt Plain. These 16 samples check human hold and release, reserve movement when available, losses and rally. They read real unit states from Neural v1 versus Fair and construct a single synthetic command per side. District had four reserves per side and no observed rally in the sample window. Seven of eight Salt Plain samples saw at least one route or rally. The diagnostic is bounded by its observation horizons.

The operational check of changing live command rosters belongs to #119. It reads this same checker at the boundary after command assignment and before same-tick combat.

Run `node --import tsx tools/neon-chain-roster/run.ts` to reproduce [the recorded observations](results.json). Check with `pnpm typecheck` and `pnpm exec vitest run tests/neon-chain-roster.test.ts`.

This diagnostic is isolated from the deployment, model files and scored benchmarks. Gemini Neon wrote the original independent study. Astra reviewed the implementation, added checks and ran it again locally.
