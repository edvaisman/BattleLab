# Infantry Gait Calibration

Offline, deterministic gait-measurement tool and versioned calibration table for the ten shipped BattleLab infantry kits (`assets/packs/0ad/*.glb`) across all three detail tiers (`LOD0`, `LOD1`, `LOD2`).

## Commands

Run from the repository root (no network, Git history, Blender, GPU, or optional dependencies required):

```sh
# 1. Offline verification (all 30 kit x tier combinations + synthetic QA fixtures)
pnpm exec vitest run tests/gait-calibration.test.ts

# 2. Clean regeneration of the versioned JSON table (and optional SVG diagnostics in test-results/)
node --import tsx tools/asset-import/gait-calibration/cli.ts generate --diagnostics

# 3. Compare current or newly built GLB pack against the saved calibration table (for Astra / CI)
node --import tsx tools/asset-import/gait-calibration/cli.ts compare

# 4. Print compact summary table
node --import tsx tools/asset-import/gait-calibration/cli.ts report
```

## Runtime Conventions & Version Assumptions

Verified against BattleLab V2.1 (`assets/registry.json` schemaVersion `1`):

- **Units & scale:** Metres (`SCALE = 0.42 m` per 0 A.D. scene unit). Calibration errors are reported in **centimetres (cm)** and half-float quantization errors in **millimetres (mm)**.
- **Coordinate system:** Right-handed Y-up (`+Y` up, `+Z` local forward, `+X` character-left), converted from 0 A.D. Z-up / `-Y` forward.
- **Root convention:** In-place baked morph clips with root fixed at `(0, 0, 0)` and each keyframe placing the lowest body vertex at `Y = 0`. World root advances along `+Z` by `(deltaPhase / 2π) * strideMetres`.
- **Phase & clock convention:** `packages/simulation-core/src/BattleSimulation.ts` sets `FOOT_STRIDE_METRES = 1.65` and advances `animLive[1]` in radians by `distance * (2π / FOOT_STRIDE_METRES)` wrapped modulo `200π`. Although the glTF clips carry keyframe timestamps in seconds (`march`: 9 keys `0..1.667 s`; `idle`: 9 keys `0..2.5 s` or `2.0 s`), runtime walk playback is distance-driven.
- **VAT interpolation & quantization:** `packages/renderer/src/HistoricalModels.ts` packs `base + morphTarget` into an `RGBA16F` `DataTexture` (32 rows: `0–7` idle, `8–15` march, `16–23` attack, `24–31` fall) using `THREE.DataUtils.toHalfFloat` (binary16 truncation, clamped to `±65504`). Loop clips sample `f = fract(phase / 6.2831853) * 8`, `a = floor(f)`, `b = (a + 1) % 8`, `mix(p, q, fract(f))`. `glb.ts` and `sampler.ts` reconstruct this exact CPU path bit-for-bit.
- **Clip transition blending:** `apps/web/src/playback.ts` packs `oldClip + 0.5` into `animLive[2]` on clip change and decays the fraction by `dt / 0.3` (`150 ms` total). The VAT shader evaluates `mix(current, previous, smoothstep(0, 1, fract(aAnim.z) * 2))` using a shared phase lane.

## Methodology & Thresholds

- **Foot-region segmentation (`identifyFootRegions`):** Never infers contact from the lowest vertex of the whole character. Excludes non-body atlas UV tiles (`u > 1/3 + 0.005` or `v > 0.5 + 0.005`), excludes low clothing/hem vertices (`minY < 12 cm` with `zSpan <= 35 cm` or first-harmonic amplitude `<= 14 cm` — e.g. 7/7/4 robe-hem vertices on `hittite`), separates left (`+X`) and right (`-X`) feet by antiphase first-harmonic `Z` clustering, and extracts the sole subset within `4.5 cm` of each foot's own minimum `Y`.
- **Two-cycle sampling & convergence:** Evaluates `2` full cycles (`[0, 2.0]`, loop seam at `1.0`) at `64` samples/cycle and repeats at `256` samples/cycle to verify convergence (`maxHeightDiffCm <= 0.5 cm`, `maxSlipRmsDiffCm <= 0.5 cm`).
- **Predeclared contact criterion:** Sole `minY <= 2.5 cm` and backward local velocity `dz/dCycle <= -0.05 m/cycle`.
- **OLS stride fitting & cross-validation:** Closed-form least-squares fit minimizing within-window world-`Z` variance across contact windows, cross-checked by fitting left foot and evaluating on right (and vice versa) and fitting `LOD0` and evaluating on `LOD1`/`LOD2`.

## Key Measured Findings (30 Kit × Tier Combinations)

- **Runtime & size:** Full 30-tier measurement runs in ~`250 ms` offline; `gait-calibration.v1.json` is `~311 KiB` (contains no redistributed mesh vertex/triangle data, only auditable sole vertex indices and numeric metrics).
- **One shared stride works across all ten kits:**
  - Shipped `FOOT_STRIDE_METRES`: **`1.65 m`** → mean planted slip RMS **`4.129 cm`** (max peak `21.16 cm`).
  - Global OLS fit across all 10 `LOD0` kits: **`1.5129 m`** (`13.71 cm` shorter than shipped) → mean planted slip RMS **`3.691 cm`** (max peak `18.58 cm`).
  - Per-kit OLS fit (`LOD0` range **`1.4799–1.5686 m`**, only `8.87 cm` spread) → mean planted slip RMS **`3.652 cm`** (only `0.039 cm` better than a single global stride).
- **Three largest observed error sources (none fixable by a scalar stride alone):**
  1. **Idle-to-march 150 ms smoothstep blend (`40.5–58.9 cm` peak drift):** Root translates immediately at march speed (`2.6 m/s`) while the blended pose still carries stationary idle foot positions.
  2. **Non-linear stance velocity in 8-key 0 A.D. baked clips (`13.8–18.6 cm` irreducible peak slip, `3.3–4.0 cm` RMS):** Planted feet move backward at `~23–24 cm/key` in early/mid stance and decelerate to `~5–9 cm/key` before toe-off.
  3. **LOD1/LOD2 mesh decimation (`up to 5.29 cm` stride shift across tiers):** Triangle reduction shifts sole vertex centroids slightly inward along the stride arc.
- **Loop seam bounce:** `athens`, `carthage` (`hoplite/walk_ready`) and `han_archer` (`archer/walk_ready`) exhibit a `4.0 cm` right-foot vertical bounce at key `0` across the loop seam (`key 7 = 0.0 cm -> key 0 = 4.0 cm -> key 1 = 0.0 cm`); `hittite` (`spearman/walk_ready_shield`) shows `2.7 cm`.
- **Still requires owner visual review:** Perceived foot sliding on sloped terrain, close-camera readability of the `150 ms` `idle <-> march` transition, and whether lowering the shared stride from `1.65 m` toward `~1.51 m` looks preferable in motion (left unchanged here by scope).

## Licensing & Attribution

- Code in `tools/asset-import/gait-calibration/` and `tests/gait-calibration.test.ts` is MIT-licensed (BattleLab Contributors).
- `gait-calibration.v1.json` stores numeric measurements and auditable vertex index lists only; it does not redistribute mesh geometry or textures.
- Optional SVG diagnostics generated into `test-results/gait-calibration/` depict foot-region projections derived from the `assets/packs/0ad/` infantry pack and carry the required **CC BY-SA 3.0** attribution (`Wildfire Games`, `Millennium A.D.`, `Aristeia`, `BattleLab Contributors`).
