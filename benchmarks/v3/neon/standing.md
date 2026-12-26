# When should the west spears help the center?

Each link starts a live Supply Lines game. Balanced and Disciplined each command 1,500 people. At 26 seconds the western spears are already assigned to the west. They are called Reserve Spears. Moving them is a real commitment.

1. [Play Help at the center](https://battlelab-v3-playtest.edvaisman.chatgpt.site/?fieldcall=signal). Choose **Play to the decision**, **Wait for losses**, then **Continue**.
2. Watch the call and the arrival. On the results screen choose **Replay the same decision** and **Delegate**. Compare time held up to the first finish. Try **Send now** for a third ending.
3. [Play The price of help](https://battlelab-v3-playtest.edvaisman.chatgpt.site/?fieldcall=cost). Same teams, same positions and choices, different start. Watch the west after the scoring weights change at two minutes.

| Start | Delegate | Send at 26 seconds | Wait for losses |
|---|---:|---:|---:|
| Help at the center · 68940002 | 410–460 | 385–460 | **460–404** |
| The price of help · 68940003 | **460–381** | 391–460 | 426–460 |

## What actually changes?

In the first battle, a friendly group with 159 of its original 200 people left calls at 56.85 seconds. The game sends 200 spears on the next tick. Their position first differs by more than one centimeter from the delegated run at 57.25 seconds. The first change to center control comes at 92.20 seconds. At 95.15 seconds, 101 of those 200 are physically inside the center. The post can change hands before half a formation has arrived.

In the second battle the call comes at 57.35 seconds. Again, 101 reinforcements reach the post, this time at 95.30. The real cost emerges after two minutes. The west alone accounts for 101.15 points of lost score advantage during that last phase. Both the original defenders and the reinforcements have the same number of survivors at the finish as when left to the commander.

| Waiting compared to delegating | First finish | West held | Center held | West effect on lead | Center effect on lead | All posts |
|---|---:|---:|---:|---:|---:|---:|
| Help at the center | 159.30s | +5.40s | +38.45s | +25.70 | +73.42 | +131.07 |
| The price of help | 152.05s | −32.35s | +0.40s | −107.99 | +0.54 | −107.33 |

Control is time held by the player. Each post's effect on the lead includes both armies' income, changing weights and the depot connection. The [post totals](post-balance.json) reconcile with the engine's score and fractional remainder at the earlier finish. Subtracting the final scores of games of different lengths gives a different answer. The browser measures control each simulation tick. It only compares complete runs from the same decision, and it removes abandoned history when play branches.

## Give the same order elsewhere

In current Supply Lines, use **Command** or **Mission → Groups** to choose a friendly formation and a post. The west, center and east all support this instruction. A different friendly formation has to be assigned to that post, able to fight, down at least a fifth of its initial strength, and have at least half its surviving people inside. The call uses only the player's own roster and position counts. No enemy contact is required.

The chosen group stays under its commander until the call. A later order to the same formation cancels the plan. You can pause and choose **Cancel plan** in the encounter, or **Hand back** elsewhere. If a call arrives, the game checks availability again and sends one ordinary post order on the next tick. A group already in place can cover the post without a new order. A group unable to respond can refuse. Sending help takes direct control of the formation until handback or interruption. Arrival means at least half the number **sent** have reached the post. Losing people along the way cannot lower that threshold.

The portable replay contains one dated instruction. It has no future arrival or dispatch time. A live checkpoint at the call checks the report against actual friendly people in the saved field. Earlier events still need a replay for verification.

## Checks

All 28 manual transfers from [the first study](relief.md) were repeated using the ordinary player interface. For every assignment the saved manual replay matched the earlier digest. The new single order and the manual version matched at the call and at the finish after removing the player receipt and delivery count. Those 56 runs test equivalence. We kept them separate from the new games.

### Eight fresh starts against four opponents

We fixed 68970000–68970007 in advance, two each against Daring, Disciplined, Maneuvering and Economical. Play both sides of each start three ways. Each row covers the same 16 assignments. The counts are totals at the end of each game.

| Player choice | Wins | Mean score advantage | Center spears left | Helpers left | Army left |
|---|---:|---:|---:|---:|---:|
| Delegate | 9 | +38.38 | 1,076 | 3,135 | 15,453 |
| Send now | 14 | +89.19 | 1,330 | 2,728 | 15,844 |
| Wait for losses | 14 | +86.75 | 1,261 | 2,754 | 15,595 |

All 16 calls were answered. Eight drew from the west and eight from the east. The median time to half the group arriving was 38.375 seconds. Waiting reversed six losses against delegation and cost one win. Compared with sending help immediately, one win and one loss traded places. On 68970001 side 1, waiting won 460–454 where sending early lost 440–460. On 68970003 side 1, early won 460–456 and waiting lost 412–460.

The evidence supports making the transfer available to the player. It does not establish a best time for every opponent. **Next test** the commander's ability to leave adequate cover at the original post when choosing whom to send. Compare against immediate dispatch as well as delegation. Keep 68970002 side 0 as a regression case. Against Disciplined, both interventions lost a battle that the unassisted commander won 460–382.

## Reproduce

[The archive](standing-runs.jsonl.gz) has both arms of the 28 repeated assignments and three arms of the 16 fresh assignments. Training, model selection and combat parameters stay fixed. Use a fresh temporary directory for output.

```sh
python3 -B tools/neon/standby_report.py
python3 -B -m unittest discover -s tools/neon -p test_standing.py
pnpm exec vitest run tests/v4-reinforcement.test.ts
work=$(mktemp -d)
node --import tsx tools/neon/standby.ts --verify > "$work/controls.jsonl"
node --import tsx tools/neon/standby.ts > "$work/fresh.jsonl"
python3 -B tools/neon/standby_report.py "$work/controls.jsonl" "$work/fresh.jsonl"
node --import tsx tools/neon/post-balance.ts > "$work/post-balance.jsonl"
```

The built-app smoke test accepts `--signal-only --finish-signal` and `--signal-only --cost --finish-signal`. The separate `--cancel-plan` option exercises the order panel and portable tape when stopping before the call.
