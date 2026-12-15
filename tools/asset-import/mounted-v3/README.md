# Portable Mounted Art Pack (`mounted-v3`)

Self-contained, rigged glTF 2.0 horse-and-rider assets for BattleLab V3 engine preparation (issue [#13](https://github.com/edvaisman/BattleLab/issues/13)). This pack is engine-neutral and intentionally **not** registered in V2.1 runtime rosters or scenarios.

## Pack Contents & Distribution Footprint

All deployable assets live in [`assets/packs/mounted-v3/`](../../../assets/packs/mounted-v3/):

| File | Size (bytes) | Purpose |
|---|---:|---|
| `outrider.glb` | 1,041,800 | Fictional unarmed light outrider (bay horse, short saddle cloth, peaked cap, neck scarf, hip satchel) |
| `warden.glb` | 1,094,120 | Fictional unarmed cloaked warden (dapple-gray horse, long full-back caparison, chest band, cantle roll, tall crested hat, shoulder mantle & riding cloak) |
| `manifest.json` | 26,742 | Machine-readable metadata: nodes, clips, scales, durations, loop flags, strides, team-color channel, LOD metrics & motion QA |
| `sources.json` | 30,667 | Pinned upstream 0 A.D. commit, per-file SHA-256 digests, URLs, transformations and license obligations |
| `LICENSE.txt` | 1,426 | Verbatim upstream 0 A.D. CC-BY-SA-3.0 notice (including CGTextures permission) |
| **Total added under `assets/`** | **2,194,755** | **2,143.32 KiB (2.09 MiB)** copied by Vite into `dist/` |

Review renders (`contact-sheet.png`) and converter scripts live outside `assets/` under `tools/asset-import/mounted-v3/` so Vite never bundles them.

## Clean One-Command Rebuild & Local Verification

Tested on Linux x64 with **Python 3.12.16**, **NumPy 2.3.5**, **Pillow 13.0.0**, and **curl** (no Blender, GPU, or engine install required).

### 1. Create isolated converter environment & clean rebuild

Run from the repository root with an external cache directory outside the checkout:

```sh
python3.12 -m venv /tmp/battlelab-mounted-venv && \
/tmp/battlelab-mounted-venv/bin/pip install -r tools/asset-import/mounted-v3/requirements.txt && \
OPENBLAS_NUM_THREADS=1 /tmp/battlelab-mounted-venv/bin/python -B \
  tools/asset-import/mounted-v3/build.py /tmp/battlelab-mounted-cache
```

`build.py` downloads missing files only from the pinned `0ad/0ad` commit `61a3b9507d974084e6badb88a0826bd89a6d5b8b` and verifies **every** downloaded and cached input against `assets/packs/mounted-v3/sources.json` SHA-256 digests before conversion. Any modified or corrupted input aborts immediately with a clear mismatch error. Pass `--offline` once the cache is populated.

### 2. Local-only reproducibility & source-tamper verification

Builds twice into two clean temporary directories from the offline cache, verifies that tampering with a cached input fails loudly, and asserts bit-for-bit SHA-256 equality (`build1 == build2 == checked-in`):

```sh
OPENBLAS_NUM_THREADS=1 /tmp/battlelab-mounted-venv/bin/python -B \
  tools/asset-import/mounted-v3/verify.py /tmp/battlelab-mounted-cache
```

### 3. Offline repository tests (no downloads, no Blender, no GPU)

```sh
pnpm validate:assets
pnpm exec vitest run tests/historical-assets.test.ts tests/mounted-pack.test.ts
```

### 4. Optional scripted WebGL2 contact sheet

Uses the repo's existing Playwright + Three.js (`0.186.1`) dependencies with software SwiftShader WebGL2:

```sh
node tools/asset-import/mounted-v3/render-sheet.mjs
```

## Source Representation & Project Conventions

- **Units & orientation**: Metres (`0.42 m` per 0 A.D. scene unit, matching V2.1 infantry), right-handed, **+Y up**, **+Z forward**, **+X rider left**, local ground at **Y = 0**, **in-place** root motion.
- **Standard glTF 2.0 skeletal rig**:
  - `horse_skin` (46 anatomical joints rooted at `Horse_root`, max 4 normalized influences per vertex) and `rider_skin` (26 anatomical joints prefixed `rider_*`, rooted at `rider_root`, max 4 normalized influences per vertex).
  - Non-deforming Blender IK/stretch control bones from the Collada sources are pruned so every deforming joint uses pure unit-scale TRS (plus subtle breathing scale on `Horse_Belly` in `idle`).
  - Keeping the standard glTF 2.0 skins + TRS animations lets any future V3 adapter load skeletal skinning directly OR bake into VAT / RigVAT textures for instanced crowds without re-converting Collada sources.
- **Documented saddle-to-seat transform**:
  - `saddle_seat` is rigidly parented to `Horse_Spine_1` at the saddle pocket (`translation: [0.0, 0.258415, -0.289811]` in `Horse_Spine_1` local space, `rotation: [-0.044532, 0.0, 0.0, 0.999008]`).
  - `rider_root` is parented directly under `saddle_seat` at `translation: [0.0, +0.025, 0.0]`, `rotation: [0, 0, 0, 1]` (2.5 cm saddle cloth to rider pelvis center offset).
  - `rider_seat` is rigidly parented under `rider_hip` at the inverse contact offset so `rider_seat` coincides with `saddle_seat` in neutral `idle`, while dynamically tracking bounded posting/gallop suspension during locomotion.
- **Named reference nodes**: `saddle_seat`, `rider_root`, `rider_seat`, `hoof_fl`, `hoof_fr`, `hoof_bl`, `hoof_br` (exact hoof sole contact points under the four horse hoof bones).
- **LOD selection**: Each GLB embeds three sibling groups under `mounted_root`: `LOD0` (close), `LOD1` (medium), and `LOD2` (distant). Render **one** tier at a time. All three tiers share the same two skins, animations, two materials and two embedded PNG textures.
- **Team-color channel**:
  - Material `mounted_opaque` (`alphaMode: "OPAQUE"`, `768 × 512` RGBA PNG) encodes the BattleLab V2.1 inverse team-color mask in `baseColorTexture.a`: `alpha = 0` applies full team tint (`albedo.rgb * teamColor`), `alpha = 1` preserves original albedo, and the surface stays opaque. Channels are resampled independently to prevent premultiplied darkening.
  - Material `mounted_hair_cutout` (`alphaMode: "MASK"`, `alphaCutoff: 0.45`, `256 × 128` RGBA PNG) uses alpha strictly for feathery mane/tail cutout cards and is **not** team-tinted.

## Motion, Stride Measurement & QA Summary

| Clip | Duration | Keys | Loop | Seam Join | Stride (m) | Implied Speed (m/s) | Peak Seat Dev (m) | Peak Planted Drift (m) | Max Floor Pen LOD0/1/2 (m) | Loop Seam (m) |
|---|---:|---:|:---:|---|---:|---:|---:|---:|---:|---:|
| `idle` | 2.00 s | 31 | Yes | Exact `key[30] == key[0]` | 0.000 | 0.000 | 0.0000 | 0.0000 | 0.0000 / 0.0000 / 0.0000 | 0.00000 |
| `walk` | 1.60 s | 33 | Yes | Exact `key[32] == key[0]` | 1.393 | 0.871 | 0.0092 | 0.0371 | 0.0000 / 0.0000 / 0.0000 | 0.00000 |
| `trot` | 0.68 s | 21 | Yes | Exact `key[20] == key[0]` | 2.408 | 3.541 | 0.0119 | 0.0032 | 0.0000 / 0.0000 / 0.0000 | 0.00000 |
| `gallop` | 0.52 s | 21 | Yes | Exact `key[20] == key[0]` | 3.902 | 7.504 | 0.0385 | 0.0200 | 0.0000 / 0.0000 / 0.0000 | 0.00000 |
| `settle` | 0.90 s | 19 | No | `walk[0]` -> exact `idle[0]` | 0.261 | 0.290 | 0.0073 | — | 0.0016 / 0.0016 / 0.0016 | — |

- **Stride measurement**: Stride is animation metadata only (root stays in place). For each looped gait, raw 0 A.D. stance intervals are detected cyclically per hoof (`y <= ymin + thresh`), natural ground speed is computed as the median over all four hooves of stance backward Z travel divided by stance duration, and `stride = speed * duration`.
- **Stance foot-lock & ground contact**: Raw 0 A.D. horse clips dipped up to `6.9 cm` below `Y = 0` in walk and exhibited `~21–25 cm` stance ease-in/out foot skating. `build.py` applies damped-least-squares (DLS) local-rotation IK over each 4-joint leg chain during stance with smooth 2-frame blends into the authentic 0 A.D. swing arcs (preserving gallop's airborne suspension phase) and levels planted hooves so floor penetration stays `<= 1.6 mm` across all keys, midpoints and LOD tiers.
- **Unarmed rein grip**: Raw 0 A.D. cavalry rider clips hold the right hand back for a weapon. A 2-bone analytical arm IK places both unarmed rider hands naturally at the rear loops of `rein_01` across all five clips while normalizing clip-to-clip seat offsets onto `saddle_seat`.

## Geometry & Texture Budget

| Variant | Tier | Vertices | Triangles | Reduction vs LOD0 | Draw Primitives | One-Way Error `[p50, p95, max]` (m) |
|---|---|---:|---:|---:|---:|---|
| `outrider` | `LOD0` | 2,626 | 3,810 | 0.00% | 5 (`horse_body`, `horse_tack`, `horse_hair`, `rider_body`, `rider_gear`) | `[0.0000, 0.0000, 0.0000]` |
| `outrider` | `LOD1` | 1,366 | 1,587 | 58.35% | 4 (`horse_body`, `horse_tack`, `horse_hair`, `rider_body`) | `[0.0030, 0.0312, 0.2577]` |
| `outrider` | `LOD2` | 777 | 811 | 78.71% | 3 (`horse_body`, `horse_hair`, `rider_body`) | `[0.0110, 0.0624, 0.2423]` |
| `warden` | `LOD0` | 2,965 | 4,352 | 0.00% | 5 (`horse_body`, `horse_tack`, `horse_hair`, `rider_body`, `rider_gear`) | `[0.0000, 0.0000, 0.0000]` |
| `warden` | `LOD1` | 1,545 | 1,893 | 56.50% | 4 (`horse_body`, `horse_tack`, `horse_hair`, `rider_body`) | `[0.0028, 0.0330, 0.2577]` |
| `warden` | `LOD2` | 877 | 944 | 78.31% | 3 (`horse_body`, `horse_hair`, `rider_body`) | `[0.0100, 0.0559, 0.2423]` |

- **Decoded texture memory per variant** (shared across all 3 LODs inside each GLB):
  - `mounted_opaque_atlas` (`768 × 512 × 4` RGBA8): `1,572,864 B` (`1.50 MiB`) base / `2,097,152 B` (`2.00 MiB`) with full mipmap chain (`× 4/3`).
  - `mounted_hair_cutout` (`256 × 128 × 4` RGBA8): `131,072 B` (`0.125 MiB`) base / `174,763 B` (`0.167 MiB`) with mipmaps.
  - **Combined**: `1,703,936 B` (`1.625 MiB`) base / `2,271,915 B` (`2.167 MiB`) with mipmaps (uncompressed RGBA8 GPU upload assumption; no runtime performance is claimed from mesh or texture counts).
- **Documented LOD compromises**:
  - Simplified `horse_tack` meshes receive a small outward normal bias (`+8 mm` at `LOD1`, `+18 mm` at `LOD2`) to prevent coarse `horse_body` flank chords from poking through the fitted caparison.
  - The `~24–26 cm` worst-case single-vertex `max` surface error occurs at the wispy trailing tips of simplified alpha-cutout tail/mane hair cards (`horse_hair`), while body and garment `p50` stays `~3–11 mm` and `p95` stays `3.1–3.3 cm` (`LOD1`) / `5.6–6.2 cm` (`LOD2`).

## Licensing & Attribution

- **Pack art (`assets/packs/mounted-v3/`)**: **CC-BY-SA-3.0** (`http://creativecommons.org/licenses/by-sa/3.0/`), adapting 0 A.D. art © 2009 [Wildfire Games](http://www.wildfiregames.com/) (pinned commit `61a3b9507d974084e6badb88a0826bd89a6d5b8b`) combined with original fictional unarmed BattleLab garments, swatches and animation refinements. Segregated under `assets/packs/` with `LICENSE.txt` and per-file `sources.json`.
- **Converter & QA code (`tools/asset-import/mounted-v3/`, `tests/mounted-pack.test.ts`)**: **MIT License** (BattleLab repository).

## Unresolved Limitations & Remaining Owner Checks

- **Owner hands-on visual inspection remains open**: Automated tests and software WebGL2 renders (`contact-sheet.png`) verify geometry, skinning, team masking and motion tolerances, but do **not** replace owner visual review of close-up motion aesthetics, hoof-ground feel in motion, cloth/cloak layering during gallop, lighting/roughness, LOD pop transitions, and hardware GPU behavior.
- **No combat/fall clips yet**: Per assignment scope, clips cover `idle`, `walk`, `trot`, `gallop` and `settle` (unarmed fictional riders); combat strikes and dismount/fall sequences are out of scope for this pack.
- **Single-rider, non-instanced glTF**: Both GLBs are portable rigged glTF 2.0 source assets; converting to GPU-instanced VAT/skinning buffers for mass-battle rendering belongs to the future V3 engine adapter.
