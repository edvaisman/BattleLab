# The Long Orchard

Pick **Live decision · The Long Orchard** in setup. In each exercise you command the Orchard Visitors, 40 people facing another 40. Both armies carry the same equipment. You see your own formations and reports that have reached headquarters. **Full field** changes the scale. Switching to the opposing headquarters hides your decision panel.

1. Choose **Play to the decision** and watch group 3. The game pauses just before the commanders review their orders at 0:21.
2. Try **Let them decide**. At the end choose **Replay the same decision** and try the other choice. If you send a request, choose **Resume** to see the reply. An order can change before movement does. Watch **Order** and **Now** for the current assignment and action.
3. In **Start a different decision** pick **A second orchard**. Try both choices before you read the results below. **Original commander** takes you back to the first start with the previous trained team.

All three use the same simulation, the same legal one-review request as the Command panel and the normal player order tape. The saved order is delivered at tick 420. The game computes the reply and the outcome while it runs. The newer team is selectable in setup and on the command desk as **Neon self-play**. Existing games retain their chosen team.

## What changed

| Link | Start | Let them decide | Ask once |
|---|---:|---|---|
| `?fieldcall=orchard` | 102960200 | Held the near edge. Lost 49–55, 4 left | Widen the line. Won 63–12, 14 left |
| `?fieldcall=grove` | 102960200 | Original team widened the line. Won 63–12, 14 left | Hold the near edge. Lost 49–55, 4 left |
| `?fieldcall=thicket` | 68960051 | Held the near edge. Won 78–4, 10 left | Widen the line. Lost 9–59, 3 left |

The numbers are control points and surviving Visitors. Each game ended when one army held the objective and the other had nobody active to contest it. The score alone did not end the game.

On the first start the commander of Visitors 3 and 4 has two legal options. The new commander prefers to hold. Re-evaluating the same report, units, task and menu without the commander's earlier memory reverses that preference. We can identify a difference in how the model uses its past observations. This test cannot tell us what it believed.

Only Visitor 3 received a new assignment at that review. Asking once switched its order from securing the near edge to sweeping the wing. The player did not take direct control. The General, opposing side and both commanders' recurrent updates were unchanged at the review. The group was still rotating pairs and then recovering. The first movement leg and individual position changed at 34.15 seconds, the group center differed by more than a centimeter at 34.50 seconds, and the first different casualty count appeared at 45.30 seconds. The original team produced the same final positions, velocities and survivors on the corresponding branches.

On the second start the same request changed movement at 22.65 seconds. Instead of stopping, group 3 advanced. At 25.45 seconds the group had eight survivors against nine if left to its commander. The first difference in control time followed at 30.50 seconds. This is a useful failure to keep alongside the rescue.

## What repeated

The first exercise was selected because it was the one changed winner in the [28 comparisons](../../../tools/v4-s3-t10/README.md) between the selected and original teams. It illustrates a decision. Estimate strength on separate games. Six runs there cover the two teams, with and without each request.

On a separate 16 starts (68960040–68960055), each played from both sides, we ran four versions for 128 more games. The original team played itself on each start. The new team faced the original, then repeated with one request for either tactic. We count declined requests and unavailable formations. We chose the second exercise from these results.

| Version | Wins in 32 | Total friendly survivors | Different final physical states vs new team left alone |
|---|---:|---:|---:|
| Original team | 16 | 354 | 7 |
| Self-play team | 19 | 382 | 0 |
| Ask to hold | 19 | 389 | 1 |
| Ask to widen | 17 | 344 | 8 |

Only nine requests of each kind were accepted. There were 21 refusals per tactic because the commander had to continue the existing assignment, and two unavailable groups per tactic. Widening changed nine sets of accepted orders but only eight final physical states. Both changes of winner were losses for the player, on the Visitors' side of starts 68960049 and 68960051. The new team on its own beat the original in three more seat assignments than the original won against itself. The 32 assignments share 16 starts on one board.

## Reproduce

From the repository root, with dependencies installed, run

```sh
node --import tsx tools/neon/orchard.ts > /tmp/battlelab-orchard.jsonl
python3 -B tools/neon/orchard_report.py --input /tmp/battlelab-orchard.jsonl
pnpm exec vitest run tests/v4-orchard.test.ts
```

Running the report without arguments checks the [archived games](orchard-runs.jsonl.gz). The command above also compares a fresh run to the archive. Tests cover both directions of the change, the second start, the first physical differences, ordinary portable playback, recovery before and after the order, damaged weights and private commander memory.
