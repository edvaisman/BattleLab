# Why the winner changed on The Contested Ridge

[Open the original battle on the private playtest](https://battlelab-v3-playtest.edvaisman.chatgpt.site/?field=profiles-v8&contest=points&mission=v3_contested_ridge&seed=18100000&generals=disciplined-v1.balanced-v1&view=map&group=side0_5). Wellington is the alias for Disciplined. [Play both movement rules](https://battlelab-v3-playtest.edvaisman.chatgpt.site/archers.html) in an isolated comparison. The single-order interventions remain offline. The command below builds a comparison you can play, pause and inspect locally.

**Wellington won the original battle 120–41. Balanced won 104–62 with the new rule.** Holding back saved archers who could still hold ground. But it also stopped a fresh order to take ground. Letting one formation carry out one 20-second order, with everything else free to react, gave Wellington a 116–84 win. The test measures whether commands reach the field. Restoring a particular winner is not a success criterion.

## How the armies got there

At **146 seconds**, Wellington’s right archers had spent their arrows. All 106 stood in the objective. The center was told to press. The usual instruction to clear space aimed about 52 metres ahead of them. Gemini’s correction kept the archers on their line while still allowing sideways motion and retreat.

At **183.1 seconds**, the two versions first awarded control differently. In the original battle, Wellington had 794 people inside to Balanced’s 721, enough for the required lead of more than 10%. With the rule active it was 791 to 753. Neither side earned that tick. Both counts passed the minimum for contesting the circle.

At **186 seconds**, Balanced answered the opposing claim in the original game with a center push. Under the new rule, Balanced kept its assignments at that review and pressed at **196 seconds**. The field reports observed at 183.7 seconds had arrived at 185 seconds. The [record](exchange.jsonl) also includes the General's decision without that sight report. At 186 seconds that choice still follows the state of the objective. There is no evidence that extra sight caused this response.

At **196.75 seconds**, the new rule first held Balanced's right archers back from the advance. By **307.45 seconds**, they had 130 survivors, 121 inside. The same formation in the old game had just 23 alive, all inside. At this common clock the new game was **already 66–55 to Balanced**. The extra 112.55 seconds allowed the armies to keep fighting. They do not explain the initial reversal.

An archer without arrows can still hold ground. For an accounting check, we also tallied the same positions without those archers on either side, leaving the quorum and timing unchanged. By the original finish the revised battle would have 2,152 and 1,082 control ticks on that tally instead of 1,116 and 1,333. This measures their contribution to the count. A real scoring change could also change orders and movement.

## The order that exposed a problem

The [order record](order.json) starts at 295.95 seconds, before the left commander says “Advance on the objective.” On the next tick the General's decisions, all accepted assignments and all other formations’ movement targets match across the trials. We change how only Wellington’s left archers carry out their instruction. Their target along the line of advance changes from 60.65 to −4 metres. At the outset 9 of 113 are inside. The formation moves by a metre relative to the protected version after 0.75 seconds. Control first differs after 3.15 seconds.

| Treatment from the same save | Wellington | Balanced | Winner |
| --- | ---: | ---: | --- |
| Keep the new rule | 62 | 104 | Balanced |
| Allow just one movement decision | 75 | 103 | Balanced |
| Allow this order until replacement at 316 s | 116 | 84 | Wellington |
| Let the left archers ignore the rule for the rest of the battle | 90 | 87 | Wellington |
| Apply protection only when already in position, all groups from 296 s | 77 | 90 | Balanced |

In the full-order test at 307.45 seconds **all 113** are inside compared with **21** under the blanket rule. No one in this formation dies during either 20-second interval. The movement planner's local target was 71, or 62% rounded up. They reached it in 4.05 seconds when allowed to move. Under blanket protection they peaked at 31. Every eligible person inside counts toward control even when their formation is below that movement target.

Two restores with no changes, one after the first decision and one after the last tick of the order, both reproduce the uninterrupted final state. The [replay samples](positions.json) contain measured centers and live headcounts. Marker positions are rounded to centimetres for display. No interpolation or saved input is fed back into the game.

## Getting in and staying in are different

We replayed the same checkpoint and changed when protection resumed. All the advances below had identical state through the first 71 inside, at 300.05 seconds. The timeline counts time from the command at 296 seconds. The fixed times span full five-second planning intervals. The earlier one-decision test lasted a single movement decision.

| Restore protection | Wellington | Balanced | Finish |
| --- | ---: | ---: | ---: |
| First 71 inside, 4.05 s | 77 | 90 | 420.00 s |
| 5 s | 120 | 83 | 401.65 s |
| First 113 inside, 7.35 s | 79 | 88 | 420.00 s |
| 10 s | 104 | 87 | 420.00 s |
| 15 s | 99 | 102 | 420.00 s |
| Entire 20 s order | 116 | 84 | 420.00 s |

The [extra runs](depth.json) show why reaching 71 once was insufficient. The first 71 and full-order versions both got all 113 inside at some point. The longer advance put the formation center 33.52 metres farther along the direction of travel at 315.95 seconds. Both commanders then instructed the group to hold the near edge. At 326.6 seconds the short advance still had 83 archers inside. The longer one had 112. This was the first difference in who earned control since those two advances began.

| At 326.60 seconds | Wellington inside | Balanced inside | Required for Balanced | Control tick |
| --- | ---: | ---: | ---: | --- |
| Shorter advance | 469 | 545 | 516 | Balanced |
| Full advance | 503 | 553 | 554 | Neither |

A single extra person would have given Balanced that tick in the second case. The rest of the battle still mattered. From 316 seconds onward Wellington earned 437 ticks after the shorter advance and 1,222 after the full one. Balanced earned 341 and 212. The five-second and fifteen-second trials point in opposite directions. These results explain sensitivity to where people stop. They give no basis for choosing one fixed duration for every order.

## Which groups mattered?

We restored the same state at tick 2919 and tried [all 16 combinations](subsets.jsonl) of the four foot archer formations. The first two bits select Wellington’s left and right formations. The next two select Balanced’s left and right. The unrestricted and unchanged runs reproduced the full games from tick zero.

| Rule assigned to | Wellington | Balanced | Finish |
| --- | ---: | ---: | ---: |
| Neither army | 120 | 41 | 307.45 s |
| Wellington only | 120 | 80 | 411.70 s |
| Balanced only | 120 | 41 | 299.40 s |
| Both armies | 62 | 104 | 420.00 s |

Balanced won only with selections 11 and 15. Both include **both of Wellington's formations and Balanced's right archers**. No single formation or single army suffices here. This is a finding about this start.

## Reproduce the Ridge example

Run from the project root with Python 3.10 or later. The replay uses the committed evidence and needs no network connection.

```sh
python3 -B tools/profiles/archer_report.py --case-html /tmp/ridge.html
PARTIAL=1 node tools/profiles/archer-view-check.mjs /tmp/ridge.html
```

To generate the underlying evidence again, use the pinned dependencies and run the following. The scripts assert equality at the unchanged endpoints, including the full-state digests. The three replay files from the command experiments are compared as parsed JSON.

```sh
d=$(mktemp -d)
node --import tsx tools/profiles/archer-battles.ts 14 1 15 > "$d/pair.jsonl"
node --import tsx tools/profiles/archer-subsets.ts "$d/pair.jsonl" 14 > "$d/ridge.jsonl"
for mask in 0 3 7 11 12 13 14 15
do
  node --import tsx tools/profiles/archer-exchange.ts "$d/ridge.jsonl" "$mask" > "$d/exchange-$mask.json"
done
node --import tsx tools/profiles/archer-order.ts "$d/positions.json" > "$d/order.json"
node --import tsx tools/profiles/archer-depth.ts > "$d/depth.json"
python3 -B - "$d" <<'PY'
from pathlib import Path
import sys
sys.path.insert(0, 'tools/profiles')
import archer_report as audit
run = Path(sys.argv[1])
assert audit.lines(run/'ridge.jsonl') == audit.lines(audit.PROOF/'subsets.jsonl')
for name in ('positions.json', 'order.json', 'depth.json'):
    assert audit.read_json(run/name) == audit.read_json(audit.PROOF/name)
PY
```

The archived exchange keeps event frames, decisions affecting archers, and the reviews at 186 and 196 seconds. The raw exchange command also emits one sample per second from 140 seconds onward. Each formation entry lists its center x, center z, people alive and people inside. The four bow arrays use the bit order above and record stock, intent, target z, task, order tick, damage taken and routing. The four single-formation recounts under `checks` use control ticks. A displayed point is 20 ticks.
