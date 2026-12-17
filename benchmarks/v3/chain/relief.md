# A player takes the replacement out of a relief

On Salt Plain 16920000, sp_b2 expected sp_b1 to relieve it at tick 420. The player ordered sp_b1 to hold at 421. At 482 the old controller treated proximity to the held unit as a completed relief. On 16920003 a different unit was still covering for a replacement 800 ticks after the review.

The probe selects the first live, unfinished delegated rotation in each of 12 command-rules games. It saves the state immediately after the order and issues one real player hold on the replacement. Stop after 800 more ticks or the end of the game. Eight games offered an opportunity. Four registered a handover during the player hold. Three others kept the relief order until the end of observation. The remaining case left the order without a recorded false arrival.

The revised version loads each of the eight original states, verifies the pre-intervention digest and submits the same hold. All eight now cancel the dependency in one tick, retain the player hold, and keep the outgoing unit on its assigned ground. **No false completion remained.** Four games were ineligible. A fresh run with the new logic also changed the earlier play of seed 16920007 so it no longer supplied this opportunity. The saved-state test preserves all eight comparisons.

[Original rows](relief-original.jsonl) · [Revised rows](relief-fixed.jsonl)

## Reproduce

Use a separate working tree at `daec53f` with dependencies installed. Copy `tools/command-chain/relief.ts` from this revision into its same path in that tree. Use a new local folder for snapshots. Run the first command from the earlier tree and the second from the revised one. Use the same Node 24 version and only your own local snapshots. The serialized snapshots are temporary data for this offline experiment.

```sh
node --import tsx tools/command-chain/relief.ts --save /tmp/battlelab-relief > /tmp/original.jsonl
node --import tsx tools/command-chain/relief.ts --compare /tmp/battlelab-relief --verify > /tmp/revised.jsonl
```

The fix also breaks stale delegated links to units in other commands or under player control. A two-team alternating order requires both teams to have the pairs drill, sufficient people and ammunition, reciprocal links and the same commander. The odd remaining team can act independently. This leaves the existing drill among members of each team intact.
