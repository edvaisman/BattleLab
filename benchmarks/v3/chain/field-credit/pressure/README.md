# Should a commander under pressure finish the current order?

**The proposed rule failed its larger test.** In 1,024 matched Four Bells starts it improved 48 results and worsened 51. Another 925 results were unchanged. It reduced new orders by 416 and left five fewer casualties across the whole test. Keep the existing commander.

## What we changed

The [plan](plan.md) fixed the question, the training checkpoint, maps, rivals, seats and random seeds in advance. At a review where the General asked for continuity, a commander sometimes wanted to change an assignment for a formation still over 12 m from its last target. We offered the same legal options. We substituted the empty continue option when the commander had exactly one delivered local pressure message. This leaves the entire commander's assignments in place. The network still updates its memory. The live rule has no access to earlier trajectories.

Every row below follows the same 256 worlds with two seats and two rivals. Counts include time limits and all opportunities where a rule did nothing. One draw earns half a point. W, D and L refer to the player using the corrected step-40 networks.

| Order rule | W | D | L | New orders | Army casualties | Improved | Worse |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Normal | 538 | 0 | 486 | 13,018 | 27,970 | — | — |
| Keep under pressure | 535 | 0 | 489 | 12,602 | 27,965 | 48 | 51 |
| Keep on a losses report | 507 | 0 | 517 | 11,332 | 28,033 | 62 | 93 |
| Keep regardless of message | 500 | 1 | 523 | 10,857 | 28,216 | 87 | 125 |
| Keep until first arrival, offline comparison | 503 | 2 | 519 | 11,317 | 28,095 | 90 | 125 |

The primary change in game points was −0.29 percentage points. A 95% interval from 10,000 resamples of whole seeds runs from −2.15 to +1.56. The rule changed accepted orders in 567 games. The opponent changed orders in 458 of those games. It gained four points against the scripted hierarchy and lost seven against the deployed networks. The data are compatible with small effects in both directions.

We logged 2,895 opportunities in the pressure arm. Of these, 688 had a single pressure report, 2,161 had a single losses report and 46 had no mail. The rule acted 688 times. Other arms change future opportunities, so their later messages cannot define comparable groups. See [complete counts and splits](primary-corrected-result.json).

## Why the discovery did not hold up

An earlier exploratory comparison tracked whether formations had reached their destinations on intervening ticks. Its pressure subgroup had ten improvements and three setbacks. We repeated that **separate** intervention using the same history tracker. We grouped each pair by the first opportunity, before any intervention.

| First report | Starts | Improved | Worse | Same | Net game points |
| --- | ---: | ---: | ---: | ---: | ---: |
| Pressure | 483 | 49 | 64 | 370 | −14.5 |
| Losses | 477 | 41 | 59 | 377 | −17.5 |
| No mail or no choice | 64 | 0 | 2 | 62 | −2 |

The pressure estimate reversed direction. A label such as pressure is a poor reason on its own to force an entire command to keep moving. The [mission study](../missions/plan.md) tests whether individual candidate orders can be evaluated against subsequent progress.

## Separate transfer check

Each team played 480 more paired starts across Four Bells, Salt Plain and North Market. No results enter the primary interval.

| Networks | Normal wins | Pressure wins | Orders changed in | Better / worse / same | Casualty change |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Corrected step 40](transfer-corrected-result.json) | 283 | 286 | 182 games | 15 / 12 / 453 | −65 |
| [Released](transfer-released-result.json) | 280 | 279 | 21 games | 0 / 1 / 479 | +33 |

The deployed team rarely met the conditions. Orders changed in eight Four Bells games, ten Salt Plain games and three North Market games. Only one result moved, a loss of a point on Four Bells against the deployed opponent.

## Reproduce

The three manifests bind 7,040 complete simulations to their input schedule. Validation checks timing, dispatches, selected actions, matching inputs until the first changed choice, identical games without an intervention and opposite-seat symmetry in released self-play. Casualties come from the engine's per-person records.

```sh
pnpm exec vitest run tests/chain-arrival-pressure.test.ts
export PYTHONPATH=tools/command-chain
python3 -B -m pressure.play
python3 -B -m pressure.results
# Optional fresh scratch directory for a complete deterministic replay
python3 -B -m pressure.play --run /tmp/battlelab-pressure --workers 2
```
