# Teaching a General to predict what follows a command

[Plan fixed before collection](plan.md) · [Implementation](../../../../../tools/command-chain/general/) · [Companion commander experiment](../missions/plan.md)

Suppose a General can either protect the left flank or transfer another formation. Both selections are legal. The important differences may appear when the other army reacts, or even several minutes later. We let both sides play each choice to the end. In the training examples the General gets the situation it actually saw and the choice being considered. Later events are the answers it learns to predict.

## The adviser

The existing neural team supplies the ordinary decisions. A second, independent network advises only the General. It forecasts each legal option from a shared, evolving summary of the battle. Both the deployed General and its field commanders keep their real recurrent updates. An override can change a field commander's subsequent observation, roster and orders. The adviser records the option actually chosen. There is no access to hidden positions or opposition memory.

At a vote the model reads 80 numbers for the current situation and 112 for the **previous** selected action. With no previous vote those 112 numbers are zeros. A linear layer and tanh feed a single-layer gated recurrent unit (GRU). A separate shared layer encodes each present option using its 112 features. A joint layer sees the memory, option and their element-by-element product. The output predicts eight results. Changing an option cannot change memory at the decision that offered it. The two roles can have different opinions without sharing state.

| Hidden width | Trainable parameters | Raw bytes |
|---:|---:|---:|
| 64 | 57,416 | 229,664 |
| 224 | 523,496 | 2,093,984 |
| 576 | 3,170,888 | 12,683,552 |

All forecasts use the same eight targets. The first three are game score, final normalized control lead and the difference in proportions still fielded. For the next 20 seconds, or to the end if sooner, the other five measure any accepted work, the fraction of those orders reached in time, the proportion of the army in the objective averaged over ticks, the fraction lost and any later opposing review that gave new orders. A reply is counted separately from a different reply relative to the ordinary game. An order superseded before arrival has no arrival credit. The ranking is the first prediction plus 0.10 times the second and 0.05 times the third. Legal menu order resolves ties.

## Training and measurement

Every genuine vote with a choice contributes factual supervision, including votes in short games that never reached the requested turn. We also give each matched menu equal weight in predicting absolute outcomes and learning differences. Pair errors average over the distinct pairs within a decision, then across decisions. The ordinary branch is intentionally present in both sources. There is no padding label and the hidden state is reset between battles. The [loss](../../../../../tools/command-chain/general/model.py) uses a weighted squared error, a pairwise value term and pairwise errors for the eight outputs.

Use 12 passes, batches of 96 trajectories, AdamW with weight decay 0.01, learning rate 0.0015 × √(64 / width) decaying by cosine to 0.00001, gradient norm limit 1.0 and a single deterministic CPU thread. Seed 61001 initializes each run, 61002 permutes the example order and 61003 shuffles the arm labels for the negative control. Width 224 also trains from scratch with no recurrent history and in a separate run with only matched labels shuffled within each menu. Those controls are excluded from selection. Selection minimizes the gap between the best realized value at each decision and the realized value of the top forecast, averaged across decisions in the selection split. A tie goes to the smaller model then the earlier epoch.

The sealed report compares all three widths and both controls. For every recurrent width it also removes history or reverses the earlier observation/action pairs at inference. In the reset exercise the current features still include the legal status, timing and report flags of that vote. We count repeated inputs across splits, cases where two different plans have identical feature bytes and whether either plan could have changed the result. This matters on small symmetric maps.

The independent TypeScript implementation receives only observation bytes and a list of legal alternatives. It reconstructs the GRU from little-endian float32 weights. Python compares its memory, eight outputs, action value and choice to PyTorch, including any close calls. A separate test plays an advised choice from the initial start, then checks its ending, execution window and first changed orders against the independently restored matched branch. This exercises the complete game path without using a test label to pick a move.

## Reproduce from the repository root

Install the locked Node dependencies, Python 3.11 or later, CPU PyTorch and NumPy. Use the exact versions recorded in the selection for byte comparisons. Use an empty directory for a new run or the same directory to resume the same frozen schedule. The run never writes the deployed weights.

```sh
export PYTHONPATH=tools/command-chain
export OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 MKL_NUM_THREADS=1
pnpm exec vitest run tests/chain-general-forecast.test.ts
python -m general.test_general
python -m general.source --run /tmp/general/collection --workers 3
python -m general.source --archive /tmp/general/collection
python -m general.train /tmp/general/fit
python -m general.score --parity /tmp/general/fit
```

Record the selection and its SHA-256 before measuring sealed or fresh results. The time fields in a new run will vary. An existing evidence directory is write protected by comparison. Use a separate working tree without the old generated fit and evaluation files when generating a new result.

```sh
python -m general.score --archive /tmp/general/fit
python -m general.play --run /tmp/general/forward --workers 3
```

After generation, run `python -m general.source`, `python -m general.score` and `python -m general.play` with no arguments to verify the published receipts, forecast summaries and game estimates. The selected model is sufficient for a fresh replay. Other models can be retrained and checked against their individual digests.

The ordinary match record also includes a legacy field named `utility` for compatibility. It is never the ranking function in this study. The adviser can only be consulted offline in these experiments. There is no automatic promotion.
