import type { FormationPlacement } from '@battlelab/scenario-schema';
import { computeFootprint, normalizeAngle } from '../DeploymentEditorController.js';
import type { BatchFormationPatch, GroupPlacementPreview, SetPivot } from './types.js';

function round2(value: number): number {
  return Number(value.toFixed(2));
}

function indexById(placements: readonly FormationPlacement[]): Map<string, number> {
  const map = new Map<string, number>();
  for (let i = 0; i < placements.length; i++) {
    map.set(placements[i].id, i);
  }
  return map;
}

function resolveMembers(
  placements: readonly FormationPlacement[],
  memberIds: readonly string[],
): Array<{ index: number; placement: FormationPlacement }> {
  const lookup = indexById(placements);
  const resolved: Array<{ index: number; placement: FormationPlacement }> = [];
  const seen = new Set<string>();
  for (const id of memberIds) {
    if (seen.has(id)) continue;
    const index = lookup.get(id);
    if (index === undefined) continue;
    seen.add(id);
    resolved.push({ index, placement: placements[index] });
  }
  return resolved;
}

/** Arithmetic centroid of the given formations' resolved anchors. */
export function computeSelectionPivot(formations: readonly FormationPlacement[]): SetPivot | null {
  if (!formations.length) return null;
  let sumX = 0;
  let sumZ = 0;
  for (const f of formations) {
    sumX += f.x;
    sumZ += f.z;
  }
  return {
    x: round2(sumX / formations.length),
    z: round2(sumZ / formations.length),
  };
}

/** Rigid translation preserving each formation's facing, spacing, shape, and relative offsets. */
export function translateFormations(
  placements: readonly FormationPlacement[],
  memberIds: readonly string[],
  dx: number,
  dz: number,
): BatchFormationPatch[] {
  const finite = Number.isFinite(dx) && Number.isFinite(dz);
  return resolveMembers(placements, memberIds).map(({ index, placement }) => ({
    index,
    id: placement.id,
    candidate: {
      ...placement,
      x: finite ? round2(placement.x + dx) : NaN,
      z: finite ? round2(placement.z + dz) : NaN,
    },
  }));
}

/**
 * Rigid rotation around a shared pivot using the exact handedness of
 * `visitPlacement` and `computeFootprint`:
 *   x' = px + rx * cos(d) + rz * sin(d)
 *   z' = pz - rx * sin(d) + rz * cos(d)
 *   facing' = normalizeAngle(facing + d)
 */
export function rotateFormationsAroundPivot(
  placements: readonly FormationPlacement[],
  memberIds: readonly string[],
  deltaRad: number,
  pivot?: SetPivot,
): BatchFormationPatch[] {
  const members = resolveMembers(placements, memberIds);
  if (!members.length) return [];
  const center = pivot ?? computeSelectionPivot(members.map((m) => m.placement));
  const finite =
    Number.isFinite(deltaRad) && center !== null && Number.isFinite(center.x) && Number.isFinite(center.z);
  const cos = finite ? Math.cos(deltaRad) : NaN;
  const sin = finite ? Math.sin(deltaRad) : NaN;
  return members.map(({ index, placement }) => {
    if (!finite || !center) {
      return {
        index,
        id: placement.id,
        candidate: { ...placement, x: NaN, facing: NaN },
      };
    }
    const rx = placement.x - center.x;
    const rz = placement.z - center.z;
    return {
      index,
      id: placement.id,
      candidate: {
        ...placement,
        x: round2(center.x + rx * cos + rz * sin),
        z: round2(center.z - rx * sin + rz * cos),
        facing: normalizeAngle(placement.facing + deltaRad),
      },
    };
  });
}

/**
 * Lightweight O(k) outline preview for pointer gestures.
 * Performs no spatial grid or obstacle scans.
 */
export function computeSetPreview(
  placements: readonly FormationPlacement[],
  memberIds: readonly string[],
  transform: { dx: number; dz: number } | { deltaRad: number; pivot?: SetPivot },
): GroupPlacementPreview[] {
  const patches =
    'deltaRad' in transform
      ? rotateFormationsAroundPivot(placements, memberIds, transform.deltaRad, transform.pivot)
      : translateFormations(placements, memberIds, transform.dx, transform.dz);
  return patches.map((patch) => {
    const fp = computeFootprint(patch.candidate, patch.index);
    return {
      index: fp.index,
      id: fp.id,
      x: fp.x,
      z: fp.z,
      facing: fp.facing,
      corners: fp.corners,
    };
  });
}
