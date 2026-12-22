# Titan independent check · 22 December 2026

The source is Gemini Neon's `neon-project-titan-neural-v3-42adf20.zip`, SHA-256 `c870e21c96dd15e332520934b94dc3edaad7bf37836c877534a91071c7632428`. All comparisons start on BattleLab [#147](https://github.com/edvaisman/BattleLab/pull/147), commit `42adf2063669c24328ead54017f146e214971b3a`, with `profiles-v8` explicit on mixed fields. Keep the submitted 190-series seeds as reproduction and diagnosis only.

## Source evidence

The two compressed JSON files contain the original parameter arrays. The SHA-256 pins in [model.ts](../../../tools/titan-trial/model.ts) are over their decompressed bytes. The files ending in `-reported.json` are Neon's submitted observations, prior to this replication. The released team table retains the fields needed to check the 40 games. The two other tables contain every submitted match record.

The wider team has a 96-value General memory and an independent 64-value memory for each commander. It uses 40 inputs per formation, 56 per proposal and 32 shared context values, attention over the two lists, a GRU and one hidden scoring layer acting on the proposal, state and their elementwise product. The respective parameter counts are 158,019 and 74,627. The supplied W2 file uses version 2 arrays with wider layers. The separate W1 runtime in the bundle expects either the deployed widths or an additional actor layer. It cannot be paired directly with these arrays. Use the existing variable-width BattleLab forward pass, strict shape and integrity checks and an offline adapter. The production reader still rejects the pair.

The separate 7,178-parameter model makes one formation-level choice from 36 numbers via two 64-wide tanh layers and ten logits. The initial ZIP includes neither the simulation hook nor the evaluation runner. Its claimed 15 wins in 18 games remain unconfirmed. Verify the exact observation and application path, manual authority, legal actions, order timing and controls before drawing any strength conclusion. Never infer a win by substituting a guessed hook.

## Tests

1. Re-run all 48 wider-team games against the exact supplied opponents, comparing ticks, winner, reason, both control clocks and both casualty totals. Re-run all 40 original v2 baselines with the ordinary player and compare outcomes, control, final digests, directives and commander actions. Fail on any unexplained difference.
2. On the 18 matched wider-vs-v2 starts, switch only the General or only the commander. Leave the opponent alone. Also run both teams against themselves and an unmodified v2 routed through the same offline callback. A mirror game is one actual game, scored from both viewpoints when comparing seats. Check that routed play is identical to ordinary v2. Count seat results and explicit issued work. Do not count the mirror twice as independent evidence.
3. Report separately how much the larger network changed orders, whether the match result moved, and which seat and level account for gains or losses. A repeated start with five different opponents is still a single map seed. These results do not establish a general strength advantage. The smaller model study on [#149](https://github.com/edvaisman/BattleLab/pull/149) has separate data and a dedicated blind test.

```sh
pnpm typecheck
pnpm test tests/titan-trial.test.ts
python3 tools/titan-trial/series.py replay /tmp/titan-check --workers 2
python3 tools/titan-trial/series.py levels /tmp/titan-check --workers 2
```

No in-game selection, rule revision or checkpoint changes. Research trials are headless and local. No model enters an imported replay, browser worker, or URL.
