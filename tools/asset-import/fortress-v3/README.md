# Portable Fortress Art Kit (V3 Preparation)

Original, deterministic MIT-licensed modular stone fortress kit in portable glTF 2.0 (`fortress_kit.glb`), paired with a versioned manifest, a renderer-independent pure TypeScript assembler, a standalone CLI demonstration, an offline contact-sheet renderer, and offline regression tests.

This is a **visual asset kit only**. BattleLab's simulation and `@battlelab/terrain` remain strictly authoritative for every fortification segment ID, span, orientation, elevation, hit-point ratio, breach state, and collision/navigation envelope.

## Deployed Pack Contents & Footprint

Vite copies the entire `assets/` directory (`apps/web/vite.config.ts`: `publicDir: "../../assets"`), so only deployable assets live under `assets/packs/fortress-v3/`. All authoring scripts, verification scripts, and review contact sheets stay under `tools/asset-import/fortress-v3/`.

| File | Bytes | SHA-256 | Role |
|---|---:|---|---|
| `assets/packs/fortress-v3/fortress_kit.glb` | 447,584 | `64d492596b3fcc1f2ae2fac081e7d84b88d0e3c864801a2941dc0a2c83c73685` | Self-contained glTF 2.0 binary (10 modules × 3 LOD tiers, 1 shared material, 1 embedded `1024×512` RGBA PNG atlas) |
| `assets/packs/fortress-v3/manifest.json` | 17,767 | `ad748666b4f2139878d5071df9b5cc6131e377d7b0d2064f101f78e4a9f76cf0` | Versioned manifest (`schemaVersion: 1`): conventions, joins, team mask, tier metrics, digests |
| `assets/packs/fortress-v3/LICENSE.txt` | 1,079 | `881274fbb6fa8650c6a69fc287c6cd0c0843d80231f770fc07881e3c707ed8b5` | MIT license notice |
| **Total deployed delta** | **466,430** (**455.50 KiB**) | — | Exact bytes added to `apps/web/dist/packs/fortress-v3/` |

## Rationale: Deterministic Original Masonry Generator

An original deterministic Python masonry generator (`build.py`) was selected instead of adapting external culture-specific game walls because:
1. **Exact dimensional fit**: BattleLab's terrain generator (`packages/terrain/src/terrain.ts`) authors 30-segment enclosures (with corner towers at IDs `0, 8, 9, 17`, mid towers at `3, 5, 21, 27`, front gate at `4`) and 9-segment straight walls across variable spans (`16.83 m` to `59.11 m`), exact thicknesses (`4.8 m` walls/gates, `7.2 m` towers), exact heights (`7.2 m` gate, `7.8 m` wall, `10.5 m` tower), and sloped hillside skirts (`-3.0 m` below local ground).
2. **State readability**: Intact, damaged-yet-closed (`hp/maxHp < 0.72` while unbreached), and breached-open silhouettes are authored as matched geometric & luminance-value states so openings read cleanly from strategic top-down altitude even in grayscale without color.
3. **Clean rights & offline reproducibility**: Zero external downloads, zero share-alike licensing encumbrance, clean MIT licensing matching BattleLab code, and bit-for-bit reproducible rebuilds from a single script.

## Conventions & Assembly Contract

All conventions are machine-readable in `assets/packs/fortress-v3/manifest.json`:

- **Units & axes**: Right-handed metres. `+X` runs along segment span (centered at `0`), `+Y` is up (`Y = 0` at local ground, foundation skirts extend to `Y = -3.0 m` on intact/damaged modules and `-1.2 m` on breach rubble), `+Z` is outward away from the fortress interior.
- **Face yaw**: `front: 0`, `back: π`, `east: +π/2`, `west: -π/2`.
- **Modular repeat tiling**: Straight wall spans (`length` up to `80 m`) tile `8.0 m` nominal bays (`wall_bay_intact` / `wall_bay_damaged` / `breach_rubble_open`) with horizontal scale clamped within `[0.75, 1.30]` so stonework never stretches visibly.
- **Corner joins**: When an enclosing `front`/`back` corner tower (`thickness = 7.2 m`) and its adjacent `west`/`east` wall segment are both unbreached, `assembleFortress` trims `3.60 m` (corner half-thickness) off the side segment's corner end so it butts flush against the `corner_bastion` with `<= 0.01 m` overlap and zero coplanar z-fighting. If the corner segment breaches, the side segment automatically extends back to its full authored endpoint.
- **Breach openings & edge stubs**: Opened segments emit only low passable `breach_rubble_open` slabs (`Y <= 0.48 m`) across the central passage plus optional `1.5 m` tapered `breach_edge_pier` stubs anchored strictly inside an opened segment's end when a same-face neighbor remains intact. Adjacent openings emit no pier between them, forming one continuous clear breach. All intact gate doors and tower/gate banners belong strictly to intact/damaged modules and vanish automatically upon breach.
- **Understated team accent**: Encoded in the shared opaque material's `baseColorTexture.a` channel (`alpha = 0` full team tint on tower pennants and gatehouse crests, `8.04%` of atlas texels; `alpha = 1` untinted stone/timber/rubble; `alphaMode: "OPAQUE"`).
- **Pure assembly API**: `tools/asset-import/fortress-v3/assemble.ts` exports `assembleFortress(segments, tier)` with zero Three.js or DOM imports. Segments are canonically sorted by numeric `id`, so out-of-order or reapplied snapshots always produce identical transforms without accumulating objects.

## Measured Budgets & Terrain Fixtures

### Shared Resources & Memory Assumptions

| Resource | Count / Size | Notes |
|---|---:|---|
| Shared materials | 1 | `fortress_masonry` (`metallicFactor: 0`, `roughnessFactor: 0.9`, `alphaMode: OPAQUE`) |
| Shared textures | 1 | `1024×512` RGBA PNG (`191,010` B encoded) |
| Decoded texture memory (base) | 2,097,152 B (2.00 MiB) | Uncompressed RGBA8 (`1024 × 512 × 4`) |
| Decoded texture memory (mipmapped) | 2,796,203 B (2.67 MiB) | `4/3` mip chain assumption |
| Unique modules × tiers | 10 × 3 = 30 meshes | 1 draw primitive per module-tier |
| Kit geometry totals (`LOD0` / `LOD1` / `LOD2`) | 1,518 / 978 / 660 tris | Strictly decreasing per module (`3,324 / 2,004 / 1,320` verts) |
| Max estimated instanced batches per tier | <= 10 | 4 intact on enclosures (3 on straight wall); 7 in mixed damaged + breached states |

### Real Terrain Fixture Measurements (`demo-cli.ts`)

| Terrain Fixture | Segments | Instances (Intact) | Batches (Intact / Mixed) | LOD0 Tris | LOD1 Tris | LOD2 Tris |
|---|---:|---:|---:|---:|---:|---:|
| `hilltop_fortress` (`small`) | 30 | 78 | 4 / 7 | 12,470 | 6,270 | 4,340 |
| `hilltop_fortress` (`medium`) | 30 | 101 | 4 / 7 | 15,920 | 7,880 | 5,490 |
| `hilltop_fortress` (`large`) | 30 | 186 | 4 / 7 | 28,670 | 13,830 | 9,740 |
| `open_plains` straight wall (`medium`) | 9 | 27 | 3 / 6 | 4,380 | 2,340 | 1,590 |

### Measured Tolerances vs Terrain Envelope

Verified offline in `tests/fortress-art.test.ts` on actual GLB vertex bounds transformed into world space across all 4 terrain fixtures and all 3 LOD tiers:
- **Horizontal footprint envelope**: `<= 0.05 m` beyond authored segment `[x0, x1]` / `[z0, z1]` and `thickness / 2`.
- **Intact straight-span joins**: `<= 0.01 m` gap or overlap between consecutive segments on the same face.
- **Flush corner joins**: `<= 0.01 m` overlap between `west`/`east` wall ends and intact corner bastions.
- **Breached central passage clearance**: All vertices across the central lane (outside the `1.5 m` end stubs) stay `<= 0.55 m` above segment base ground (actual max `0.4718 m` at `LOD1`, `0.4392 m` at `LOD0`, `0.4200 m` at `LOD2`).
- **Slope foundation burial**: Intact/damaged modules extend `-3.0 m` below `Y = 0` (`-1.2 m` for breach rubble) so hill slopes never expose floating bases.

## Commands

### 1. Offline Verification (No Python, Blender, GPU, or Network)

```bash
pnpm exec vitest run tests/fortress-art.test.ts
pnpm validate:assets
```

### 2. Standalone Assembly Demonstration

```bash
node --import tsx tools/asset-import/fortress-v3/demo-cli.ts
```

### 3. Clean Pinned Rebuild & Double-Build Verification

Pinned toolchain tested on Linux x86_64: `Python 3.12.16`, `numpy==2.3.5`, `Pillow==13.0.0` (see `requirements.txt`).

```bash
python3 -m venv /tmp/battlelab-fortress-venv
/tmp/battlelab-fortress-venv/bin/pip install -r tools/asset-import/fortress-v3/requirements.txt

# Clean single rebuild into assets/packs/fortress-v3/
OPENBLAS_NUM_THREADS=1 /tmp/battlelab-fortress-venv/bin/python -B tools/asset-import/fortress-v3/build.py

# Clean double-build SHA-256 verification against checked-in outputs
OPENBLAS_NUM_THREADS=1 /tmp/battlelab-fortress-venv/bin/python -B tools/asset-import/fortress-v3/verify.py
```

### 4. Optional Offline Comparison Sheet (Software WebGL2)

Requires local Chromium and installed workspace dependencies (Three.js + Playwright):

```bash
node tools/asset-import/fortress-v3/render-sheet.mjs
```

Outputs `tools/asset-import/fortress-v3/contact-sheet.png` (kept outside `assets/` so Vite never ships it).

## Licensing

All geometry, procedural stone/timber/rubble/accent textures, manifests, assembly code, and test scripts in this kit are original BattleLab work released under the **MIT License** (`assets/packs/fortress-v3/LICENSE.txt`, registered as `ext.battlelab.fortress-v3.kit` in `assets/registry.json` and listed in `ATTRIBUTIONS.md`).

## Remaining Owner Visual Review

Automated software WebGL2 renders (`tools/asset-import/fortress-v3/contact-sheet.png`) are for engineering verification only and **do not constitute visual sign-off**. Hands-on owner review on target hardware GPU is still required for:
- Overall masonry aesthetic, stone warmth/contrast against BattleLab's terrain shader and top-down altitude haze.
- Gatehouse and breach readability when real animated infantry/siege units move through openings.
- LOD distance thresholds and transition popping once Astra integrates `fortress_kit.glb` into the V3 renderer.
- Team accent subtlety/saturation on tower pennants and gatehouse crests.
