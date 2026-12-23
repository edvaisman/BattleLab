# Did the opposing order cause the next response?

The first Team 3 example is already known. On Ridge at 19,000,000, side A against Daring, reinforcing at 46 seconds led to an order for the opposing cavalry at 71 and an order for friendly reserve infantry at 76. The other path protects the right. The later orders differ between the two games. Sequence alone cannot show that the orders depend on each other.

On the reinforcement path, removing the delivered sighting at 71 from the opponent's input removed its cavalry assignment. At 76, removing all delivered messages and sightings together did not remove the reserve assignment. Resetting the field commanders' memory kept the brace order and shifted the target about 3 m. These were changes to copies of two reviews. We know outcomes for two dozen of the initial comparisons, including partial results from Neon. The tests below are mechanistic checks. No new model will be selected from them.

## Full continuation

Use all 32 large starts in [the earlier plan](plan.md), reporting no-opportunity cases explicitly. For each eligible start, compare the two ordinary paths differing at the first active transfer opportunity. A review counts only if it occurs in the common time of both paths.

1. Find the first later opponent review with different accepted assignments between paths. Call its time R. Compare group, task, destination, post, method and partner. An announcement with no change to the work does not suffice.
2. Find the first strictly later review where the player's accepted work differs. Call its time C. If it does not occur there is no second intervention. Keep both times fixed in the subsequent tests.
3. In each path compare its actual ending to that obtained by asking only the opponent's General to keep current responsibilities at R. If its natural choice already does so, or the General has no vote, keep the decision as it was. Otherwise require the actual offered continue option. Every commander acts normally under the resulting instruction. Preserve every recurrent update. Repeat by changing only the player's General at C. Then apply both changes, where available, in the same game. Record missing reviews when a game ends first. These choices only diagnose causation at the selected reviews. Playing the test as a strategy would require hindsight.
4. Check matching history and accepted orders before the first attempted change. Require the same concurrent opponent work. Repeat the original endings with no override and require unmodified choices to match exactly. Keep all official outcomes including limits and draws. Use per-person casualties and withdrawals. Track formation motion every five ticks, field strength and control every tick. Record actual orders at R and C and subsequent changed work in the common horizon.

The main count is how often changing the opponent's General **alone** changes the player's work at the fixed C. Give the denominators from all 32 starts to the number of arms with two such reviews and a changed opposing order. A more demanding check asks whether the rival order, later friendly order, physical movement and ending each respond to the individual changes. Report both directions including nulls. More than one assignment can change per directive. Do not attribute the effect to one formation unless isolated.

## Two additional tests on the Daring example

* In a detached copy of the 71-second decision, vary only the left cavalry's reported stress around the 0.42 eligibility threshold, under both histories, with and without the actual sighting. This is a sensitivity check, outside the live game.
* At 76 seconds in the reinforcement game, give the center commander alone its legal spread alternative once. Compare it with the original choice. Preserve trained memory. This tests the consequence of the different order that we observed when clearing local memory. It cannot establish the value of memory in general.

Use unchanged field rules, delivered observations and legal menus. Do not change default play. Keep the registered sample separate from independent future starts.
