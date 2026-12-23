# How much does a larger team learn from the same number of battles?

Gemini Neon's Team 6 supplied three sizes of recurrent policy for imitation learning. We use those sizes in a different test. A General and its commanders now learn by playing out the consequences of their own decisions. Can the larger teams improve consistently? Is that benefit still there when the new commanders serve under the released General?

## Fix the comparison before training

Use the existing two independent actors and critics, attention over friendly formations and legal options, GRU state per seat and command, prior state stored for each decision, and the original clipped PPO update. There is one gradient step of temporal context. Each level gets the team's reward over its own decision interval. As an experimental control only, repeat the small team with the old clock. No new inputs, tactics, hidden state across teams, strength bonuses, privileged observations or changes to the game.

| Team | General width | Commander width | Combined policy parameters | Clock |
| --- | ---: | ---: | ---: | --- |
| Interval | 40 | 24 | 45,830 | Older, periodic |
| Small | 40 | 24 | 45,830 | Decision |
| Medium | 96 | 64 | 232,646 | Decision |
| Large | 224 | 128 | 1,070,918 | Decision |

Policy counts exclude the two critics used only in training. For each size start from scratch with seeds 19001, 29003, 39007, 49009 and 59011 in order. Block number k starts at 0. Its self-play worlds start at 9,700,000 + 10,000k. Each team in that block gets the same 4,800 worlds and the same per-seat, per-command action sampling streams. Only the small timing controls have identical initial weights. Other widths consume different random draws. Training can change what the two sides do and how many future decisions each sees. These are equal game budgets, not equal compute.

Use 100 batches of 48 games with both sides learning. Use five optimizer passes at learning rate 0.003, CPU float64, one PyTorch thread and the standard advantage and entropy settings. Use the smaller curriculum so we can afford repeated independent fits. Cycle through Four Bells, Salt Plain, Courtyard, Lantern Relay, Long Orchard clearing, North Market 40v40, League Games and Salt Plain. At zero-based game index i force the common first order at tick 20 if (floor(i / 8) + i % 8) modulo 3 equals zero. That gives each schedule position two forced starts and four unforced starts per batch. The default cadence on an eight-slot cycle would always force the same three positions. Forced choices contribute no gradient or recurrent update.

Keep full run histories for **96,000 games**. At each step check PyTorch against the TypeScript scores and successive recurrent states. Match initial policies, accepted choices and first batch endings across both small clocks. Check optimizer and policy continuity. On an invalid trajectory or checkpoint stop and document the problem. Use exactly update 100 in every case. Export six-decimal policy weights with hashes before testing. Discard separate engineering checks and throughput pilots. Do not select a favorite seed or tune on any game below.

## Fresh opponents and a common General

1. Core test on North Market 40v40, Salt Plain and Four Bells in order. On each, play the scripted command hierarchy then the released neural team. Begin at 63,000,000, add 1,000 by zero-based matchup, and use the first 60 seeds of each block, both seats. Use identical worlds for all 20 pairs and the released pair. Each team plays 720 games.
2. Repeat these 720 starts for the commanders of each decision-timed fit under the released General. This changes one level relative to the released benchmark. The General's later observations can still change. A difference from the native team includes compatibility effects. Do not count a repeated score for the same benchmark as a new battle.
3. Transfer the 20 native pairs and the released team to mirrored Four Bells and wooded Long Orchard against the scripted hierarchy, 24 seed pairs each. Then transfer the 15 decision-timed pairs and the release to three 3,000-person battles under profiles-v8. Use Daring on Contested Ridge, Balanced on Wooded Valley and Disciplined on Mixed Crossing. Use four seed pairs per matchup. Start these five matchup blocks at 64,000,000, adding 1,000 for each in order. Keep these small samples descriptive.

Total scheduled evaluation is 15,120 native core games, 10,800 under a common General, 2,016 on unseen layouts and 384 on the three large fields. All games use ordinary legal choices and delayed reports. Freeze both levels and take the highest score with stable tie breaking. Include draws and timeouts.

## What would count as progress

The primary comparison is **large minus small** on the native core test. Score wins as one, draws as half and losses as zero. Weight the five matched training blocks equally. Publish each paired difference, counts in both directions and the overall mean. Give a central 95% interval from 10,000 bootstrap draws using Python Random(63000). Draw five paired training blocks with replacement and, separately within each matchup, 60 seed pairs with replacement. Use the same test draws for every training block and every team, preserving both seats. Five fits still give limited information about run-to-run variability.

Also report medium minus small, small minus interval, comparisons to the release and the common-General results. Report scores and casualties by field, opponent and seat. Compare actual accepted formation assignments, opponent replies, action mix and how often a decision is repeated. Inspect a helpful and a harmful change where available. Report time, parameter counts and the number of decisions trained. Only a positive primary lower bound with gains across at least four training blocks supports consistent scaling here. No automatic promotion or change to the private site follows any outcome.
