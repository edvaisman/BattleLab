# Why the archers changed the result

[Play either side of the comparison](https://battlelab-v3-playtest.edvaisman.chatgpt.site/archers.html). Select a score under **Battle results** to run that exact matchup. The two games share a trial save. Normal BattleLab saves and older replay rules stay separate.

## First complete set

We took the first 80 starts in schedule order. Each of four maps uses one seed, ten pairs of Generals and both seating orders. For each start we played both armies with the old rule, both with the new one, and each army alone with the new rule. Those are 320 full games from 80 starts. The [larger study](methods.md) calls for 320 starts. Its unfinished batches and Gemini’s independent replication are excluded here.

Gemini found that an order to clear space could send foot archers without arrows forward. Its correction allows sideways movement and retreat while blocking that advance. It changed a destination in 63 of the 80 starts. Eight winners changed, six on Ridge, one on Steppe and one in Valley. No winner changed at Crossing.

- Both armies together had 7,479 more survivors at the earlier finish of each pair, about 93 per battle. Of those, 7,279 were foot archers. At their individual finishes the gain was 5,232.
- Four original games and eleven protected games reached the time limit. When only one side got the rule, that side won 80 of the 160 games. Each rule swept four pairs.
- In 36 eligible orders we changed the movement of just one group for up to 20 seconds. Allowing the advance got all 36 groups into position, compared with four when protected. Those groups lost 229 people during the orders compared with six while protected.

On [Ridge](ridge.md), Wellington won 120–41 originally. Balanced won 104–62 with the rule. At 296 seconds the rule blocked an accepted push. Allowing that order for 20 seconds gave Wellington a 116–84 win. Stopping the exception once 71 archers entered gave Balanced a 90–77 win. Ground held after the push mattered.

The next behavior to examine is how to recognize a fresh push without repeatedly exposing archers under an old order. A changed winner is acceptable. [Twenty exploratory comparisons](evening-variants.jsonl) use the first five starts per map and also check Gemini’s withdrawal alternative against its original patch. They do not establish which rule is best.

## Reproduce

`python3 -B tools/profiles/archer_evening.py /tmp/battlelab-evening` validates the [80 starts](evening.jsonl), all 16 combinations of formations, the order replay and the 20 additional comparisons. It writes the report and two CSV files. The full-study checks still require all 320 starts.

Serve the resulting `archers.html` alongside two candidate builds. The main build uses `VITE_BATTLELAB_TRIAL=field VITE_ARCHER_REPORT=1`. The comparison uses `VITE_BATTLELAB_TRIAL=archers` with its entry file named `archer-game.html`. Keep both builds’ hashed assets. The links specify either `profiles-v8` or `profiles-archers-v1` for both armies. Versioned rules work through the ordinary worker and checkpoints. No diagnostic switches, changes to scoring or changes to model weights are required.
