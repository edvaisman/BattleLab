# Single entrance experiment

The predeclared [small-board criterion](../protocol.md) was missed in all three runs of the experiment. Each uses 24 people per side. The first four seeds also run with no entrance. Shared scenario, roster, terrain and seed within a pair. The physical opening after admission is the same on both boards.

| Rules | Paired seeds | Garrison wins, closed start | Garrison wins, open start | Median end, closed / open | Entered on sealed map |
| --- | --- | --- | --- | --- | --- |
| [5](r5.json) | 320901–320932 | 32/32 | 32/32 | 156.85 / 131.68 s | 0/4 runs |
| [6](r6.json) | 330901–330932 | 32/32 | 32/32 | 155.28 / 122.73 s | 0/4 runs |
| [7](r7.json) | 330901–330932 | 32/32 | 32/32 | 154.40 / 124.65 s | 0/4 runs |

Visitors reached the courtyard in all 192 unsealed runs. Rule 7 reuses the 32 rule 6 pairs to check for a regression under changed movement. It adds no new independent seeds. The garrison win shares have Wilson 95% intervals of 89.28%–100% over each set of 32 starts. No draws, missing finishes or divergent pairs. In each comparison the gain was zero percentage points, with no evidence of a win-rate difference (two-sided exact sign p = 1). Having to earn entry changes timing here. The garrison already wins every open-start case, so the winner alone cannot establish a benefit from the gate. These measurements cannot establish balance in Grand Siege. Do not pool the panels or use the timing columns as device measurements.

Each NDJSON file contains 68 full headless measurements, in order of contested, single and sealed admission, ascending seed within each arm. Each summary identifies its own source hash and commit. To check roster, canonical input checksum, preserved runtime observations, counts, pairing, intervals and output file hash from the repository root, run the following.

```sh
node --import tsx tools/v3-panel/court.ts --revision 5
node --import tsx tools/v3-panel/court.ts --revision 6
node --import tsx tools/v3-panel/court.ts --revision 7
```

To reproduce a measurement, check out the build in the corresponding summary in a separate tree, install with the frozen lockfile and run `node --expose-gc --import tsx tools/v3-lab/run.ts --series court --out test-results/court`. Compare the result field and digest. Process memory and wall times vary on a shared machine. No player uploads are included.
