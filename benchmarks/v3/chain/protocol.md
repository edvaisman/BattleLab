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

## Confirmatory test

The primary comparison is the combined learned hierarchy against active Fair on Market District after a common release. Reserve seeds 30000000–30000099. Play each seat on every seed, 200 complete games. At tick 20, both seats use ordinary Neural v1. Verify every reserve recipient and compare the entire pre-switch snapshot across arms. Then hand control to the two assigned controllers in memory. Preserve world, commitments, existing orders, clocks and dispatches. Remove prior neural metadata for the new controllers. Record these as offline experiments. The first independent review is at tick 120.

The primary effect is the mean of the two-seat scores minus 0.5. With 10,000 deterministic seed-pair bootstrap resamples, a lower 95% bound above 0.5 for the score counts as evidence of improvement. An interval touching or crossing 0.5 is inconclusive. A lower score remains a reportable outcome. Do not tune on this test.

Use the same 100 seeds for controls with learned General only, learned commanders only, both rules, and the old Neural v1 continuation. Compare against the same Fair opponent, pairing by seed and seat. Use these effects to distinguish a better general strategy from a better tactical controller or a stronger action menu. With ordinary openings, measure against Fair, Neural v1 and the rules-based chain. Test transfer to smaller maps, including mirrored Four Bells and wooded Long Orchard. These comparisons are secondary. No automatic promotion or change to existing scenarios follows from them.

## Development

Fit the first pair from scratch on seeds 4000000–4005759 with initialization 241. Use nine training layouts and match the opening in a rotating third of games. In the forced subset, commit reserves if available and keep existing orders otherwise. Do not sample or assign credit for forced decisions. Inspect the untrained control and updates 20, 40, 60, 80, 100 and 120. Evaluate on distinct development worlds, accounting for the matched-opening District result and ordinary play on the smaller fields. Use separate development seeds for confirmation if further training or action changes are warranted. Record the selected actor hashes and the rationale before running the reserved sample.

The development screen starts at 16500000 for each arm. Use eight District pairs after the common opening, five with a free opening, 20 each on Salt Plain and standard Four Bells and 12 each on Courtyard, League Games and the Orchard clearing. Rank checkpoints by 45% common District, 15% free District, and 8% for each of the other five boards. Break ties by matched District score, then its point margin, then earlier update. Keep the untrained model as a control. Compare finalists on fresh development seeds before selecting. If the experiment reveals that changing the action set or training recipe is necessary, describe those runs separately.

## Second training run

The scratch policy at update 20 repeatedly selected full frontage. Replacing that choice with its runner-up helped on the development worlds. At update 40, the policy preferred holding the near edge and trailed the rules hierarchy on the Courtyard, League Games and Orchard clearing. The early results raise a concern about collapsing onto a single method. Keep these exploratory interventions separate from the deployable policy. Do not remove a tactic based on these scores.

Initialize another pair from demonstrations by the rules hierarchy on seeds 6000000–6000239. Collect the legal input and preferred action **before** occasionally playing another action to expose later decisions on unusual trajectories. Use 192 full games to fit the actors and 48 to select the epoch for each actor by lowest held-out negative log likelihood. Use up to 20 epochs, eight-decision truncated recurrence, 5% label smoothing across legal choices and the same mixed schedule. Retain a supervised-only control.

Continue with 60 updates of 48 self-play games, seed 242 and training worlds 7000000–7002879. Use a lower learning rate of 0.0005 and three PPO passes. Keep the same forced-opening fraction and team feedback. Record the supervised start and updates 20, 40 and 60 on the original development screen. Imitation accuracy measures agreement, not playing strength.

Confirm the best deployable self-play pair from each training run, the supervised start and the all-rules control on a **fresh development screen starting at 17500000**. Double every sample count and retain the same weighting. If further training is warranted, specify it before evaluating that extra candidate in the fresh screen. The official 30000000 series stays locked until selection ends.

## Opponent rotation and credit timing

The first two runs assign changes in the team score and remaining strength in 20-tick blocks. Decisions occur at ticks 20, 120 and so on. This can credit a new choice for changes up to 19 ticks before it was issued. Preserve `--feedback interval` to reproduce those runs. For a third run use `--feedback decision` to give each sampled choice the exact change from the last scored world before that choice to the one before the next choice in this slot. Stop the final interval after the last tick, including the result bonus once. A forced opening does not start a trajectory.

Initialize on the same rules demonstrations. Use seed 243 and training worlds 8000000–8002879. Keep 60 updates of 48 games, learning rate 0.0005, three PPO passes and the mixed curriculum. Enable `--league` to rotate the opponent. Of 2,880 games, 1,880 are live self-play, 480 are against scripted commanders and 520 are against active Fair. Exchange the opponent’s seat across repetitions of each layout. Each fixed opponent contributes zero gradients. The 80 forced Market District openings use the identical Neural v1 handoff from the primary design, split equally between self-play and the Fair opponent. On smaller layouts leave the existing one-third forced self-play curriculum in place. Keep the opponent and score observable only to the trainer except for the public game information in each observation.

Test updates 20, 40 and 60 on the same development screen and advance the highest-ranked one to the fresh development confirmation. This is a new training recipe. A change in strength alone cannot identify credit timing, exposure to fixed opponents or an initialization seed as its cause. Check the accounting separately by replaying the *same* action stream under both conventions.

## Control correction during development

The [relief intervention](relief.md) identified false completion and prolonged waiting during player holds. We changed live partnerships, including the eligibility of odd teams and pairs whose partner is no longer available. The first three training runs and their initial development screenings use the prior partnership behavior, up to `daec53f`. No network input widths, menu identifiers or physics of the older modes changed. Keep these exploratory scores distinct from the revised command behavior. Run **every finalist**, including the rule and untrained controls, on the revised version in the fresh 17500000 confirmation. Use the same version for the locked comparison. Do not treat scores across engine revisions as isolated effects of training.
