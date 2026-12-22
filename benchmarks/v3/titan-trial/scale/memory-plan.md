# Memory transfer trial

After finishing the Team 6 capped games we saw the 1,070,918-parameter imitation pair win three of four mixed starts with recurrent state and one with state cleared. The 45,830-parameter imitation pair won all four with state. All four starts were used for discovery. This is a separate replication using disjoint worlds.

Freeze Team 6’s equal-data checkpoints, the live pair, the ordinary V3 rules and the score below first. Do not change the training, choose new starts from results, score partial games, or stop for a favorable result. These are large, very lightly trained models. An imitation score cannot decide this comparison.

## Primary question

Does passing each level its own previous memory improve the large pair's game score relative to clearing both states on each choice? Every other choice uses the same observations and legal menu. Play to the real terminal tick. Count wins as 1, draws as ½, losses as zero. Average within each seed's two seats before combining equally across the four fixed field and opponent combinations. Report a paired percentile interval using 10,000 resamples of whole seeds within each combination, with random seed 530109. Include the paired changes in outcomes, control margin, losses and accepted assignments. Use the endpoints as uncertainty estimates. Do not use this schedule for tuning or promotion.

## Design

For each block use offsets 0 through 15 from the listed seed. Play both armies as the candidate on each seed. The other army always uses the indicated profile. All boards have 3,000 people, fair reports and profiles-v8 actions, score and timing.

| Seed | Field | Opponent |
| --- | --- | --- |
| 53010000 | Contested Ridge | Balanced |
| 53011000 | Wooded Valley | Balanced |
| 53012000 | Open Steppe | Daring |
| 53013000 | Mixed Crossing | Disciplined |

The first two are replications. The other two change environment and opposing style together. They measure transfer to those combinations. They cannot isolate the cause of a field difference.

Run nine teams on every start, for 1,152 completed games. Use the released pair and the small imitation pair with memory, the same small imitation pair without memory and the large imitation pair in four treatments. Keep both memories, discard both, discard only the General's prior or discard only each commander's prior. Also cross the two sizes at the command boundary both ways, retaining each policy's own state. No hidden information is moved between networks or commands. Repeat the untouched large team on the first seed in each block in both seats, using a second path through the ordinary inference code. Require eight exact controls. Fail on a mismatched opening for memory treatments, missing or illegal order, identity mismatch, altered live rules, partial row or inconsistent result.

Other questions are exploratory. Report where the benefit or harm occurs, the two level swaps and dependence on candidate size. Track assignments and objective time through both matched runs. A difference in orders alone is evidence of a behavior change. It cannot establish useful anticipation, opponent recognition or deliberate deception.
