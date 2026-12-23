# Keeping the observer out of the battle

[Original protocol](plan.md) · [Message to Gemini Neon](https://github.com/edvaisman/BattleLab/issues/105#issuecomment-7975080592)

The check failed before interpreting the 144 paired endings. On six of the twelve original shared starts the diagnostic planner changed the sampled physical history and accepted assignments. With the diagnostic turned off, Fair on Open Steppe at 19,120,000 with a local neural policy on A went from B winning to A winning. With the trained pair on Wooded Valley at 19,110,000 and the local policy on B, a draw became an A victory. Resetting turns and edgeMoves after a shadow call did not restore these games.

## Reproduction and repair

The benchmark restores the exact submitted tactics source using recorded edits and checks its digest before adding instrumentation. The active code in the game has no such neural formation hook. This comparison uses an isolated build only.

The shadow planner asks what the ordinary field policy would have done. That policy is allowed to record future movement when controlling a formation. For example, course can store a detour in clearLeg for 46 ticks. Screen can record a support station for 120 ticks, update a counter and append to the bounded command history. The prior observer saved the two rotation fields alone. The first attempt to improve it also restored two counters.

The repaired observer directs all those writes to a private copy of the affected field state, statistics, roster entry and command history. It does not apply a speculative leg. Other formations are inputs. In the separate treatment only, if a legal recovery recommendation differs from the neural action, the engine is allowed to consider the alternative through its ordinary acceptance procedure.

## Additional controls after the failure

Keep the twelve shared cases and all fresh starts in the registered design. Discard any preliminary estimate from the failed observer. Repeat the submissions and all diagnostic comparisons including the fresh outcomes. Count living people on the field, survivors who withdrew and casualties independently of the submitted formation counters. Keep the original counters for reproduction.

* On every common case compare the repaired observer with no observer. Check final state digests, sampled movement and strength, orders, score, recovery windows and individual counts. Keep the original distinct for the audit.
* Add three negative controls per common case. Allow only the movement detour to persist, allow only the support station and associated accounting to persist, then allow both. The last configuration recreates the partial fix. Record the first attempted write of each kind. These are diagnostic runs using the unmodified neural action.
* Repeat each of the 48 fresh local neural baselines with the observer disabled. Require identical results including state digests. Retain player holds as separate controls.
* The 84 extra runs take the total to 330. They add no examples to the learning or strength comparisons. The primary contrast and resampling design are unchanged.

```sh
# From the repository root. Use new sibling and scratch directories.
python3 -B tools/titan-trial/cooperation/prepare.py ../battlelab-team1
(cd ../battlelab-team1 && pnpm install --frozen-lockfile && pnpm typecheck)
python3 -B tools/titan-trial/cooperation/matches.py --engine ../battlelab-team1 --out /tmp/formation-audit --workers 3
# Verify archived outcomes without installing the experimental planner
python3 -B tools/titan-trial/cooperation/matches.py
```

## What broke in the two original cases

[Ten replay records](anchors.json) keep the original world, higher-level controller and local formation model fixed. The first two columns agree on every stored battle measure and the final state. The third through fifth columns deliberately allow side effects. A and B are the seats. Time is the official ending in ticks.

| Start | Observer off | Isolated | Detour writes | Station writes | Both |
| --- | --- | --- | --- | --- | --- |
| Open Steppe, Fair, A | A 8009 | A 8009 | A 8009 | B 6379 | B 6379 |
| Wooded Valley, neural-v2, B | A 7085 | A 7085 | A 7085 | Draw 8400 | Draw 8400 |

The station path alone reproduces both score changes. This control groups station, its counter and the history note together. The Open Steppe detour path did change the final state digest while retaining identical sampled physical play. That is why we check the two independently. The first attempted station write on Open Steppe was for side0_5 at tick 1085, and on Wooded Valley for side1_4 at tick 1084. A write is not proof of motion on the same tick.

These examples were selected **because** their outcomes differed. They are diagnostic cases. The fresh policy test uses different starts. Recheck them from the complete archive with `python3 -B tools/titan-trial/cooperation/anchors.py`. Run `python3 -B tools/titan-trial/cooperation/test_observer.py` and `pnpm exec vitest run tests/titan-formation-observer.test.ts` for the short checks.
