# Animated infantry conversion

The deployable GLBs in [assets/packs/0ad](../../../assets/packs/0ad) are adaptations of 0 A.D. art © 2009 [Wildfire Games](http://www.wildfiregames.com/), licensed under [CC BY-SA 3.0](http://creativecommons.org/licenses/by-sa/3.0/). The Norse model incorporates Millennium A.D. art. The Egyptian and Hittite models use Aristeia art. Both mods are © 2015 The Council of Modders, Fallen Empire Studio, Scion Development under the same license. Keep the [0 A.D.](../../../assets/packs/0ad/LICENSE.txt), [Millennium A.D.](../../../assets/packs/0ad/millennium/LICENSE.txt) and [Aristeia](../../../assets/packs/0ad/aristeia/LICENSE.txt) notices with the pack. The conversion scripts are part of the MIT codebase. Each GLB is self-contained. Conversion requires network access only to populate the optional source cache.

## Rebuild

Tested on Linux x64 with Python 3.12, NumPy 2.3.5, Pillow 13.0.0, curl and Blender 4.3.2 (Debian, bundled Python environment with NumPy 2.2.4). From the repository root, use an isolated environment and a cache outside the checkout.

```sh
python3.12 -m venv /tmp/battlelab-converter
/tmp/battlelab-converter/bin/pip install numpy==2.3.5 Pillow==13.0.0
OPENBLAS_NUM_THREADS=1 /tmp/battlelab-converter/bin/python -B tools/asset-import/0ad/convert.py /tmp/battlelab-art
pnpm validate:assets
pnpm exec vitest run tests/historical-assets.test.ts
```

The driver verifies every download and cached input against manifests for [0 A.D.](../../../assets/packs/0ad/sources.json), [Millennium A.D.](../../../assets/packs/0ad/millennium/sources.json) and [Aristeia](../../../assets/packs/0ad/aristeia/sources.json), samples the Collada skeleton and assembles the original UVs and images. It runs the following second stage with temporary inputs.

```sh
blender --background --factory-startup --threads 1 --python-exit-code 1 \
  --python tools/asset-import/0ad/bake.py -- "$TEMPORARY_INPUTS" assets/packs/0ad
```

Use the locked tools to reproduce the checked-in results. Floating-point and PNG encoders may differ across systems. Inspect the geometry measurements, run the tests and review any intentional changes before updating GLB checksums in [the registry](../../../assets/registry.json). Ordinary CI reads the cached outputs with the renderer's Three.js GLTFLoader and checks the PNG headers and two player-color swatches. Browser smoke covers decoding. No Blender installation or upstream asset server is needed for either.

## Geometry and motion

The exact part selection and animation files are the `KITS` and `CLIPS` tables in [convert.py](./convert.py). Each historical model follows a different upstream actor referenced in the registry. These are game interpretations of historical clothing and equipment. Optional costume layers from the source actors are omitted. Rome and medieval Norse use the swordsman motion set. Athens and Carthage share the hoplite motion set and have different clothing, headgear and shield art. The Norse variant skins a separate coif to the original biped, with its own helmet, round shield, clothing atlas and accessories.

Aristeia's Egyptian model uses the short tunic skeleton with a linen costume and a separate idle and action take. Its older Collada props use mixed polygon lists and ordered transforms. The exporter triangulates the convex quads and keeps only the front sheet of a coincident double-sided mesh. The Hittite model uses a long sleeved costume with the original head, headgear and shield choices and a shared 0 A.D. hand prop. Han infantry uses a lacquered costume, a crested helmet, and the shield march. The Han archer uses a broad hat, a quiver and a four-joint accessory whose separate clips are sampled in sync with the body.

The two fictional modern variants reuse different trousered bipeds and their lower-body motion. [modern.py](./modern.py) generates cloth, boots, gloves, team panels, headgear and wrist markers and attaches garments to the animated bones. It adjusts the upper body and solves the two arm segments for every live pose. The lighter uniform has a peaked cap, goggles and a single amber cuff. The heavier suit has an enclosed helmet, shoulder and knee panels, a larger pack and two pale blue cuffs. The one-second action raises one wrist at sample 3 or both wrists at sample 4, counting from zero. The silhouettes stay distinct across all mesh tiers. The fall clip uses the original biped motion.

The body meshes declare one metre per unit. The original scene is about 4.1 units tall. Some older props declare centimetres or inches but already match the rig numerically. The conversion treats them all as scene units at 0.42 m per unit and maps Z-up, −Y forward to Y-up, +Z forward. It composes the original joint transforms, inverse bind matrices and per-vertex weights with socket transforms. Each frame places the lowest body vertex at ground level. When a long accessory would move substantially below the floor during a fall, the converter releases it at first contact and rotates it to rest over two pose intervals. Blender clips small residual intersections to the local floor. This is an offline approximation. Terrain slopes and other actors can still intersect a fallen model.

Each GLB is a library of overlapping alternatives. Select **one** indexed mesh named `LOD0`, `LOD1` or `LOD2`. Each uses the same 768 × 512 sRGB atlas. Alpha encodes the source player tint mask, with 1 preserving original color. Filtering the four channels independently preserves the RGB values under fully tinted areas. The surface stays opaque. Each mesh has 32 relative position targets, in groups of eight. The named glTF clips play `idle`, `march`, `attack` in loops and `fall` once. Stop at frame 31 for a static fallen pose. The compact format trades continuous rig evaluation and animated normals for interpolation between sampled positions. Normals describe the first pose. Automated tests pack samples as half floats using the renderer's Three.js dependency, bound coordinate error to 2 mm, and check floor contact at every keyframe and midpoint. The lowest interpolated point can rise slightly between keys. The permitted midpoint gap is 3 cm in live clips and 4 cm during falls.

Blender decimates each part separately and transfers deforming body motion by closest-triangle barycentric weights. It protects thin rigid silhouettes during edge collapse. [lod.json](../../../assets/packs/0ad/lod.json) records triangle counts and one-way distances from every full-resolution vertex to the nearest reduced triangle across all 32 frames. The first far-level trial with 60 body triangles yielded 12–16 cm p95 error and clipped extremities. The historical kits now use 144–160 body triangles at the far mesh level. Their whole-model p95 error stays below 3 cm at medium detail and 6 cm at far detail. These are geometric comparisons. Lighting, foot sliding, readability, visual transitions and performance on user GPUs require hands-on assessment.
