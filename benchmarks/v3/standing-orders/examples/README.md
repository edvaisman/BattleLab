# Why an order can matter even if a formation never arrives

[Try it at the command desk](https://battlelab-v3-playtest.edvaisman.chatgpt.site/desk.html) · [Give a standing order](../../../../tools/field-lessons/desk/standing.md) · [Independent trial plan](../plan.md)

These are two chosen teaching positions. Both use Vermilion on Contested Ridge, seed 19,000,000, with the original instructions retained at 46 seconds. No future outcomes enter a decision.

## One order at 51 seconds against Daring

To test these choices by hand, leave **Protect right** selected, advance **5 seconds** and send. At 0:51 pick a General order, then a commander's response if offered. Finish the battle. The table uses all ten legal combinations at this review. Only one commander had alternatives at a time. The simulation handles all later decisions. The opposing orders at this review were identical in all ten runs.

| General | Commander | Work accepted | Final points | Our casualties | First different enemy work¹ |
|---|---|---|---:|---:|---:|
| Protect center | [Hold near edge](menu/protect-near.json) | Two brace | 0–120 | 809 | — |
| Protect center | [Spread out](menu/protect-spread.json) | Two brace, wider | 120–101 | 894 | 1:36 |
| Reinforce left | [Combine arms](menu/reinforce-combine.json) | One braces | 120–107 | 762 | 1:31 |
| Reinforce left | [Place arrivals](menu/reinforce-deploy.json) | One advances | 120–116 | 811 | 1:21 |
| Reinforce left | [Hold near edge](menu/reinforce-near.json) | One braces | 120–107 | 762 | 1:31 |
| Reinforce left | [Drive forward](menu/reinforce-drive.json) | One advances | 120–95 | 783 | 1:21 |
| Reinforce left | [Spread out](menu/reinforce-spread.json) | One sweeps | 0–120 | 531 | 1:31 |
| Keep orders | [Carry on](menu/continue-continue.json) | No new order | 120–113 | 805 | 1:01 |
| Press center | [Spread out](menu/press-spread.json) | Two sweep | 120–89 | 790 | 1:31 |
| Press center | [Drive forward](menu/press-drive.json) | Two advance | 120–106 | 735 | 1:31 |

¹ Compared with the first row. All ten games ended at the control target. Points are whole seconds, truncated as in the player. Earlier losses can show fewer casualties simply because fighting ends sooner. Nothing here ranks the ten tactics on new battles.

* Holding the center and spreading out won despite 85 extra losses. Both formations still braced. Only their posted x-coordinates changed at this review, by about four metres apiece. They never reached the posts within 12 m. No extra firepower, reports or command budget were needed.
* With the left reinforced, the sweep lost in 161.5 seconds. The bracing formation won in 296.05 seconds. The sweep also links to a partner and changes the intended position. The difference belongs to the whole commander's choice.
* The default standing order reproduces the third row. [With it](trace/daring-v1-with.json) the Center Spears moved 13.1 m over 13.6 seconds. At their nearest they were 30.5 m from their new post. They were already fighting in the circle. [Without it](trace/daring-v1-without.json) both the Center Spears and the Reserve Spears got new orders. Changing a transfer and withholding a reserve's assignment together cannot establish the causal effect of either alone.

## The missing support shots against Balanced

[Open the same map against Balanced](https://battlelab-v3-playtest.edvaisman.chatgpt.site/desk.html?field=v3_contested_ridge&side=0&start=920&seed=19000000&rival=balanced-v1). Set the standing order to reinforce the **Right** on pressure. A legal match first becomes available at 1:26.

| Left Outriders over the next 20 seconds | [With](trace/balanced-v1-with.json) | [Without](trace/balanced-v1-without.json) |
|---|---:|---:|
| Command | Right | Left |
| Time repositioning | 20 s | 20 s |
| Distance traveled | 25.0 m | 27.8 m |
| Nearest to post | 87.7 m | 43.9 m |
| Shots fired | 303 | 324 |
| Shots aimed near a partner under pressure | 0 | 51 |
| People still in formation, of 87 | 86 | 85 |
| Average inside the objective | 30.1 | 32.1 |
| Army casualties at the end | 616 | 613 |

Both battles were lost 0–120. Shots are counted at launch. The [existing combat counter](../../../../packages/simulation-core/src/v3/combat.ts) checks for an active linked partner under pressure and an aim point near them. The support count does not say how many arrows landed or how many people were saved. The transfer also changed who was linked.

## Checks

[Direct menu replay](../../../../tools/field-lessons/desk/standing-menu.ts) uses the player adapter. [Independent uninterrupted runs](../../../../tools/field-lessons/desk/standing-trace.ts) start at tick zero. Each includes a digest before intervention, the dispatch and receipt, assigned work, and actual movement and combat through each formation's own interruption. The player compares through the **earlier** interruption, up to 20 seconds, so the two observation windows match. Full paths remain in the evidence.

```sh
python3 -B tools/field-lessons/desk/test_standing.py
node --import tsx tools/field-lessons/desk/standing-menu.ts benchmarks/v3/standing-orders/examples/menu
node --import tsx tools/field-lessons/desk/standing-trace.ts benchmarks/v3/standing-orders/examples/trace
node --import tsx tools/field-lessons/desk/standing-check.ts
```

Each replay command compares existing files byte for byte. Use an empty directory to make a separate copy.
