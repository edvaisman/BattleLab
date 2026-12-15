# Rule 7 browser playtest

The [10k comparison](../diagnostics/assembly/README.md#matching-the-two-game-clocks) and [small court](../court/README.md) are separate experiments. The [playtest table](r7.json) has one row per fixed engineering case, including unfinished objectives. The [underlying records](r7.ndjson) contain the entire simulation observer, timings and provenance. These 18 cases and nine repeats exercise specific mechanisms. The large families, full ladder, final holdouts, human review and physical device gates are still open. No production release is implied.

## What actually happened

| Scenario | People interacting, first / second side | Groups interacting | Reserves used | Time | End |
| --- | --- | --- | --- | --- | --- |
| Crossroads | 1,850 / 1,976 | 10 / 10 | 2 / 2 | 210.55 s | Second side captured |
| Ridge | 1,136 / 830 | 16 / 8 | 2 / 2 | 90.15 s | First side captured |
| Junction | 2,966 / 2,248 | 24 / 22 | 4 / 4 | 190.15 s | Second side captured |
| Gate | 1,114 / 1,033 | 6 / 11 | 4 / 2 | 108.55 s | First side captured |
| District | 649 / 577 | 14 / 12 | 5 / 4 | 76.70 s | First side held the plazas |
| Peer | 40 / 40 | 4 / 4 | 0 / 0 | 231.15 s | Only second side remained |

The first three meet the [field encounter criteria](../protocol.md#field-encounter-diagnostic). On the additional mounted ridge both visiting courier groups moved, spent game tokens and participated. A 40 versus 40 peer run cannot establish performance at larger sizes.

In the separate district stress run, 2,000 people and 60 transports ran without reset through tick 24,000. The clock expired contested with 485 and 222 people still present. The observer counted up to four occupied streets, two concurrently contested, 35 reassignments, 132 delivered orders, two reserve releases on each side, and 122 tokens transferred. A late movement order was executed. The [verifier](../../../tools/v3-panel/playtest.ts) checks both the transfer and the overlap with movement.

The sealed gate recorded zero visitors inside. The switch offered the second route at tick 800 and closed the old route at tick 909. The following rows count only the two groups with return orders, using identities throughout.

| Card | Crossed inward | Came back | Subsequently left the map | Still departing when the game ended |
| --- | --- | --- | --- | --- |
| Gate traffic | 500 | 466 | 0 | 466 |
| Gate traffic, extended | 500 | 466 | 466 | 0 |
| River | 250 | 250 | 250 | 0 |
| River, extended | 250 | 250 | 250 | 0 |

The first game ended at 268.25 s with a capture. The river game expired at 360 s. Both extended controls expired at 520 s. Changing the objective clock lets us observe exits beyond the normal finish. These controls have separate adjudication. On the river, another 250 left from the original bank without ever crossing. Counting those as returnees would double the result. Other groups' crossing events are excluded.

## Reproduce

Use Node 24, the frozen lockfile and the repository root. `pnpm v3:verify` checks archived evidence. It validates identities, roster totals, canonical input hashes, known builds, report timing, movement, exit counts and byte-equivalent deterministic observations between each first and repeat run. It keeps cost measurements separate. Each repeated row immediately follows its original in the NDJSON.

To re-simulate, use a clean checkout of `d888624` (identical audited source to `cc10951`), save to an empty directory, then use the current verifier with a new empty output directory. Timing, memory and build labels may differ across machines. Compare the deterministic result field. The original runs used a shared two-core quota. These costs cannot measure rendering performance.

```sh
pnpm v3:cases --out test-results/seven --cases crossroads,ridge,junction,gate,district,crossroads-drills,gate-sealed,gate-traffic-extended,gate-river-extended,gate-switch,gate-traffic,gate-river,ridge-mounted,district-stress,peer,court-320901-contest,court-320901-open,court-320901-sealed
pnpm v3:cases --out test-results/seven --repeat --cases gate-switch,gate-traffic,gate-river,ridge-mounted,district-stress,peer,court-320901-contest,court-320901-open,court-320901-sealed
mkdir -p test-results/verification
node --import tsx tools/v3-panel/playtest.ts --dir test-results/seven --out test-results/verification
```

## Browser checks

- The [production app](browser.json) ran on Linux Chromium and WebKit. Both exercised the 10,000-person share code, slot selection, earlier setup import, blocked export, paste, review, graphics recovery and the local fallback. The recording player checks include a 320 px viewport.
- The [production Worker](worker.json) reached the same digest at tick 843 at 1× and requested 4× with delayed buffer returns. A replacement Worker resumed through tick 851. Achieved speeds varied under scheduling pressure.
- The [portability probe](portability.json) compared selected ticks and checkpoint continuations in Node, Chromium and WebKit. The longest observations reached tick 1,620 on the little court, 600 on ridge, 800 in district, 1,000 in Grand Siege and 400 at the gate. No mismatches appeared at those probes. There is no guarantee of cross-engine equality at every tick.
- To rerun with Playwright browsers installed, build with `pnpm v3:build`, then use `node tools/v3-smoke.mjs --root --webkit`, `node tools/v3-authority.mjs` and `node --import tsx tools/v3-portable.mjs --long`. Automated Linux WebKit checks leave iPhone, embedded launch, hardware GPU behavior and appearance to the owner.
