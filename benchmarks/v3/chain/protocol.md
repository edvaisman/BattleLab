# Two levels of command

The previous General beat Fair in 162 of 200 Market District games. Simply releasing reserves and then using Fair won 164. With both armies given the same opening, Fair beat the trained policy 113–87. These findings set the controls for this experiment.

## Sequence

1. Make a playable rules-based hierarchy. Check the full path from an army decision through commander dispatch to unit motion and combat. A unit here is one existing formation. Transfers must never clone people, change slot identities, or overwrite a human order. Freeze this interface before comparing learned policies.
2. Fit distinct policies for the army and its commanders. Share the commander weights among commands, with private state for each command on each side. Keep the individual game logic fixed. Check deterministic TypeScript inference against the learner. Use self-play, preserve the all-rules control, and measure what each policy contributes separately.
3. Select weights on development games, freeze them and record their hashes. Test on fresh worlds with exchanged starting seats, full games and ordinary scoring. Include opponents that already commit reserves. Test the release followed by active Fair directly, and standardize both sides' opening orders in an additional experiment. Keep the original Fair, Neural v1 and all prior replay fixtures unchanged.

## Evidence

* Only friendly information, public game state and delivered reports may enter army and commander inference. No full-board lookup, opposing memory, seed, scenario name, unit name or side tag as features. Check report expiry and a hidden movement control. Keep any training feedback outside the player path.
* Measure changes to actual orders, unit movement, occupation, team composition and outcomes. Include a case where the first preference does not help. Separate command ownership from accepted orders. Count score as wins plus half of draws divided by games. Resample complete two-seat pairs for 95% intervals.
* Development seeds are below 20,000,000. Reserve 30,000,000 and above for this version's final evaluation. Keep the mirrored Four Bells and wooded Orchard out of training and selection. Publish the specific primary match and sample counts before running the held-out comparisons. Avoid selecting a checkpoint or hand-editing a rule from the final outcomes.
* Keep Fair as default during this stage. Repeat earlier replay checks and test mobile-size recovery and Worker playback separately. No neural policy per individual soldier at this stage.
