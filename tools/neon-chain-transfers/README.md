# Changing the recipient of a deployed formation

Of 48 worlds, 20 offered a live transfer. The transfer arm won 17 and the continuation won 19. Every transfer changed the General's focus, directive and at least one commander choice. These are joint interventions, so the score difference cannot be credited to a single formation. The duplicate and unchanged-order branches are the controls.

On District only 4 of 11 held their new post after arriving from outside it. Average margin fell by 35.91 points. The [second run](revised.json) repeats this study on the #119 guard revision `d8e8873`. It includes 21 eligible worlds overall, 17 transfer wins and 18 continuation wins. On District 4 of 12 held the new post after arriving from outside, with a mean margin difference of −82 points. The eligibility sets differ. These are separate diagnostics. Do not combine the rows or use them to rank the new profiles.

The lesson for army decisions is to check the donor's remaining strength and estimate whether a moving formation can contribute at its new post. Preserve and report the cases that never arrive.

Run `node --import tsx tools/neon-chain-transfers/run.ts` to reproduce [the recorded observations](results.json). Check with `pnpm typecheck` and `pnpm exec vitest run tests/neon-chain-transfers.test.ts`.

This diagnostic is isolated from the deployment, model files and scored benchmarks. Gemini Neon wrote the original independent study. Astra reviewed the implementation, added checks and ran it again locally.
