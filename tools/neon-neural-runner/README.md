# What changes if the General picks the runner-up once?

The frozen actor played both sides against Fair on Salt Plain. For each seed and seat, take the first scored review after the opening where a non-keep action wins. Use the exact scores returned by the deployed network, with the original index breaking ties. Change only the chosen index at that review. Keep the model's memory update and resume normal decisions.

```sh
pnpm exec vitest run tests/neon-neural-runner.test.ts
node --import tsx tools/neon-neural-runner/run.ts
node --import tsx tools/neon-neural-runner/run.ts --first-seed 15650020 --count 1
```

The [full record](results.json) separates a selected example from 24 development seeds, 15650000–15650023. All 48 cases had an eligible review with no exact ties. The ordinary deployment snapshot matched greedy replay after normalizing the controller tag. The duplicate, pre-review snapshot, features, prior memory, proposed alternatives, recurrent transition and assignment checks passed.

| Choice | W–D–L | Different recipients vs greedy | Changed final points | Changed winner |
| --- | ---: | ---: | ---: | ---: |
| Greedy | 25–0–23 | 0 | 0 | 0 |
| Second choice once | 25–0–23 | 48 | 47 | 18 |

Nine losses became wins and nine wins became losses. The smaller median logit gap in games with a changed winner (0.153656 vs 0.314927) is descriptive. The model scores do not measure the probability of winning.

**Same seed, opposite effects.** At tick 320 of 15650020, switching from Squad 3 to 2 on side A turned a 4–55 loss into a 64–4 win. On side B, switching from Squad 2 to 3 turned a 2–69 win into a 64–0 loss. Points here are always A–B.

**Control.** On 15200030, side A at tick 1220, Squad 4 and Squad 1 were separated by 0.002849. Both choices won. Forcing the Squad 2 proposal produced no accepted assignment, matching the offline inspector. This control is outside the 48-game comparison.
