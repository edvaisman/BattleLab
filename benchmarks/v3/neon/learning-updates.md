# When does a larger model help?

We played the new models through the same engine and checked paired games from both sides. The two large networks below are different. Neon's 2,004,228-parameter teacher uses a gated recurrent unit (GRU) of width 384 and attention over formations and plans. The 2,019,243-parameter model is an imitation experiment with the same training procedure as its smaller siblings. Their results cannot isolate size as the only cause of success.

## Same starts and opponent, different missions

On each map we used two starts and both seats against Balanced. One set has seven maps with one objective, including the obstacle and paired fields. The other has five scoring posts on Supply Lines. Keep their scores separate. There are only two independent Supply Lines starts in this first comparison.

| Candidate | Parameters | Wins on seven maps, out of 28 | Supply wins, out of 4 |
|---|---:|---:|---:|
| Original trained team | 45,830 | 14 | 2 |
| Neon 45K | 44,595 | 15 | 1 |
| Refit from the same demonstrations | 44,595 | 16 | 0 |
| Wider refit | 233,525 | 17 | 0 |
| Widest refit | 2,019,243 | 15 | 0 |
| Two separately trained specialists | 467,050 total | 19 | 0 |
| Neon delivery 19, teacher | 2,004,228 | 21 | 3 |
| Delivery 19, compressed student | 45,830 | 19 | 4 |

The [teacher loader](../../../tools/neon/large.py) requires the three frozen input files from delivery 19 and checks their SHA-256 digests. We compared 24 recurrent evaluations across the independent NumPy and TypeScript implementations. Each chose the same legal action. The largest logit difference was below 0.0000015. Only the offline study reads these files.

We took eight more Supply Lines starts, 68640000 through 68640007, again from both seats. The original team won **15/16**, the teacher **9/16**, its student **14/16** and both mixes of the student and original **14/16**. Differences in architecture, instruction data, training and number of parameters all matter here. There is no case to replace the default with the largest model.

Clearing the widest refit's earlier observations before each neural decision changed which actions it took. Against its own intact 15 wins in 28 single-objective games, the counts were 17 with the General reset, 16 with commanders reset and 17 with both reset. All four versions lost all four Supply Lines games. Resetting recurrent state leaves the latest lawful reports and local inputs in place. This check isolates the use of memory, without identifying what the network remembered.

## Which part of the command chain failed?

Against Balanced on those eight extra Supply Lines starts, the 113K team won one of sixteen games. Changing just its first General decision to the original opening raised it to fourteen. In the reverse direction, the original team went from fifteen wins to zero. The rest of each game uses the receiving team's own policies. This reproduces the [earlier opening test](../../../tools/neon/README.md#a-single-replacement-at-the-first-review) on separate seeds.

We then held the 113K field commanders fixed. We tested a small scoring rule using friendly formations, travel and legal plans. We separately enabled the public scoring schedule, the depot connection bonus, or both. The objective calculations were checked against the engine over all 32 ownership patterns from both sides at the phase boundaries.

| Who chooses the plan | First 16 starts, wins in 32 | Extra 8 starts, wins in 16 |
|---|---:|---:|
| Original trained General | 31 | 15 |
| Scripted Balanced | 17 | 10 |
| 113K General | 3 | 1 |
| Uniform scoring rule | 8 | 2 |
| With the phase clock | 8 | 2 |
| With depot connections | 8 | 2 |
| With both | 8 | 2 |

Adding the clock changed orders in one of 48 games and no final scores. The bonus alone changed none. A model can know how many points a post is worth and still overestimate its ability to take it. Measure arrival and what a transferred formation gives up at its old post before awarding credit. [The relief study](relief.md) includes a direct test of that tradeoff.

## More imitation and further training

The 64 reference games on Neon's earlier training task matched the archived results. On 32 further starts (67000000 through 67000031), with four maps, three opponents and both seats per start, we compared each candidate over 192 games. The original trained pair won 106. Neon 45K won 105. Its evolutionary continuation won 103 and drew two. The new unweighted student won 98. Weighting the student examples by team victory lowered the count to 76. Team success alone is weak evidence that every local choice was useful.

## Check or rerun

Run `python3 -B tools/neon/qualify.py` to check all archived schedules, outcomes, model identities and matched starts. Groups can also be verified separately with `clean`, `continuation`, `capacity`, `memory`, `teachers`, `teacher_staff`, `replication`, `forecast` and `followup`. The opening archive stores two paths per row. These nine files contain 1,392 game outcomes including reference reruns. Many reuse the same start. The score tables also reuse named controls from previous files.

To recreate the filtered models, follow the [training instructions](../../../tools/neon/README.md#rebuilding-the-learning-experiment). The existing setup defines `work` and creates the five packed models. Set `delivery19` to the external folder holding the three frozen artifacts listed in `large.py`. No downloaded program runs in this comparison.

```sh
node --import tsx tools/neon/remember.ts "$work" > "$work/memory.jsonl"
node --import tsx tools/neon/opening.ts 68640000 68640008 > "$work/replication.jsonl"
node --import tsx tools/neon/value-of-time.ts > "$work/forecast.jsonl"
node --import tsx tools/neon/value-of-time.ts 0 8 later > "$work/followup.jsonl"
OPENBLAS_NUM_THREADS=1 python3 -B tools/neon/large.py "$delivery19" "$work/teacher"
node --import tsx tools/neon/large.ts "$work/teacher" verify
node --import tsx tools/neon/large.ts "$work/teacher" 0 1 > "$work/teachers.jsonl"
node --import tsx tools/neon/large.ts "$work/teacher" 0 1 --supply > "$work/teacher_staff.jsonl"
```
