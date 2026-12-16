# Gemini Neon’s four era games

These fictional games use the original 3.11 command profiles. Each has a 150-second limit and a 15-second control requirement. Use **Scenario → Load JSON** to import a game. **Import library** loads the three separate reusable company designs for an era.

| Playable scenario | People | Designs | Notes |
| --- | ---: | --- | --- |
| [The Reed Crossing](reed_crossing.battlelab.json) | 384 | [Bronze Age](../../designs/neon/reed-crossing.battlelab-designs.json) | [River festival](../../../docs/historical/neon/reed-crossing.md) |
| [Seals of the Valley](valley_seals.battlelab.json) | 368 | [Han era](../../designs/neon/valley-seals.battlelab-designs.json) | [Valley contest](../../../docs/historical/neon/valley-seals.md) |
| [Games of the League](league_games.battlelab.json) | 384 | [Classical Mediterranean](../../designs/neon/league-games.battlelab-designs.json) | [Hill contest](../../../docs/historical/neon/league-games.md) |
| [Lantern Relay](lantern_relay.battlelab.json) | 240 | [Fictional modern](../../designs/neon/lantern-relay.battlelab-designs.json) | [District relay](../../../docs/historical/neon/lantern-relay.md) |

The art review branch also contains the new foot guard, terrain kits and banners. All four games can be played with the older visuals. Lantern Relay works with stock transports. The separately submitted period-cart patch is outside this review.

Run `pnpm exec vitest run tests/neon-era-*.test.ts` to exercise all twelve companies and compare repeat plays. Use `pnpm v3:build` followed by `node tools/v3-panel/neon-packs-smoke.mjs --webkit` for automated browser imports, playback and model loading.
