# Head-to-head with the fixed reserve opening

These are [48 development games](results.json) on seeds 15600000–15600011. See the [separate 400-game follow-up](https://github.com/edvaisman/BattleLab/tree/feat/astra-neural-general/benchmarks/v3/neural/direct) for the larger comparison on fresh seeds. Do not pool the two samples.

| Map | Neural W–D–L | Both seats won / split / both lost | Neural wins A / B | Orders, Neural / rule | Sustained arrivals | Arrivals with a lead |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Market District | 13–0–11 | 1 / 11 / 0 | 5 / 8 | 159 / 96 | 73 / 61 | 71 / 59 |
| Long Orchard, wooded | 11–0–13 | 0 / 11 / 1 | 8 / 3 | 174 / 24 | 39 / 24 | 21 / 14 |

Each seed has two games with the controllers exchanged. In 22 of the 24 pairs the same starting side won both games. The small sample offers limited evidence about playing strength.

For every game, the independent replay checked the opening against the initially eligible reserves, retained the exact targets, and matched the state digest, winner, reason, tick and accepted-order counts of ordinary `playMatch`. Both controller arrangements used the same initial recipients and targets per side. Release-only never issued another order. Its self-play opening matched on the first two seeds of each layout. On Salt Plain, with no reserves to release, the rule kept its orders.

**Examples.** On District 15600006 the policy won both seats. From A it sent group 20 to C at tick 2120 and won 480–479. From B it sent group 5 to B at 1620 and won 433–480. On wooded Long Orchard 15600000 A it issued eight orders to the fixed rule's one and led 44–30, but B remained alone at tick 1920 and won. Scores are A–B. Use the official result throughout.

```sh
pnpm exec vitest run tests/neon-neural-duel.test.ts
node --import tsx tools/neon-neural-duel/run.ts --trace v3_district 15600006 0
node --import tsx tools/neon-neural-duel/run.ts --trace neon_long_orchard_wooded 15600000 0
node --import tsx tools/neon-neural-duel/run.ts
```
