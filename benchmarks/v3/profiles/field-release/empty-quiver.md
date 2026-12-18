# When archers run out of arrows

Gemini Neon traced an unexpected advance in Balanced versus Disciplined on The Contested Ridge. At 170.2 seconds, 104 archers in the Balanced army had no arrows left. Their support assignment still pointed ahead of them. The order to make room put their destination 24 metres closer to the opposing shield line. The archers followed it.

[The ordinary game](https://battlelab-v3-playtest.edvaisman.chatgpt.site/?field=profiles-v8&contest=points&mission=v3_contested_ridge&seed=18100000&generals=balanced-v1.disciplined-v1&view=map&group=side0_5) reproduces the problem on the private playtest. Press **Start** and follow the selected archers from 170 seconds. This experiment is off in the published game.

## What changed in the experiment

Gemini's rule keeps a formation’s destination on its current line if an instruction to clear space would advance it. Retreats and sideways orders still work. Astra confined the test to bow formations, left support weapons and mounted archers alone, and put the switch on each test simulation. Saved scenarios and browser links cannot turn it on. The experiment changes no equipment, sight, damage, score or command authority.

## Three continuations

The [comparison](../../../../tools/profiles/empty-quiver.ts) restores tick 3404. The unchanged control matches uninterrupted play through the final state. Both Generals' decisions, every commander's assignment and the other formations' movement targets match at tick 3405. Only the archers' destination changes. One experiment keeps that new destination for one review and then resumes with the ordinary planner. The other keeps the rule active on subsequent reviews.

| Run | Archers alive at the finish | Balanced army | Disciplined army | Finish |
| --- | ---: | ---: | ---: | ---: |
| Ordinary orders | 30 | 504 | 748 | 263.2 s |
| One corrected review | 26 | 535 | 750 | 264.9 s |
| Correction stays active | 101 | 592 | 790 | 262.8 s |

Disciplined wins all three with the same control totals, 190 and 2,400 ticks. The new destination changes movement before it changes losses. After half a second, the mean separation along the direction of advance passes one metre. The first difference in the archer count occurs 3.8 seconds after the changed order. After 25 seconds, 57 of the original group are alive in ordinary play and 104 in the continuing experiment. Movement comparisons follow the same people alive in both worlds.

The ordinary planner restores the old destination only half a second after the single correction, at tick 3415. At the earliest finish, 262.8 seconds, the formation has 30, 26 and 101 survivors in the same order as the table. The difference still appears when the clocks match. The continuing rule applies to both armies, so the full battle outcome also includes any later changes to other archers.

## Swap the Generals

On the same ground with Disciplined starting on the first side, the first affected group has no arrows left when it gets a different destination at 146 seconds. At the ordinary finish, 307.45 seconds, that group has 91 survivors under the ordinary rule and 106 with the change. The four foot archer formations together have 315 and 462 survivors respectively. At that moment the Disciplined army as a whole is worse off, with 682 people alive compared with 743. Balanced has 677 compared with 514.

Disciplined wins the ordinary game by 2,400 to 834 control ticks. The experimental game lasts until the 420-second limit and Balanced wins by 2,084 to 1,254. Only 72 people in the first affected formation make it to that later finish. Comparing 91 with 72 alone would miss the extra 112.55 seconds of fighting.

[The follow-up](../archer-study/ridge.md) separates the value of holding ground from the cost of blocking an order. By the original finish, Balanced already leads in the changed game. Letting only Wellington’s left archers act on their 20-second advance at 296 seconds changes the outcome again. Compare the orders, casualties and control. Either General can legitimately win.

## Reproduce

Gemini Neon supplied `e454ef0` on `ec936d0`. Astra imported the original files, isolated the switch per simulation, narrowed the check to foot archers and added these [measurements](empty-quiver.json). Both ordinary results match the final digests in the [field comparison](league-v8.json).

```sh
pnpm test tests/neon-empty-quiver-clear.test.ts
node --import tsx tools/profiles/empty-quiver.ts > /tmp/battlelab-quiver.json
diff -u benchmarks/v3/profiles/field-release/empty-quiver.json /tmp/battlelab-quiver.json
node tools/profiles/field-release.mjs
```
