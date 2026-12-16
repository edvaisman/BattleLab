# Visual Source Note — 13th-Century Steppe Mongol Mounted Host (Issue #40)

## Documented Historical Dress
- **Deel wrap coat**: Knee-length overlapping wool/felt riding coat belted at the waist, worn by light steppe riders (`mongol_outrider`).
- **Lamellar cuirass & barding**: Laced iron or rawhide lamellar torso armor and chest protection worn by heavier lancers/shock riders (`mongol_warden`), paired with a pointed helmet and neck guard (aventail).
- **Headwear & tack**: Fur-trimmed brimmed conical riding hats, woven felt saddle blankets, and slung hip quivers/composite bows.

## Borrowed Movement & Pipeline
- Reuses BattleLab's existing 64-row `mountedPose` vertex-animation contract (`packages/renderer/src/MountedModels.ts`: `idle`, `trot`, `gallop`, `settle`, `walk`) and instanced `Crowd.ts` LOD/impostor pipeline.
- Riders stay attached to the mount across all 5 gaits and share deterministic per-rider coat variation via `aTeamTint.a` without creating per-rider draw calls.

## Artistic Inference & Fictional Boundaries
- All geometry and textures in `packages/renderer/src/MongolRidersKit.ts` are original MIT procedural assets (0 external asset bytes).
- Team trim colors, simplified low-poly silhouettes, and the outrider/warden game split are fictional visual conventions for V3 playtesting; no modern national symbols or weapon instructions are included.
