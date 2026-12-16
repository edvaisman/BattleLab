# Bellstone Watch

A fictional S6 crossover for the V3 command trial. Open **Scenario → Load JSON** in V3 and select [the town game](bellstone_square_1000.battlelab.json). Check **Mission → Groups** for Ash, Birch, Cedar and Elm. The current build uses the light arena suit and two stock mounted appearances. [Gemini's art queue](https://github.com/edvaisman/BattleLab/issues/38) tracks the new casts, bespoke town and spectator tools.

Forty Marines in four groups of ten defend the square against 1,000 Mongol riders in eight groups. The visitors need 30 continuous seconds of control under the existing presence and lead rules. The defenders win if they control the square at 20 simulated minutes, or if the visitors are gone and the defenders control it. A draw is possible.

| Watch | Start with | Change one input |
| --- | --- | --- |
| Solid buildings | [Town, 1,000 riders](bellstone_square_1000.battlelab.json) | [Remove the 24 buildings](bellstone_open_1000.battlelab.json) |
| Defender drill | [Pairs, 1,000 riders](bellstone_square_1000.battlelab.json) | [Switch to flexible](bellstone_flexible_1000.battlelab.json) |
| Four squads arriving | [Pairs, 250 riders](bellstone_arrival_250.battlelab.json) | [Switch to flexible](bellstone_arrival_flexible_250.battlelab.json) |
| Modern game projectiles on both sides | [Town, 40 peers](bellstone_square_40.battlelab.json) | [Remove the buildings](bellstone_open_40.battlelab.json) |
| Woodland cover | [Clearing, 40 peers](bellstone_clearing_40.battlelab.json) | [Add trees](bellstone_grove_40.battlelab.json) |

## What changes

- Each pair keeps the same game seed, objective, roles, initial positions, stock and clock. Separate names and IDs identify the files. No recorded orders or side-specific bonuses. The stock mission uses 24 pulse tokens per Marine, 960 in total. The mounted ladder keeps the existing 70/30 outrider and warden split with the original rounding. Mounts are a mobility state.
- The arrival pair moves all four starts one street away from the objective. Watch the first 20 simulated seconds before contact. The ordinary game starts with the four squads already in the circle.
- The woodland pair uses terrain seed 10010, selected by initial tree coverage alone. The ordinary town seed leaves the center bare. The grove uses the existing cover field. District blocks are solid barriers. Tree density can also change observation. A game result cannot isolate the contribution of each rule.
- All times, group sizes, roles and projectiles are synthetic. The crossover tests software behavior. Its outcomes imply no historical or real-world ranking.

These are [Astra's reference files](../../../tools/v3-panel/bellstone-fixture.ts) on the built-in district and open terrain. Keep authored art variants separate. Run `pnpm exec vitest run tests/v3-bellstone.test.ts` for import, the ladder, matched inputs, movement, finite launches, obstruction and replay checks.
