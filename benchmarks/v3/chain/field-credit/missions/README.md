# Formation orders and their consequences

The [study plan](plan.md) was fixed before collection. The model is an offline adviser to the existing neural commander. BattleLab still uses the deployed weights. No gameplay, save format or battle rule changes are needed to run this experiment.

## Inputs and forecasts

* First join each proposed assignment to the correct formation. A formation with no replacement work keeps its current task, method, destination and local partner. Strip the identifiers, rank and proposed tactic label. The local input has 56 context and memory numbers, 80 numbers per formation and 36 per proposed assignment. The estimator receives no other branch's predictions or physical state.
* Encode each local member with the shared context. Condition each proposed order on the member receiving it. Learn a per-member gate and use attention to pool the resulting assignments for that option. Compare each option to the mean of all valid options and combine it with the context. Two residual layers feed eight real-valued estimates. Padding is masked for both member and option pooling.
* Predict the changes in relative control and relative available strength, the original members' share of person-ticks inside the objective, and the signed result if the battle ended within the horizon. Do this twice at 100 and 600 ticks. Include the actual decision tick and stop at the official ending. Use the previous completed tick as the origin.
* The primary loss is the average squared error on all within-menu differences in the longer-horizon value. Average menus equally. Add half the average squared error on the eight physical and outcome targets. Use AdamW, gradient norm limit 1, batch of 128 menus, and a cosine schedule from 0.001 × √(64 / width) to 0.00003. Pass order is shared across sizes. The five fits include three unlabelled models with 53,129, 405,129 and 2,092,169 parameters, a small model with tactic labels, and a small model with shuffled action-to-outcome labels.
* The selected model may change one legal vote per army in 30 seconds. An empty assignment can be a deliberate decision to keep current orders. Require its list of newly addressed formations to equal the accepted list for that commander. Count a change in a proposed order, a different accepted-work record, a changed trajectory and a different match outcome separately.

## Checks and reproduction

Use the repository root, Node with project dependencies, Python 3.12.14, PyTorch 2.9.1 CPU and NumPy 2.3.5. Use a new scratch directory for each experiment. Collection and batch evaluations resume from already validated rows.

```sh
export PYTHONPATH=tools/command-chain OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1
python -m unittest missions.test_missions
pnpm exec vitest run tests/chain-missions.test.ts
python -m missions.collect --run /tmp/battlelab-missions --workers 3
python -m missions.source --run /tmp/battlelab-missions
python -m missions.train /tmp/battlelab-missions/fit
python -m missions.score /tmp/battlelab-missions/fit --archive
python -m missions.play --run /tmp/battlelab-missions/evaluation --workers 3
```

Keep both perspectives on a given seed in the same split. The mirror rival must yield the same terminal world digest for both. Compare canonical float32 inputs after joining assignments to members. Exclude cross-split overlap before scoring. The independent reader checks prediction errors, actionable choices and separate member and option permutations. A matching reader establishes that both programs execute the same estimator. The fresh full games test whether that estimator helps.
