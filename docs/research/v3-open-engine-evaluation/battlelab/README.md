# BattleLab V2.1 baseline and direct-fire readiness

Source pin: `e3e0a6b463c5fd8f059292938c0b971243c4cdd8` on `feat/astra-v2.1`. Main/live was still V2.0 at this research checkpoint. The source under test was unchanged.

## Baseline

`pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm test` and `pnpm build` completed successfully. The test run passed **108 cases in 13 files**. `baseline.json` and the corresponding logs preserve the result. These checks were run before research documentation was added. No new manual or scripted browser playthrough was performed by this research pass.

## Projectile diagnosis

`projectile-probe.mjs` imports the actual simulation and scenario schema, freezes two simple actors, inserts a synthetic projectile, and invokes the real projectile stage. It uses diagnostic access to TypeScript-private methods; no production code is patched. It intentionally isolates collision from aiming, target selection and a full battle.

| Case | Input | Observed damage |
|---|---|---|
| Endpoint positive control | 200 synthetic m/s, 0.05 s step, target at x=10 | Yes |
| Crossed target | 800 synthetic m/s, 0.05 s step, target at x=10, endpoint x=40 | **No** |
| Shorter-step control | 800 synthetic m/s, 0.0125 s step, target at x=10 | Yes |
| Fast endpoint control | 800 synthetic m/s, 0.05 s step, target at x=40 | Yes |
| Low rising endpoint | 200 synthetic m/s, 0.05 s step, target at x=10, slight upward velocity | **No** |

The resolver tests an endpoint neighborhood and restricts agent collisions to descending shots. Stored previous projectile coordinates do not provide a swept body collision in this code path. These observations establish an implementation limitation, not firearm lethality or historical accuracy. See the [pinned projectile stage](https://github.com/edvaisman/BattleLab/blob/e3e0a6b463c5fd8f059292938c0b971243c4cdd8/packages/simulation-core/src/BattleSimulation.ts#L1429-L1545) and [full current-core audit](../flanks/BATTLELAB_GAP_MEMO.md).

A successful diagnostic command means the expected defect was reproduced. It must not be presented as a passing production accuracy test. Continuous segment/time collision or an equivalent verified resolver is needed before adding fast direct-fire weapons; increasing global tick rate alone is not a general remedy.

## Reproduce

In a checkout at the pinned commit, install the locked dependencies, then run:

```sh
BATTLELAB_PROBE_RESULT=/absolute/path/to/new-result.json \
  node --import tsx /absolute/path/to/projectile-probe.mjs /absolute/path/to/BattleLab
```

All speeds are synthetic numerical inputs. The test does not represent a particular real weapon. The probe's recorded source pin is a label; the researcher must actually check out that pin before interpreting or comparing results.

## Model implication

This collision defect does not imply discarding every V2.1 movement fix. The broader V3 gap is semantic: current roles, one cooldown/ammunition pool, live enemy-centroid targeting, and limited protection/action states cannot express the desired behaviors through unit statistics alone. The gap audit separates existing movement repairs from those missing capabilities.
