# BattleLab handover

## V4 Command Room · 26 December 2026

Start with [the Ridge decision and release checks](benchmarks/v4/command-room/README.md). The private playtest route is `command-room.html?decision=ridge`. The ordinary free-play link, old field calls and previous game rules remain available. Use the V4 build with `VITE_COMMAND_DESK=1`. Keep training and evaluation separate. The small full-length Ridge comparison finished 13–3 with all three losses in the same seat. Check the reversed outcomes before changing a default opponent.

## Who answers the call? · 23 December 2026

[Spears or cavalry? and The second call](benchmarks/v3/neon/helpers.md) use `?fieldcall=riders` and `?fieldcall=gallop`. Play to the pause, choose who should respond and continue. Replay with the other formation, then delegate. These are the current Supply Lines profiles and ordinary player orders. Both sides have 1,500 people. No rule, weights or replay version changed.

At 59.55 seconds in the first encounter, 76 of 100 riders have already crossed into the center although their own assigned post is the west. The first count after dispatch is 78. Giving the new order credit for this movement would teach a bad lesson. The field map records the actual count independently when the loss signal is issued. The replay timeline skips a movement claim on the first count even when a resumed game lacks the earlier measurement. Survivor totals cover both candidate formations and the player’s whole army. Compare at a common time as well as at victory.

The earlier e097b53 build passed 1,002 of 1,003 tests in the initial run. The duplicate replay check in `neon-chain-delegation` hit its 60-second limit during concurrent browser tests. All three tests in that file passed on their own without edits. Keep [Neon and Helium's connected rescue mission](https://github.com/edvaisman/BattleLab/issues/163) on 4597e50. Their deputy should be able to decline a wasteful intervention. Test against the same friendly group under delegation before attributing costs to a new order.

## One order to send help · 23 December 2026

[Help at the center and The price of help](benchmarks/v3/neon/standing.md) use `?fieldcall=signal` and `?fieldcall=cost`. Give one conditional order or send the spears immediately. Replay with **Delegate**. The same transfer wins one game and loses the other. The second center gains just 0.40 seconds at a cost of 32.35 seconds of western control. A deputy choosing whom to send should first estimate which post will lose cover. The player owns that decision here. The field comparisons use existing profiles, with no model promotion.

The earlier private release at `f94a43c` passed 992 tests in 202 files. An independent repeat of its 656-game run matched all seven files. Keep the rescue operation on [the combined development branch](https://github.com/edvaisman/BattleLab/issues/163) pending its connected mission and controls. No need to rebase that work for the standalone player order.

## More command comparisons · 23 December 2026

Private playtest 40 is live from `f94a43c`. Its 309 files include all earlier published versions. The [larger network comparisons](benchmarks/v3/neon/learning-updates.md) and [reinforcement checks](benchmarks/v3/neon/relief.md) are offline. The largest model lost its early lead on the multi-post field. A one-time transfer when the center suffered losses improved five results and cost one on 16 new assignments. Keep the loss as a test case. Both studies use the existing legal order path.

## Live neural comparison · 23 December 2026

The [Long Orchard](benchmarks/v3/neon/orchard.md) uses the command hierarchy, dated requests, live headquarters view and ordinary replay. Try `?fieldcall=orchard`, `?fieldcall=thicket` and `?fieldcall=grove`. The new option in both selectors is **Neon self-play**. The model is the [first of three extended rounds](tools/v4-s3-t10/README.md) and keeps its own saved identity. The earlier defaults remain. The next useful improvement is to recognize when a formation can act on an assignment. The same sweep reached movement after 13.15 seconds or 1.65 seconds, with opposite consequences.

The previous published source at `327b0be` passed 979 tests in 200 files. The Build IV rescue work stays separate pending a connected demonstration on the operation branch.

## Self-play and exploration · 23 December 2026

Private Sites version 39 is live from `327b0be` with the [western post exercises](benchmarks/v3/neon/west.md). All 18 packaged browser flows passed. The later [self-play experiment](tools/v4-s3-t10/README.md) stays offline. The original 230 games reproduce all five files. A second 230-game run matches the probability of the exploratory actions that were actually played. The apparent extra win on the original twelve test assignments did not repeat on the 28 new assignments. View the controls with `python3 -B tools/neon/experience_report.py`.

[Build IV](https://github.com/edvaisman/BattleLab/issues/163) uses [a separate working branch](https://github.com/edvaisman/BattleLab/tree/4597e50fd4ec96760b9542f9d4e8843af0b31740) for the optional operation modules. Its shell, player authority and mission outcomes still need end-to-end proof. The experimental branch is outside the published playtest.

## The western post · 23 December 2026

[Start here](benchmarks/v3/neon/west.md). Enter via setup or `?fieldcall=west`. On this start giving either order alone wins and giving both loses. Also try `?fieldcall=relief`, `?fieldcall=reserve` and `?fieldcall=depot`. These are live player decisions, with fixed public objectives and normal command restrictions. The eight links and all earlier calls remain supported by the game and packager. The 12 new comparisons expose how long an assigned formation will keep fighting under a direct order. Evaluate when to offer command back before changing any default.

## Movement recovery · 23 December 2026

The clean build found a regression in the offline bridge experiment. Its in-memory snapshot can carry an opt-in movement configuration that the original map never declared. Restore that state after validation, including when the receiving world is new. A player save still has to match the map's declared traffic rules. [Movement round trips](tests/v4-movement.test.ts) and [25 corruption checks](tests/v4-snapshot-integrity.test.ts) exercise this distinction.

## A second request · 23 December 2026

Start at [the refusal exercise](benchmarks/v3/neon/decisions.md#a-second-request) on `?fieldcall=wait`. The center declines at 0:56. Only a second player action can request the new archer placement for 1:01. The saved tape contains ticks 1120 and 1121. Check with `node --import tsx tools/neon/second-request.ts` and `node tools/neon/smoke.mjs --call-only --wait --compare-call --chromium`. Do not retry automatically. In the 16 new center trials one win was gained and two were lost after further requests. This exercise is a selected example from those trials.

## Interrupted battles · 23 December 2026

Neon Build II delivery 21 supplied the [adversarial checks](tools/v4-s2-l13/redteam_audit.ts). The integration also [tries 23 corruptions of an older save](tests/v4-snapshot-integrity.test.ts) while a more recent convoy is live, checks its digest after each rejection and replays the undamaged save. Snapshot storage checks apply to timeline restore. Continue using resumeMission for an external mission checkpoint and its separate command, convoy and traffic validations. Collision storage now belongs to each world. Keep the original distance arithmetic for replay compatibility.

## Command handback and withdrawal tests · 23 December 2026

[Commander School](benchmarks/v3/neon/school.md) reproduced all 24 supplied games. In 112 fresh pairs every released group returned to command at the next review, yet only 37 were at their post as their side led, down from 52. Retain the default. [The 16 declined center requests](benchmarks/v3/neon/decisions.md#the-missing-center-order) divide into ten recent assignments and six cases where only the archers were available under protection orders. Let the player decide whether to ask again. On [six more convoy starts](benchmarks/v3/neon/crossing.md#six-more-grand-convoys), signal timing helped in both directions but neither saved 68702103.

## V4 preview · One decision, two endings · 23 December 2026

[Three live decisions, evidence and replay instructions](benchmarks/v3/neon/decisions.md). Start with the eastern line, then try the center. The first order wins a losing game. The second loses a winning one. Never label a decision a win based on the two-minute score.

[Selectable mixed neural teams](tools/neon/README.md#changing-who-gives-the-orders). Original HQ with 113K field commanders won 15 of 16 new Supply Lines games against Balanced, the reverse assignment one. Keep the default and the wider transfer checks separate. Neon owns the combined operation under #162. Preserve this review path and player priority as the authority boundary for field orders.

## V4 preview · The Last Crossing · 23 December 2026

[Launch instructions, rules, exact orders and both outcomes](benchmarks/v3/neon/crossing.md). The default preview opens the 300-person convoy. Choose Grand for 3,000. Open the comparison under the map to replay the same opening. The command worker receives the same dated orders as the replay. Old setups keep their rules. New fields are opt-in. Use #160 for integration, #159 and #161 for deliveries, and #162 for the integrated operation. Keep private release ownership with Astra.

Try the slower grand convoy in [the map guide](benchmarks/v3/neon/crossing.md#give-the-order-yourself). Select the rear guard and send it west after cover. Both headquarters views use delayed reports. The spectator camera remains available. Mobile browsers should show one army and the last delivered contact, without leaking the other side through the picker or camera outline. Both Compact Town maps now start clear of obstacles. The new links carry `layout=town-v2`. Leave original links and recorded deployments unchanged.

[Neural experiments and reproduction](tools/neon/README.md). Three selectable students on the normal delayed reports. Preserve the original pair. The first 128 Supply Lines games point to the General as the larger problem on this objective. The extra capacity, new command logic and operations work is still under test.

## One commander, same transfer · 23 December 2026

[Two playable Ridge examples and independent traces](benchmarks/v3/standing-orders/receiver/README.md). When a standing order transfers a formation, a player can try another legal tactic at the receiving command. Keep both existing movies and open one more ending on demand. The Worker compares the same observations, accepted transfer, commanders, memory update and simultaneous enemy decisions. The presentation compares both assignments with the distance to the same original point. A closer post can explain an arrival. No changes to the ordinary game, training or saves.

## Separate the two archer orders · 23 December 2026

[All four combinations](benchmarks/v3/standing-orders/local/archers.md) are legal. Either right post won under Protect left and lost under Press center. The Right Archers followed the same moving partner despite a 28.8 m target change. The first movement and ammunition differences are in the Left Archers. The issue time, 96 cm lateral change, command and downstream decisions are still coupled. The same four endings and all event comparisons repeated from tick 1219. The private playtest source stays at 75f823a.

## Keep replay comparisons separate from inference · 23 December 2026

During packaging, the new display accidentally pulled in the controller and policy code through the offline decision comparator. The pure order comparison now lives in its own module. The browser smoke test checks for a second download. Continue to use the same Worker policy, saved inputs and replay evidence.

## Let a command act with the troops it has · 23 December 2026

[Try three examples](benchmarks/v3/standing-orders/local/examples.md). In Field command, set a standing reinforcement order and opt into using local troops. The General first considers every matching reinforcement. If none is available it may order the reporting sector to Press or Protect. Commanders still choose their own tactics. An independent agreement uses the instruction as well. There is no second order when help becomes available later.

Watch both archers on the Ridge. Their orders change at 1:01. The right formation's targets are 28.8 m apart yet all 39 sampled marker positions agree. The left formation loses a planned order. The battle changes from a win to a loss. The replay and saved notes now show omitted work and measured marker differences. The independent 64-start comparison is running. Default behavior, learned weights and saved games are unchanged.

## Giving a local response when no transfer is legal · 23 December 2026

[Prospective backup-order test](benchmarks/v3/standing-orders/local/plan.md). The first 44 earlier games had pressure reports in every game but just 15 legal reinforcement responses. Compare the existing instruction with an explicit opt-in allowing the trained General to answer with existing forces. Keep transfers first, commanders autonomous and the default unchanged.

## Follow the archers on the Ridge · 23 December 2026

[Play the paired examples](benchmarks/v3/standing-orders/archers/examples.md). A post shift of 96 cm changes a real supporting position behind the Left Spears on Ridge and has no visible effect in a Valley example without a partner. The example checks match the decision receipts in #151. The new field trials record first movement legs, anchors, firing, people, orders, control and endings. The owner site remains at e5638ee.

## A 96 cm archer order · 23 December 2026

[Prospective test](benchmarks/v3/standing-orders/archers/plan.md) of small legal changes to a foot archer assignment across 128 fresh starts. The prior Ridge and Valley examples are separate. This work leaves the private playtest at e5638ee.

## Test a commander's memory after one battle · 23 December 2026

[Try two examples](tools/field-lessons/desk/memory.md). Against Balanced on the Ridge, send Reinforce right at 0:46. At the end select **What did memory change?**, choose the center at 1:11 and try Combine arms. One fewer new order to the Reserve Spears changes a loss into a win. In Wooded Valley the left commander needs four earlier observations to restore its original choice, yet the alternative has the same measured physical result. The [reproduction files](benchmarks/v3/standing-orders/memory/README.md) are separate from the standing-order sample. Neither the training weights nor the field rules changed.

## Formation activity after a standing order · 23 December 2026

[Field command](https://battlelab-v3-playtest.edvaisman.chatgpt.site/desk.html) can now compare what the same formation did during the same time on both orders. The earlier interruption sets the cutoff. [Ten legal choices](benchmarks/v3/standing-orders/examples/README.md) at 0:51 against Daring include a win with a wider brace and a loss with a sweep after reinforcement. Against Balanced, the mounted archers fired 303 shots after the transfer but none near a linked partner under pressure. The other run had 51 supporting shots. Both games were lost. These are selected examples, separate from the [64-start test](benchmarks/v3/standing-orders/plan.md).

## Respond to a future report · 23 December 2026

[Field command](https://battlelab-v3-playtest.edvaisman.chatgpt.site/desk.html) now tests [a standing order](tools/field-lessons/desk/standing.md) using the actual trained team. On Ridge choose **Set a standing order** and **Compare both battles**. A fresh report moves the Center Spears to the left. Switch between the two endings or return to the unchanged live turn. The second example shows an order that takes too long to become available. The [fresh test](benchmarks/v3/standing-orders/plan.md) is separate. This is an optional exercise, with no change to combat, networks or existing saves.

## Test a reply · 23 December 2026

[Field command](https://battlelab-v3-playtest.edvaisman.chatgpt.site/desk.html) now has a second experiment after both battles finish. [Reproduction steps and checks](tools/field-lessons/desk/replies.md) include the two Ridge cases from Gemini Neon Team 3. Replace one General or commander vote from the actual menu and run both armies to the official ending. Undo and the original pair remain available. Test a report or a commander’s memory separately on a copy of one review.

In **Ridge vs Balanced** choose **Reinforce right**, **Finish battle**, then **Compare with trained plan**. In **Test a reply** keep the original orders at 1:06. Removing two opposing brace assignments together turns a defeat into a victory. In the Daring example, changing the cavalry order at 1:11 leaves your 1:16 order unchanged. These hand-picked examples illustrate a test of cause and effect. Neither is a promotion result. No changes to combat, policy weights, normal play or saves.

## Take command at a real review · 22 December 2026

Open **Take command of 1,500 troops** in the owner build, or use `desk.html`. At 0:46 choose **Reinforce right**, leave the three commander plans intact, select **Finish battle** and send. Compare with the trained plan. Try the same approach against Balanced. [How to play and verify](tools/field-lessons/desk/README.md).

On the Ridge, seed 19000000, reinforcement changes three accepted assignments. Daring first issues different work at 1:11 and loses 100–120. The deployed plan loses 0–120 to Daring. Against Balanced both plans lose. Reinforcing costs Vermilion 430 more casualties and 93 more withdrawals. The change affects several jobs, including a cavalry push. Use the pair to test when shifting infantry helps.

This is an opt-in local exercise using the existing policies and worker simulation. Normal saves, replays, rules, equipment and weights are unchanged. Completing two attempts from the same review reveals the opposing work in each. A fresh battle starts with reports only. See #105 for the Neon Team 3 research context.

## Seven orders to try · 22 December 2026

Open **Try the command challenge** in the owner playtest or go to `challenge.html`. Pick a General's directive or a field commander's response, then compare both endings. Follow a formation from an accepted order to its movement. **Play the original** starts the ordinary game for six challenges. The late switch at 3:01 is an explicitly recorded experiment.

On Ridge 51300001 the right outriders' report reached Indigo at 0:45. Pressing at 0:46 sent Reserve Wardens to sweep with Right Spears. At 1:21 Daring used its right outriders in place of two orders on its left. The advance won by 5.05 seconds of control and cost 14 extra lives. On Ridge 51300000 the same directive lost a winning battle. These selected examples cannot establish an advantage for aggression or justify promoting new weights.

[Capture, validation, browser checks and packaging](tools/field-lessons/decision/README.md) build on #153. Use the three private flags for the challenge, orders and archers. Preserve the earlier viewers. Gemini Neon provided the search and maneuver investigations. Astra repeated the interventions with the player menus and isolated one late directive. The live engine and its two neural policies are unchanged.

## Follow an order into battle · 22 December 2026

In the V3 playtest choose **Market District**, **Trained pair** on one side, and start the game. Send a player order under **Command**. After a few seconds, open **Mission → After-action timeline** or **Command → Review orders**. Choose the order, step before and after it, jump to an observed change when one is available and return to your starting time. Only **Branch here** or a new instruction from history should change the battle. The inspection controls preserve your selected group and the recorded commands.

A recorded order is distinct from an order confirmed by the battle log. Rejections, queued instructions, replaced futures and missing evidence are shown separately. A movement after an order is an observed event. It may have other causes. A busy game can skip over some physical changes between display frames. Use the [one-order comparisons](https://battlelab-v3-playtest.edvaisman.chatgpt.site/orders.html) for controlled alternatives.

Helium implemented the order links in #152. Astra integrated them with #150. The extra tests in [order-bookmark-evidence](tests/order-bookmark-evidence.test.ts) cover incomplete evidence, command collisions, branch retention, rewinding before the first review, superseded orders, rejected work and bounded lists. The new mobile check covers command history at 320 CSS pixels. Production weights, rules and saves stay the same.

## Saved armies and one-order replays · 22 December 2026

[Try the command comparison](https://battlelab-v3-playtest.edvaisman.chatgpt.site/orders.html). Pick an alternate order, scrub the clock, then use **Play the original** to take command in that starting position. The two maps show real recordings, including a Ridge win and a different Ridge loss from picking Near edge. At 36 seconds in the first example a 30.72 m change in where the spears brace leads to a different enemy order at 51 seconds and a reply at 56. See [recording checks](tools/field-lessons/README.md).

[Open setup](https://battlelab-v3-playtest.edvaisman.chatgpt.site/?setup). Under Sides, choose **Use a saved custom army** to bring a saved side onto a different map. Preview the placement before applying. If the list is empty, first save or import a custom battle under More battles. The other army and the objective stay in place. You can still override either General. Helium built #148. Astra combined it with #147 and checked deployment and phone layouts.

The replay examples are from Astra's [training study](https://github.com/edvaisman/BattleLab/pull/149). The examples use the deployed v2 hierarchy. The new heads and Gemini Neon's larger models stay offline. No change to the ordinary simulation, player saves or replay versions. Tests on Chromium and WebKit do not establish behaviour on a physical phone or in an embedded launch.

## Deploy together and compare archer orders · 22 December 2026

[Open setup](https://battlelab-v3-playtest.edvaisman.chatgpt.site/?setup). Select **Deploy** and **Multi-select**. Pick friendly formations on the map or in the list, drag or rotate them together, then apply. The live map and **Inspect** show what an archer commander ordered, what the troops did, how many arrows remain and how many people are inside the objective.

[Play the two push rules](https://battlelab-v3-playtest.edvaisman.chatgpt.site/archers.html#renewal). The Valley example saved 12 archers in one formation over 20 seconds. The Ridge example changed the winner even though the featured formation had 149 people left either way. The trials share a save separate from regular play. [Evidence and checks](benchmarks/v3/profiles/archer-study/neon/README.md) cover the benefits and the loss of time on the objective.

This integration combines Helium #145 and #146 with Neon’s new data on top of #143. Astra wired the optional rules, checkpoint recovery, map and comparison page. The ordinary field and the existing protected variant retain their rules.

## Archers out of arrows · 18 December 2026

[Play both versions](https://battlelab-v3-playtest.edvaisman.chatgpt.site/archers.html). Gemini’s [archer correction](benchmarks/v3/profiles/field-release/empty-quiver.md) is an optional comparison with its own saves. Standard games keep `profiles-v8`. The [first 80 starts](benchmarks/v3/profiles/archer-study/evening.md) changed eight winners and increased time limits from four to eleven. On Ridge, correcting one movement review lasts only half a second. Keeping the rule active leaves 101 of 104 archers alive instead of 30. [Reversing the Generals](benchmarks/v3/profiles/archer-study/ridge.md) exposes an order conflict. At 296 seconds the left commander explicitly tells Wellington’s archers to advance. The protection leaves 21 inside at the original finish. Honoring just that assignment puts all 113 inside. Different winners are legitimate. Test how well the armies execute their orders and what they lose taking ground. See the [study plan](benchmarks/v3/profiles/archer-study/protocol.md) and [reproduction commands](benchmarks/v3/profiles/archer-study/methods.md). Keep the separate mounted archer work on `ec936d0`.

## Valley and Steppe · 18 December 2026

[PR #142](https://github.com/edvaisman/BattleLab/pull/142) integrates Gemini’s ten drops on top of #141. The playable field starts in The Wooded Valley. Select The Open Steppe for open ground, The Mixed Crossing for the bridge, or watch the reserve cavalry from 41 seconds in the default game. Replays of the first field use `profiles-v7`. Build `575e3a9` records `profiles-v8` and stops shield retreats into water. Both keep the synchronized rally step. Preserve old replay versions, the separate save locations and the archived entries when packaging another update.

[Measurements and instructions](benchmarks/v3/profiles/field-release/README.md) cover the roster checks, six initial games, six transfers, bridge correction and the 20-game Ridge comparison. The original combined experiment did not activate the withdrawal path. Use the figures in this release instead. [#131](https://github.com/edvaisman/BattleLab/pull/131) and [#140](https://github.com/edvaisman/BattleLab/pull/140) carry the independent reproductions. The learned weights and combat values are unchanged.

[Astra’s browser fix](https://github.com/edvaisman/BattleLab/commit/9c8163a2ab4296f89d4691b8e896aedf68038068) separates pose, formation and projectile updates. It keeps the simulation and saved game format from 575e3a9. On WebKit, reproduce the old failure by opening the setup screen and following a second Valley link in local mode. The [current test](tools/parity/matchup-check.mjs) also checks the score in the victory panel after the map closes.

Gemini identified a late counterattack in Daring versus Disciplined on Ridge at seed 18100000. The [reproduction](benchmarks/v3/profiles/field-release/ridge-contact.json) shows 57 more Daring soldiers and 206 fewer Disciplined soldiers at the original finish. Daring now wins. Keep the maneuver. The follow-up on Balanced versus Disciplined is recorded above. Physical phone and embedded launch checks remain open.

## Hold missions · simultaneous recovery test · 18 December 2026

The first additional offline control on Equal Relay found a second listing dependency. On 31000000 with Fair attacking, a scripted General and trained commanders, side1_3 re-forms at tick 1224. When listed first it interrupts side0_4 one tick earlier. The defence wins at 224.60 or 239.75 seconds. This is a different team from the dual-network player below.

Keep `profiles-v4` as the default. Explicit `profiles-v6` uses v4 movement and one set of active enemies throughout each recovery step. Both runs now finish at 224.60 s. No additional sight, model change or v5 stationary defence. Run `node --import tsx tools/profiles/rally-order.ts --recovery-race` for the boundary, `field-roles-cli.ts` for the full comparisons and `field-order-links.ts --rally` for the six new player controls. The scripted General plus trained commanders is a diagnostic combination. Never label it as a playable mode.

[See both orders on a common clock](https://battlelab-v3-playtest.edvaisman.chatgpt.site/relay-review.html) and [reproduce all checks](benchmarks/v3/profiles/v6/README.md). The new field now passes 768/768 comparisons. The earlier v4 pair retains its 192/192. Changing the first tactical disagreement in all 40 defences helped 11, hurt 13 and left 16 results unchanged. Preserve both choices. All 80 separate trained-team transfer interventions were idle on Equal Relay. Keep these rows out of model selection. Only the comparison page was added to the private playtest. The player, save keys and the moving-withdrawal task in #140 remain unchanged.

## Recheck the hold missions · 18 December 2026

On [the matchup build](benchmarks/v3/profiles/README.md#does-the-order-of-listing-the-armies-change-the-winner) all 192 starts against Fair reached the same outcome under both orders of listing the armies. Listing the attackers first had previously flipped an Equal Relay win. The original engine and its replays are preserved. This check changes no game code. The older Ridge with outriders and the two Relay setups are strongly biased by starting side. On the 250-rider attacks the starting plan won all 40 games for Fair without a single accepted revision. Treat these as execution checks only.

## Play the frozen team against the five profiles · 17 December 2026

This optional build combines [the five styles](benchmarks/v3/profiles/README.md) with the frozen General and field network from #139. It changes no qualified league game. The trial opens the close Ridge game from the development block with the trained team on A and Balanced on B. Choose a different style or swap Generals to keep the same terrain, armies and seed 8952000. Watch map follows the first reserve of the trained side. Watch 3D and both player roles remain available.

The neutral menu on a versioned field matches the sampler. Trained actors rank it with their own weights. An earlier command game with no field tag still uses the #139 menu. To build this isolated archive use `VITE_BATTLELAB_TRIAL=matchups pnpm v3:build` or `node tools/profiles/offline.mjs /tmp/matchups.html --matchups`. The main game, earlier command trial and this trial keep separate recovery, library, branch and shelf keys.

Run `node --import tsx tools/profiles/matchups.ts` to reproduce all ten [recorded starts](benchmarks/v3/profiles/v4/frozen.json) across both seats. All restored around the 820 review and reproduced the recorded choices, scores, casualties and final state after accounting for the controller names. The trained side lost 111–113 on the default scoreboard and won four of ten overall. These ten games use one seed. They do not support a promotion.

[Compare two actual decisions](https://battlelab-v3-playtest.edvaisman.chatgpt.site/ridge-orders.html) and [play the original games](https://battlelab-v3-playtest.edvaisman.chatgpt.site/matchups.html?setup). Changing one General decision at 41 seconds saved the game against Daring. A similar change against Balanced made a narrow loss worse. See [the same milestone report](benchmarks/v3/profiles/README.md#try-the-frozen-team-on-this-same-field) for all conditions and limits. The next field priority stays with #140.

## The repaired Ridge and follow-up orders · 17 December 2026

Use the [compact milestone report](benchmarks/v3/profiles/README.md) for the full results, replays, earlier failures and reproduction instructions. The six initial games and 74 additional games share the v4 engine. The Crossing and Banner tests add six. We checked all 86 after recovery on the restored default, 9,808 actual acceptances and all 12 original team permutations. The two browsers exercised each saved setup and the paired profile controls. Nine offline tests cover replacement orders and authority. No learned weights are selected by this league. The separate training and comparison work is in #139.

* **Play now.** [Start the Ridge](https://battlelab-v3-playtest.edvaisman.chatgpt.site/?field=profiles-v4&contest=points&mission=v3_contested_ridge&seed=18100002&generals=disciplined-v1.daring-v1&view=map&group=side1_5). Choose both Generals or lead a side. [Compare orders](https://battlelab-v3-playtest.edvaisman.chatgpt.site/profiles.html#contrast-guide) from the same position. Map and 3D both use `84f9f22`. Physical phones, iPad and embedded ChatGPT still need review.
* **One exchange.** At one second Daring sent cavalry and a mounted screen. Disciplined received a sighting and replied with spears, archers and outriders at 36 seconds. The answer changed who held the Ridge at 76 seconds. Daring pressed the center. The right archers fired 278 more shots and scored 48 more kills before the next order in an isolated comparison.
* **What fails.** On 18100003 against Economical a Daring spear formation fell from 122 to 47 while trying to recover. It resumed contesting after a 122-second withdrawal. The v5 stop to defend cost more casualties in isolated checks.
* **Next change.** Test a shielded withdrawal that keeps moving under attack in #140. Use the same starts and count losses and re-entry before considering promotion.

## Which rules should a new battle use?

Use the v4 field shown on the Site. New setups select it automatically. Existing v5 links still use the recorded experiment. [Two more matched checks](benchmarks/v3/profiles/README.md#when-is-it-worth-turning-back) ruled out stopping only at close quarters and shortening that reply as simple fixes for a costly withdrawal. The latter increased local action changes from 3.13 to 5.74 in the 72 common close starts. Keep #140 separate until its movement and survival results can be verified.

## The ordinary counter-response · 17 December 2026

[Trace seed 18100002](benchmarks/v3/profiles/README.md#a-delayed-counter-response) with Disciplined against Daring. The answering screen is consequential later, even though Daring keeps the same immediate reply at 820 in both copies. Current possession changes the army decision at 1520. In the live game watch Indigo Right Archers switch from protecting the centre to advancing in support. They are already inside. This is a change in participation, with no new arrival credited. `reaction.ts` can be run on the v4 traces through the versioned simulation. The published v4 book is generated with the matching v4 runtime and updated analysis tools. Tests on the development branch passed all 717 checks in 147 files with one Vitest thread.

## Decision after the fixed-window tests · 17 December 2026

Keep the published profile battle on v4 while evaluating a moving withdrawal. [The v5 panel test](benchmarks/v3/profiles/README.md#why-the-stationary-defence-stayed-in-review) found a real close response and a harmful pause in the open. In the isolated test 84 of 136 complete windows lost more people. At 12 m or farther the mean loss rose from 15.25 to 19.33 with no gain in kills. The following order now has a separate travel record, so a revised order can no longer be mistaken for a formation that never arrived. All earlier receipts stay in the ledger. See #140 for the next comparison.

## Shielded formations under fire · 17 December 2026

New profile games use `profiles-v5`. Older share links and replays retain their own version. Gemini’s #138 gives a shield line a local reply if it is still being hit after six seconds trying to recover. It can fight back at close range, seek cover or raise shields. A relieved unit facing an enemy can also defend its post. Astra bound the twelve-second response window to an accepted movement leg. Assignment changes cancel it. Energy, contact, recent hits, shield rest, player orders, cavalry and passage priorities still apply. No new equipment, command capacity or source of sight is granted.

A shorter time in recovery alone proves little. `tools/profiles/withdrawal.ts` restores the same state one tick before six seconds of recovery with pressure and recent impact in the eight earlier mixed battles. Compare survival, return damage and orders twelve and twenty-four seconds later across all activities. Windows can overlap. Keep the archived v4 digests, ordinary full matches and no-change replays as controls.

## Play on the live map · 17 December 2026

Pick a formation in the field book and choose **Watch on map** to start the same battle from the beginning with that formation selected. The live map keeps the ordinary simulation, camera controls and issued orders. It skips drawing the covered 3D scene. Use Start, Pause or the speed menu in the map. Choose Back to play or Follow for the 3D view. In player mode the order line only reads your own commands. The existing spectator map remains an overview. The 2D number counts submitted member markers and can differ from the number of individually simulated people, especially above 4,000. Chromium and WebKit checks are in `tools/profiles/map-play.mjs`. A WebGL2 context is still required.

## Field evidence · 17 December 2026

[Review the results](benchmarks/v3/profiles/README.md#field-repairs-and-the-private-playtest) for `a930987`. The private version 10 field book includes the two ordinary exchanges, the single-order comparison, a replacement approaching and relieving a tired unit, the costly retreat and bridge queuing. Use the five portable starts in `benchmarks/v3/profiles/v4/replays`. Check the complete interval record on all six Ridge starts before calling a disengagement fix successful. Gemini has #138. Keep trained weights, published references and the field candidate separate.

## Combined field · 17 December 2026

Field `profiles-v4` combines #135 local relief, #136 movement evidence and #137 shield recovery and partner cleanup. Each change affects all five profiles. The old preview, stable scheduling, guard-only and movement-only fields are selectable by saved setup. Gemini’s raw candidate was verified on its starter before integration. The test switch is now local to the field version so separate simulations cannot affect one another. Use `tools/neon-chain-relief/run.ts --candidate` for the combined field. The independent replay checker follows a relieved unit for another 200 ticks even if it is retasked. Compare its recorded assignment before attributing any stamina change to the relief order.

## Formation progress · 17 December 2026

`feat/astra-objective-execution` stacks on #132 at `1f4539c`. Use `?mission=v3_contested_ridge&field=profiles-motion-v1` and inspect **Mission → Groups**. The [field comparison and reproduction steps](docs/reviews/v3-formation-progress.md) cover the Ridge, Mixed Crossing and Banner 250, including seat swaps. The catalog test now follows per-army spawn order where the game does. Existing links, the league and published builds retain their own field versions. Keep the queue and movement evidence separate from General strength claims. This branch does not change Gemini's commander or tactical planner files.

## General profiles · 17 December 2026

Use [draft #132](https://github.com/edvaisman/BattleLab/pull/132), stacked on #119 at `88b37b4`. The owner review is provisional. `pnpm v3:build` selects the existing setup screen. Open The Contested Ridge with Daring and Disciplined and press Go to watch. Swap Generals keeps both armies in place. Choose Lead before Go to issue player orders. The profile preferences run in the existing rules hierarchy with versioned sight and overlap fixes. Keep the old Fair and neural-v1 comparisons on their original field.

The [qualification protocol](benchmarks/v3/profiles/protocol.md) names the seeds and gates. Gemini supplied the mixed worlds and role execution in Neon bundle 129 (tip `12aa438`, distinct from the owner's plan PR). Drafts #133 and #134 preserve that code and the shared review corrections. Use `contested.ts` and the gated field tactics together. Retain the `fe8fcc8` preview for comparison only. Its six games split 3–3 on an earlier layout. None count toward qualification. The owner authorized the private Sites playtest and retained the public release. Sites version 8 at `52295ed` is archived as the first integrated preview. `profiles-v2` extends paired scheduling to the Banner. Use the new revision for qualification. See #135 for Gemini's separate relief candidate.

See [the verified first complete trial](benchmarks/v3/profiles/README.md) for all 86 results, receipts, recovery checks and portable games from Sites version 9. The completed round robin exposed poor relief and false reports of stalled groups. Keep that field available to replay the originals. Integrate #135, #136 and #137 before repeating affected matches. Only the two specified seed pairs passed the complete ordinary exchange test.

## Neural General · 17 December 2026

[Draft #99](https://github.com/edvaisman/BattleLab/pull/99) is stacked on #91. The first trained actor is opt-in. Preserve Fair as the default and keep V2.1 and legacy games intact. A player can select Neural v1 in Mission → Setup or set one entry of the command game's general pair to `neural-v1`. The actor runs in the same local and Worker game loops. It ranks game plans. It receives the Fair view and the legal alternatives. Keep private observations, opponent internals, future commands, reward calculation and sampling out of the player inference path.

- **Reproduce** with [the learner guide](tools/neural/README.md). The 100-update run contains 4,800 games. The selected checkpoint is update 40, from 1,920 games. The six-decimal actor at `58c0dff` and its feature and proposal interpretation define v1. Keep its fingerprint stable. A different actor needs a new version to preserve portable playback. Draft saves made before the freeze belong with their original build.
- **Inspect** a close choice and each alternative assignment with `pnpm v3:neural:inspect`. Use `--features` for actual neural inputs.
- **Check** with `pnpm exec vitest run tests/neural-general.test.ts tests/neural-decision.test.ts`, `pnpm v3:neural:evaluate --check-openings`, `pnpm v3:neural:replicate` and, after `pnpm v3:build`, `pnpm v3:neural:smoke --webkit --matrix`. The [report](benchmarks/v3/neural/README.md) separates model selection, the five-map comparison and the extra controls. Preserve seed and roster order within each pair. Never use the final seed block to revise this model.
- **Results** on this branch include 585 tests across 121 files, 49 verified assets, both builds and 6,304 evaluation games. In the primary 200 Market District games Neural won 162 against Fair. Release-only won 157 and a fixed release followed by Fair won 164 against that same opponent. Neural beat the fixed opening rule 112–88 head-to-head. In [200 more District games](benchmarks/v3/neural/continuation/README.md) both sides released first. Active Fair then beat Neural 113–87. The two extra training starts performed worse on District, and neither side issued a new order in the main Four Bells games. Keep Fair as default. Automated Chromium and WebKit checks passed with Worker and local playback, including the `--setup` and `--finish` variants. Physical phones and embedded launches remain untested.
- **Gemini Neon starts at [the active queue #105](https://github.com/edvaisman/BattleLab/issues/105).** Use each linked PR's own starter. #102 checks sight under roster changes, #103 isolates reports, #104 separates opening and later decisions, #106 examines the Four Bells stalemate in orders and #107 traces a decision changed by recurrent memory. #108 audits training rewards, #109 tests an assisted opponent opening and #110 checks roster sensitivity on District and Salt Plain. #111 plays Neural against the release-only rule directly. #112 tests one second-ranked choice. #113 isolated the District reversal to crowd separation at tick 673. Like the sight alternatives, the correction stays offline. #114 compares different training starts under the same openings and #115 checks the handoff to Fair. See [#100](https://github.com/edvaisman/BattleLab/pull/100) for the team listing experiment and [#101](https://github.com/edvaisman/BattleLab/pull/101) for hand-back checks. Keep those reviews and the December 16 compatibility trial separate. Main and publication sites are unchanged.

## Playtest tools · 16 December 2026

`feat/astra-playtest-tools` builds on [#84](https://github.com/edvaisman/BattleLab/pull/84). It integrates the #63–67 handoffs plus additional coverage from #61. Keep the next handoffs separate until their actual play paths pass. This branch has no new scoring or command rules.

- Choose **Deploy** in the launcher. Select a group, drag it or nudge it with the keyboard. Check the footprint and undo an edit. The preview uses the same seeded member offsets as startup. Manual placements stay pinned through changes to generals. Invalid moves leave the last valid draft available.
- Under **More battles → Saved custom setups**, save a draft or the setup of the loaded battle. Compare by group ID, export, reopen or delete and undo. This stores starts, without played orders or elapsed time. Use the replay and recovery controls for a running match. The shelf holds up to 40 entries per origin. Export before leaving if storage is unavailable.
- During play use **Map** for the full-size version of the live minimap. Select a marker or pick a group from the list, then inspect, follow or recenter. The camera outline estimates the view on a level plane. After a result, **Review timeline** opens retained history. Select an event, inspect that tick and return to the end. Missing or evicted history cannot be reconstructed by the timeline.
- The compact minimap scales cached terrain pixels after a resize. A canvas copy at the smaller desktop size crashed the WPE WebKit page. Keep desktop local play in the checks. Use `pnpm v3:tools:smoke --webkit-only --local-only` to isolate it. The 10k CI check also waits for the authoritative Worker pause before comparing rewind state.
- Run `pnpm v3:parity:matrix` for the headless cases. Run `pnpm v3:build` first for `pnpm v3:tools:smoke --webkit`, `pnpm v3:setup:smoke --webkit` and `pnpm v3:parity:browser --webkit --matrix`. The last command uses real app controls and IndexedDB checkpoints. It requires matching Worker and local states per browser after a real accepted order, rewind, recovery, export and replay. Cross-browser and Node comparisons are diagnostic. Software browsers do not measure physical phone input or GPU performance.

## Control games · 16 December 2026

`feat/astra-objective-scoring` builds on #62. Standard starts for **Control the circle** and **Control the squares** now use cumulative points. Market District is the matched 1,000 per side game. Start it from the short list or pick Market District → Four squares. The default when skipping a scenario is still untimed last side standing. In Mission → Setup choose Continuous lead to test the other clock. A saved setup without a scoring field keeps the legacy clock, scheduling and street grid. Preserve the distinction between a new start and a replay.

- Run `pnpm v3:contest:check --trace v3_district` and the [paired controls](benchmarks/v3/diagnostics/command12/control-games.md). Opposing presence and delivered orders are separate observations. Keep the old 56.3-second District for replay verification only.
- The integration branch for the next set of Neon tools is `feat/astra-playtest-tools`. Use the [active queue](https://github.com/edvaisman/BattleLab/issues/78) and check the repair requests on #68 and #72 before substituting a newer ZIP. A delivery is pending until the real controls work with Worker playback. Sites publication is separate.

## Unified V3 owner playtest · 16 December 2026

The integration branch is `feat/astra-scenario-tools` ([#62](https://github.com/edvaisman/BattleLab/pull/62)) stacked on #56. It includes the 27 distinct handoff packages received after the town build. Keep the public V2.1 entry point, V1 archive and existing imports intact. The older notes below record earlier snapshots. The owner has since resumed development. [#25](https://github.com/edvaisman/BattleLab/issues/25) remains open.

- The V3 candidate root starts with a map, two sides and an optional scenario. **Go** defaults to untimed last side standing. **Customize** uses the existing editor. The short menu has four shortcuts and a searchable overflow. Quick picks and fresh V3 archive selections use the same reports-only generals as Go. Fresh starts give close-packed shapes room for seeded variation and move district anchors out of buildings to the adjacent cross street. Existing links, direct imports, checkpoints and Classic games retain their controllers and placements. New links carry explicit choices for both sides, including paired comparisons. A whole-board experiment and local commanders are selectable separately by side.
- #54, #57, #60 and #61 run on the existing Worker and local paths. Watch or lead either side. **Command** supports multiple selections and hand-back. The save panel keeps up to eight earlier branches for export in the current tab. A checkpoint restores the active branch and compatible UI state. Export other branches before leaving. The recording viewer is observational.
- A loaded setup displays its actual rules. **Mission → Setup → Try current rules on a copy** keeps the seed, formations, terrain, objective, general traits and dated orders. Export the original from **Mission → Save**. The new rules let groups retreat, recover, re-form and act again. A group that already left permanently stays out. A side with only recoverable groups must return to win.
- Single-goal reviews compare actual progress with the clock. They consider delivered friendly requests and release only eligible groups via the existing assignment and passage systems. The general sees no future reports or hidden enemy state in fair mode. A report can wait for the next five-second review. Count an order change only when a recipient accepts it. Town wards, timed plazas and untimed play have their own scoring signals. Observer settings, cover, tracking and artwork stay outside the decision loop.
- Run `pnpm v3:catalog:check` after a new drop. Reproduce the paired checks in [the review notes](benchmarks/v3/diagnostics/command12/README.md). Keep owner files, generated traces, browser artifacts and publication credentials outside the repository. Automated Chromium and WebKit results do not qualify physical device performance.
- In timed games, watch for fatigue recovery turning into a walk toward the map boundary. The catalog observer records initial arrival, last occupancy and longest vacancy on control maps. Use `pnpm v3:catalog:check --seeds 4 neon_b2_sahel_caravan neon_late_roman_couriers_junction` to replay the two affected games across eight runs. Check both renewed participation and the result.

### Gemini Neon handoff

The owner moved deliveries to **BattleLab Neon Drops** in their Drive. During active integration sessions check that folder and look for misplaced BattleLab archives. Compare file hashes and stable Git patch IDs, including repeated dependencies. Inspect the paths and apply-check each series in order against its stated base before integrating on the V3 branch. Leave the incoming ZIPs in place. The separate #46 investigation remains an independent control.

The [next queue starts at #63](https://github.com/edvaisman/BattleLab/issues/63) and continues through #67. The timeline, manual deployment, observer map, setup comparison and cross-browser parity all extend this shell. Keep #58, #59 and additional standalone content paused. Gemini delivers independent tested patches. Astra owns integration and deployment. Check actual issue and Drive status before assigning more work.

## Bellstone Watch · town playtest · 16 December 2026

The owner requested integration of the four new Neon packages, publication to the existing private V3 Site and a stop. The new `?mission=bellstone` game uses ward occupation, visible group assignments, the combined Marine and Mongol models, and Bellstone landmarks. [Playtest notes and earlier controls](content/scenarios/bellstone/README.md) include the reproducible `pnpm v3:town` measurements. The top menu also includes Stonebridge Fair, North Market and the original district comparisons. The optional flight overlay gets source and timing data from the regular Worker. Use `node tools/v3-panel/town-watch-smoke.mjs --webkit` after building the candidate. The game remains fictional. Physical phone checks and broader balance are open.

## Bellstone Watch · 16 December 2026 · reference games

The owner requested more Gemini work, including a Marine platoon, a Mongol mounted host and a playable defense map. [#38](https://github.com/edvaisman/BattleLab/issues/38) orders #39–45. Astra's [reference pack](content/scenarios/bellstone/README.md) uses stock assets and unchanged command rules from 3.11. It can be imported into the current playtest. The handoffs for the remaining #30 items and the #26 foot guard arrived separately. Keep [#31](https://github.com/edvaisman/BattleLab/issues/31) open pending the independent movement report. The Siege blocker #25 remains open.

Use `pnpm v3:bellstone --out /tmp/bellstone --study` to generate 21 imports and the 27-run comparison. The [study guide](content/scenarios/bellstone/README.md) covers the optional recorded map and local browser test. The new [content queue](https://github.com/edvaisman/BattleLab/issues/47) follows Bellstone. Keep the parallel #46 implementation on its dedicated branch. The V1, V2.1 and published V3 builds are unchanged.

## Bellstone cast, towns and transport · 16 December 2026

The district shuttle and wagon arrived as the complete ordered #32 pair. All three #34 branches and #39 are stacked on the #53 review. Use `?mission=relay&opponent=peer&engine=command&cast=marine_platoon` or Mission → Modern infantry appearance. The preference is local to the viewer. The saved [peer game](content/scenarios/neon/marine_platoon_peer.battlelab.json) also works with stock models. The render-only toggle, reset, import and ordinary Worker ran in headless Chromium and WebKit. Physical phone and GPU review remain open. Keep these patches separate from the AI assignment in #54.

## Incoming art and era games · 16 December 2026 · review only

This draft sits on the #37 ground-art review at e38daba. The #26 guard, #30 river, woodland and standard kits and #33 era packs are staged together. Keep the three-way terrain hook on a single mission-art switch. The V2 fallback must continue to use the old scene. The four [era games and company files](content/scenarios/neon/README.md) work independently on stock 3.11. Delivery 2 of #32 references a missing first patch and stays separate.

Typecheck, both builds, 29 registry entries and 378 tests passed locally. After a candidate build run `node tools/v3-panel/neon-packs-smoke.mjs --webkit` for the two browser checks. Set `CHROMIUM_PATH` and `WEBKIT_PATH` if using installed binaries. Both engines loaded the foot guard, Ridge, Three Crossings and all four era games in an emulated phone viewport. No physical-device result or publication. Leave #31 and #46 on their separate workstreams.

## Ground art review · #29 · 15 December 2026

The isolated review branch adds [Gemini Neon’s V3 ground art](packages/renderer/src/GroundSurfaceKit.ts) over the published 3.11 source and handover. The three generated 256 × 256 textures use 786,432 bytes of base pixel data before mipmaps. The shader uses the existing terrain mesh. Check [surface tests](tests/neon-ground-art.test.ts), the standard and V3 builds, and the owner’s phone view before final acceptance. The shared engine, release and private deployment are unchanged. Keep #26, #27 and the earlier attribution records when integrating.

## Command playtest 3.11 · 15 December 2026 · paused for the night

The owner requested publication of the checkpoint on the existing private Sites playtest. The service confirmed the update from 9385cc1 on PR #21. The public V2.1 release and Pages are unchanged. The root opens Ridge. Use `?mission=siege_10k&engine=command#setup=7` for the original 10,000-person Siege roster. Older setup imports may still select the marker fixture. Check Mission → Setup → Rules.

- [Measured behavior and replay commands](benchmarks/v3/diagnostics/coordination/README.md) cover the original game, reduced and clear controls, Crossroads, Ridge and both fixed-forty cases. The entrance is occupied at opening, both visiting columns now participate and support groups no longer lead the waiting line. The occupied case still has zero inner visits. Follow up on the large west/east disparity, the reduced lateral spread and the mixed Ridge imbalance. Keep [#25](https://github.com/edvaisman/BattleLab/issues/25) open. Do not resume development until the owner asks.
- Integrated the #27 market kit and #26 medieval archer. Gemini Neon has [a playable art queue](https://github.com/edvaisman/BattleLab/issues/30) starting with #29, plus [a read-only movement review](https://github.com/edvaisman/BattleLab/issues/31). Antigravity continues #26. Astra owns gameplay changes, review, integration and publication.
- The local suite passed. The managed preview relay was unavailable. No physical-device or embedded-launch claim. Keep previous snapshots, V1 and the production release intact.

## Earlier command trial · private preview · 15 December 2026

The owner authorized one hour of development and a temporary preview only. Keep the existing release, Pages and Sites snapshot unchanged. Source `6657249` on `feat/astra-v3` runs the first end-to-end trial with rules 3.10. [Read the observed decisions, paired controls and limitations](benchmarks/v3/diagnostics/command/README.md) alongside the [owner checkpoint](docs/plans/v3-behavior-priorities.md). P0 remains open for review.

- Open `?mission=ridge&outriders=1&engine=command`, `?mission=relay&engine=command`, `?mission=relay&opponent=peer&engine=command` or `?mission=siege_10k&engine=command#setup=7`. For an imported V3 setup, select Mission → Setup → Rules → Command trial and apply. Use the existing Groups page to vary drill or protection before starting.
- `pnpm v3:command --case mixed --verify` checks observed physical contact, actual pressure reports, arrival and a handover. The command world uses a separate capability resolver and short movement legs. Existing Yuka marker cases remain regression controls. Their success does not qualify the command trial.
- The most important counterexamples remain a 13 to 715 loss disparity on the mixed ridge, a very large stationary advantage in the peer control and long periods with no usable shot for a visitor in the owner's Siege. Diagnose access to useful positions, coverage and action opportunity across layouts before tuning outcomes. Commander behavior, blocked escapes, physical front coverage, historical plausibility and device play need further review. Keep the 10,000-member evidence as a transfer case.

## Earlier marker playtest · 15 December 2026

Work is isolated on `feat/astra-v3`. Read the [browser decision](docs/architecture/v3-foundation-decision.md), [owner export finding](https://github.com/edvaisman/BattleLab/blob/714a2bd/docs/architecture/v3-browser-ai-direction.md), [engine comparison](https://github.com/edvaisman/BattleLab/pull/20), [measurement protocol](benchmarks/v3/protocol.md) and [diagnostics](benchmarks/v3/diagnostics/assembly/README.md). Preserve the release handover and unresolved V2.1 owner gates below.

- **Rule 9** was the preceding browser playtest. Open `?mission=siege_10k#setup=7` for the eight-minute public roster matching the owner's export. The fragment identifies the setup revision. Simulation runs under the current rules. Mission → Groups reports formation width, changes in width, the queue point, entrance lane and assigned post when applicable.
- The [spacing comparison](benchmarks/v3/diagnostics/space/README.md) follows the [individual assignments](benchmarks/v3/diagnostics/intent/review/README.md) from fbe34e4 on PR #24. Keep the two wings on their own sides of a wide entrance. Account for extra rows when narrowing. The group in front can keep moving toward its post to make room for the group behind. Player orders take precedence. The next investigation should separate late gaps within a single group from competition with its neighbors. Preserve the drop in inner visits on the original setup and the increase in garrison crowding in the report.
- The [individual review for rule 9](benchmarks/v3/diagnostics/space/README.md#who-occupied-a-returning-members-place) includes 34 visiting regroup endings and the first two minutes for each vanguard. In four reserved pairs the contested share fell from 14.29% to 7.13%. Track the early same-group gaps and the extra crowding for the garrison separately. In the extended departure control, 500 of 500 finished after the wide groups gained temporary access to the center lane. Retain the failed first test and both normal and extended clocks.
- The owner requested a persistent private Sites snapshot of this playtest. Keep its deployment record on PR #21. The game runs in the browser. The public release stays on V2.1.
- Use `pnpm v3:behavior` for the live 9,600-tick check in `pnpm v3:verify`. For the independent browser check run `pnpm v3:build` and `node --import tsx tools/v3-panel/continuation.mjs`. The [rule 8 comparison](benchmarks/v3/diagnostics/intent/README.md) retains the older screenshot timings. Keep the longer commander game as a separate control.
- `pnpm v3:build` and `pnpm preview` open the playtest. `pnpm v3:smoke` checks that build. The standard build defaults to V2.1. Test the candidate only with scripts. Use the temporary private HTTPS preview for hands-on owner testing. Hold releases, main merges and Sites publication.
- The local CPU Worker uses 20 Hz game time, Yuka, a group observation and order validator, shared movement, bounded route work, explicit objectives and ordinary WebGL2. Antigravity's #17, #18 and #19 were integrated into this branch. Gemini Neon's offline gait measurements are on PR #23, separate from playback. Its next audit in #22 uses the pinned rule 7 baseline. Preserve asset provenance. No trained network, hosted decision service or remote authority is required.
- Use `?mission=grand#styles=Daring.Cautious.4` for the 10k comparison. Choose Mission, select a group and expand Formation positions. Return to Latest before resuming to keep future orders. Mission → Save offers setup and order text, an inspection report, a local resume checkpoint, and a standalone recorded viewer. Earlier setup exports remain available without installing an incompatible checkpoint.
- `pnpm v3:verify` rechecks the public save corpus and [paired controls](benchmarks/v3/court/README.md). `pnpm v3:inspect --out test-results/contrasts.json --check --html test-results/contrasts.html` runs the audited 10k diagnostic and repeats from a live regroup. Create the output parent directory first. `pnpm v3:cases --series family --out test-results/family` records the deployment families. Use a clean, pinned checkout for each suite and preserve old observations.
- Core rule 7 uses the closed-loop measurement on actual occupied places. The alternative offset of the destination at a banner was rejected on the stated criterion. Retain the saturated court result and investigate crowded, unresolved recovery. Draws at a horizon, missing triggers, occupied routes and untested cells must stay visible. Keep V2.1 and native benchmark sampling separate.
- The [rule 7 results](benchmarks/v3/playtest/README.md) include automated Chromium and WebKit tests, Worker recovery and nine fresh-world repeats. [Synchronized recording instructions](benchmarks/v3/diagnostics/assembly/README.md#matching-the-two-game-clocks) include the new viewer and bounds for quantized observations. Keep the gate timing result separate from victory rates.
- In the 10k diagnostic, the two visiting vanguards accounted for 30 of 52 timeouts. A guide close to the occupied center can still leave many people far from their places. Measure the end of a regroup as well as whether it holds while moving again. Keep individual travel, movement of requested places, neighboring groups and slot ownership separate. No in-game controller may read the offline observer.
- Device performance and visuals, full trial panels, external composition holdout and release review remain open. Read the [scenario suite](https://github.com/edvaisman/BattleLab/blob/714a2bd/docs/research/v3-scenario-suite.md) before claiming a family is qualified. Game markers, movement state and transport roles are abstractions. No historical outcome calibration or hardware throughput is implied by the fixture counts.

## Production baseline

Updated 2026-12-15 for Astra V2.1, built on [V2.0 PR #11](https://github.com/edvaisman/BattleLab/pull/11). Read the [independent audit](docs/reviews/v1-audit-v2-plan.md) and [gate issue #10](https://github.com/edvaisman/BattleLab/issues/10). The [V1 tag](https://github.com/edvaisman/BattleLab/releases/tag/v1.0.0) and its [original handover](https://github.com/edvaisman/BattleLab/blob/v1.0.0/HANDOVER.md) remain available. Verify the current [Pages deployment](https://edvaisman.github.io/BattleLab/) against the [workflow](https://github.com/edvaisman/BattleLab/actions/workflows/ci.yml) before reporting release status.

## V2.1 gameplay and review

V2.1 was developed on `feat/astra-v2.1`. Commit b058be8 encloses the hilltop and adds the Grand Siege. The [measurements](benchmarks/v2.1.md) separate the old open-wall checkpoint from the enclosed-map results.

- The 30 segments share IDs, orientations and hit points across collision, navigation, Worker, renderer and minimap. Gate 4 is at the front. A single wall on other terrain retains the original nine segments. All IDs must fit the 32-bit breach mask. Group movement queues at the open sections and uses the shared grid at sides, rear and rivers. The renderer batches intact geometry and rubble separately.
- Selecting the fortress in the terrain editor suggests a siege roster. Generating applies it. Import, reset and further slider changes preserve existing armies. The standard siege has 2,030 individuals. Grand Siege has 5,000 per side. Siege groups stop after two openings, then fall back if their army has no field formations left. Without an active siege group with ammunition, the approach is a capture zone. Gate HP stores progress, also restored on seek.
- The local automated replay of the imported setup at b058be8 ended at tick 6,940, with a partial fingerprint of `1c758b6b`. Review to the oldest available interval and back reproduced the result. Recheck in a new build before comparing fingerprints. A fresh import never applies the generated roster.
- PR #12 adds two further regressions for Daring versus Cautious with the default simulation and terrain seeds. The last mobile group on each side can use the full open span once it has no other mobile allies. Otherwise the two survivors can indefinitely follow separate queues past one another. Keep the line-clearance test and regular collision in place.

The priority was a 20-minute run of Clash of Empires on a large hilltop map. The [reproduction and measurements](benchmarks/v2.1.md) include a fixture assembled from the built-in preset and terrain parameters. The original save stays private. Commit 88490af captures the failure before movement changed. Commit 4b26fbb implements the core replacement and 3e72bf3 adds the full battles to CI. The [V2.0 release](https://github.com/edvaisman/BattleLab/releases/tag/v2.0.0) preserves earlier movement and outcomes.

- `FormationMovement` chooses group objectives every five ticks using the deployed team axis, assignment counts and commitment to the current objective. Nearby contact can interrupt an order. All formations publish their current counts and morale before transitions. Individuals pursue only within reach of their places.
- Integration and turns use 20 Hz. A narrower frontage scales existing offsets. Rectangular formations can replace a loss with a neighbour one rank behind in the same file once per second. The rear follows the last crossing even after the guide clears it. Where the river and curtain wall overlap, ranks share an A* route. Checkpoints include its cell list, cursor and decisions. Placement bounds leave turning room. Authored coordinates survive export.
- A group in retreat heads toward a shared rally area. It can rally twice after a 12-second lock, with three seconds to regroup. A shattered group that reaches the rally area leaves once it has been retreating for eight seconds. Otherwise it leaves after 36 seconds of retreat. `WITHDRAWN` is alive, absent from the field, excluded from combat, drawing and casualties, and counted in exports. A stationary 90-second impasse produces a draw. The hilltop blocks all four sides until a passage opens.
- Live Stats has persistent selectable rows. The minimap indicates the next waypoint. The HUD balance and population curves count fighters and groups falling back. JSON and CSV also include survivors who withdrew. V2.1 CPU changes intentionally affect all runs, including those with Original generals.
- Optional `commanders.version = 1` and formation pins preserve the underlying scenario. Original keeps an army’s authored opening. The briefing derives orders from the accepted deployment and reports placement constraints. Its strength bar weights base HP by headcount. Each side can change one order after a five-second assessment with a ten-second cooldown and a three-entry history.
- Display interpolation separates the two most recent presentations from the solver clock. Tests use production Worker playback and actual WebGL transforms. Top-down haze and ground contrast vary with altitude. Eight historical and two fictional modern model kits load by scenario. See the [asset pipeline](tools/asset-import/0ad/README.md).

## V2.0 foundation

| Area | Implementation and evidence |
|---|---|
| [#10](https://github.com/edvaisman/BattleLab/issues/10) | c4e900e and a48b021 reproduced destructive rewind, incorrect counters and malformed schema acceptance. Tests now cover checkpoint replay, restored settings, full-state digest, allocation ceilings, branch semantics and UI import rejection. Pages depends on verification of the same build artifact. |
| [#1](https://github.com/edvaisman/BattleLab/issues/1) | df6bb66, 8d01401 and 0967e8c implement Worker-owned clock, bounded history and buffer transfer, a local CPU fallback and row occupancy acceleration. [Measurements and methodology](benchmarks/v2.md) include 10k, 20k and 30k contact. |
| [#3](https://github.com/edvaisman/BattleLab/issues/3) and [#4](https://github.com/edvaisman/BattleLab/issues/4) | 455e096, 1da854a and 219f836 add four licensed kits, measured mesh reductions, camera culling and GPU motion playback. [Conversion](tools/asset-import/0ad/README.md) and [attribution](ATTRIBUTIONS.md) explain the pinned inputs and redistribution terms. |
| [#5](https://github.com/edvaisman/BattleLab/issues/5) and [#6](https://github.com/edvaisman/BattleLab/issues/6) | fb4050b adds six CC0 clips and gesture-gated Web Audio with 12 voices including ambience. The design library saves up to 64 templates and applies a role, faction, layout or all three without changing the selected formation ID or location. |
| [#7](https://github.com/edvaisman/BattleLab/issues/7) | b72d69c adds cached 2 m A*, exact distance to obstacle cell centers and adaptive column counts. The grid is rebuilt lazily after wall opening or restore. The tests cover blocked starts and goals, corner cutting, narrow passages, river crossings and dynamic breaches. |

## Operating details

- Main owns a display copy of the world. Only the Worker or its local fallback advances it. Two transferable buffers provide backpressure. Each pose and inspector record takes 44 bytes per agent. The renderer uses 16-byte poses plus animation and tint attributes. The Engine tab shows the populated binary payload and delivery delay. It excludes object metadata and unused buffer capacity.
- Clock debt is capped at 250 ms of simulated time. The Engine tab distinguishes retained backlog from discarded wall time. Hidden tabs pause. A Worker failure resets to local mode and displays a notice. The idle redraw cap applies when the camera and tick are stationary.
- World checkpoints are spaced 40 ticks apart with a 16 MiB budget at viewport widths up to 800 pixels, otherwise 32 MiB. Review replays at most 39 ticks from a regular checkpoint. Play and Step fork from the displayed tick. Reset unlocks setup. The timeline minimum advances as older checkpoints are evicted.
- Full regression digests include authoritative arrays, active projectiles, scenario inputs, current settings, runtime formations, RNG and walls. Derived caches and transient event delivery are excluded. Comparisons assume the same build and runtime. The HUD retains the partial V1 fingerprint. Individual interactions remain sequential. Small symmetric fixtures show order sensitivity.
- The content JSON drives runtime catalogs. V1 files load under strict validation, including both armies, 80 formations, 30k total agents, 4,000 per formation and 40 per siege formation. Files are capped at 256 KiB. V2 adds optional visual model, spacing and game pace. The library format is separately versioned. No scripts are loaded.
- The art path uses imported glTF morph positions baked to a half-float texture per model and detail tier. Eight frames per clip allow constant-size playback for arbitrary crowd sizes. This avoids a per-agent playback texture. It trades full skeletal blending for compact sampled poses. V1 models cover other roles and failures. For tiny silhouettes, 0578243 renders a view atlas on the GPU from each model, including procedural roles. Only two triangles remain per distant instance. A single atlas has 512 tiles at 24 × 24 pixels, with eight azimuths, four elevations and four samples per clip. Color and lighting are simplified at that distance. The caches regenerate after context loss. Commit 350c195 matches foot phase to 1.65 m per stride, as measured from the baked clips, and blends clip transitions over 150 ms in the display copy. Mobile and Balanced start with shadows off.

## Verification and limits

Use the [README commands](README.md#build-and-verify) with Node 24 and pnpm 11.25.0. The test suite includes 122 Vitest cases. Asset validation covers 19 registrations. Each CI run verifies the standard siege, Grand Siege, 10k hilltop, river and commander fixtures for up to 24,000 ticks apiece. Playwright exercises the production subpath, Worker and local modes, export/import, an invalid file, timeline review and branching, graphics controls, audio, library, context recovery, viewport sizes and a 10k software-rendered sample. The GitHub Actions measurements artifact contains JSON and scripted captures. The isolated fallback check covers unavailable WebGL 2, a failed Worker startup, unreadable GLBs and touch controls. Scheduled or manual runs also exercise 10k contact, six resets and a complete hilltop battle with `BATTLELAB_SOAK=1`. Automated tests are the agent's browser boundary.

Owner visual and hardware GPU checks remain open. Inspect close motion, feet, accessories during falls, team tints, shadow and detail transitions, sound balance and phone layout. Normals at reduced detail use the base pose. The CPU target is 10k on the measured machine. The 30k runs include stalls. The renderer needs WebGL 2. Navigation currently uses generated terrain obstacles and synchronous cached searches. A freeform fortress editor and incremental time-sliced searches remain outside this implementation. Historical outcomes have no empirical calibration. Keep V3 compute and V4 aggregation separate.

Coordinate with concurrent work by fetching main and checking branches and PRs before integration. Preserve the V1 tag. Archive the branch checks and deployed URL on #10.

## Mounted art pack (V3 preparation)

Branch `feat/antigravity-mounted-pack` ([#13](https://github.com/edvaisman/BattleLab/issues/13)) adds a self-contained, rigged glTF 2.0 mounted pack under [assets/packs/mounted-v3](assets/packs/mounted-v3/) (`outrider.glb` and `warden.glb`, `2,194,755` bytes total including manifest, provenance and CC-BY-SA-3.0 notice; no runtime roster integration). Both variants share the pinned 0 A.D. horse/rider rig converted to Y-up, +Z forward metres with named hoof (`hoof_fl`, `hoof_fr`, `hoof_bl`, `hoof_br`) and seat (`saddle_seat` -> `rider_root` -> `rider_seat`) sockets, five clips (`idle`, `walk`, `trot`, `gallop`, non-looped `settle`) and three geometry tiers (`LOD0`/`LOD1`/`LOD2`). Reproducible conversion, local double-build verification and optional scripted contact-sheet rendering live under [tools/asset-import/mounted-v3](tools/asset-import/mounted-v3/README.md). Offline Vitest coverage in [tests/mounted-pack.test.ts](tests/mounted-pack.test.ts) validates structure, team masks, silhouettes, animated motion tolerances at keys and midpoints, and negative broken fixtures. Hands-on owner visual assessment of close motion, silhouette readability and hardware GPU rendering remains open.

## Fortress art kit (V3 preparation)

Branch `feat/antigravity-fortress-art` (Refs #14) delivers a standalone MIT-licensed modular stone fortress glTF 2.0 pack under [`assets/packs/fortress-v3/`](assets/packs/fortress-v3/manifest.json) (`466,430` B total: `fortress_kit.glb`, `manifest.json`, `LICENSE.txt`), deterministic generator and pure assembly helper under [`tools/asset-import/fortress-v3/`](tools/asset-import/fortress-v3/README.md), and offline geometry/state-transition regression checks in [`tests/fortress-art.test.ts`](tests/fortress-art.test.ts). Runtime integration into `packages/renderer` and V3 engine selection remain with Astra; hands-on visual sign-off against live terrain lighting and crowds remains with the owner.

## Public scenario compatibility corpus (V3 preparation)

Branch `feat/antigravity-save-corpus` (Refs #15) adds a permanent offline save-compatibility corpus under [`tests/fixtures/scenario-compat/`](tests/fixtures/scenario-compat/manifest.json) preserving all 21 public release identities across `v1.0.0`, `v2.0.0`, and `v2.1.0` (`11` unique byte blobs) plus `5` original valid fixtures, `10` focused invalid fixtures, and `6` in-memory limit cases. Engine-agnostic comparison tools, a clean git-tag collector, and an optional standalone Playwright subpath re-export check live under [`tools/scenario-compat/`](tools/scenario-compat/README.md), with offline regression checks in [`tests/scenario-compat.test.ts`](tests/scenario-compat.test.ts). File round trips verify preservation of authored choices and documented defaults only; they do not establish identical gameplay across engine versions.

## District buildings · #27

Gemini Neon’s market kit is integrated in MissionView. The two instanced variants share a material. Empty maps allocate no building geometry or textures. Check geometry, deterministic placement, fallback and disposal with `pnpm exec vitest run tests/neon-market-buildings.test.ts tests/v3-view.test.ts`. Ground art proceeds separately in #29. Physical device review remains with the owner.

## Medieval archer · #26

The selectable CC BY-SA 3.0 kit and [version 1 design](content/designs/medieval-archer.battlelab-designs.json) are integrated. The High Medieval faction uses this appearance for standard archers. Explicit overrides, Han archers and the procedural fallback retain their own paths. The art uses the existing gameplay role. Rebuild from the two shipped inputs with `python tools/asset-import/0ad/medieval_archer.py`. The isolated offline rebuild matched all 1,376,716 bytes with NumPy 2.3.5 and Pillow 13.0.0.

## Medieval foot guard · #26

The selectable CC BY-SA 3.0 kit and [version 1 design](content/designs/medieval-foot-guard.battlelab-designs.json) are integrated. The High Medieval faction uses `medieval_foot_guard` for melee and polearm infantry alongside `medieval_archer` for archers, while Early Norse retains the `medieval` shieldwall kit. Explicit overrides, prior saves, and the procedural fallback retain their own paths, with zero gameplay changes. Rebuild from the shipped `medieval.glb` input with `python3 tools/asset-import/0ad/medieval_foot_guard.py`; consecutive rebuilds match all 1,213,308 bytes (`sha256: 40b4a5aa96d849ba0da9beaf4d5ffdb7bd27f8638148cf3d2c8e9ba8ffd465a7`).
