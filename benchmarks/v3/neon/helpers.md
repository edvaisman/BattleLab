# Who answers the call?

[Spears or cavalry?](https://battlelab-v3-playtest.edvaisman.chatgpt.site/?fieldcall=riders) and [The second call](https://battlelab-v3-playtest.edvaisman.chatgpt.site/?fieldcall=gallop) start live 1,500 vs 1,500 Supply Lines games. Choose **Play to the decision**. At 26 seconds choose 200 spears or 100 riders, then **Continue**. Use **Replay the same decision** to try the other group or **Delegate**. Watch who is already inside the post when the call comes. Pause to cancel before dispatch.

The commander retains control until another group defending the center loses a fifth of its original strength with at least half its survivors inside. Delegating gives no player instruction. Both choices use the [existing player order](standing.md). This release changes the question and the evidence in the browser. The simulation, profiles and weights stay fixed.

## What happens to your people?

The first opponent is Daring. At 59.55 seconds, 160 of 200 defenders are left. The cavalry is assigned to the west but 76 riders are already passing through the center. The first count after dispatch is 78. The new order cannot explain the presence of the first 76. Half of the spears get there at 97.15 seconds. Sending them wins the battle and keeps 73 riders alive. Compared with spears, cavalry gains 22.10 seconds in the west but loses 43.15 seconds in the center through 149.75 seconds.

The second opponent is Disciplined. At 58.90 seconds, 42 riders are inside. They reach 50 at 59.50 seconds. The spears reach 100 at 96.10 seconds. Compared with spears, cavalry gains 21.15 seconds in the west and gives up 13.60 in the center through 153.30 seconds. Sending cavalry wins where sending spears loses. Delegation wins too, with 66 riders alive.

| Start and choice | Score | End in seconds | Riders left | Spears left | Army left | Army at first finish |
|---|---:|---:|---:|---:|---:|---:|
| 68970001 · Delegate | 440–460 | 155.85 | 72 | 200 | 909 | 932 |
| 68970001 · Spears | **460–385** | 149.75 | 73 | 163 | 976 | 976 |
| 68970001 · Cavalry | 410–460 | 150.95 | 0 | 200 | 913 | 913 |
| 68970002 · Delegate | **460–382** | 149.25 | 66 | 200 | 918 | 918 |
| 68970002 · Spears | 424–460 | 153.30 | 52 | 200 | 892 | 901 |
| 68970002 · Cavalry | **460–417** | 156.00 | 1 | 192 | 872 | 913 |

The browser shows survivors at each finish, including people falling back. It compares time held through the earlier finish of the two choices being compared. The last column compares all three runs at the first finish. In the second game delegation has five more people alive at 149.25 seconds. The other 41 of the 46-person difference arise while the cavalry game is still running.

## Across the 16 assignments

Balanced faces four profiles on starts 68970000 through 68970007 from both sides. We reused the [earlier games](standing-runs.jsonl.gz), changing only the recipient of the conditional order at tick 521. The [16 new games](mounted-help.jsonl.gz) have the same state at the decision and the same loss signal. These are known starts. The two playable examples were selected for opposite outcomes.

The riders reached the halfway count sooner in all 16. The median delay was 2.15 seconds against 38.375 for the spears. In four games half were already inside. In the remaining 12 the median was 3.25 seconds. [Headcounts](dispatch-presence.jsonl.gz) use individual positions immediately before and after dispatch. The options differ in role, starting position, equipment and numbers as well as speed.

[All 48 repeat runs](survivors.jsonl.gz) check the state before the choice, player tape and final game digest. Counts below sum across assignments. Each row uses the same three formations, even if nobody was sent. The first four survivor columns use the earliest finish for each trio.

| Choice | Wins | Riders | Reserve spears | Center spears | Whole army | Army at actual finish |
|---|---:|---:|---:|---:|---:|---:|
| Delegate | 9 | 950 | 3,180 | 1,107 | 15,934 | 15,453 |
| Spears | 14 | 1,015 | 2,763 | 1,262 | 15,717 | 15,595 |
| Cavalry | 13 | 113 | 3,194 | 1,501 | 15,875 | 15,642 |

Compared with sending spears, sending riders saved 239 more center defenders but cost 902 more riders at the common times. Rider losses were higher in every pair. Across the entire army 158 more people were alive with cavalry. Switching from spears to riders turned one loss into a win and two wins into losses. Keep the choice open. The study does not establish a generally stronger policy.

## Who else could go?

Four selected positions have a second [set of 36 games](helper-choices.jsonl.gz). Each save at the call is resumed once without intervention and once per friendly formation assigned elsewhere. Send an ordinary center order on the next tick. All 32 orders were accepted. In each case the recipient physically diverged from delegation. In two cases fewer than half got there by the end. Entries are the player's points minus the opponent's.

| Start · seat | Delegate | 1 | 3 | 4 | 6 | 7 | 8 | 9 · spears | 10 · cavalry |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 68940002 · 0 | −50 | −155 | −46 | −99 | +91 | +23 | −139 | +56 | +85 |
| 68940003 · 0 | +79 | −153 | +82 | −48 | +27 | +80 | −98 | −34 | +17 |
| 68970002 · 0 | +78 | −144 | +53 | −99 | +32 | +88 | −88 | −36 | +43 |
| 68970003 · 1 | −38 | −229 | −30 | −137 | −1 | +20 | −17 | −48 | −26 |

On the fourth start two mounted archer groups have opposite outcomes. Group 6 leaves the east and loses 459–460. Group 7 leaves the west and wins 460–440 with 876 survivors, 104 fewer than delegation. Group 7 won all four selected examples. Test initial presence, donor coverage and expected casualties on fresh starts before drawing a general conclusion.

## Reproduce

Run from the project root with locked dependencies. The first three commands check the archives. The remainder regenerate records from live games and compare them with the earlier runs.

```sh
python3 -B tools/neon/helper_report.py
python3 -B -m unittest discover -s tools/neon -p test_helpers.py
pnpm exec vitest run tests/v4-helper-choices.test.ts tests/v4-reinforcement.test.ts
work=$(mktemp -d)
node --import tsx tools/neon/standby.ts --cavalry > "$work/mounted.jsonl"
node --import tsx tools/neon/dispatch-presence.ts > "$work/positions.jsonl"
node --import tsx tools/neon/choose-helper.ts > "$work/choices.jsonl"
node --import tsx tools/neon/compare-survivors.ts > "$work/survivors.jsonl"
python3 -B tools/neon/helper_report.py "$work/choices.jsonl" --mounted "$work/mounted.jsonl" --positions "$work/positions.jsonl" --survivors "$work/survivors.jsonl"
```

For a built app use `node tools/neon/smoke.mjs --riders-only --finish-riders --delegate-too`. Add `--gallop` for the second game, `--local` for the local driver or `--narrow` for a 320-pixel WebKit screen. Leaving out the two finish flags checks the portable player order.
