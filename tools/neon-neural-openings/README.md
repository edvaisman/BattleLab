# Does an opposing player's opening change the comparison?

In these development games, the **opposing Fair side** had no player help, or a player sent its four reserves to distinct squares at tick 1. In the latter case the orders followed the original formation list in A–B–C–D or D–C–B–A order. At tick 121 the player returned control to the opponent. The candidate (Fair or frozen Neural) received no player orders. We kept the listing, map and opponent setup identical for both candidates on each seat and seed.

## Four seeds, both candidate seats

| Tape | Candidate | W–D–L | Wins on A / B | Mean margin | Mean end tick | First accepted tick | Games with later opposing orders |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| None | Fair | 4–0–4 | 2 / 2 | 0.0 | 4,984 | 1,120–2,120 | 8 |
| None | Neural | 5–0–3 | 3 / 2 | +239.4 | 4,664 | 20 | 8 |
| ABCD | Fair | 6–0–2 | 3 / 3 | +55.8 | 5,607 | 1,220–1,720 | 7 |
| ABCD | Neural | 6–0–2 | 3 / 3 | +194.6 | 4,305 | 20 | 4 |
| DCBA | Fair | 5–0–3 | 3 / 2 | +90.5 | 5,119 | 1,220–1,720 | 6 |
| DCBA | Neural | 8–0–0 | 4 / 4 | +259.6 | 4,199 | 20 | 4 |

The last column counts games with at least one accepted opponent command after tick 121. A successful transfer of control need not immediately cause another command.

- **Matched candidates.** With no tape, only Neural won one of the eight paired comparisons and only Fair won none. ABCD gave each player one exclusive win. DCBA gave Neural three exclusive wins and Fair none.
- **Compared with no tape.** ABCD added two wins for Fair and one for Neural. DCBA turned two losses into wins and one win into a loss for Fair. It turned all three losses into wins for Neural. Helping the opponent can hurt that opponent. These scripted moves are not a stronger baseline by definition.
- **Example.** On seed 15450002, candidate side B, Fair lost by 299 and Neural lost by 229 with no opposing commands. With ABCD, Fair won by 55 and Neural won by 361. Even on the same opening, the opposing General issued eight accepted orders after the hand-back against Fair and none against Neural.

The eight starts per tape use only four world seeds. These are descriptive examples. The actor was frozen before this study.

## Checks and records

```sh
pnpm typecheck
pnpm exec vitest run tests/neon-neural-openings.test.ts
node --import tsx tools/neon-neural-openings/run.ts > /tmp/openings.json
cmp /tmp/openings.json tools/neon-neural-openings/results.json
```

The [48 game rows](results.json) cover seeds 15450000–15450003. The two halves can also be run separately with `--count 2` and `--first-seed 15450002 --count 2 --skip-checks`. The second invocation omits only the separate first-seed controls.

The comparison guard checks the complete input after normalizing only the candidate controller, and rejects changes to the opposing General, seat targeting, scenario or tape. In all 24 comparisons the recorded number of deliveries, reserve releases, join locks, posts, tasks and targets on every tick through 121 matched. The first eligible review after the hand-back is tick 220. The duplicate and portable replay of the ABCD Neural game on seat A at 15450000 both reproduced the terminal state `3e11f5f3e6ff882d`. The focused test checks the four delivery boundaries separately.

Original patch `488ef04` from `77e9566`. Update-40 actor SHA-256 `52859f59085928388e1e73e505dc60cbbea1093cf18dec0c735510d755386f90`.
