# V3 command trial 3.11 · 15 December 2026

[Game source 9385cc1](https://github.com/edvaisman/BattleLab/commit/9385cc162a85461bcddff7d58571e13aeb54a4ad) · [integration PR #21](https://github.com/edvaisman/BattleLab/pull/21) · [open behavior review #25](https://github.com/edvaisman/BattleLab/issues/25)

Use `?mission=siege_10k&engine=command#setup=7` on the V3 playtest. The fragment selects the original setup. The Mission panel identifies the current command rules and build. For an older import, check **Mission → Setup → Rules → Command trial** before applying it. **Mission → Groups** shows assigned duties, progress through the entrance, linked groups, support moves and turns.

## Same 10,000 people, same 480 seconds

The [owner input](../../../../docs/reviews/fixtures/owner-grand-siege-2026-12-15.battlelab.json) runs with command-v1 and seed 1000001. Both validated setups hash to `3b0924383abf8e3602b52bc1198d6f52ad9d9cf202208e9bed56df08e52a421b`. The passage opens at tick 1208 (60.4 seconds) in both runs. The garrison wins by denial at tick 9600 in both. One paired seed cannot establish balance.

| Observed in the game | [3.10](prior.json) | [3.11](owner.json) |
| --- | ---: | ---: |
| Living defenders without ranged stock in the first 16 board units at opening | 0 | 413 |
| Occupied strips across the opening at that tick | 0/16 | 16/16 |
| Total time visiting groups queued, combined group-seconds | 1,739.80 | 934.05 |
| Of that time, queued behind supporting groups | 863.35 | 0 |
| West and east columns with at least one close action | 0/2 | 2/2 |
| Visiting launches near a linked group under pressure | 0 | 3,561 |
| Defending launches near a linked group under pressure | 0 | 13,171 |
| Distinct visitors inside the objective during play | 2,648 | 1,984 |
| Visitors seen five units beyond the entrance and outside its width | 777 | 476 |
| Visitors seen in the inner half by radius | 0 | 0 |
| Inside at the deadline, visitors / garrison | 679 / 3,647 | 451 / 2,903 |
| Lost, visitors / garrison | 1,617 / 960 | 2,447 / 1,504 |

**What changed.** The first lines occupy separate sectors. A thinning watch can request a replacement via delayed reports. The handover waits for actual people in the sector. The visitors clear the exit in stages. Their support groups take positions beside the route and look for reachable, visible ground behind living partners. A move through the entrance requires sustained space on the far side. No score, damage or speed bonuses apply to a side. These are abstract game rules.

**What still fails.** Coverage fell to 7/16 by the deadline. All eight visiting line groups took part, but only 27 visitors spread beyond the west edge compared with 449 on the east when grouped by starting wing. Total lateral arrivals fell, and no visitor was sampled in the inner half. The support units stayed outside on this run. A clear path through an occupied entrance remains a problem. The current model checks terrain barriers and sampled visibility. It has no full terrain masking or indirect simulation. See [the independent review](https://github.com/edvaisman/BattleLab/issues/31) before changing thresholds.

### How to read the numbers

- `arrived` and `inside` come from the ordinary objective scorer. The observer samples `entered`, `cleared`, `wide` and `deep` once per second plus the opening and conclusion. They count unique living members for each condition and may miss short visits. Each coverage strip requires at least one eligible occupant. Full strip coverage alone says little about depth or continuous control.
- `behindSupport` adds the waiting time of every group whose immediate predecessor has the support or relay role. It does not measure all crowding. The two columns recorded 181 and 174 sampled entries, respectively, up from zero.
- `supported` counts actual game launches at occupied positions near a linked, pressured group. Independently, `shotsBehind` counts launches from behind the active partner's center on the board's forward axis. These counts can overlap. Neither measures hits. Visitors made 4,383 launches in all, 3,889 behind a partner. The two archer groups and the siege group all contributed.
- The [clear control](clear.json) holds a stationary 40-person group at the back and extends the sustain requirement to 240 seconds. Visitors capture at 310.6 seconds with 1,889 inner visits. The [half-size garrison](half.json) keeps the original clock and formation mix, with each defending count halved. Visitors capture at 298.6 seconds with 1,449 versus 1,110 inside. The objective depends on occupancy and time, so capture can occur without an inner visit.

## Checks on other maps

A group can respond to a dated report from an engaged partner. It must travel to the side before turning inward. The observer records its center on issue and arrival and checks for a subsequent increase in that group's close actions within 400 ticks. This does not identify the opponent or prove a successful flank.

| Trial | Observed |
| --- | --- |
| [Crossroads, 4,000](crossroads.json) | Four turns issued. Three reached the side and recorded later close actions. The fourth did not arrive before the end. |
| [Mixed ridge, 5,000](mixed.json) | One turn reached the side without a later close action. Losses remain lopsided at 29 versus 720. |
| [Challenge, 290](challenge.json) | The fixed forty used paired actions and retained their individual budgets. Losses were 130 versus 26. |
| [Peers, 80](peer.json) | The second side won with losses of 36 versus 10. Keep the stationary advantage under review. |
| [Equipment controls](controls.json) | Matched accounting and drill checks with fixed inputs. |

## Reproduce

Use Node 24, a frozen pnpm install and a clean checkout of the source above. The observer does not feed the simulation. The prior run used the same passage observer copied into a clean 80249aa source tree, without the 3.11 verification assertions.

```sh
export V3_SOURCE=$(git rev-parse --short HEAD)
mkdir -p test-results/coordination
for trial in owner clear half
do
  pnpm v3:passage --case "$trial" --out "test-results/coordination/$trial.json" --verify
done
for trial in crossroads mixed challenge peer controls
do
  pnpm v3:command --case "$trial" --out "test-results/coordination/$trial.json" --verify
done
pnpm exec vitest run tests/v3-command.test.ts tests/v3-coordination.test.ts
```

The local asset registry, typecheck, 347 tests, production and candidate builds and `pnpm v3:verify` passed. The Sites service confirmed publication. Its managed preview relay did not start. The benchmark is a headless simulation result. Phone visuals, embedded launch and real-device performance remain owner checks.
