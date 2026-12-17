# Can team listing alter a Neural vs Fair game?

Run `node --import tsx tools/neon-neural-sensitivity/run.ts` for the [48 comparisons](results.json) and controls. Each comparison plays two complete matches. Keep stable group IDs and within-team order when exchanging the team blocks. A raw state digest includes dense storage order. Compare digests within the same listing and use the semantic observations, commands and official results across listings.

The fixed update-40 actor played both seats against Fair on six development seeds, 15500000–15500005. No comparison was used to select the actor.

| Map | Sight mode | Neural W–D–L, normal | Neural W–D–L, reversed | Changed scores | Changed winners |
| --- | --- | ---: | ---: | ---: | ---: |
| Market District | current | 10–0–2 | 11–0–1 | 2 | 1 |
| Market District | two-list | 10–0–2 | 11–0–1 | 2 | 1 |
| Salt Plain | current | 4–0–8 | 4–0–8 | 0 | 0 |
| Salt Plain | two-list | 4–0–8 | 4–0–8 | 0 | 0 |

The maximum scan was six on District and five on Salt Plain. Changing only the sight rule preserved the full digest in all 48 same-listing games. In the separate Valley Seals positive control (15000003, Neural B) the current rule changed the winner from B to A on reversal. Two-list gave A both wins. The literal duplicate agreed. Initial placements, the opening checks and comparisons to ordinary play passed.

## Nine ticks before sight differed

Both seats on District 15500001 first differed in the observed sight of `side0_2` at tick 682. With Neural on B, A won 480–468 at tick 7017 on the normal listing. B won 392–480 at tick 6439 on the reversed listing. With Neural on A, A won both games with different scores.

The [motion comparison](geometry.ts) tracks every formation by ID and every member by zero-based ordinal. It checks movement, steering, stamina, HP and the simulation random state. They agree through tick 672. At the start of tick 673, members 3 and 6 of `side0_2` are 0.00009757 m apart. This is below the 0.0001 m threshold in [the crowd solver](../../packages/simulation-core/src/BattleSimulation.ts).

For member 3 the solver uses index 53 or 1053 to choose a direction of 261° or 253°. Multiplying the difference in unit vectors by 0.25 and the 0.15 separation gain predicts the measured difference of about 5.10 mm along x and −1.18 mm along z to within 0.008 mm. The test also checks an unmodified duplicate through tick 682. This explains the first physical difference. The effect of changing only the overlap calculation on the final winner needs a separate counterfactual. [#113](https://github.com/edvaisman/BattleLab/pull/113) is set aside for that experiment.

```sh
pnpm exec vitest run tests/neon-neural-sensitivity.test.ts
node --import tsx --input-type=module -e "import {firstMovementDifference as f} from './tools/neon-neural-sensitivity/geometry.ts'; console.log([f(0),f(1),f(1,true)])"
```

This branch changes no game code, trained actor, scoring rule or replay format.
