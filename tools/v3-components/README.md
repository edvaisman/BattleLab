# Browser library checks

Run from the repository root with the normal workspace installed. This directory uses its own npm lock. No package here enters the application just by running the comparison.

```sh
pnpm install --frozen-lockfile
npm ci --ignore-scripts --prefix tools/v3-components
mkdir -p test-results
node --import tsx tools/v3-components/check.mjs test-results/components.json
```

Use Playwright’s Chromium and WebKit builds or point CHROMIUM_PATH and WEBKIT_PATH at installed executables. The command builds a local Vite page, checks dedicated module Workers in Chromium and WebKit against Node and closes the temporary loopback server. It rejects unexpected browser requests. For the original grid before the optional search allowance use commit `cc41ae6`. To reproduce the [recorded run](../../benchmarks/v3/components.json) use the files listed by SHA-256 there. Chromium 156.0.8078.79, Playwright WebKit 26.0 and Node 24.22.3 ran in a shared Linux x86-64 environment with a two-CPU quota. Timings are single observations under other CPU load. Interpret the results as implementation checks. Use the application itself to measure frame pacing and memory.

## Observations and scheduling

Each group has a seeded observation stream and one current order. Reviews become due every ten ticks, staggered by group index. A maximum of eight reviews execute per tick. The same four priorities apply to the direct function, Yuka arbitration and a Mistreevous selector. All adapters must agree with the direct function at **every call** including interruption. Each run repeats with different diagnostic randomness, serialization and reconstruction at tick 137. The checker matches the hash of ordered tick, group and action rows. It also compares Node and both Workers’ scheduling, interruption and hook counters.

The 96-group case deliberately requests more work than the quota allows. The second version merges repeated **reviews** of the same group, preserving its oldest due time. When selected, the group reads the latest observation. No external player orders are in this experiment. They must stay separate from disposable review requests in the game.

| Groups | Merge pending reviews | Calls in 404 ticks | Peak waiting after service | Max delay, ticks | Trace |
| ---: | --- | ---: | ---: | ---: | --- |
| 40 | No | 1,616 | 0 | 0 | `4a444a79` |
| 80 | No | 3,232 | 0 | 0 | `3accd9df` |
| 96 | No | 3,232 | 648 | 68 | `1642de3b` |
| 96 | Yes | 3,232 | 88 | 11 | `f17e76c1` |

All adapters and runtimes agreed within each row. The two overload policies intentionally change when each group is reviewed. Scheduling settings belong in the replay contract. All nodes in this selector finish synchronously. Restoring an unfinished promise or wait was outside this test. The scoped random hook counts otherwise invisible library reads and is restored in a finally block. It must stay out of the application.

## Changing routes

Both implementations receive a 48 by 24 floor and the same two-unit partition, rebuilt closed, open five units, then closed. For each geometry the test issues 80 routes, verifies the horizontal endpoint to 0.15 units and samples segments for blocked cells at intervals up to 0.025 units. It tests center lines on a small floor. It cannot establish clearance, collision safety at all scales or crowd behavior. The Recast raster has quarter-unit cells and one-cell erosion. The grid has unit cells.

Both implementations reached all 80 open destinations and none when sealed. Neither crossed a blocked cell in this diagnostic. Detour returned successful partial routes for all 160 disconnected requests. Its success flag alone would silently misclassify these. The grid already handles disconnected cells explicitly, but may project a blocked goal to nearby ground. Check endpoint semantics with **either** adapter.

The recorded isolated production-mode bundles retain just the named exports, before the application's own tree shaking. Yuka used 1,413 gzip bytes, Mistreevous 10,326, Recast with embedded Wasm 227,202 and the existing grid 1,412. The lockfile pins package integrity. All dependencies stay in the local installation, with their original license notices. The [foundation decision](../../docs/architecture/v3-foundation-decision.md) records pins and tradeoffs.
