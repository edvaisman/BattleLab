# When should a commander report a blockage?

On the Contested Ridge, a stationary formation under orders could be defending a front, shooting, recovering, or physically stuck. The original six-second sample checked center displacement and distance to the guide's next point. It also charged time spent in a queue against a newly cleared path. A warning feeds both the local path search and the General's choice of orders.

## Play and inspect

Open the V3 build with `?mission=v3_contested_ridge&field=profiles-motion-v1`. Select **Mission → Groups** and read **Last movement check** alongside the current assignment and order. **Save JSON** preserves this field. Remove the field override to use the authored rules. The opt-in shares the army scheduling, fair sight checks, and command behavior of `profiles-v2`. It uses no board name or team preference. The V2.1 route and earlier field versions keep their original behavior.

- A queue, deliberate hold, regroup or local arrival ends the current obligation to move. A fresh observation starts when a route opens. Updating the order or moving the guide alone gives no progress credit.
- Every six seconds, check whether the group's actual center displaced by at least 1.5 map units. With a route still owed, accept meaningful activity through its own legal close actions, shots and successful guard blocks. A minimum of one action per 20 living members stops a stray shot from covering an entire large group. A single participant may contribute multiple actions.
- A stationary recovery away from its destination must show an energy gain or stress reduction of at least two percentage points. A group leaving the field cannot use combat as evidence of withdrawal progress.
- A failed sample reaches the existing command board, resets route search and adds one warning on entry. Continued failures retry at most once per interval. Resumed physical progress, qualifying actions, recovery or an intentional stop clears the warning without waiting another six seconds.

## Development comparison

Run `node --import tsx tools/formation-progress/observe.ts` from the repository root. It uses the profile runner's normal games, the authored seeds 18100000, 18110000 and 18120000, and reversed General seats. A board ID argument limits the sweep. These are development checks outside the qualification league.

**Choices** counts side reviews with at least one discretionary choice. **Recent/warnings** counts available, released group warnings at those reviews. The numerator counts warnings where the group had fired or made a close action in the preceding six seconds, even once. Some are legitimate obstructions. **Changed** counts reviews where clearing only those recent-action warnings on a detached copy changes the proposed assignments, including their destination, partner or release decision. This never replaces an order in the live game.

**Orders** counts accepted assignments. **Arrived** counts secure or relieve orders issued with zero members inside, then at least one continuous second on the assigned ground with the smaller of the zone quorum or a fifth of the initial group. Orders interrupted or superseded before that threshold stay in the denominator. **Quiet** gives the longest interval in seconds from the profile runner's independent low-motion, outside, no-contact check. It includes genuine queues. A short game can have fewer reviews. Compare proportions as well as totals.

| Board | Seats | Field | Choices | Recent/warnings | Changed | Orders | Arrived | Quiet | End tick | State |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| contested ridge | authored | v2 | 99 | 60/85 | 16 | 120 | 6/9 | 1 | 5368 | `cc5558fd17fc7b0d` |
| contested ridge | authored | motion-v1 | 97 | 1/8 | 0 | 98 | 7/9 | 1 | 4985 | `29c9a9a43c39e628` |
| contested ridge | swapped | v2 | 119 | 86/119 | 10 | 144 | 7/10 | 1 | 6505 | `d887de2190c4662a` |
| contested ridge | swapped | motion-v1 | 103 | 1/8 | 0 | 113 | 8/10 | 1 | 5278 | `6061d22be98ee22c` |
| mixed crossing | authored | v2 | 52 | 44/57 | 6 | 38 | 2/2 | 14 | 4272 | `1686564a23c46dd6` |
| mixed crossing | authored | motion-v1 | 52 | 0/1 | 0 | 28 | 2/2 | 14 | 4308 | `d232f552ac5fdd38` |
| mixed crossing | swapped | v2 | 37 | 30/33 | 3 | 26 | 2/2 | 14 | 3875 | `240f87ee2bd1fbe5` |
| mixed crossing | swapped | motion-v1 | 45 | 0/2 | 0 | 27 | 2/2 | 14 | 4039 | `5e896638307e07f7` |
| banner 250 | authored | v2 | 25 | 0/0 | 0 | 18 | 0/0 | 1 | 2004 | `7effa02812418831` |
| banner 250 | authored | motion-v1 | 25 | 0/0 | 0 | 18 | 0/0 | 1 | 2004 | `93d02dee8561ecc9` |
| banner 250 | swapped | v2 | 29 | 3/5 | 2 | 24 | 0/0 | 1 | 2370 | `83cd5b02d72e9e49` |
| banner 250 | swapped | motion-v1 | 27 | 0/0 | 0 | 23 | 0/0 | 1 | 2375 | `eafdefb89008b69e` |

Across the two Ridge games the detached intervention changed 26 of 218 reviews on v2 and 0 of 200 on the new field. Physical arrivals rose from 13 of 19 to 15 of 19. The same side won both Ridge games in each version. The 14-second quiet stretch on Mixed Crossing persisted. Neither result establishes balance or demonstrates that a bridge queue is using its capacity well.

## Regression checks

- `pnpm exec vitest run tests/formation-progress.test.ts` freezes the bodies while moving the guide, injecting incoming pressure, changing the order and firing an isolated shot. The test checks real path invalidation, the event log, the command warning and early recovery. It also checks JSON links, checkpoint continuation and two old digests measured on `1f4539c`.
- After `pnpm v3:build`, run `node tools/v3-panel/playtest-tools-smoke.mjs --progress --webkit` with the project's Playwright browsers. It steps a phone-sized Worker game and a desktop local game, reads the inspector and exports both field versions. Physical touch and GPU checks remain separate.
