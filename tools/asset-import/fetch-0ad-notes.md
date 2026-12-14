# V2 Asset Acquisition & Blender Pipeline Notes (0 A.D. & CC0 Packs)

This document records the planned automated asset ingestion workflow for **BattleLab V2** (see [`docs/research/engine-and-asset-audit.md`](../../docs/research/engine-and-asset-audit.md)).

## License Segregation Policy

1. **Codebase (`MIT`)**: All BattleLab TypeScript, shaders, scripts, and procedural V1 geometries are MIT-licensed.
2. **CC0 Packs (`assets/environments/`, `assets/audio/`)**:
   - Poly Haven 1K ground PBR textures & outdoor HDRI skies (`CC0-1.0`)
   - ambientCG PBR materials (`CC0-1.0`)
   - Kenney modular medieval/nature props (`CC0-1.0`, selective HTTP Range extraction inspired by MIT `asset-commons`)
   - OpenGameArt CC0 & Freesound CC0 combat foley (`CC0-1.0`)
3. **0 A.D. & 0ADMods Historical Packs (`assets/packs/0ad/`)**:
   - Source: Wildfire Games canonical Git mirror (`https://gitea.wildfiregames.com/0ad/0ad`) and `https://github.com/0ADMods` (`aristeia`, `millenniumad`, `xiiiad`, `terra_magna`).
   - Art/Audio License: **CC-BY-SA 3.0** — must stay segregated under `assets/packs/0ad/` with its own `LICENSE.txt` and attribution file so ShareAlike obligations are strictly preserved without conflicting with MIT source code.

## Headless Blender Conversion Steps (V2 Target)

1. Parse 0 A.D. actor XML + Collada `.dae` meshes & prop attachment points.
2. Normalize orientation (`+Y` up, `+Z` forward, `1.75 m` height, origin at ground plane).
3. Bake modular props + local AO + faction team-color alpha mask into a single `1024²` texture atlas per archetype.
4. Generate 4 LOD tiers (`L0 ~2.5k`, `L1 ~650`, `L2 ~250`, `L3 ~50` tris) and bake animations to `three-vat` (`RigVAT`) `.vat.glb` containers.
5. Optimize via `npx @gltf-transform/cli optimize` (Meshopt + KTX2) and register SHA-256 checksums + provenance into `assets/registry.json`.
6. Gate every imported asset with `pnpm validate:assets`.
