# V4 Command Room playtest · 26 December 2026

## Play the decision

Open `command-room.html?decision=ridge`, press Play, and leave the army under its commanders until the clock pauses at 20 seconds. Give the whole army one order. Press Play to see the cost at 55 seconds. Restart for the other order or continue to the real finish. Each army has 1,500 people across ten formations. The guide changes playback speed and pause times only.

| Army order at 20 seconds | Center Spears z at 55 s | Our control | Rival control | Our losses |
| --- | ---: | ---: | ---: | ---: |
| Advance | 26.75 m | 18.85 s | 0 s | 54 |
| Hold here | 69.39 m | 0 s | 18.35 s | 0 |
| Withdraw | 111.72 m | 0 s | 18.35 s | 0 |
| Delegate | 3.90 m | 0 s | 14.70 s | 7 |

All arms start from seed 217100001, tick 400 and the same HUD fingerprint. At tick 600 the rival ordered a coordinated push after Advance and chose interdiction after Hold. Each opponent reads only its own observations. These comparisons show that choices matter. They do not isolate the reason for the opposing decision.

Free play starts at `command-room.html`. Use `?arena=crossing` or `?arena=supply` for the other maps. The five posts in Supply correspond to real engine zones. The rescue drill, campaign ledger and puzzles are separate exercises. The ten-thousand-person trials are offline.

## What survives a full game?

The D162 archive reports 35 wins, four ties and nine losses on Ridge against the standard rules at 80 seconds. Its default V4 selector uses Attention II on Ridge and the rules on Crossing and Supply. Pooling them obscures the actual comparison.

Run `node --import tsx tools/v4-d192/ridge-review.ts` from the repository root. The first two archived seeds reproduce all four short scores in both seats. Two leads then become losses. Those four replays are excluded from the new sample.

On eight fresh seeds (69426101–69426108), the two opponents trade seats. Both observe before either issues an order. First issuer alternates by review. Compare the score at 80 seconds with the mission's final verdict while retaining the same policy inputs. The first two fresh seeds also repeat both seats with the old order and its reverse. All eight additional runs match their controls at both checkpoints, including the simulation digest.

| Evaluation | Wins | Ties | Losses |
| --- | ---: | ---: | ---: |
| At 80 seconds | 11 | 3 | 2 |
| Mission end | 13 | 0 | 3 |
| End, learned side 0 | 5 | 0 | 3 |
| End, learned side 1 | 8 | 0 | 0 |

Five results changed. At 69426101, side 0 led by 23 seconds and lost 33.25 to 120. At 69426108, side 0 trailed by 0.1 seconds and won 120 to 14.6. The [game records](ridge-review.json) report raw ticks at 20 Hz. The eight paired starts are a small diagnostic sample. The difference by seat warrants checking before a promotion.

## Integration checks

- Applying Neon 191 and 192 to 4597e50 reproduces the exact source trees of 3a3ff66 and 52514f1. Helium's #168 includes these changes and supersedes #167. The follow-up b6c8234 supplies seven regression cases. The [evidence manifest](evidence.json) covers 15 reports that the original tests expected in neighboring folders. Their compressed copies are checked against byte counts and SHA-256 before use.
- The release retains #160's live scenarios, #165 movement review and #166 rally analysis. #169 keeps edited positions by formation ID. Transferred armies, their generals and opposing pins survive compatible changes. Incompatible changes show the exact loss before replacing the draft.
- Playbacks at seed 217100001 with Advance at tick 400 and Delegate at 1100 reached mission end at 3773 on Ridge, 3828 on Crossing and 2376 on Supply. On Ridge also hold formation 1 at 1600 and release it at 2200. On Supply send formation 5 west at 400. Saves rebuilt with matching simulation digests on all three maps. Reports count withdrawn troops separately.
- Run `pnpm typecheck`, `pnpm exec vitest run tests/v4-command-room-release.test.ts tests/helium-wave43-redteam-hardening.test.ts tests/helium-setup-transaction.test.ts` and `node --import tsx tools/v4-d192/helium-redteam-audit.ts`. The historical runner still uses fixed side ordering after its first decision. Keep its data as recorded and compare against the independent review above.
- The release received offline interaction and canvas checks. The managed preview could not reach its browser relay. Browser and device play still need verification.

## Next discussion

Replay the late reversals from both seats. Measure whether a commander completes a player's assignment, retains control after arrival and asks for relief in time. Show what it observed and what it did in one replay. Test any fix on unseen Crossing and Supply games before changing the default or training a bigger model.
