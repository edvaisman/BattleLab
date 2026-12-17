# Returning command to Neural v1

This review uses the frozen update 40 in [#99](https://github.com/edvaisman/BattleLab/pull/99). The actor SHA-256 is `52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90`. Earlier development checkpoints and their digests are separate.

## Offline continuation

The [complete trace](continuity.json) uses development seed 15000000, with Neural on A and Fair on B. After the first choice at tick 20 the player holds a group at tick 21. A clean checkpoint is taken there. Release occurs at tick 24. Continue until the first accepted job after the hand-back. Compare the running world, restored world, rewind and a fresh world from the portable setup. Each comparison includes both controllers, the setup, tape, score and state digest. Accepted jobs include group ID, task, post, destination and partner.

| Map | Held group | Accepted at | Recipient | State digest | Memory digest |
| --- | --- | ---: | --- | --- | --- |
| Salt Plain | sp_a1 | 320 | sp_a4 | `5c0d61c907075d9e` | `3e5d5bf5200c22ff` |
| Market District | side0_1 | 1820 | side0_1 | `357f3dde32564588` | `34021bc465fd64b4` |

All four paths agreed for each game. The other controller stayed on Fair. A checkpoint missing the hidden state after a known inference fails the compatibility check. For the separate negative control, set the memory to a correctly shaped zero vector in a disposable copy only. Salt Plain’s first changed score is 4.037927 to 3.971439 at tick 320. Market District’s is 2.383634 to 2.267716 at tick 620. The selected plan and accepted orders did not change within these windows. These numbers are policy logits. This experiment does not measure win rates.

## Browser continuation

The Playwright script uses the production build, normal controls, the IndexedDB recovery record and portable text import. It uses the menu seeds, holds group 1 at tick 21 and hands back at 22. It first rewinds and replays, then reloads through the launcher. A separate Node world locates the next actual inference. The script checks the full snapshot through that update in the Worker and local runtimes. The browser experiment ends at a new decision even if it retains the existing plan. Its seed, hand-back tick and digest domain differ from the offline runs above.

All 16 browser runs on 17 December matched the Node snapshot for the same setup. Each source row below was reproduced eight times across Chromium and WebKit, 1280 × 800 and 390 × 844 touch emulation, and the Worker and local runtimes. Salt Plain issued one accepted order. On District the neural state updated while the General kept its plan.

| Game | Seed | Next choice | Snapshot digest | Memory digest | Accepted |
| --- | ---: | ---: | --- | --- | ---: |
| Salt Plain | 480601 | 320 | `1c37f5598233715d` | `2c18660e9eee235b` | 1 |
| Market District | 1000001 | 620 | `a67bda3521048846` | `82cee407c7b80ef0` | 0 |

## Run locally

```sh
pnpm typecheck
pnpm exec vitest run tests/neon-neural-continuity.test.ts
node --import tsx tools/neon-neural-continuity/run.ts --full
pnpm v3:build
node --import tsx tools/neon-neural-continuity/browser-continuity.mjs --webkit
```

Set `CHROMIUM_PATH` and `WEBKIT_PATH` for existing browser binaries. With no flags, the browser check uses Chromium. Use `--webkit` to add WebKit, `--webkit-only` for just WebKit, `--phone-only` or `--desktop-only` to select a viewport and `--salt-only` or `--district-only` for one game. These are automated browser checks, with no physical device or embedded launch coverage.
