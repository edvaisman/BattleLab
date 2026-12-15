# The fortress test

[Foundation recommendation](../../architecture/v3-engine-comparison.md) · [Predefined comparison](protocol.md) · [Separate diagnostics](follow-up.md) · [Evidence](../../../benchmarks/behavior) · [Tools](../../../tools/behavior)

Use this study to tell three questions apart.

1. **Does the wall help in the released game?** Run the full V2.1 rules. Change the starting condition of the front wall with the terrain and armies held fixed. The general profiles in the two supplied saves are reproduced from the public Grand Siege preset.
2. **Which engine makes the desired behavior easier to build?** Play the same fictional contest on a much smaller scale. Both engines receive the same rules, starting positions and objectives. Observe how their movements affect the score.
3. **What happens as the groups grow?** Exercise a narrow opening and a flat field with real individual actors, up to 10,000 per engine. Neither exercise includes the full battle logic.

The released baseline is [99b0f9d](https://github.com/edvaisman/BattleLab/commit/99b0f9d17e44adf0d2c02b5f0ab7e492c1f0541d). The playable browser version has no dependency on Recoil, Python or the Lua compiler. The native prototype is a local spectator game. V1 and V2 scenario saves retain their own format.

## Verify the checked-in results

Run commands from the repository root on this study revision. Use Node 24.22.3 and pnpm 11.25.0 to reproduce the recorded toolchain. The regular installation is sufficient for these checks.

```sh
pnpm install --frozen-lockfile
pnpm validate:assets
pnpm typecheck
pnpm test
pnpm behavior:verify
```

Verification reconstructs the tables from the trial rows. It checks the declared plans, source hash for the released model, matched initial states, repeated trajectories and selected state digests. It inflates every stored endpoint array from the translation study and reads the center-line crossing records. It also executes six BattleLab example runs and replays the corresponding six native traces through the TypeScript verifier. The checks do not launch Recoil. To rerun every simulation, use the longer procedure below.

To replay an individual measured start in V2.1, choose the scenario and generals in the offline report, expand **Try one of these starts in V2.1** and pick a world seed. Download the intact start and open it via **Scenario → Files & Notes → Load JSON**. With unchanged settings, compare the end time, counts and HUD fingerprint on the same build. The 325 intact starts cover 64 new seeds plus the published seed in five configurations. The verifier passes each generated scenario through the actual scenario parser and matches the input fingerprint, including terrain heights and initial positions. The other two front conditions require the experimental runner because they alter the walls after deployment.

The baseline hash includes source files for the simulation, terrain, scenario schema, game content, the release observer and the workspace lockfile. If a later version changes any of these, use a separate worktree at the study revision for historical verification. Use a fresh output directory when measuring a changed game.

### Which source produced the data?

[The input index](../../../benchmarks/behavior/implementation.json) records the final reproduction kit. The tools grew during collection. The release model stayed fixed throughout. These check-ins preserve the corresponding measurement code, including some sessions already running when the commit was made. Later commits added checks, diagnostics and the viewer. Use the final revision for verifying the combined observations.

| Stage | Source snapshot in this branch |
| --- | --- |
| Released game observer and paired sweeps | [e01e50e](https://github.com/edvaisman/BattleLab/tree/e01e50e/tools/behavior) |
| Corrected paired court | [46ad134](https://github.com/edvaisman/BattleLab/tree/46ad134/tools/behavior) |
| Occupancy and order | [2440e09](https://github.com/edvaisman/BattleLab/tree/2440e09/tools/behavior) |
| Paired passage | [1b656e7](https://github.com/edvaisman/BattleLab/tree/1b656e7/tools/behavior) |
| Wall strength | [3f73aac](https://github.com/edvaisman/BattleLab/tree/3f73aac/tools/behavior) |
| Per-step observer | [e27675e](https://github.com/edvaisman/BattleLab/tree/e27675e/tools/behavior) |
| Front approach | [6be43cd](https://github.com/edvaisman/BattleLab/tree/6be43cd/tools/behavior) |
| Order refresh | [8087d15](https://github.com/edvaisman/BattleLab/tree/8087d15/tools/behavior) |

The ordinary verifier checks a separate SHA-256 index of the tools, runner dependencies and workspace metadata. After the optional native installation below, `node --import tsx tools/behavior/provenance.ts --engine "$ENGINE"` additionally compares the release executables, license, freshly generated game directories and maps to that index. Staging covers the small and wide base games before adding an individual recipe or diagnostic switches. All data files are generated locally. For a new experiment, use `--record --out test-results/reports` with the engine option and a fresh, existing reports directory. Recording refuses to overwrite an index.

## Run Lantern Court

### Quick start with just the TypeScript engine

```sh
mkdir -p test-results
pnpm behavior:court --seed 1734929928 --save test-results/court-start.json --dir test-results/first
pnpm behavior:court --load test-results/court-start.json --dir test-results/replay
```

A recipe stores a starting seed, four possible front conditions, reflection, protection and recall switches. The program regenerates the game from those six data fields including the format version. It rejects unknown keys and executable content. A saved recipe restarts from the beginning. Use the recorded observations to inspect an earlier instant. A new recipe needs a new filename.

### Launch the unmodified native engine

The tested target is **Linux x86-64**. Allow several GiB of RAM for one process. The installer requires Python 3, curl and 7zz, 7z or bsdtar. Install the runtime libraries required by the official Recoil build, including an OpenGL-capable display for spectator mode. The compiler has its own npm lockfile. The engine and compiler stay outside the shipped web application.

```sh
npm ci --ignore-scripts --prefix tools/behavior/recoil/compiler
ENGINE=test-results/recoil-2026.09.03
python3 tools/behavior/recoil/setup.py --out "$ENGINE"
pnpm behavior:court --engine "$ENGINE" --seed 1734929928 --dir test-results/both
pnpm behavior:court --engine "$ENGINE" --seed 1734929928 --play
```

The first native invocation runs both engines headlessly. The second opens a window for the owner. Press **Space** to pause, **1** for the opening, **2** for the court, **R** or **3** for an overview, and **Q** to exit. The mouse wheel zooms. The initial blue team visits the court and the coral team defends it. A running score and result appear in the spectator view. The native build does not import V2 armies or implement the V2 editor or timeline.

Use `--mode gate`, `--mode open` or `--mode sealed` for a different start. The default `intact` opens at 12 seconds. Use `--delay 0` to reproduce the same-frame native order issue and `--delay 6` for the longer handoff. The default delay is one Recoil frame. The delay is a runner setting and is recorded in each result. Apply the same delay when reloading a recipe.

[Recoil 2026.09.03](https://github.com/beyond-all-reason/RecoilEngine/releases/tag/2026.09.03) is downloaded from the upstream release. The [installer](../../../tools/behavior/recoil/setup.py) pins SHA-256 `f4323cce98b522047f38019974ac4d6ee57df4c8ed1ef3a406f7b8a99813a205`. To use an existing verified archive, add `--archive /path/to/recoil.7z`. The destination must be new. No network access is needed by the game after setup. Every run uses an isolated temporary game directory, normal engine extensions, local-only mode, a fixed seed and one configured worker thread. No copied engine binary is checked in. See [attributions](../../../ATTRIBUTIONS.md).

### What is being observed?

The 48 actors are split into eight six-person groups. Foot groups can raise a panel. One mounted group carries light and one carries the relay. Both sides have the same roles. The controller handles limited tokens, restoration delays, short-lived contact records, one interrupted order per team and rejoining. A moving color disc can tag a piece and temporarily exclude it from the count. After 20 seconds the team with more eligible members inside the ring receives 0.2 seconds per observation. The first team to 12 seconds wins. At 80 seconds the higher score wins and an exact tie draws.

The [shared policy](../../../tools/behavior/policy.ts) runs as TypeScript and as Lua 5.1 compiled by TypeScriptToLua 1.34.0. The [BattleLab adapter](../../../tools/behavior/browser.ts) replaces the strategic planner and opponent lookup on one simulation instance. It retains the actual formation follower, per-member steering, obstacles, separation and 20 Hz integration. [Recoil](../../../tools/behavior/recoil/game/LuaRules/Gadgets/court.lua) provides 30 Hz native movement, pathfinding, collision, a visibility bit, piece transforms and move commands. Both use the same geometric sight checks. Only the native side adds the engine's coarse visibility mask. The implementations also differ in footprint, turning and arrival behavior. The game is a test of the combined adapters.

Every native trial emits positions, headings, visibility and joint observations. The TypeScript checker recomputes the game decisions from those inputs, rejecting missing samples, altered order streams or inconsistent results. This catches translation and adapter errors. A shared rule can still be wrong. Separate Vitest cases cover rule behavior and the [run log](protocol.md) records the corrected pilot.

## Rebuild the full evidence

These are long-running CPU jobs. The two release shards are disjoint. They can run concurrently on different cores. Rerunning a shard with the same code, parameters and directory resumes it. The full release comparison uses 960 test runs and 15 published-seed reproductions, up to 24,000 simulation ticks apiece. Unresolved results are retained.

```sh
pnpm behavior:sweep --shard=0/2 --dir=test-results/balance
pnpm behavior:sweep --shard=1/2 --dir=test-results/balance
node --import tsx tools/behavior/observe.ts
node --import tsx tools/behavior/test-order.ts
node --import tsx tools/behavior/run-strength.ts
```

To inspect one public result in isolation, use `pnpm behavior:sweep --seeds 1 --filter siege_10k/1000001/original/intact --dir test-results/one`. Do not mix a partial job with the full schedule.

After native setup, use a new directory for each fresh matrix. Run the large native cases sequentially. The last two commands below need an otherwise idle host to measure elapsed time. Both include three repetitions per count and engine. The fixed-pose command disables the synchronized joint scripts on the Recoil side. The BattleLab comparison remains the same.

```sh
ENGINE=test-results/recoil-2026.09.03
pnpm behavior:court --engine "$ENGINE" --matrix --dir test-results/court-matrix
node --import tsx tools/behavior/recheck.ts --dir test-results/court-matrix --out test-results/reports
node --import tsx tools/behavior/run-passage.ts --engine "$ENGINE"
node --import tsx tools/behavior/run-passage.ts --front
node --import tsx tools/behavior/check-crossings.ts --engine "$ENGINE"
node --import tsx tools/behavior/run-passage.ts --engine "$ENGINE" --refresh
node --import tsx tools/behavior/run-passage.ts --verify
node --import tsx tools/behavior/run-passage.ts --front --verify
node --import tsx tools/behavior/run-passage.ts --refresh --verify
node --import tsx tools/behavior/check-crossings.ts --verify
node --import tsx tools/behavior/scale.ts --engine "$ENGINE"
node --import tsx tools/behavior/scale.ts --engine "$ENGINE" --fixed-pose
```

The paired court matrix has 512 trial configurations and eight separate repeat launches. A fresh full replay check reads every saved native observation and reconstructs the BattleLab trials. The 28 passage runs use a fixed seed and two passes. Another 14 runs check the existing front-specific approach. The six per-step repeats inspect the timed control in both engines. Six more runs test a repeated destination command at 100 seconds in Recoil. These are replay and mechanism checks. They do not supply more independent statistical draws.

```sh
node --import tsx tools/behavior/report.ts --release test-results/balance \
  --observer test-results/occupancy --court test-results/court-matrix \
  --scale test-results/translation --passage test-results/passage \
  --strength test-results/strength --out test-results/reports
node --import tsx tools/behavior/report.ts --verify --out test-results/reports
```

The report command creates fresh summaries. Wall-clock measurements and installation details may differ across machines. Compare trajectories and results separately from elapsed time. The written recommendation in `decision.json` is a human interpretation of this study. Write a new assessment if the data change.

## Build the offline report

Use the checked-in summaries with matching observer tracks. Running the observer with `--tracks` produces just the seven published Grand Siege tracks if the larger observer study is unnecessary. Five of them are displayed. The court replays come from the checked-in example traces. The queue replays require the recorded passage files. The still frames require a scripted native render. All inputs are embedded in one HTML file with a restrictive content security policy. Use a recent browser with gzip decompression support.

```sh
node --import tsx tools/behavior/observe.ts --tracks
pnpm behavior:render --out test-results/fortress.html
pnpm behavior:smoke --file test-results/fortress.html
```

For the complete report use the passage runs above and the following Linux graphical check. A new capture directory, Xvfb, xauth and a software OpenGL driver are sufficient on the test host. For the offline browser tests, set `CHROMIUM_PATH` to the path of an installed Chromium or install the Playwright build.

```sh
LIBGL_ALWAYS_SOFTWARE=1 xvfb-run -a -s '-screen 0 1336x810x24 +extension GLX -nolisten tcp' \
  pnpm behavior:court --engine "$ENGINE" --render-check --capture test-results/shots --seed 1734929928
pnpm behavior:render --pictures test-results/shots --queue test-results/passage --out test-results/complete.html
pnpm behavior:smoke --file test-results/complete.html --pictures --queue
```

The smoke test loads the local HTML bytes without a server at 1280, 390 and 320 pixels. It checks scenario downloads, the five public playback endpoints, profile changes, paired arena recordings, playback and scrubbing, optional queue route switches and optional PNG decoding. It rejects external network requests and page errors. Visual quality, mobile runtime and hardware frame rates remain owner checks.

For an end-to-end test of the intact scenario downloads, build with `VITE_BASE_PATH=/BattleLab/ pnpm build`. Add `--app` to the viewer smoke command. After checking the offline report it starts a temporary loopback preview on port 4181, imports all five downloaded configurations, compares the files exported by the game and advances each scenario on the production Worker.

## Inspect the full recordings

The optional data ZIP supplies observations beyond the compact GitHub results. Extract it into `test-results/records` and check out its source revision. Run `node --import tsx tools/behavior/review-records.ts --root test-results/records` to check the public tracks, both movement routes, native observations, spacing and translation clocks. Use the commands in the archive’s `README.txt` to check every individual court frame and regenerate the viewer. The review needs the ordinary Node workspace dependencies only.

To produce another archive from a completed reproduction, provide the original run directories from the commands above and a matching report directory with its own `decision.json`. The exporter keeps only numeric study records from full runtime logs. It writes and rereads each member and includes SHA-256 checksums. Use a new file for the output.

```sh
python3 tools/behavior/export-records.py --reports test-results/reports --out test-results/records.zip
```
