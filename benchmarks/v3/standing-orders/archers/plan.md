# How much can a 96 cm change of archer post matter?

Two selected examples motivate a test. In both cases **Hold near edge** and **Spread out** gave a single foot archer formation the same cover task 96 cm apart.

- Wooded Valley, 19,010,002, Indigo against Balanced. Reinforce left at 0:41. Change the left commander's choice at 1:36. No difference in sampled movement, lives, control or ending. [Trace](../memory/valley.json).
- Contested Ridge, 19,000,002, Vermilion against Daring. Keep the team's own plan. Change the left commander at 1:26. In the separate memory replay the archers have a partner. The original order wins, 120–105.85. The wider post loses, 61.90–120. It costs 98 more casualties.

These examples were selected after seeing their endings. Neither enters the following sample. This is an offline experiment with the owner playtest's existing hierarchy and two legal commander choices.

## Fresh schedule fixed before inspection

Take four mirrored 3,000-person fields in order, Contested Ridge, Wooded Valley, Open Steppe and Mixed Crossing. For field index `i` starting at zero use seeds **60,000,000 + 10,000 × i + 0 through 7**. Play each army against Daring and Balanced on the same seed. That is 128 starts. The seed, rival and seat are fixed within each pair. The deployed neural team plays normally until and after the decision. Use profiles-v8 and the same browser setup, equipment, command budget and private observations. Never run the observer's tests inside a learned policy or the player.

At the first eligible review at or after 0:51 (tick 1020), the normal commander must choose near or spread. Both options must be available, each assigning work to exactly one formation, the same unmounted foot archers. The assignment must match in task, partner, method, post and depth, differ horizontally by 0.96 m within 1e-8, and involve no reserve release. Use the first eligible slot in simulation order. Include linked and unlinked cases, both natural choices, and cases where the proposed option goes against the commander's memory. Log whether the rival even has different orders later. Keep all ineligible starts. Do not extend the sample if the change turns out to be rare.

For each eligible start:
1. Play normally through the official result. Play the other option from the identical pre-review world. Only the legal index changes. Preserve the memory update and let the next reviews run normally.
2. Verify prefix, relevant observation, menu, memory before and after, same-review work of both armies, no fallback and the actual horizontal distance of the accepted goals. Stop on discrepancies. The other order fields, all teammates and the rival's simultaneous orders must agree. The special choice must be accepted.
3. From that same checkpoint, repeat the original choice for the first eligible start on each field. Require an identical result, order history, movement and final world digest. For the first seed on each board, also verify the natural ending from tick zero independently with no measurement callback or overrides for Vermilion against Daring.

## Record and report

Primary description is the fraction of eligible pairs whose winner or draw changed. Give the count over all 128 starts as well. Report both directions, score with half credit for draws, field, seat, rival, partner present, elapsed time until superseded, number of natural votes sensitive to prior memory, measurement horizon, casualty and withdrawal changes. Record first different assigned work, actual local leg, formation centers on the five-tick grid, shots spent, people alive, control clock, friendly follow-up and rival response. Use only the shorter ending when comparing two paths. Finish both games even if one looks decided.

A commander choice can also change the command record or a later decision. Check for that possibility before attributing every difference to geometry. A changed target does not guarantee that the current leg or any shot changed. This is a sensitivity study of the legal order and all ensuing effects. No selection of new weights or automatic spacing rule follows from this experiment.
