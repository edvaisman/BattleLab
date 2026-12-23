# Field command

[What did memory change?](memory.md) Finish once, try a different choice at a later command review and see what happened to the troops. Includes a Ridge reversal and a Valley case with the same ending.

In the private playtest choose **Take command of 1,500 troops**. Direct entry is `desk.html`. Inspect the report, pick the General’s order and open any of the three commanders. The star marks the trained choice at each level. Changing the General rebuilds the commander menus and clears local overrides. You can delegate all three or specify a tactic wherever there is a choice. Dashed arrows mark proposed destinations. A leader line joins a displaced counter to its true location.

[Set a standing order](standing.md) before sending. Ask the General to respond once to a new report. Play to the end twice and switch between what happened with and without the instruction. Return to your original pause to keep playing.

[Try a different tactic](../../../benchmarks/v3/standing-orders/receiver/README.md) after reinforcements are assigned. Keep the same General decision and try one other legal choice for the commander receiving the formation. See the original destination, the new one and how far the troops actually moved. Return to the original two endings to try another.

**Send orders** runs the actual battle. Ask for the next available decision at least 5, 15 or 30 seconds later, or finish. Your choices control one review. The deployed pair makes all decisions in between. There is no in-browser training. Try another order from the same review and finish again to compare two full continuations. Switch attempts at the same clock, inspect individual orders and jump to the first observed differences. Only a completed battle opens both sides of the map. The downloadable notes list accepted work, times and outcomes. They are a text record, separate from regular replay files.

Undo remembers four reviews in this visit. A new battle, reload or leaving the page clears the exercise. Copy setup link includes the field, side, seed, entry time and opponent only. There are no autosaves, messages to a server or writes to normal playtest slots. Long continuations may take time on a phone. The worker can be interrupted by starting a new battle.

After the two endings, [test a reply](replies.md) by changing a single later choice. Try withholding the orders for the two spear formations at 1:06, or see what one commander’s memory did at 1:16.

## A reproducible pair

On Contested Ridge, seed 19000000, take Vermilion against Daring at 0:46. Right Outriders reported pressure at 0:43, delivered at 0:44. Their sighting at 0:43.85 reached headquarters at 0:45. Neither signal is a live enemy position.

1. Choose **Reinforce right** and leave the commander choices alone. The center hands Center Spears to the right. Both spear groups brace at new targets. Reserve Wardens push with Right Spears. Select **Finish battle** and send. Open Order details. All three assignments were accepted even though none reached its destination within 12 m before ending.
2. Choose **Compare with trained plan**. At the same instant the unmodified General protects the right. Only Right Spears receive new orders. The comparison first shows different formation positions at 0:46.25, casualties at 0:49.85 and control at 0:51.70. At 1:11 Daring orders Left Wardens to hold alongside Left Spears against the reinforcement. It issues no such order against protection.
3. Use **New battle** and change only the rival to Balanced. Finish both plans. The added commitment costs 430 more casualties. Another 93 troops withdraw. Counting every departure as a casualty would overstate that cost.

| Rival | Decision | Winner | Whole points | Our casualties | Withdrawn | Finish |
| --- | --- | --- | --- | ---: | ---: | --- |
| Daring | Reinforce | Vermilion | 120–100 | 813 | 0 | 4:53.10 |
| Daring | Protect | Indigo | 0–120 | 809 | 0 | 4:29.70 |
| Balanced | Reinforce | Indigo | 87–120 | 1,043 | 93 | 6:56.25 |
| Balanced | Protect | Indigo | 0–120 | 613 | 0 | 2:53.20 |

These are selected cases from Neon Team 3. Differences result from the entire change in accepted work and the ensuing history. They do not identify a single spear order, report or opponent intention as the cause. The controllable change is one legal General choice, including changes to delegation and tactics. The browser uses the released networks in all cases. No ranking or promotion follows from these examples.

## Design and checks

* The isolated worker uses the ordinary `BattleSimulation`, authored 3,000-person maps, `FIELD_RULES`, the trained General and commander policies, the filtered hierarchy and its acceptance checks. The rival can be any of five rule profiles or the trained pair. The only interventions are indices into actual menus. Trained memory advances even under an override. A different army order invalidates previous commander selections. One-option reviews are automatic.
* Take a pre-review snapshot, let the normal engine prepare its detached request with messages due on the decision tick, then restore before showing the legal menu. Recompute previews from that same request and prior commander memories. Only authorized observations enter the live UI. There is no access from either policy to the comparison. Undo removes both movies and their opponent details from the live view. Like the ordinary playtest this is local software, not a secure competitive server.
* Verify every proposed assignment against the actual issuer, membership and accepted work. Follow the formation center until reassigned, routed, lost or the interval ends. A transfer’s last pre-dispatch sample belongs to the old order. A formation already within 12 m at issue is called out. A new order does not imply an arrival or control.
* Store end-only reports separately from the menus. Compare assignments by unit, commander, task, method, partner and destination. Compare positions every five ticks, control and army casualties every tick through the shorter game. Casualties come from current lifecycle flags. Formation strength measures people still on the field. Whole control seconds determine the outcome. Replay markers use a half-second sample and the official last frame. A jump uses the first frame at or after an event. Report timing refers to delivery, without claiming the policy relied on that particular signal.
* The slow check compares both selected branches with the separate study. It also checks unmodified play against uninterrupted ordinary simulations on all four maps and across both player seats, including every sampled position, formation strength, control clock, accepted order and final result. The browser check exercises manual tactic changes, timing, undo, paired endings, replay switching, download and setup changes. Narrow viewports emulate screen dimensions and touch. Physical device performance remains an owner check.

## Rebuild

Use Node 24, the frozen lockfile and Playwright browsers. For the existing field recordings follow [the command challenge recipe](../decision/README.md) first. With those two input directories ready, build the candidate as follows. Omitting `VITE_COMMAND_DESK` keeps this entry out of the ordinary build.

```sh
pnpm typecheck
pnpm exec vitest run tests/v3-command-desk.test.ts
node --import tsx tools/field-lessons/desk/check.ts
VITE_BUILD_REVISION=$(git rev-parse --short HEAD) VITE_COMMAND_DESK=1 VITE_COMMAND_REPORT=1 VITE_DECISIONS=1 pnpm v3:build
node tools/field-lessons/stage.mjs /tmp/battlelab-round/lessons
node tools/field-lessons/decision/stage.mjs /tmp/battlelab-round/decisions
node tools/field-lessons/desk/smoke.mjs
```

`--quick` skips the two endings. `--chromium` or `--webkit` selects an engine. Set `V3_CAPTURES` to an empty external directory for captures. `--widths=1280,390,320` narrows responsive checks. The existing private release also enables its archer report and preserves archived viewers.
