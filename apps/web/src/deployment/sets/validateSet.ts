import { UNIT_CATALOG, type FormationPlacement, type ScenarioV1 } from '@battlelab/scenario-schema';
import { resolveDeployment, spawnOffsets, visitPlacement } from '@battlelab/simulation-core';
import { BattlefieldTerrain, SurfaceType, blockAt } from '@battlelab/terrain';
import { computeFootprint } from '../DeploymentEditorController.js';
import { computeSelectionPivot } from './geometry.js';
import type { BatchFormationPatch, SetPlacementIssue, SetPlacementValidation } from './types.js';

/**
 * Validate a whole candidate formation set atomically against the exact seeded
 * terrain/obstacle checks, internal set pairwise collisions, and unselected
 * formations. One invalid footprint rejects the entire batch without moving
 * any unselected formation.
 */
export function validateFormationSetPlacement(
  scenario: ScenarioV1,
  terrain: BattlefieldTerrain,
  patches: readonly BatchFormationPatch[],
  offsets = spawnOffsets(scenario),
  baselinePlacements?: readonly FormationPlacement[],
): SetPlacementValidation {
  if (!patches.length) {
    return { valid: true, issues: [], footprints: [], pivot: null };
  }

  const footprints = patches.map((p) => computeFootprint(p.candidate, p.index));
  const pivot = computeSelectionPivot(patches.map((p) => p.candidate));
  const issues: SetPlacementIssue[] = [];
  const seenKeys = new Set<string>();

  const flag = (
    code: SetPlacementIssue['code'],
    formation: FormationPlacement,
    detail: string,
    blocker?: FormationPlacement,
  ) => {
    const dedupe = `${code}:${formation.id}:${blocker?.id ?? ''}`;
    if (seenKeys.has(dedupe)) return;
    seenKeys.add(dedupe);
    issues.push({
      code,
      formationId: formation.id,
      formationName: formation.name,
      blockerId: blocker?.id,
      blockerName: blocker?.name,
      message: `${formation.name} ${detail}`,
    });
  };

  // Validate finiteness and bounds before constructing any deployment or grid.
  for (const patch of patches) {
    const c = patch.candidate;
    if (
      !Number.isInteger(patch.index) ||
      patch.index < 0 ||
      patch.index >= scenario.formations.length ||
      ![c.x, c.z, c.facing, c.spacing ?? 1].every(Number.isFinite)
    ) {
      flag('out-of-bounds', c, 'needs a valid position, spacing and facing.');
    }
  }
  if (issues.length) {
    return { valid: false, issues, footprints, pivot };
  }

  const patchedIndices = new Set(patches.map((p) => p.index));
  const prospectiveFormations = [...scenario.formations];
  for (const patch of patches) {
    prospectiveFormations[patch.index] = { ...patch.candidate, pinned: true };
  }

  const baselineDeployment = scenario.commanders ? resolveDeployment(scenario, terrain) : null;
  const baseline = baselinePlacements ?? baselineDeployment?.formations ?? resolveDeployment(scenario, terrain).formations;
  const baselineConstrained = new Set(baselineDeployment?.constrained ?? []);
  const prospective = resolveDeployment({ ...scenario, formations: prospectiveFormations }, terrain);

  for (const patch of patches) {
    if (prospective.edgeAdjusted.includes(patch.id)) {
      flag('out-of-bounds', patch.candidate, 'needs more space to turn at the edge of the map.');
    }
  }

  const maxRadius = Math.max(...prospectiveFormations.map((f) => UNIT_CATALOG[f.unitType].radius));
  const cell = 2 * maxRadius + 0.001;
  const stride = Math.ceil(terrain.width / cell) + 4;
  const key = (x: number, z: number) =>
    Math.floor((x + terrain.halfW) / cell) + Math.floor((z + terrain.halfD) / cell) * stride;

  // Each bucket stores packed tuples: [px, pz, radius, patchIdx].
  const selectedCells = new Map<number, number[]>();

  for (let patchIdx = 0; patchIdx < patches.length; patchIdx++) {
    const patch = patches[patchIdx];
    const candidate = patch.candidate;
    const radius = UNIT_CATALOG[candidate.unitType].radius;
    const memberOffsets = offsets[patch.index];
    if (!memberOffsets) {
      flag('out-of-bounds', candidate, 'is missing seeded spawn offsets.');
      continue;
    }

    visitPlacement(candidate, memberOffsets, (x, z) => {
      const p = terrain.resolveObstacles(x, z, radius, candidate.z, candidate.x);
      if (p.hitObstacle) {
        if (Math.abs(x) > terrain.halfW - 8 - radius || Math.abs(z) > terrain.halfD - 8 - radius) {
          flag('out-of-bounds', candidate, 'extends outside the playable area.');
        } else if (blockAt(terrain.blocks, x, z, radius)) {
          flag('building', candidate, 'overlaps a building.');
        } else if (terrain.getSurfaceAt(x, z) === SurfaceType.DEEP_WATER) {
          flag('deep-water', candidate, 'extends into deep water.');
        } else {
          flag('wall', candidate, 'intersects a fortress wall.');
        }
      }

      const px = Math.fround(x);
      const pz = Math.fround(z);
      const k = key(px, pz);

      // Pairwise check against already-inserted members from OTHER patched formations.
      for (let row = -1; row <= 1; row++) {
        for (let col = -1; col <= 1; col++) {
          const list = selectedCells.get(k + row * stride + col);
          if (!list) continue;
          for (let a = 0; a < list.length; a += 4) {
            const otherPatchIdx = list[a + 3];
            if (otherPatchIdx === patchIdx) continue;
            const otherRadius = list[a + 2];
            const close = (radius + otherRadius + 0.001) ** 2;
            const dx = px - list[a];
            const dz = pz - list[a + 1];
            if (dx * dx + dz * dz < close) {
              const blocker = patches[otherPatchIdx].candidate;
              flag('overlap', candidate, `overlaps ${blocker.name}. Leave more space between groups.`, blocker);
              return false;
            }
          }
        }
      }

      let bucket = selectedCells.get(k);
      if (!bucket) selectedCells.set(k, (bucket = []));
      bucket.push(px, pz, radius, patchIdx);
      return true;
    });
  }

  if (issues.length) {
    return { valid: false, issues, footprints, pivot };
  }

  const checkAgainstUnselected = (
    otherIndex: number,
    other: FormationPlacement,
    reportVerb: 'overlaps' | 'would displace',
  ) => {
    const r = UNIT_CATALOG[other.unitType].radius;
    const memberOffsets = offsets[otherIndex];
    if (!memberOffsets) return;
    let hitPatchIdx = -1;
    visitPlacement(other, memberOffsets, (x, z) => {
      const pt = terrain.resolveObstacles(x, z, r, other.z, other.x);
      const px = Math.fround(pt.x);
      const pz = Math.fround(pt.z);
      const k = key(px, pz);
      for (let row = -1; row <= 1; row++) {
        for (let col = -1; col <= 1; col++) {
          const list = selectedCells.get(k + row * stride + col);
          if (!list) continue;
          for (let a = 0; a < list.length; a += 4) {
            const close = (r + list[a + 2] + 0.001) ** 2;
            const dx = px - list[a];
            const dz = pz - list[a + 1];
            if (dx * dx + dz * dz < close) {
              hitPatchIdx = list[a + 3];
              return false;
            }
          }
        }
      }
      return true;
    });
    if (hitPatchIdx >= 0) {
      const mover = patches[hitPatchIdx].candidate;
      flag('overlap', mover, `${reportVerb} ${other.name}. Leave more space between groups.`, other);
    }
  };

  const differs = (a: FormationPlacement, b: FormationPlacement) =>
    a.x !== b.x ||
    a.z !== b.z ||
    a.facing !== b.facing ||
    a.shape !== b.shape ||
    (a.spacing ?? 1) !== (b.spacing ?? 1);

  for (let j = 0; j < prospective.formations.length; j++) {
    if (patchedIndices.has(j)) continue;
    const nextOther = prospective.formations[j];
    const baseOther = baseline[j];

    checkAgainstUnselected(j, nextOther, 'overlaps');
    if (baseOther && differs(nextOther, baseOther)) {
      checkAgainstUnselected(j, baseOther, 'would displace');
    }

    // Reject if a candidate move newly forced an unselected commander group into constrained fallback.
    if (
      scenario.commanders &&
      prospective.constrained.includes(nextOther.id) &&
      !baselineConstrained.has(nextOther.id)
    ) {
      const mover = patches[0].candidate;
      flag(
        'overlap',
        mover,
        `would displace ${nextOther.name}. Leave more space between groups.`,
        nextOther,
      );
    }
  }

  return { valid: issues.length === 0, issues, footprints, pivot };
}
