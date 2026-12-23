# Which formation played which games?

The 21,482-parameter recurrent file in the drop wins **15 of 16** games in the advertised evaluation. The loss is Ridge 19000001, seat 0. Its match data agree on the last eleven games. Two possible earlier files both reproduce the first five games exactly and win **16 of 16**. Treat the 16-win report as unresolved until we can pin each game to its input file. In future runs, include that file's digest on every row and write a new file for each candidate.

## Evidence

* The independent harness in `../formations.py` uses three checkouts. Four disabled cases in all three produce identical outcomes and digests. Eight live holds (ticks 61 through 180) and the same eight resumed at 121 check authority and recovery.
* The 7,178-parameter feed-forward policy reproduces all 18 submitted Fair versus Fair starts (15 wins) and all 48 submitted neural team tests against several opponents (31 wins). The recurrent policy reproduces 11 of 16 Fair versus Fair starts. The first five mismatches include the flipped winner. See `benchmarks/v3/titan-trial/{formations.jsonl,recurrent-differences.json}`.
* On the same 16 Fair starts, feed-forward wins 14. The recurrent model gains two and gives one back. Clearing the recurrent state every tick cuts its wins from 15 to 11. On **eight different starts with both hierarchies driven by neural-v2**, retaining that memory yields 6 wins against 7 with memory cleared. These small paired checks cannot establish a general advantage. This code stays offline.
* In a second harness, the submitted evaluator runs 18 games per candidate (16 evaluation, 2 training). Compare game fields, excluding wall time and inference timing. Recompute the training fitness separately. Starting from the delivered weights, replay the training log's noise draws in order, including draws for rejected mutations. For each scalar take nearby six-decimal candidates, apply the three accepted mutations in order with float32 addition and decimal rounding and check exact agreement with the final weights. See `rebuild.py`, the supplied history in `changes.json`, and the row comparisons in `replayed.jsonl` under the benchmark history directory.
* The original values are ambiguous. Within this neighborhood 167 initial scalars have multiple solutions. Two examples differ on 46 scalars at g1_c4 and produce identical measurements in all 18 games. Both reproduce that candidate's two recorded training games (mean fitness 1.5547). The delivered g2_c4 reproduces both of its training games (1.5843). The split in the evaluation data is consistent with a change of file partway through. Only the original checkpoint and run records can settle provenance. These reconstructions are diagnostic witnesses and must stay out of deployment.

## Reproduction

Run from this branch's root with the locked Node dependencies installed. Python 3.12 and NumPy 2.3.5 were used for the reconstruction. The first commands validate the archived results without simulation.

```sh
python3 -B tools/titan-trial/formations.py
python3 -B tools/titan-trial/history/replay.py
PYTHONPATH=tools/titan-trial:tools/titan-trial/history python3 -B -m unittest test_history
```

For fresh simulations choose unused scratch directories. The two generated worktrees contain only the offline experimental hooks. Keep the original checkout clean.

```sh
python3 -B tools/titan-trial/prepare_bridge.py /tmp/bl-ff
python3 -B tools/titan-trial/prepare_bridge.py /tmp/bl-gru --recurrent
(cd /tmp/bl-ff && pnpm install --frozen-lockfile)
(cd /tmp/bl-gru && pnpm install --frozen-lockfile)
python3 -B tools/titan-trial/formations.py --out /tmp/bl-replay --first /tmp/bl-ff --second /tmp/bl-gru
python3 -B tools/titan-trial/history/replay.py --engine /tmp/bl-gru --out /tmp/bl-history --workers 2
```
