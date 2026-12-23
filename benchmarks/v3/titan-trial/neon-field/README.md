# One command can matter in opposite directions

Astra reproduced every supplied value from Gemini Neon's Team 3 on the [registered schedule](plan.md), including 32 small and nine large starts. Six large source entries left the army's head count at the decision blank. Only those gaps were filled. One unused zero in the no-choice format has a different key in the source. The full [matched ledger](matches.jsonl) adds 23 large starts on the same four seeds per map, playing both seats against Balanced and Daring. They are a small diagnostic, with starts shared between opponents.

## Does the commander matter?

The same trained General faces Fair. In the last column the field commander follows the script on its first disagreement and reverts immediately to the trained policy. This is one vote in one slot. All trained memory updates still occur.

| Field | Trained wins | Scripted wins | First disagreement only | Better / same / worse than trained after one change |
| --- | ---: | ---: | ---: | --- |
| North Market 40v40 | 3/16 | 5/16 | 8/16 | 7 / 7 / 2 |
| Salt Plain | 13/16 | 10/16 | 10/16 | 1 / 11 / 4 |

On every start this happened one second into the game in the first sector. The trained commander always chose combine. The script continued on North Market and chose near in eleven Salt Plain games and continue in five. On North Market, changing this choice alone gave the same winner as the full scripted sequence on all six reversals. It also changed three of the ten games where the original two policies agreed on the winner. On Salt Plain the single intervention matched three of seven reversals. A single opening does not generally explain the match.

[A separately registered follow-up](https://github.com/edvaisman/BattleLab/blob/b7f9cbb095532765b37dae04e2d76ad533ea9f0f/benchmarks/v3/chain/field-credit/opening/plan.md) uses every local option, two additional opponents and 768 fresh seeds.

## What happens when the General shifts a formation?

The trained General chose protect at all 30 first opportunities. The highest-scoring reassignment was always reinforce. The two unavailable cases are retained separately. Draws count as half a point. Each entry is wins–draws–losses from the trial side.

| Opponent and field | Eligible | Reinforce | Protect |
| --- | ---: | --- | --- |
| Ridge against Balanced | 7/8 | 3–0–4 | 5–0–2 |
| Ridge against Daring | 7/8 | 6–0–1 | 4–1–2 |
| Valley against Balanced | 8/8 | 3–0–5 | 3–0–5 |
| Valley against Daring | 8/8 | 6–0–2 | 7–0–1 |
| Original reports | 8/9 | 2–0–6 | 5–0–3 |
| Additional comparisons | 22/23 | 16–0–6 | 14–1–7 |
| All opportunities | 30/32 | 18–0–12 | 19–1–10 |

Reinforcing replaced four losses and a draw with wins, but lost six wins. It preserved thirteen wins and six losses. The nine known cases and the 23 remaining ones point in different directions. Blindly releasing the first transfer would have cost 1½ game points here.

In 23 of 30 cases the sector of focus also changed. In 26 at least one additional formation received different work. Movement and later enemy orders changed in all 30. Treat these as complete plans. Attributing a win to an individual formation requires a further test.

Already 27 of 30 groups had troops inside the one shared objective. All 27 kept enough people inside for at least 20 consecutive ticks at some stage of the new assignment. Two of the remaining three subsequently did so. The bound for a group is the smaller of the zone quorum and one fifth of the initial formation rounded up, at least one person. This is a test of sustained presence. The [private field exercise](https://battlelab-v3-playtest.edvaisman.chatgpt.site/desk.html) separately tracks the formation center getting within 12 metres of its assigned point. A formation can meet one condition and miss the other.

## What the records mean

* Repeated ordinary-policy games match the physical and accepted-order histories. Choices use filtered reports only. The offline wrapper has a different policy identity. Compare accepted work and physical records across names. Compare final digests on identical controllers.
* For compatibility with Team 3, fields ending in `Casualties` in the original format are the total absent from the field at the end. This includes safe withdrawals. `first.troops` is the first change in field strength. Do not use these values for deaths. For example, 1,136 people leave play in the first Balanced reinforcement battle. The actual breakdown is 1,043 casualties and 93 withdrawals.
* For the follow-up, the [protocol](response-plan.md) fixes the time of the first changed opposing order and the first later friendly change. A changed enemy order need not cause that next friendly order. The [playable test and both examples](https://github.com/edvaisman/BattleLab/blob/0c1fd022da79626890e9ce5344ad3f59727e82a6/tools/field-lessons/desk/replies.md) let the owner check for themselves.

## Reproduce

Run from the repository root with Node 24 and Python 3.12. The checks below read the committed rows. The last command repeats every original and comparison battle into an empty or resumable directory. It compares the rebuilt file with the committed ledger before writing.

```sh
pnpm typecheck
pnpm exec vitest run tests/titan-neon-field.test.ts
python3 -B tools/titan-trial/neon-field/games.py
python3 -B tools/titan-trial/neon-field/test_field.py
python3 -B tools/titan-trial/neon-field/games.py --run /tmp/battlelab-team3 --workers 2
```

## After the first change

The [measurement report](observations.md) covers inputs and actual orders. In 52 later friendly reviews with alternatives, clearing private commander memory changed 14 sets of formation assignments. Clearing the General's memory changed one. See the [separate order test](memory-plan.md) for how to measure their usefulness.
