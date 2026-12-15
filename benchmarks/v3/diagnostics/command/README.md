# V3 command trial · 15 December 2026

**Scope.** Browser review build [6657249](https://github.com/edvaisman/BattleLab/commit/6657249b0a3f5eafd5b2279e38b16dc5f725572c), rules 3.10, optional `mission.engine = "command-v1"`. These are deterministic game experiments. They do not estimate historical odds. V1, V2.1 and the previous hosted snapshot remain available on their existing paths. This is an isolated preview.

## Try the same worlds

Append a route to the private preview or to the root of a local candidate build. Open **Mission → Groups** to inspect the selected group's assignment, reason, partner, supplies and actual actions. Before starting, change **Protection** or **Group drill** and apply the group. **Mission → Setup → Rules** switches between command and the engineering fixture. Save JSON to preserve the selection and any dated orders.

| Route | Review focus | Evidence |
| --- | --- | --- |
| `?mission=ridge&outriders=1&engine=command` | 5,000 people in 28 groups. Watch Hill guard 2 and Hill guard 9 between 34 and 85 seconds. | [Mixed](mixed.json) |
| `?mission=relay&engine=command` | 250 mounted challengers against four ten-person modern teams | [Fixed forty](challenge.json) |
| `?mission=relay&opponent=peer&engine=command` | Two sides with four ten-person teams each | [Peers](peer.json) |
| `?mission=siege_10k&engine=command#setup=7` | Original eight-minute roster. The fragment identifies the input revision. | [Owner replay](owner.json) |

The command mode runs in the same CPU Worker and world as the rest of the client. Older setup files without the engine field remain marker fixtures until the player changes Rules. Older checkpoints export setup and orders for replay under current rules. Do not reinterpret old binary state.

## What changed the decision

All times below use 20 game ticks per second. Group and member indices in JSON are zero-based. The mixed case has seed 1000001 and no player interventions.

| Seconds | Observation and result |
| ---: | --- |
| 21.00 | Hill guard 2 first observes an occupied front. |
| 34.50 | Its close drill adopts guard toward visible pressure. |
| 34.75 | Member 703 spends one game shot from an observed position, leaving 11. |
| 35.50 | The swept flight reaches member 3221. Protection prevents about 8 points and 7 get through. The launch and contact share the source member ID. |
| 43.95 | The first loss follows 97 contacts. Pressure is cumulative. A single earlier hit does not trigger a reserve. |
| 48.00 | Hill guard 2 reports pressure with 199 active members. Its latest impact was at tick 959. |
| 49.00 | The report reaches command. A prior response is still within the command interval. |
| 53.00 | The general redirects Hill guard 9 to relieve Hill guard 2. The previous and new posts are in `causal.response`. |
| 76.40 | The first member of the replacement arrives inside. Peak contribution is 152. |
| 84.00 | The groups meet the proximity condition and Hill guard 2 changes to recovery behind its partner. Hill guard 9 records no personal attack before the end. |

The first [implementation](mixed-before.json) waited at distant deployment positions. Both reserves were dispatched, with zero completed handoffs and no recorded action by either reserve. The revised planner gives distant reserves reachable staging points behind the line while preserving their uncommitted state. In the same setup the other reserve, Hill guard 10, reaches 200 inside and acts at 83.15 seconds. A late follow-up makes only 0.37 board units of progress. The earlier record calls the handover field `hitch`. The new evidence calls it `handoverTick`.

## Outcomes and controls

| Match | End in game seconds | Present on field | Inside | Result |
| --- | ---: | ---: | ---: | --- |
| Mixed ridge | 101.10 | 2,987 / 1,285 | 1,949 / 859 | Visitors capture |
| Mounted / forty | 131.15 | 120 / 14 | 114 / 13 | Challengers capture |
| Forty / forty | 206.90 | 0 / 33 | 0 / 33 | Holders left alone after 37 losses and three withdrawals on the visiting side |

- On the ridge the visitors record 3,184 actual moving shots, 26 commitments, 42 momentum contacts and 25 transitions from commitment into recovery. The guard braces 24 contacts and registers 5,606 protected contacts. A commitment can fail or affect multiple opponents. A recovery transition alone does not prove a completed return.
- The ridge outcome remains extremely asymmetric, with 13 visitor losses against 715 defenders. All defenders are heavy foot. The visitors have more people, mobile groups and plentiful ranged supply. This run cannot separate all those effects. Changing a side multiplier to force a different winner would conceal the problem.
- The fixed forty start with 24 fictional shots per person at full supply, 960 total. No off-map support, resupply or reinforcements enter either fixed-forty run. The holders use 848 shots, 736 with a qualifying partner. The peer control records 28 and 104 paired shots. An absent, distant, exhausted, obstructed or empty partner cannot hold the other member in place. The peer outcome exposes a large advantage for the stationary side on this layout.
- [Paired controls](controls.json) use a small Junction slice. The runner asserts that deleting the one varied input makes both setups identical. With both groups ordered to hold and 113 shots expended in each run, changing light to reinforced protection reduces nominal received points from 1,597.41 to 1,209.30 and losses from 10 to 6. In the separate equal-equipment drill pair, patient first guards at 1.55 seconds and bold at 3.55. At four seconds the bold group is 3.31 board units farther forward and has absorbed more damage. Both can choose protection under pressure.

## Owner replay

[The saved roster](../../../../docs/reviews/fixtures/owner-grand-siege-2026-12-15.battlelab.json) and the Siege link validate to the same setup once command mode is enabled. The original file is unchanged. At tick 9,600 the garrison denies the objective with 3,647 inside against 679 visitors. The respective on-field counts are 4,040 and 3,383. The visitors have many survivors outside. This replay does not resolve all congestion, participation or late assignment issues.

The siege train spent all 200 shots and recorded no ordinary close actions. The visiting East archers spent 4,153 as a group. Member #4916 spent four of 16 at ticks 4,636, 4,688, 6,000 and 6,088. At the three owner inspection times the action check reports settling after movement twice and out of range once. This member retains 12 shots to the end. In the full 9,600 after-tick checks, 4,039 lack a sighting, 2,793 require settling and 2,451 fail range. These are mutually exclusive first refusal reasons, not a count of missed actions. Visibility is sampled and individual opportunities are staggered. The screenshots came from an unknown executable.

## Execution path

- [Equipment and doctrine](../../../../packages/scenario-schema/src/equipment.ts) reuse the licensed game roster and existing catalog attributes. The new intervals, load tradeoffs, range bands and effects are fictional design values. Drill influences preferences. Equipment governs which actions can happen.
- [Command](../../../../packages/simulation-core/src/v3/commander.ts) uses static terrain and friendly status, assigns partners and delays setback reports by a second. Situations expire. Player locks and irreversible departures take precedence. The planner cannot query spectator counts for enemy strength.
- [Perception](../../../../packages/simulation-core/src/v3/sight.ts), [tactics](../../../../packages/simulation-core/src/v3/tactics.ts), [course selection](../../../../packages/simulation-core/src/v3/course.ts) and [line movement](../../../../packages/simulation-core/src/v3/line.ts) work from local samples, friendly footprints and known barriers. Groups retain short movement legs. Seven sections can advance by different amounts while keeping rank order. Seeking an open edge is an attempt. Neither a label nor a change of formation alone establishes a successful flank.
- [Order arbitration](../../../../packages/simulation-core/src/v3/orders.ts) feeds [individual movement](../../../../packages/simulation-core/src/BattleSimulation.ts). The [command resolver](../../../../packages/simulation-core/src/v3/combat.ts) checks real occupants, direction, motion, resources, readiness and crew state. The [swept solver](../../../../packages/simulation-core/src/v3/flights.ts) is shared with the old fixture. Generic marker damage and the marker utility policy do not resolve command games.
- Same-tick effects, stress and exertion are committed in batches. Lost members leave the active count. A withdrawing group remains present until each member reaches an exit. Nominal damage includes overkill. A supporting shot means a shot near a linked group under pressure. It need not hit. After-tick availability samples are distinct from the staggered decision opportunities.

## Browser check

Headless Chromium 156 and WPE WebKit 26 exercised the production preview on a touch viewport. Both loaded and advanced the mixed, Siege and fixed-forty games in the Worker, saved a changed drill and protection in JSON, confirmed paired activity, loaded the peer roster and switched back to the isolated fixture. The observed Siege tick counters reached 239 and 56 respectively before the scripted pause. These short runs establish browser execution. The full-duration results above come from the headless simulation. No frame-rate or visual-quality conclusion follows.

## Reproduce

From the repository root with dependencies installed, use the pinned revision for exact comparison. The JSON records source, rules, seed, normalized setup hash, end tick and state digest. The digest is a regression check within the same runtime.

```sh
export V3_SOURCE=$(git log -1 --format=%H -- packages apps/web/src tools/v3-panel/command.ts)
for game in mixed challenge peer controls owner
do
  pnpm v3:command --case "$game" --verify --out "/tmp/$game.json"
done
pnpm exec vitest run tests/v3-command.test.ts
VITE_BUILD_REVISION=$(git rev-parse --short "$V3_SOURCE") pnpm v3:build
pnpm v3:command:smoke
```

The browser check uses Playwright. Supply `CHROMIUM_PATH` or `WEBKIT_PATH` for a locally installed runtime and add `--webkit` for the second engine. The runner can also exercise `junction`, `crossing`, `district` and other seeds. These are first-review results only. Cross-seed balance, independent holdouts, the full urban stress qualification, human recognition of movement and actual phone performance remain open.
