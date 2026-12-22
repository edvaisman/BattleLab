# What the million-parameter pair learned

Neon Team 6 supplied three pairs of networks with the same observation and action interfaces. The two networks in each pair share an architecture and have independent weights. They encode friendly formations and legal options, pool them using attention, update a gated recurrent state, then score each option. Each commander uses the same local policy with separate memory. Increasing width increases internal capacity without adding sight, command budget or legal actions.

The data included 425 General decisions and 331 field commander decisions from 27 starts. Only multi-option calls produce a row. An additional nine starts provided 119 General and 89 commander labels. The validation starts have distinct seeds and observation hashes. Disciplined and Economical are absent from fitting and supply 54 of the validation labels. These labels identify an existing teacher’s choice. They do not certify it as a good move. The validation set was used in fitting decisions, so it cannot serve as a final, untouched test.

## Check the same labels two ways

The delivered experiment used 20 passes over the same data, batches of 32, learning rate 0.0015 and decay 0.0001. The second track budgeted 18 wall-clock seconds for the General and 12 for the commander. This budget is machine dependent. The static row packer supplied zero prior memory on every call for fitting and validation. With a zero prior those inputs give no task gradient to the recurrent matrix columns multiplying the prior. The game carries a separate state forward for each role and slot.

Astra ran the actual TypeScript inference code on the exported weights. With reset memory all five available checkpoints reproduced the submitted top choices in aggregate and matched reported loss, calibration error and entropy within 0.00005 at each level. The exports use six decimal places. The sequence columns replay each **teacher's** observed path in time order, still scoring the teacher’s action. They do not let the learner's choice change the next observation.

| Model | General / commander widths | Parameters | Reset matches / 208 | With memory / 208 | General / 119 | Commander / 89 | Changed picks |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Small | 40 / 24 | 45,830 | 162 | 163 | 96 | 67 | 7 |
| Medium | 96 / 64 | 232,646 | 167 | 159 | 93 | 66 | 10 |
| Large | 224 / 128 | 1,070,918 | 161 | 159 | 89 | 70 | 12 |
| Small, fixed time | 40 / 24 | 45,830 | 163 | 161 | 92 | 69 | 5 |
| Medium, fixed time | 96 / 64 | 232,646 | 154 | 151 | 89 | 62 | 6 |

The equal-data large pair had lower average negative log likelihood with memory than the small one (0.590 vs 0.601), but fewer exact choices. Its commander matched three extra decisions and its General missed seven more. The large pair is 10,052,975 bytes as received, 3,372,283 bytes in compressed pieces, before runtime costs. The separate fixed-time large checkpoint was absent. Its numbers in [the supplied scores](scores.json) are unverified. None of the five pairs is the deployed team.

## Reproduce

From the root, run `node --import tsx tools/titan-trial/scale/heldout.ts` to validate the [full scorecard](heldout.json). The reader checks shapes, finite entries, dimensions, the count of weights, compressed length, each observation and all original SHA-256 hashes. Each model is split into consecutive chunks of at most 1,650,000 uncompressed bytes, stored in [manifest order](files.json). Decompress then concatenate to obtain the original model bytes. The two compressed data files preserve the input JSONL byte for byte. The files stay out of the game build.

The separate field test replays the Team 6 [stopping points](prefixes.json), then plays through the actual finish. A winner of −1 means still running. A draw is 2. On each start it also clears each experimental team's private state at every call, changing nothing else. The unmodified deployed pair is a separate reference. Run `python3 -B tools/titan-trial/scale/play.py --help` for the archived and live checks.

## Following every game to its end

All 44 submitted stopping points matched. Twenty had no winner yet. Their actual endings were 13 wins and 7 losses for the candidate. Crediting each as a draw would hide those results. [132 complete games](games.jsonl) cover twelve starts per team, eleven team and memory treatments, both armies on each seed. [Matched summaries](endings.json) use one seed per board. The four small boards use the scripted hierarchy. Ridge and Valley use Balanced.

| Candidate | Small boards, wins of 8 | With state cleared | Mixed, wins of 4 | With state cleared |
| --- | ---: | ---: | ---: | ---: |
| Released | 5 | — | 1 | — |
| Equal data, 45,830 | 5 | 5 | 4 | 3 |
| Equal data, 232,646 | 4 | 4 | 2 | 2 |
| Equal data, 1,070,918 | 4 | 4 | 3 | 1 |
| Time budget, 45,830 | 4 | 4 | 1 | 1 |
| Time budget, 232,646 | 3 | 3 | 1 | 2 |

Memory changed accepted assignments in 22 of 40 small comparisons without changing any winner. On the four mixed starts it changed work for all five models in all twenty comparisons. It gained five wins and lost three. The largest pair gained two, despite a slightly worse teacher-label score with state carried on validation. This is a reason to test the effect on fresh starts. The six seeds do not establish an optimal size or a superior policy.

Run `python3 -B tools/titan-trial/scale/play.py` to check the archive, or provide `--run` and an empty scratch directory for a full replay. See the [separate memory protocol](memory-plan.md) for a larger replication.
