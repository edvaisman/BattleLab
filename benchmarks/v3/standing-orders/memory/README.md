# When a commander's memory changes an order

[Play the two examples](../../../../tools/field-lessons/desk/memory.md). Both start with a single General choice. The decision under test comes later, with the rest of the army on automatic. These are separate from the registered 64 standing-order comparisons. The evidence here concerns two selected decisions, with no claim about the frequency or average benefit of such changes.

## Reproduce

From the repository root on this revision with installed dependencies, use the following commands. The trace programs check the saved files byte for byte. Pass an empty output directory in place of the evidence directory to generate fresh copies.

```sh
node --import tsx tools/field-lessons/desk/memory-trace.ts benchmarks/v3/standing-orders/memory
node --import tsx tools/field-lessons/desk/memory-trace.ts benchmarks/v3/standing-orders/memory --valley
node --import tsx tools/field-lessons/desk/memory-check.ts
node --import tsx tools/field-lessons/desk/memory-check.ts --valley
node --import tsx tools/field-lessons/desk/reply-check.ts
```

- [Contested Ridge](ridge.json) changes the accepted assignment for formation 8, the Reserve Spears. Its previous assignment came at tick 1020. In the alternative, no new order replaces it at 1420. Both games issue identical cover instructions to formation 4, the Right Archers. Formation 8 has the same destination in both runs again at 1720. This does not undo movement or accumulated consequences.
- [Wooded Valley](valley.json) changes one archer post at tick 1920. Compare the accepted goals with the actual formation paths and official results.
- Each JSON contains two complete endings, prefix and decision receipts, the accepted work on the tested review, the first later friendly and opposing changes, formation samples and local activity intervals. Formation and seat numbers are zero-based. Divide ticks by 20 for seconds. Coordinates are in metres. An order describes a target, not evidence of arrival.
- The trace tool builds a fresh simulation for each arm without the player's worker, log, replay recorder or substitution mechanism. It independently checks the same pre-decision world, policy arguments, output including memory, opponent assignments and unchanged teammates. The current choice must be legal and match the fresh-state preference. It then substitutes only that index, preserving the original recurrent state. The two active policies never receive the observer's data.
- It compares all formation centers every five ticks and surviving members and control every tick over the shared duration. `null` means no measured difference at that resolution. The local formation samples cover up to a minute. `until` counts up to 400 consecutive active ticks from the intervention until a new assignment, withdrawal, routing, reforming or death. Never compare totals across unequal windows. On the Ridge, those windows are 400 and 300 ticks. Use the common timestamps in `marks` instead.
- The exercise checks independently reconstruct the earlier choice labels, count of earlier observations required, exact first changes and endings. They reject stale requests, check the public state for private fields, and verify return and undo. The last command also checks the existing paired review against Daring.

The trial measures whether earlier observations affected the choice at a fixed review and whether changing that choice altered the game. No claim is made about what an individual recurrent cell stores or whether a different training approach would have made a better decision.
