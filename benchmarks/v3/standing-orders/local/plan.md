# When the General cannot send help

The first 44 completed starts in the [standing-order study](../plan.md) had fresh pressure reports on all 44. Only 15 allowed a reinforcement. One was already in the General's plan. When a player cares about a threatened command they may prefer an immediate local response to waiting. We will test that permission as an explicit option. The standard instruction stays unchanged.

## One decision and two permissible responses

The player keeps the ordinary reviewed plan. On subsequent reviews the same trained General receives only its normal information. Use the existing freshness, assignment, expiry, side, lock and availability rules. Consider the newest eligible observation first, then the existing deterministic tie breakers. At each actual General decision look for a legal reinforcing transfer to **any** matching command before considering an alternative. Prefer the trained choice among matching options, otherwise the highest model score with menu order resolving ties.

If all matching reinforcements are unavailable and the player has granted permission, find the first matching report whose command has a legal Protect or Press without any transfer. The trained General chooses between those as above. Commanders then choose their own tactics and issue the accepted assignments. This consumes the single instruction, including when the General independently agreed. It can forgo a later reinforcement. With no legal match, continue watching. No extra review, supply, sight, personnel or budget. No change to the normal policy's recurrent update.

## Fixed fresh test

Keep the trained plan at the first available review at or after 46 seconds. Ask for reinforcement in response to a fresh pressure report from any command over the next 60 seconds. Use the released pair under profiles-v8 and both seats of each seed. In order use Contested Ridge, Wooded Valley, Open Steppe and Mixed Crossing, each against Daring then Balanced. Use 62,000,000 plus 10,000 times the field index plus 1,000 times the opponent index, starting from zero. Add offsets 0 to 3. There are 64 starts in 32 matched pairs. Keep games ending before a decision. Do not tune on them.

Use the actual private exercise. First compare the strict instruction to no instruction. Separately compare the added permission to no instruction from the identical restored review. Demand identical full ordinary replays, including opposing orders and final outcomes. Thus each of the 64 starts contributes three conditions and a duplicate untreated control. The two runs must have the same information and accepted orders up to intervention, including the simultaneous opponent orders. When a transfer is immediately available on the same signal, or when no local response is selected, the two instruction branches must agree exactly. Retain failures, agreement, unavailable actions and expiration.

## Measurement

The primary outcome is whether the instruction changed **accepted work for the reporting command at the response**. Compare its accepted formation assignments to the simultaneous untreated review. Include omissions as well as additions and changes in method, task, position or partner. Count no response, agreement, or identical local work as zero. Use all 64 starts and report the paired difference between permission and strict transfer, both directions, and a central 95% interval from 10,000 bootstrap draws using Python `Random(62000)` over whole seed pairs within field and opponent.

Independently count additions or changed assignments actually received, omissions, subsequent movement of those formations in sampled frames, changes to the opponent's orders, the number of later transfers lost by acting early, and how often each legal local directive was used. Following through on a directive is different from having a favorable effect. Compare official scores with wins worth one and draws half, deaths, withdrawals and control seconds. Report by field, opponent and seat. Preserve a success and failure if available. The player controls whether to enable the option regardless of the measured win rate.
