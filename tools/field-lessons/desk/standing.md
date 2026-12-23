# Give a standing order

From [Field command](README.md), choose **Set a standing order** under your current plan. Both battles use that plan. Your extra instruction applies once in one of them. Your General waits for a new report from an active friendly formation. The field commanders still choose their tactics and issue all orders to formations.

Choose pressure, losses, either, or the latest delivered enemy sighting. Pick the left, center, right or any command. The source is the formation reporting to that command, even if it has moved across the field. The General can protect, press or reinforce that command. The window covers the next 30, 60 or 120 seconds, including the last decision at that time. The ordinary command budget, legal alternatives, dispatch delays and fog of war still apply.

Choose **Compare both battles**. Select either score to switch replays. Expand **Did the formations get there?** and pick a unit to follow its order. Open **What did the troops do?** to compare the same formation over the same seconds. The arrows take you to the start of each assignment. **Return** restores the exact paused battle, including any manual choices. You can still send your original orders, undo them, or try a different condition. Save the notes before leaving the comparison.

## Read the comparison

Use **With order** and **Without order** on the same formation. Both windows stop just before either formation gets new orders, falls back or becomes unavailable. A battle ending or twenty seconds also ends the comparison. We measure the center's path, people on the field, average presence inside the scoring area, shots fired, supporting shots, blows softened during guard and time on each action. A supporting shot is aimed near a linked ally under pressure and may miss. **Did the formations get there?** separately follows each assignment for its own full duration. These two windows can differ.

[All ten legal alternatives and four detailed replays](../../../benchmarks/v3/standing-orders/examples/README.md) include the unsuccessful sweep on the left, the successful wider brace in the center and the lost covering fire.

## Try two examples

Keep **Protect right** at 46 seconds, Vermilion on Contested Ridge with seed 19000000. Wait up to 60 seconds for pressure.

* [Daring](https://battlelab-v3-playtest.edvaisman.chatgpt.site/desk.html) · **Any command** and **Reinforce**. The Left Outriders report pressure at 47 seconds. The message reaches headquarters one second later. At 51 seconds, the General transfers the Center Spears to the left. The trained team would have protected the center. Positions differ by 51.25 seconds, casualties by 58.75. The first different enemy assignments arrive at 1:31 and our next difference after theirs at 1:36. A 0–120 loss becomes a 120–107 win. Casualties fall from 809 to 762.
* [Balanced](https://battlelab-v3-playtest.edvaisman.chatgpt.site/desk.html?field=v3_contested_ridge&side=0&start=920&seed=19000000&rival=balanced-v1) · choose **Right** and **Reinforce**. At 1:01 the General has a report but no matching transfer. Two reviews pass with reports and no available move. The Right Outriders report again at 1:23. At 1:26, the Left Outriders are reassigned to the right. The two endings differ by 13.1 seconds. Both are losses, 0–120. The standing order costs three extra casualties.

These are selected teaching examples. They change the directive and can change other units' orders at the same time. A unit reaching its assigned target does not prove that unit won the battle. No policy has been retrained or promoted by this feature. A [fresh test](../../../benchmarks/v3/standing-orders/plan.md) checks the first instruction separately.

## Checks

* Each continuation starts with a deep copy of the same paused snapshot. Before the decision, the worker checks identical accepted work on both sides. At the decision it checks the delivered report, visible board, legal alternatives, normal recommendation including the next memory state, and simultaneous rival work. The ordinary control receives no intervention. No leader sees the other continuation.
* Only observations made after the pause qualify. Dispatches must be delivered, at most 180 ticks old and still applicable under the same assignment. A sighting must match the detached sighting ID and be under 120 ticks old. A locked, unavailable, retreating, held or empty formation cannot trigger an instruction. The newest eligible report with a matching action takes precedence. Source index breaks ties. The General retains its usual ranking among multiple legal responses. If its own choice already meets the request, the instruction is satisfied without an override.
* The game checks actual directive, commander membership, accepted orders and issuing slot. Formation centers are followed every tick until reassignment, loss of availability or the ending. Arrival uses the same 12 m radius as the original exercise. Replays sample twice per second. The closest replay frame at or after the event is shown. First positions are compared four times a second. Casualty and score changes use the full 20 ticks per second. Withdrawals are separate.
* No matching action by expiry means both worlds must have identical ending digests. The same check applies if the original plan already complies. Both armies become visible only after both games end. Returning removes the comparison from the live screen. Regular replays, save slots, formation capabilities and scoring rules stay unchanged.

Run from the repository root. Follow the [build instructions](README.md) before using the browser checks. These use local Chromium and WebKit including touch emulation.

```sh
pnpm typecheck
pnpm exec vitest run tests/v3-standing-activity.test.ts tests/v3-standing-orders.test.ts tests/v3-field-reply.test.ts tests/v3-command-desk.test.ts
node --import tsx tools/field-lessons/desk/standing-check.ts
node tools/field-lessons/desk/smoke.mjs --standing
node tools/field-lessons/desk/smoke.mjs --right
```
