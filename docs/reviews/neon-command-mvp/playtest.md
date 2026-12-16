# Command and behavior MVP playtest

[Integrated engine checkpoint](../../plans/v3-behavior-priorities.md) · [Issue #25](https://github.com/edvaisman/BattleLab/issues/25) · [PR #46](https://github.com/edvaisman/BattleLab/pull/46)

**Status — existing command loop reproduced.** This patch adds a runner, evidence and tests. It leaves game decisions unchanged. Seven layers were observed in one continuous, deterministic `command-v1` replay on mixed **Ridge** (`?mission=ridge&outriders=1&engine=command`, seed `1000001`, rules revision `11`, base commit `106f389`, Worker + replay unchanged). The supplied static check found none of its five named preset strings in the top-level V3 source files. No optimization or outcome tuning was performed ahead of this review.

## Follow one decision through the game

All rows below come from one continuous mixed **Ridge** replay (`seed = 1000001`, setup SHA-256 `4a3515a94d7c0c98c73654320fc285bf025207a645710e7d9d741b2d0cb5212e`, end tick `2071`, winner `0` by `capture`, full-state digest `24d624f90d5d944a`, verified identical across repeated fresh-world runs). Times use 20 ticks/second; group and member indices are zero-based.

| Layer | What the player should be able to verify | Replay evidence |
| --- | --- | --- |
| Perception and reports | A local observation reaches the responsible controller. Record when it happened and when it became available. | `packages/simulation-core/src/v3/sight.ts` (`observeFront`) and `commander.ts` (`send`): **Hill guard 2** (group `19`) first observes an occupied front from **Ridge visitors 5** (group `4`) at tick `420` (`21.00 s`). After taking cumulative ranged contacts (latest impact at tick `938`, first loss member `3201` at tick `885` after `114` contacts), group `19` reports a `pressure` setback (`199` active, `1` lost) at tick `940` (`observed = 940`); the dispatch becomes available to the commander at tick `960` (`arrives = 960`, `REPORT_DELAY = 20` ticks / `1.0 s`). |
| Command | The commander divides an objective among groups, keeps a reserve and issues distinct assignments that reach their recipients. | `packages/simulation-core/src/v3/commander.ts` (`initializeCommand`) and `assignment.ts` (`assign`): At tick `0`, the commander divides the Ridge objective across `28` groups (`18` visitor / `10` defender) with distinct `secure`, `support`, `wing`, and `reserve` tasks. Side 1 assigns **Hill guard 2** (group `19`) `task = secure`, `goal = (-20.36, -68.24)` and holds two reserves: **Hill guard 9** (group `26`, `goal = (-61.07, -83.06)`, staging `(-28.28, -111.12)`) and **Hill guard 10** (group `27`, `goal = (-33.93, -83.06)`, staging `(28.28, -111.12)`). Side 0 holds two reserves (`Ridge visitors 2` [group `1`] and `Ridge visitors 16` [group `15`]). |
| Group behavior | A group uses its assignment, doctrine, local knowledge and condition to choose and persist with a tactic. Show what causes it to change. | `packages/simulation-core/src/v3/tactics.ts` (`planTactic`): **Hill guard 2** (group `19`, `drill = close`, `protect = 0.90`, `resolve = 0.68`) persists in `join` (`Retain control through the deadline`) from tick `10` to tick `690`, switches to `guard` (`Visible pressure · turn protected side forward`) at tick `690` when pressured, returns to `join` at tick `760` upon panel rest, yields to `recover` (`Pressure exceeds resolve · yield space`) at tick `1030` when `stress = 0.99`, and switches to `join` (`Relief in position · fall back to assigned post`) at tick `1450` once relief arrives. |
| Formation and movement | The group translates the choice into positions. Members move, hold or regroup under actual space and cohesion constraints. | `packages/simulation-core/src/v3/line.ts` (`dressFront`), `orders.ts`, and `BattleSimulation.ts`: **Hill guard 10** (group `27`) marches from start `(-140.0, -96.54)` to `(-57.21, -103.96)` while staged in reserve, then after its relief order at tick `960` advances `40.63` board units to `(-30.72, -70.90)`, bringing all `200` members inside the objective by tick `1198`. At tick `1878`, `dressFront` reshapes its 7 line sections around the occupied front (`sections = [1.32, 1.32, 1.32, 1.32, 1.32, 1.32, -1.32]`, `cohesion = 0.73`, slot `mismatch = 5.85`). |
| Individual behavior | Follow one member responding to a local event while carrying out the order. Identify the requested action and any constraint that blocks it. | `packages/simulation-core/src/v3/combat.ts` (`shotWindow`, `CommandCombat.fire`): Following **member `703`** (group `4`, **Ridge visitors 5**): at tick `680` (`intent = join`, `ammo = 12`, `stamina = 0.654`) its ranged shot is blocked by `'range'`; at tick `695` (`intent = relay`) it passes `shotWindow` and fires a legal shot (`ammo: 12 → 11`, `stamina: 0.654 → 0.621`); on ticks `695–751` subsequent shots are blocked by `'cooldown'` (`2.81 s`); at tick `752` (`cooldown = 0`, `intent = join`) it is blocked again by `'range'`. |
| Shared rules | Show a legal action changing game state through capability, protection, fatigue or resource use. The same rules apply to both sides. | `packages/simulation-core/src/v3/flights.ts` (`advanceFlights`) and `combat.ts` (`resolveImpact`, `CommandCombat.step`): The swept flight launched by member `703` at tick `695` strikes **member `3221`** (group `19`, **Hill guard 2**) at tick `710` (`Ranged contact · 7 HP · 8 prevented`), applying `7 HP` after frontal shield deflection in `guard` posture while member `703` paid `1` ammo and `0.033` stamina. `resolveImpact` and `CommandCombat` apply identically to both sides with no side multipliers. |
| Feedback and replanning | A reported setback causes a revised assignment. Follow delivery, execution and its measurable effect on the objective or another group. | `packages/simulation-core/src/v3/commander.ts` (`revise`) and `tactics.ts`: When group `19`'s `pressure` report (`observed = 940`) arrives at tick `960`, the commander releases reserve **Hill guard 10** (group `27`) with `task = relieve`, `partner = 19`, changing its goal from `(-33.93, -83.06)` to `(-20.36, -68.24)`, and assigns group `19` `task = rally`, `partner = 27`. Group `27` advances `40.63` units, puts `200` members inside the objective (tick `1198`), completes the proximity handover with group `19` at tick `1450`, and executes `62` close-combat actions starting at tick `1903`. |

## Review before optimization

- [x] **Playable browser build, local launch, and deterministic replay**:
  - Branch: `feat/neon-command-mvp` (base commit `106f389d3b9b5c04df49c87e7a2c390b4e9c42da`), rules revision `11`, engine `command-v1`.
  - Local browser launch:
    ```sh
    pnpm install --frozen-lockfile
    pnpm v3:build
    pnpm preview
    ```
    Then open:
    - Mixed Ridge: `?mission=ridge&outriders=1&engine=command`
    - Fixed-40 challenge: `?mission=relay&engine=command`
    - Fixed-40 peer control: `?mission=relay&opponent=peer&engine=command`
    - Original 10k Siege: `?mission=siege_10k&engine=command#setup=7`
    Use **Mission → Groups** to inspect live assignments, reasons, partners, supplies, and actions, and vary **Protection** or **Group drill** before starting.
  - Headless replay & acceptance verification (repeating the same setup reproduces the exact trace and digest):
    ```sh
    node --import tsx tools/reviews/neon-command-mvp/playtest.ts --verify --out test-results/neon-command-mvp/playtest.json
    pnpm v3:command --case mixed --verify
    pnpm v3:command --case challenge --verify
    pnpm v3:command --case peer --verify
    pnpm v3:command --case controls --verify
    ```
    Verified digests (seed `1000001`, repeated fresh-world runs match identically):
    - Mixed Ridge (`4a3515a9...`): tick `2071`, winner `0` (`capture`), digest `24d624f90d5d944a`.
    - Fixed-40 challenge (`1aa4ba1c...`): tick `2623`, winner `0` (`capture`), digest `467310321e31259d`.
    - Fixed-40 peer (`69de8c6f...`): tick `4709`, winner `1` (`alone`), digest `fb1437dfb7bb6eee`.

- [x] **Mixed encounter tactical signatures, equipment-only change, and doctrine-only change**:
  - **Shield response**: Side 1 deflects `50,077.31` nominal damage across guard posture and `37` braced contacts; **Hill guard 2** (group `19`) logs `302` blocks and `2,424.32` deflected damage.
  - **Mounted harassment**: Outrider groups `4` (**Ridge visitors 5**: `2,340` shots, `1,600` moving/harrying shots, `0` close actions) and `13` (**Ridge visitors 14**: `2,335` shots, `1,679` moving/harrying shots, `0` close actions) transition into `circle` (`Move across the visible front while spending limited stock`), totaling `3,279` moving shots on side 0.
  - **Committed movement followed by recovery**: Side 0 wardens execute `28` charges, `67` momentum shocks (`impactReady` requires real speed `> 3.5`, `chargeTimer >= 0.25`, `cohesion >= 0.4`, `stamina >= 0.24`), and `25` recoveries. For example, **Ridge visitors 9** (group `8`) runs `prepare` (tick `849`, cohesion `0.62`) → `commit` (tick `929`, cohesion `0.73`) → `10` momentum shocks → `recover` (tick `969`, `Contact made · break clear and recover`, cohesion `0.68`) → regroups to cohesion `0.81` before its second `prepare` (tick `1069`) and `commit` (tick `1099`).
  - **Equipment-only change on mixed Ridge** (mutating only `formations[19].protection`; stripping `protection` proves setups are otherwise identical):

    | Ridge variant (Hill guard 2, group `19`) | Drill | Protection | Pace / Armor | First `guard` tick | Setback / Relief tick | Group `19` lost | Damage taken | Deflected (`blocks`) |
    | --- | --- | --- | --- | ---: | --- | ---: | ---: | --- |
    | Baseline | `close` | `standard` | `1.00` / `16` | `690` | `940` / `960` | `31` | `6,601.16` | `2,424.32` (`302`) |
    | Equipment-only (`reinforced`) | `close` | `reinforced` | `0.91` / `22` | `690` | `1060` / `1080` | `28` | `6,030.01` | `2,591.14` (`349`) |
    | Equipment-only (`light`) | `close` | `light` | `1.09` / `10` | `690` | `1020` / `1040` | `37` | `7,874.02` | `2,969.01` (`332`) |
    | Doctrine-only (`bold`) | `bold` | `standard` | `1.00` / `16` | `890` | `960` / `980` | `28` | `6,305.06` | `1,463.97` (`192`) |

    - *Equipment-only*: `drill` stays `close` and `firstGuard` stays at tick `690`; `reinforced` trades movement pace (`0.91` vs `1.09`) for higher armor (`22` vs `10`), lowering damage taken (`6,030.01` vs `7,874.02`) and losses (`28` vs `37`) and delaying the setback report (`1060` vs `940`).
    - *Doctrine-only*: `protection` (`standard`), `pace` (`1.00`), and `armor` (`16`) stay identical; `bold` delays the first `guard` response by `200` ticks (`10.0 s`, tick `890` vs `690`), reducing guard blocks (`192` vs `302`) and deflected damage (`1,463.97` vs `2,424.32`).
  - **Paired Junction controls** (`pnpm v3:command --case controls --verify`):
    - *Equipment-only (`hold` locked, `113` shots expended in both)*: `light` takes `1,597.41` damage (`10` lost) vs `reinforced` taking `1,209.30` damage (`6` lost).
    - *Doctrine-only (identical equipment, `47` shots expended in both)*: `patient` guards at tick `31` (`z = 1.26`, `274` deflected, `382.99` received) vs `bold` guarding at tick `71` (`z = -1.75`, `150.71` deflected, `466.55` received).

- [x] **Fixed-40 and peer control through the same `command-v1` interfaces**:
  - **Resource and support assumptions**: Each fixed-40 side starts with `40` members in four 10-person teams, `24` fictional shots per member (`960` total starting budget; no off-map support, resupply, or reinforcements; ammo on fallen members leaves the active pool). Paired fire (`partnerReady` in `combat.ts`) requires a living, stocked, non-exhausted roster partner (`stamina >= 0.15`) within `8` board units with unobstructed line of sight.
  - **Challenge** (`250` mounted challengers vs `40` holders, seed `1000001`): ends at tick `2623` (`131.15 s`), winner `0` (`capture`), digest `467310321e31259d`. Challengers: `120` present, `130` lost, `439` shots (`417` moving). Holders: `14` present, `26` lost, `848` shots (`736` paired), `58` remaining, `461` suppression samples, `8` command revisions.
  - **Peer control** (`40` vs `40`, seed `1000001`): ends at tick `4709` (`235.45 s`), winner `1` (`alone`), digest `fb1437dfb7bb6eee`. Side 0: `0` present (`36` lost, `4` withdrawn), `86` shots (`37` paired), `438` suppression samples. Side 1: `30` present (`10` lost), `169` shots (`97` paired), `597` remaining, `256` suppression samples.
  - **No scenario-name branches**: Verified statically by test (`tests/neon-command-mvp.test.ts`) across `packages/simulation-core/src/v3/*.ts`.

- [x] **Deterministic regression tests and verification results**:
  - Added `tests/neon-command-mvp.test.ts` (4 tests) and `tools/reviews/neon-command-mvp/playtest.ts`.
  - `pnpm typecheck`: **PASS** (0 errors).
  - `pnpm test`: **PASS** (`55/55` test files, `351/351` tests passed).
  - `pnpm v3:build` and `pnpm build`: **PASS** (both candidate and production bundles built cleanly with Worker).
  - No movement code changes were required to unblock the 7-layer demonstration.

- [x] **Remaining failures and open review items** (preserved without premature tuning):
  1. **Mixed Ridge loss disparity**: Side 0 loses `29` vs Side 1 losing `720` (`2,971` vs `1,280` present at tick `2071`). Visitors have numerical superiority (`3,000` vs `2,000`), mobility, and plentiful ranged stock against all-foot defenders; do not mask this with side multipliers.
  2. **Fixed-40 peer stationary advantage**: In the `40` vs `40` peer control, the stationary holder wins decisively (`10` lost vs `36` lost + `4` withdrawn).
  3. **Persistent side-1 preference in neutral mirrored control**: See below (`6/6` side-1 wins across swapped deployments on level, featureless ground).
  4. **Real-device / interactive browser QA**: Headless Node + Vite builds passed; physical-device GPU rendering, touch controls, and interactive visual inspection remain owner checks.

## Interpreting results

### Neutral mirrored balance check (level, featureless ground)

Executed in `tools/reviews/neon-command-mvp/playtest.ts` using `terrain.preset = 'open_plains'` (`hillHeight = 0`, `forestDensity = 0`, `riverWidth = 0`, `fortificationStrength = 0`), symmetric `mission.kind = 'control'` at `(0, 0)` (no designated attacker or defender), identical `200`-person mixed forces per side (two `60`-person `sword_cohort` lines, one `40`-person `archers`, one `40`-person `sword_cohort` reserve), paired across `3` seeds (`1000001`, `1000002`, `1000003`) × `2` north/south side swaps (`6` total runs):

| Seed | Swapped (`side 0` at `-Z`) | End tick | Winner | Reason | Side 0 lost | Side 1 lost | Digest |
| ---: | --- | ---: | ---: | --- | ---: | ---: | --- |
| `1000001` | `false` | `2293` | `1` | `capture` | `109` | `95` | `9cc12c57158b3d8e` |
| `1000001` | `true` | `1509` | `1` | `capture` | `99` | `72` | `448d3ebc08ce44cf` |
| `1000002` | `false` | `1761` | `1` | `capture` | `111` | `83` | `6cdd7cfaa52c3ee6` |
| `1000002` | `true` | `1973` | `1` | `capture` | `109` | `95` | `b2c4e406fba47a22` |
| `1000003` | `false` | `1388` | `1` | `capture` | `92` | `85` | `46c160b383eae92c` |
| `1000003` | `true` | `2041` | `1` | `capture` | `123` | `101` | `9fb1ea4d8cd5b005` |

- **Map ends.** Three winners started at each end. That split follows automatically when the same side wins every paired swap.
- **Side identity.** Side 1 won all six. These swaps hold roster order fixed and change both starting coordinates while assignment depth still depends on team ID. They cannot isolate update order or exclude a geometry effect. Test roster order and team labels independently before attributing a cause.

Sieges should strongly favor defenders. Attackers should generally need overwhelming superiority to stand a chance. Preserve that asymmetry without hard-coding a winner. A defender win, attacker losses or a failed entry alone do not indicate a defect. Track directional artifacts separately under [#31](https://github.com/edvaisman/BattleLab/issues/31).
