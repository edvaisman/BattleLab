# Classical and medieval infantry conversion

The four deployable GLBs in [assets/packs/0ad](../../../assets/packs/0ad) are adaptations of 0 A.D. art © 2009 [Wildfire Games](http://www.wildfiregames.com/), licensed under [CC BY-SA 3.0](http://creativecommons.org/licenses/by-sa/3.0/). The Norse model also incorporates Millennium A.D. art © 2015 The Council of Modders, Fallen Empire Studio, Scion Development under the same license. Keep the [0 A.D.](../../../assets/packs/0ad/LICENSE.txt) and [Millennium A.D.](../../../assets/packs/0ad/millennium/LICENSE.txt) notices with the pack. The conversion scripts are part of the MIT codebase. Each GLB is self-contained. Conversion requires network access only to populate the optional source cache.

## Rebuild

Tested on Linux x64 with Python 3.12, NumPy 2.3.5, Pillow 13.0.0, curl and Blender 4.3.2 (Debian, bundled Python environment with NumPy 2.2.4). From the repository root, use an isolated environment and a cache outside the checkout.

```sh
python3.12 -m venv /tmp/battlelab-converter
/tmp/battlelab-converter/bin/pip install numpy==2.3.5 Pillow==13.0.0
OPENBLAS_NUM_THREADS=1 /tmp/battlelab-converter/bin/python tools/asset-import/0ad/convert.py /tmp/battlelab-art
pnpm validate:assets
pnpm exec vitest run tests/historical-assets.test.ts
```

The driver verifies every download and cached input against manifests for [0 A.D.](../../../assets/packs/0ad/sources.json) and [Millennium A.D.](../../../assets/packs/0ad/millennium/sources.json), samples the Collada skeleton and assembles the original UVs and images. It runs the following second stage with temporary inputs.

```sh
blender --background --factory-startup --threads 1 --python-exit-code 1 \
  --python tools/asset-import/0ad/bake.py -- "$TEMPORARY_INPUTS" assets/packs/0ad
```

Use the locked tools to reproduce the checked-in results. Floating-point and PNG encoders may differ across systems. Inspect the geometry measurements, run the tests and review any intentional changes before updating GLB checksums in [the registry](../../../assets/registry.json). Ordinary CI reads the cached outputs with the renderer's Three.js GLTFLoader and verifies the PNG header. Browser smoke covers decoding. No Blender installation or upstream asset server is needed for either.

## Geometry and motion

The exact part selection and animation files are the `KITS` and `CLIPS` tables in [convert.py](./convert.py). Each model follows a different upstream actor referenced in the registry. These are game interpretations of historical clothing and equipment. Optional costume layers from the source actors are omitted. Rome and medieval Norse use the swordsman motion set. Athens and Carthage share the hoplite motion set and have different clothing, headgear and shield art. The Norse variant skins a separate coif to the original biped, with its own helmet, round shield, clothing atlas and accessories.

The three male tunic meshes declare one metre per unit. The original scene is about 4.1 units tall. Some older props declare centimetres or inches but already match the rig numerically. The conversion treats them all as scene units at 0.42 m per unit and maps Z-up, −Y forward to Y-up, +Z forward. It composes the original joint transforms, inverse bind matrices and per-vertex weights with socket transforms. Each frame places the lowest body vertex at ground level. Carried objects can intersect the ground during the fall.

Each GLB is a library of overlapping alternatives. Select **one** indexed mesh named `LOD0`, `LOD1` or `LOD2`. Each uses the same 768 × 512 sRGB atlas. Alpha encodes the source player tint mask, with 1 preserving original color. The surface stays opaque. Each mesh has 32 relative position targets, in groups of eight. The named glTF clips play `idle`, `march`, `attack` in loops and `fall` once. Stop at frame 31 for a static fallen pose. The compact format trades continuous rig evaluation and animated normals for interpolation between sampled positions. Normals describe the first pose.

Blender decimates each part separately and transfers deforming body motion by closest-triangle barycentric weights. It protects thin rigid silhouettes during edge collapse. [lod.json](../../../assets/packs/0ad/lod.json) records triangle counts and one-way distances from every full-resolution vertex to the nearest reduced triangle across all 32 frames. The first far-level trial with 60 body triangles yielded 12–16 cm p95 error and clipped extremities. Retaining 144 body triangles reduced whole-model far-level p95 error to 4.6–5.7 cm, with 198–236 triangles total. These are geometric comparisons. Lighting, foot sliding, readability, visual transitions and performance on user GPUs require hands-on assessment.
