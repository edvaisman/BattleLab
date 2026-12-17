# When one choice changes the result

These paired replays follow the guided model at update 20 through a single change of army directive or commander tactic. Keep the same observations, legal choices, incoming memory, scores and next recurrent state on the intervention review. Let each arm play on to the official result. The whole package of resulting orders can change. Maps and later results in the viewer are spectator information.

The first 32 training seeds from the preference experiment (9000000–9000031) gave 512 starts. They included both seats and eight combinations of board and opening. Some games offered no second option for a given role. Compare the alternate with the original choice when a second option existed.

| Who chose | Comparisons | Different order package | Better result | Unchanged result | Worse result |
| --- | ---: | ---: | ---: | ---: | ---: |
| General | 490 | 420 | 34 | 407 | 49 |
| Commander | 485 | 485 | 41 | 399 | 45 |
| Total | 975 | 905 | 75 | 806 | 94 |

Results use 1 for a win, 0.5 for a draw and 0 for a loss. The same original game can contribute to both rows. No inference about general playing strength follows from these correlated training games.

## Read the replays

The six examples deliberately show opposite results. The last pair follows the same formation and the same relief decision in two different games. They differ in seed as well as opening. Each row compares two completions of its own starting state.

| Example | Board | Seed | Seat | Tick | Original → alternate | Result |
| --- | --- | ---: | ---: | ---: | --- | --- |
| 01 | League Games | 9000002 | 1 | 520 | Continue → press | Win → loss |
| 02 | League Games | 9000003 | 0 | 520 | Continue → press | Loss → win |
| 03 | Courtyard | 9000006 | 1 | 920 | Reinforce → press | Win → loss |
| 04 | Courtyard | 9000014 | 0 | 1320 | Reinforce → protect | Loss → win |
| 05 | Market District | 9000002 | 1 | 820 | Rotate → continue | Loss → win |
| 06 | Market District, common release | 9000005 | 1 | 820 | Rotate → continue | Win → loss |

Step from the previous tick to the order and on to the first movement, fire, casualty or change of control. Formation locations come from the simulator. The replay samples positions for display and includes the exact event ticks. The two games may finish at different times. Export the entire 975-row table, including decisions where nothing changed, with the CSV button.

## Reproduce

Use the experiment directory as `$RUN` with `frozen/guided-20.json` (SHA-256 `89f00783e781d3bcd96eaea600789e1e873f37b4236959823f79439192cdaa5a`) and `preferences.jsonl`. A copy of the original actor pair is in [fixtures](fixtures/guided-20.json). Place it in `$RUN/frozen`. The fixture is an offline input to the study. Final selection is separate. If the training rows are unavailable, generate only the first 32 seeds with `python3 -B tools/command-chain/collect.py --weights "$RUN/frozen/guided-20.json" --out "$RUN/preferences.jsonl" --count 32`. Use an empty `aligned` directory. The trace generator checks the inputs, pre-choice state, order changes, physical events and final digests. Each output is created once.

```sh
mkdir "$RUN/aligned"
node --import tsx tools/command-chain/turns.ts --root "$RUN" --out "$RUN/aligned"
python3 -B tools/command-chain/turning-points/make.py "$RUN" "$RUN/turning-points.html"
node tools/command-chain/turning-points/verify.mjs "$RUN/turning-points.html"
```

The standalone page reads no remote resources. Browser checks use Playwright with Chromium and WebKit, including touch input at 390 pixels. Set `CHROMIUM_PATH` and `WEBKIT_PATH` to use locally installed binaries.
