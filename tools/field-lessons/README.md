# One order, two battles

Use the **One order, two battles** link in the private playtest. Select a battle, try a second legal choice and step through the consequences. Each clock stops when that battle ends. **Play the original** opens the ordinary game with the same map, rules, seed and Generals. Take over there. The comparison itself only reads recordings.

## What is being compared

[Four training rows](examples.json) copied from the first round of [the field experiment](https://github.com/edvaisman/BattleLab/tree/991217594fdb3b0251aabdafb34985fa51de3e04/benchmarks/v3/chain/field-credit/round1) show both directions of the effect. These are chosen examples with a different winner under at least one option. They cannot estimate an overall win rate. Both roles in the neural hierarchy use the deployed v2 pair throughout. The new experimental weights do not enter this build.

| Row (zero-based) | Field | Seed | Team | Commander review | Original | Alternate shown first |
| --- | --- | --- | --- | --- | --- | --- |
| 1761 | Contested Ridge | 9410000 | B | 36 s | Combine | Near edge |
| 1763 | Contested Ridge | 9410001 | B | 21 s | Mounted only | Near edge |
| 1771 | Wooded Valley | 9411001 | B | 21 s | Mounted only | Combine |
| 48 | North Market | 9400024 | A | 76 s | Spread out | Near edge |

On Ridge, the left outriders see contact at 33.8 seconds. The report arrives at 35. The General asks the left to protect. At 36 seconds the spears and archers receive the same jobs in both arms. Moving the spears’ destination 30.72 metres toward home changes movement immediately. The first difference in occupation occurs at 36.25. At 51, Daring receives a sighting from 49.75 and orders centre spears and archers to protect in the alternate game. In the original, both continue. In the alternate game the left wardens report pressure at 55. At 56 the neural commander sends the spears forward. The original commander now pulls them back. Side B finishes with 772 casualties in the loss and 773 in the win. Each change after the first intervention comes from the game. No test establishes that the sighting alone was necessary for the reply.

Near edge also turns a win into a loss on the second Ridge example. That order adds spears to a mounted response five seconds earlier. It changes more than their destination. In North Market the first individual motion change takes 5.6 seconds. A leader on points can still lose by running out of people on the field.

## Rebuild

Use Node 24 and this branch's frozen workspace dependencies. Start in the repository root. Use an empty recording directory outside the web build. Run the last command with installed Playwright browsers. It can also use CHROME_EXECUTABLE and WEBKIT_PATH.

```sh
node --import tsx tools/field-lessons/record.ts /tmp/battlelab-lessons
VITE_COMMAND_REPORT=1 VITE_BUILD_REVISION=$(git rev-parse --short HEAD) pnpm v3:build
node tools/field-lessons/stage.mjs /tmp/battlelab-lessons
node tools/field-lessons/smoke.mjs --webkit
```

The private build also sets `VITE_ARCHER_REPORT=1` and retains the previous archer pages. The regular build omits both links. Stage the recordings again after every new candidate build.

* The recorder plays from tick zero and checks the state immediately before the order, legal menu, scores, previous winner of the ranking, accepted orders, unchanged work elsewhere, movement samples and final state of all 13 branches. It intervenes once and preserves the network’s next memory. The branch logic is unavailable to the player.
* Each separate live game is reconstructed through the link reader with ordinary policies. The check compares every pair of orders at issue time, the recorded positions, counts and score frames, and full pre-order and final states. On mixed fields only, the training callback stamps its own identifier on both sides. The recorder accounts for this on a detached copy of the scripted side’s identifier after verifying its original value. No simulation or saved state is modified.
* Scores count whole seconds from the two control clocks. Deaths and withdrawals are separate. Current lifecycle flags determine which people to draw. A point is a real position rounded to 0.5 metres. Each second is sampled, with extra frames around the North Market reaction and each exact finish. Positions come from both sides for the viewer only. Terrain shading uses the same field heights and cover.
* Staging inflates every recording and compares all pre-intervention samples, verifies that every person is counted exactly once per frame, and checks the key moments. Ordinary play needs no network calls to a model service.
