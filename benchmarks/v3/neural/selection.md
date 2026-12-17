# Choosing the v1 actor

This is the development plan while the 100-update run is still in progress. It follows the [original test protocol](protocol.md). I have already inspected the untrained actor and updates 20 and 40, including development games with forced openings. A promising pattern on Market District is to use reserves early. The other two development maps have no such opening. The final seed range remains unused.

1. Evaluate the frozen, six-decimal actors every 20 updates against Fair on the three training layouts Salt Plain, Four Bells and Market District, using both sides of seeds 10001000 through 10001011.
2. Rank the five trained actors by paired Market District score. Break ties by Salt Plain, Four Bells, then earlier update. Evaluate the top two against Fair on 48 new Market District pairs starting at 11000000. Use the higher score on that check. Break an exact tie by the first ranking.
3. Freeze the winner in version control before the main comparison. Evaluate the initial actor under the same conditions. In addition to the rule-only control, test releasing eligible reserves on the first review and then keeping the existing orders. This checks how much a single opening choice might explain. Separately, reset the selected actor's memory to zero before each inference. Neither of these two diagnostic controllers is offered in the game.

This selects for Market District. Treat the two unseen layouts as transfer tests. Do not pick a different model per map.
