import {
  MAX_FORMATIONS,
  MAX_TOTAL_AGENTS,
  UNIT_CATALOG,
  commanderName,
  validateScenario,
  type ArmyId,
  type CommanderTraits,
  type FormationPlacement,
  type ScenarioV1,
  type UnitRole,
} from '@battlelab/scenario-schema';
import {
  SeededRng,
  hashSeed,
  newScore,
  placementSlots,
  resolveDeployment,
  spawnOffsets,
  visitPlacement,
} from '@battlelab/simulation-core';
import { BattlefieldTerrain, SurfaceType, blockAt } from '@battlelab/terrain';
import type { SetupRecipeEntry, SetupShelfStore } from '../SetupShelfStore.js';
import type {
  RebasedFormationId,
  SavedSideCatalog,
  SavedSideCompatibility,
  SavedSideRoleMix,
  SavedSideSummary,
  SavedSideTransferResult,
} from './types.js';

const FORBIDDEN_IDS = new Set(['__proto__', 'constructor', 'prototype']);
const ROLE_ORDER: UnitRole[] = ['melee', 'polearm', 'ranged', 'cavalry', 'siege'];
const ROLE_LABELS: Record<UnitRole, string> = {
  melee: 'melee',
  polearm: 'polearm',
  ranged: 'ranged',
  cavalry: 'cavalry',
  siege: 'siege',
};

function sanitizeIdPart(raw: string, maxLen: number): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  if (!cleaned || FORBIDDEN_IDS.has(cleaned)) return 'g';
  return cleaned.slice(0, maxLen);
}

function emptyRoleMix(): SavedSideRoleMix {
  return { melee: 0, polearm: 0, ranged: 0, cavalry: 0, siege: 0 };
}

function formatRoleMix(mix: SavedSideRoleMix): string {
  const parts: string[] = [];
  for (const role of ROLE_ORDER) {
    if (mix[role] > 0) parts.push(`${mix[role].toLocaleString('en-US')} ${ROLE_LABELS[role]}`);
  }
  return parts.length ? parts.join(', ') : '0 members';
}

function formatCommander(traits: CommanderTraits | null | undefined): string {
  if (!traits) return 'Original';
  return `${commanderName(traits)} (${traits.aggression}/${traits.creativity}/${traits.discipline})`;
}

/** Build a read-only summary for one side of a validated saved custom setup. */
export function summarizeSavedSide(
  entry: Pick<SetupRecipeEntry, 'id' | 'name' | 'excludedNotes'>,
  scenario: ScenarioV1,
  sourceSide: ArmyId,
): SavedSideSummary {
  const army = scenario.armies[sourceSide];
  const groups = scenario.formations.filter((f) => f.armyId === sourceSide);
  const roleMix = emptyRoleMix();
  let totalCount = 0;
  let hasDrillOrDuty = false;
  let hasProtection = false;
  let hasPlatforms = false;
  for (const f of groups) {
    totalCount += f.count;
    roleMix[UNIT_CATALOG[f.unitType].role] += f.count;
    if (
      f.drill !== undefined ||
      f.duty !== undefined ||
      f.rider !== undefined ||
      f.platforms !== undefined
    ) {
      hasDrillOrDuty = true;
    }
    if (f.protection !== undefined) hasProtection = true;
    if (f.platforms !== undefined) hasPlatforms = true;
  }
  const sourceOrdersCount = scenario.mission?.orders.length ?? 0;
  return {
    key: `${entry.id}:${sourceSide}`,
    recipeId: entry.id,
    recipeName: entry.name,
    sourceScenarioName: scenario.name,
    sourceSide,
    armyName: army.name,
    factionId: army.factionId,
    primaryColor: army.primaryColor,
    secondaryColor: army.secondaryColor,
    totalCount,
    groupCount: groups.length,
    roleMix,
    unitSummary: formatRoleMix(roleMix),
    commanderLabel: formatCommander(scenario.commanders?.sides[sourceSide]),
    ...(scenario.mission?.generals?.[sourceSide] ? { generalMode: scenario.mission.generals[sourceSide] } : {}),
    hasDrillOrDuty,
    hasProtection,
    hasPlatforms,
    sourceOrdersCount,
    excludedNotes: [...entry.excludedNotes],
  };
}

/** Read both sides of every valid setup stored in the #91 shelf. */
export function listSavedSides(store: SetupShelfStore): SavedSideCatalog {
  const entries: SavedSideSummary[] = [];
  let skippedCorrupt = 0;
  for (const recipe of store.list()) {
    if (recipe.corrupt) {
      skippedCorrupt++;
      continue;
    }
    const loaded = store.loadScenario(recipe.id);
    if (!loaded.ok || !loaded.scenario) {
      skippedCorrupt++;
      continue;
    }
    entries.push(summarizeSavedSide(recipe, loaded.scenario, 0));
    entries.push(summarizeSavedSide(recipe, loaded.scenario, 1));
  }
  return {
    entries,
    skippedCorrupt,
    storageUnavailable: store.isStorageUnavailable,
  };
}

/** Format a plain-text option label (safe for Option/textContent rendering). */
export function formatSavedSideOption(summary: SavedSideSummary): string {
  const sideLabel = summary.sourceSide === 0 ? 'A' : 'B';
  return `${summary.armyName} · ${summary.totalCount.toLocaleString('en-US')} (${summary.recipeName} · ${sideLabel})`;
}

/** Deterministically rebase formation IDs for a transferred side without collisions
 * against the opposing side, forbidden keys, or the 64-character schema cap. */
export function rebaseSideFormationIds(
  recipeId: string,
  sourceSide: ArmyId,
  targetSide: ArmyId,
  sourceFormations: FormationPlacement[],
  existingIds: Set<string>,
): { formations: FormationPlacement[]; rebasedIds: RebasedFormationId[] } {
  const hash = hashSeed(recipeId).toString(16).padStart(8, '0');
  const prefix = `ss_${hash}_s${sourceSide}t${targetSide}_`;
  const used = new Set(existingIds);
  const rebasedIds: RebasedFormationId[] = [];
  const formations = sourceFormations.map((orig, index) => {
    const slugBudget = Math.max(4, 64 - prefix.length - 6);
    const slug = sanitizeIdPart(orig.id, slugBudget);
    let candidate = `${prefix}${index}_${slug}`.slice(0, 64);
    if (FORBIDDEN_IDS.has(candidate) || candidate in Object.prototype) {
      candidate = `${prefix}${index}_g`.slice(0, 64);
    }
    let suffix = 2;
    while (used.has(candidate)) {
      const tail = `_${suffix++}`;
      candidate = `${prefix}${index}_${slug.slice(0, Math.max(1, 64 - prefix.length - String(index).length - 1 - tail.length))}${tail}`;
    }
    used.add(candidate);
    rebasedIds.push({ from: orig.id, to: candidate });
    const next: FormationPlacement = { ...orig, id: candidate, armyId: targetSide };
    // Never carry old board pins or old board coordinates into a new board transfer.
    delete next.pinned;
    return next;
  });
  return { formations, rebasedIds };
}

/** Check whether a saved side can transfer onto the receiving board and objective
 * without shrinking the army, dropping traits, or altering the opposing side. */
export function checkSavedSideCompatibility(
  target: ScenarioV1,
  targetSide: ArmyId,
  source: ScenarioV1,
  sourceSide: ArmyId,
  _recipeName?: string,
): SavedSideCompatibility {
  const reasons: string[] = [];
  const warnings: string[] = [];
  const excluded: string[] = [];

  const otherSide = (targetSide === 0 ? 1 : 0) as ArmyId;
  const incoming = source.formations.filter((f) => f.armyId === sourceSide);
  const kept = target.formations.filter((f) => f.armyId === otherSide);

  if (incoming.length === 0) {
    reasons.push('The selected saved side has no formations.');
  }
  const totalGroups = kept.length + incoming.length;
  if (totalGroups > MAX_FORMATIONS) {
    reasons.push(
      `Combined group count (${totalGroups}) exceeds the ${MAX_FORMATIONS}-group limit for this board.`,
    );
  }
  const incomingAgents = incoming.reduce((sum, f) => sum + f.count, 0);
  const keptAgents = kept.reduce((sum, f) => sum + f.count, 0);
  if (keptAgents + incomingAgents > MAX_TOTAL_AGENTS) {
    reasons.push(
      `Combined army size (${(keptAgents + incomingAgents).toLocaleString('en-US')}) exceeds the ${MAX_TOTAL_AGENTS.toLocaleString('en-US')} limit.`,
    );
  }

  const hasV3Traits = incoming.some(
    (f) =>
      f.drill !== undefined ||
      f.duty !== undefined ||
      f.rider !== undefined ||
      f.platforms !== undefined,
  );
  if (hasV3Traits && !target.mission) {
    reasons.push('This side uses V3 drill, duty, rider, or platform rules not supported by the target classic setup.');
  }
  const hasProtection = incoming.some((f) => f.protection !== undefined);
  if (hasProtection && target.mission?.engine !== 'command-v1') {
    reasons.push('This side uses equipment protection rules that require the command engine.');
  }

  // Objective constraints on the receiving board.
  const m = target.mission;
  if (m) {
    if (m.kind === 'occupation') {
      if (targetSide === 0 && incoming.filter((f) => f.count >= 3).length < 3) {
        reasons.push('Town occupation requires at least 3 Side A groups with 3 or more people.');
      }
      if (targetSide === 1 && !incoming.some((f) => f.count >= 3)) {
        reasons.push('Town occupation requires at least 1 Side B group with 3 or more people.');
      }
    } else if (m.kind === 'escort' && targetSide === 0) {
      if (!incoming.some((f) => f.platforms) || incomingAgents < 5) {
        reasons.push('Escort requires Side A to have a formation with platforms and at least 5 total members.');
      }
    } else if (m.kind === 'reinforce' && targetSide === 0) {
      if (!incoming.some((f) => f.duty === 'reserve') || incoming.length < 2) {
        reasons.push('Reinforcement requires Side A to have a reserve formation and at least 2 groups.');
      }
    }
  }

  const pinnedSourceCount = incoming.filter((f) => f.pinned).length;
  if (pinnedSourceCount > 0) {
    excluded.push(
      `Previous board positions and ${pinnedSourceCount} manual pin${pinnedSourceCount === 1 ? '' : 's'} are replaced by fresh deployment on this board.`,
    );
  }
  const sourceOrderCount = source.mission?.orders.length ?? 0;
  if (sourceOrderCount > 0) {
    excluded.push(`Excluded ${sourceOrderCount} dated live order${sourceOrderCount === 1 ? '' : 's'} from the source setup.`);
  }
  if (source.terrain.preset !== target.terrain.preset || source.terrain.size !== target.terrain.size) {
    excluded.push(`Source terrain (${source.terrain.preset}, ${source.terrain.size}) and objective stay excluded; target board rules remain.`);
  } else {
    excluded.push('Source objective, seed, and recovery state are excluded; target board rules remain.');
  }

  if (source.mission?.generals?.[sourceSide] && target.mission?.engine !== 'command-v1') {
    excluded.push('Source general mode cannot be applied because the target does not use the command engine.');
  }
  if (source.armies[sourceSide].name === target.armies[otherSide].name) {
    warnings.push(`Both sides share the name "${source.armies[sourceSide].name}".`);
  }

  return {
    compatible: reasons.length === 0,
    reasons,
    warnings,
    excluded,
  };
}

interface PlacedSlotGrid {
  cell: number;
  stride: number;
  halfW: number;
  halfD: number;
  cells: Map<number, number[]>;
}

function createSlotGrid(formations: FormationPlacement[], terrain: BattlefieldTerrain, pad = 0): PlacedSlotGrid {
  const maxR = Math.max(0.5, ...formations.map((f) => UNIT_CATALOG[f.unitType].radius));
  const cell = 2 * maxR + pad + 0.05;
  const stride = Math.ceil(terrain.width / cell) + 4;
  return {
    cell,
    stride,
    halfW: terrain.halfW,
    halfD: terrain.halfD,
    cells: new Map(),
  };
}

function gridKey(grid: PlacedSlotGrid, x: number, z: number): number {
  return Math.floor((x + grid.halfW) / grid.cell) + Math.floor((z + grid.halfD) / grid.cell) * grid.stride;
}

function reserveFormation(
  grid: PlacedSlotGrid,
  f: FormationPlacement,
  offsets: Float64Array,
  terrain: BattlefieldTerrain,
): void {
  const radius = UNIT_CATALOG[f.unitType].radius;
  visitPlacement(f, offsets, (x, z) => {
    const p = terrain.resolveObstacles(x, z, radius, f.z, f.x);
    const px = Math.fround(p.x);
    const pz = Math.fround(p.z);
    const k = gridKey(grid, px, pz);
    let bucket = grid.cells.get(k);
    if (!bucket) grid.cells.set(k, (bucket = []));
    bucket.push(px, pz, radius);
  });
}

function canPlaceCandidate(
  grid: PlacedSlotGrid,
  f: FormationPlacement,
  offsets: Float64Array,
  terrain: BattlefieldTerrain,
  extraGap: number,
  avoidZones?: Array<{ x: number; z: number; radius: number; ward?: unknown }>,
): { ok: boolean; reason?: string } {
  const layout = placementSlots(f);
  const pad = Math.min(
    Math.min(terrain.halfW, terrain.halfD) * 0.8,
    Math.hypot(layout.width, layout.depth) * 0.5 + 14,
  );
  if (
    Math.abs(f.x) > terrain.halfW - pad + 0.001 ||
    Math.abs(f.z) > terrain.halfD - pad + 0.001
  ) {
    return { ok: false, reason: 'out of bounds' };
  }
  if (terrain.enclosure) {
    if (f.armyId === 1) {
      if (
        !terrain.insideFort(f.x, f.z) ||
        Math.abs(f.x) > terrain.enclosure.halfSpan - 6 ||
        f.z < terrain.enclosure.rearZ + 6 ||
        f.z > terrain.fortLineZ - 6
      ) {
        return { ok: false, reason: 'outside fortress enclosure' };
      }
    } else if (f.z <= terrain.fortLineZ + 10) {
      return { ok: false, reason: 'inside fortress wall line' };
    }
  }
  const radius = UNIT_CATALOG[f.unitType].radius;
  const center = terrain.resolveObstacles(f.x, f.z, radius, f.z, f.x);
  if (center.hitObstacle) return { ok: false, reason: 'obstacle at center' };
  if (avoidZones?.length) {
    const reach = Math.hypot(layout.width, layout.depth) * 0.5 + 4;
    for (const zone of avoidZones) {
      if (zone.ward) {
        if (Math.abs(f.x - zone.x) < zone.radius + reach && Math.abs(f.z - zone.z) < zone.radius + reach) {
          return { ok: false, reason: 'inside objective zone' };
        }
      } else if (Math.hypot(f.x - zone.x, f.z - zone.z) < zone.radius + reach) {
        return { ok: false, reason: 'inside objective zone' };
      }
    }
  }

  let failReason: string | undefined;
  const ok = visitPlacement(f, offsets, (x, z) => {
    const p = terrain.resolveObstacles(x, z, radius, f.z, f.x);
    if (p.hitObstacle) {
      if (Math.abs(x) > terrain.halfW - 8 - radius || Math.abs(z) > terrain.halfD - 8 - radius) {
        failReason = 'map border';
      } else if (blockAt(terrain.blocks, x, z, radius)) {
        failReason = 'building';
      } else if (terrain.getSurfaceAt(x, z) === SurfaceType.DEEP_WATER) {
        failReason = 'deep water';
      } else {
        failReason = 'fortress wall';
      }
      return false;
    }
    const px = Math.fround(x);
    const pz = Math.fround(z);
    const k = gridKey(grid, px, pz);
    for (let row = -1; row <= 1; row++) {
      for (let col = -1; col <= 1; col++) {
        const bucket = grid.cells.get(k + row * grid.stride + col);
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i += 3) {
          const minDist = radius + bucket[i + 2] + extraGap;
          const dx = px - bucket[i];
          const dz = pz - bucket[i + 1];
          if (dx * dx + dz * dz < minDist * minDist) {
            failReason = 'overlap with another group';
            return false;
          }
        }
      }
    }
    return true;
  });
  return ok ? { ok: true } : { ok: false, reason: failReason ?? 'no room' };
}

function dutyRank(f: FormationPlacement): number {
  switch (f.duty) {
    case 'line':
      return 0;
    case 'wing':
      return 1;
    case undefined:
      return 2;
    case 'relief':
      return 3;
    case 'reserve':
      return 4;
  }
}

function buildRowCandidates(
  target: ScenarioV1,
  terrain: BattlefieldTerrain,
  targetSide: ArmyId,
  otherFormations: FormationPlacement[],
  pad: number,
  stepZ: number,
): number[] {
  const zSign = targetSide === 0 ? 1 : -1;
  const maxZ = terrain.halfD - pad;
  const rows: number[] = [];
  const push = (z: number) => {
    const rounded = Number(z.toFixed(2));
    if (Math.abs(rounded) > maxZ + 0.001) return;
    if (!rows.some((r) => Math.abs(r - rounded) < 0.5)) rows.push(rounded);
  };

  if (terrain.enclosure) {
    if (targetSide === 1) {
      const front = terrain.fortLineZ - Math.max(8, pad);
      const rear = terrain.enclosure.rearZ + Math.max(8, pad);
      for (let z = front; z >= rear; z -= stepZ) push(z);
      push(rear);
    } else {
      const front = terrain.fortLineZ + Math.max(14, pad);
      const rear = maxZ;
      const orig = target.formations.filter((f) => f.armyId === targetSide);
      const anchorZ = orig.length ? Math.max(front, Math.min(rear, orig.reduce((s, f) => s + f.z, 0) / orig.length)) : front;
      for (let z = anchorZ; z <= rear; z += stepZ) push(z);
      for (let z = anchorZ - stepZ; z >= front; z -= stepZ) push(z);
      push(rear);
    }
    return rows;
  }

  const orig = target.formations.filter((f) => f.armyId === targetSide);
  const rawAnchor = orig.length ? orig.reduce((s, f) => s + f.z, 0) / orig.length : zSign * Math.min(80, maxZ * 0.5);
  const otherZLimit = otherFormations.length
    ? otherFormations.reduce((limit, f) => {
        const edge = f.z + zSign * (Math.hypot(placementSlots(f).width, placementSlots(f).depth) * 0.5 + 16);
        return zSign > 0 ? Math.max(limit, edge) : Math.min(limit, edge);
      }, zSign * 12)
    : zSign * 12;
  const frontLimit = zSign > 0 ? Math.max(12, otherZLimit) : Math.min(-12, otherZLimit);
  const rearLimit = zSign * maxZ;
  const anchorZ = zSign > 0
    ? Math.max(frontLimit, Math.min(rearLimit, rawAnchor))
    : Math.min(frontLimit, Math.max(rearLimit, rawAnchor));

  // Scan outward from the receiving side's anchor toward the rear border first,
  // then forward toward the safe front line.
  if (zSign > 0) {
    for (let z = anchorZ; z <= rearLimit; z += stepZ) push(z);
    for (let z = anchorZ - stepZ; z >= frontLimit; z -= stepZ) push(z);
    push(rearLimit);
  } else {
    for (let z = anchorZ; z >= rearLimit; z -= stepZ) push(z);
    for (let z = anchorZ + stepZ; z <= frontLimit; z += stepZ) push(z);
    push(rearLimit);
  }
  return rows;
}

function buildXCandidates(
  terrain: BattlefieldTerrain,
  targetSide: ArmyId,
  pad: number,
  stepX: number,
  preferSideOrder: number,
): number[] {
  const halfSpan = terrain.enclosure && targetSide === 1
    ? Math.max(0, terrain.enclosure.halfSpan - 6)
    : Math.max(0, terrain.halfW - pad);
  const xs: number[] = [];
  if (halfSpan < 0) return xs;
  xs.push(0);
  const dir = preferSideOrder % 2 === 0 ? 1 : -1;
  for (let offset = stepX; offset <= halfSpan + 0.001; offset += stepX) {
    const a = Number((dir * offset).toFixed(2));
    const b = Number((-dir * offset).toFixed(2));
    if (Math.abs(a) <= halfSpan) xs.push(a);
    if (Math.abs(b) <= halfSpan && b !== a) xs.push(b);
  }
  return xs;
}

/** Place transferred formations onto available, obstacle-free ground on targetSide
 * using the receiving board's real terrain, seed offsets, and opposing footprints. */
function fitSideOnBoard(
  target: ScenarioV1,
  targetSide: ArmyId,
  otherFormations: FormationPlacement[],
  incomingFormations: FormationPlacement[],
  terrain: BattlefieldTerrain,
  seedKey: string,
): { ok: boolean; placed: FormationPlacement[]; failed?: string; reason?: string } {
  const facing = targetSide === 0 ? Math.PI : 0;
  const allForOffsets: ScenarioV1 = {
    ...target,
    formations: [...otherFormations, ...incomingFormations],
  };
  const offsets = spawnOffsets(allForOffsets);
  const otherOffsets = offsets.slice(0, otherFormations.length);
  const incomingOffsets = offsets.slice(otherFormations.length);

  // Reserve both raw and commander-adjusted positions of the opposing side so
  // neither layout causes an overlap.
  const otherResolved = resolveDeployment({ ...target, formations: otherFormations }, terrain).formations;

  const rng = new SeededRng(seedKey);
  const order = incomingFormations.map((f, idx) => ({
    idx,
    f,
    rank: dutyRank(f),
    area: placementSlots(f).width * placementSlots(f).depth,
    tie: rng.next(),
  }));
  order.sort((a, b) => a.rank - b.rank || b.area - a.area || a.tie - b.tie);

  const avoidZones =
    target.mission && target.mission.kind !== 'deathmatch' && target.mission.kind !== 'withdraw'
      ? newScore(target.mission).zones
      : [];

  const placed: FormationPlacement[] = new Array(incomingFormations.length);
  for (let pass = 0; pass < 2; pass++) {
    const extraGap = pass === 0 ? 2.0 : 0.25;
    const stepScale = pass === 0 ? 1 : 0.5;
    const avoid = pass === 0 ? avoidZones : undefined;
    // Clone baseline grid per pass so failed pass 0 leaves zero stale reservations.
    const passGrid = createSlotGrid(allForOffsets.formations, terrain, extraGap);
    for (let i = 0; i < otherFormations.length; i++) {
      reserveFormation(passGrid, otherFormations[i], otherOffsets[i], terrain);
      reserveFormation(passGrid, otherResolved[i], otherOffsets[i], terrain);
    }

    let failure: { name: string; reason: string } | null = null;
    for (const [placeIdx, item] of order.entries()) {
      const f = item.f;
      const layout = placementSlots(f);
      const pad = Math.min(
        Math.min(terrain.halfW, terrain.halfD) * 0.8,
        Math.hypot(layout.width, layout.depth) * 0.5 + 14,
      );
      if (pad > terrain.halfW || pad > terrain.halfD) {
        failure = {
          name: f.name,
          reason: `its footprint (${Math.round(layout.width)}×${Math.round(layout.depth)} m) is too large for this board`,
        };
        break;
      }

      const stepZ = Math.max(4, Math.round(Math.min(18, Math.max(6, layout.depth + 4)) * stepScale));
      const stepX = Math.max(4, Math.round(Math.min(18, Math.max(6, layout.width * 0.5 + 4)) * stepScale));
      const rows = buildRowCandidates(target, terrain, targetSide, otherFormations, pad, stepZ);
      const xs = buildXCandidates(terrain, targetSide, pad, stepX, placeIdx);

      let chosen: FormationPlacement | null = null;
      let lastReason = 'no open space remaining on the receiving side';
      outer: for (const z of rows) {
        for (const x of xs) {
          const candidate: FormationPlacement = { ...f, x, z, facing, armyId: targetSide };
          const check = canPlaceCandidate(passGrid, candidate, incomingOffsets[item.idx], terrain, extraGap, avoid);
          if (check.ok) {
            chosen = candidate;
            break outer;
          }
          if (check.reason) lastReason = check.reason;
        }
      }
      if (!chosen) {
        // Fallback: try compact grid near the entire safe half before giving up on this pass.
        if (pass === 1) {
          const fineRows = buildRowCandidates(target, terrain, targetSide, otherFormations, pad, 4);
          const fineXs = buildXCandidates(terrain, targetSide, pad, 4, placeIdx);
          outerFine: for (const z of fineRows) {
            for (const x of fineXs) {
              const candidate: FormationPlacement = { ...f, x, z, facing, armyId: targetSide };
              const check = canPlaceCandidate(passGrid, candidate, incomingOffsets[item.idx], terrain, 0.05);
              if (check.ok) {
                chosen = candidate;
                break outerFine;
              }
              if (check.reason) lastReason = check.reason;
            }
          }
        }
      }
      if (!chosen) {
        failure = {
          name: f.name,
          reason: `could not find valid space (${lastReason})`,
        };
        break;
      }
      reserveFormation(passGrid, chosen, incomingOffsets[item.idx], terrain);
      placed[item.idx] = chosen;
    }

    if (!failure) {
      return { ok: true, placed };
    }
    if (pass === 1) {
      return {
        ok: false,
        placed: [],
        failed: failure.name,
        reason: `Could not place ${failure.name} on Side ${targetSide === 0 ? 'A' : 'B'}: ${failure.reason}.`,
      };
    }
  }
  return { ok: false, placed: [], reason: 'No valid starting arrangement could be found on this board.' };
}

/** Transfer one side of a saved custom setup onto targetSide of the receiving board.
 * Never mutates target or source; returns errors and leaves drafts intact if incompatible or impossible to fit. */
export function transferSavedSide(
  target: ScenarioV1,
  targetSide: ArmyId,
  source: ScenarioV1,
  sourceSide: ArmyId,
  options: { recipeId?: string; recipeName?: string } = {},
): SavedSideTransferResult {
  const recipeId = options.recipeId ?? source.id;
  const recipeName = options.recipeName ?? source.name;
  const summary = summarizeSavedSide(
    { id: recipeId, name: recipeName, excludedNotes: [] },
    source,
    sourceSide,
  );
  const compatibility = checkSavedSideCompatibility(target, targetSide, source, sourceSide, recipeName);
  if (!compatibility.compatible) {
    return {
      ok: false,
      summary,
      compatibility,
      rebasedIds: [],
      preserved: [],
      excluded: compatibility.excluded,
      placedCount: 0,
      totalCount: summary.totalCount,
      reasons: compatibility.reasons,
    };
  }

  const otherSide = (targetSide === 0 ? 1 : 0) as ArmyId;
  const candidate = structuredClone(target);
  const keptFormations = candidate.formations.filter((f) => f.armyId === otherSide);
  const existingIds = new Set(keptFormations.map((f) => f.id));
  const rawIncoming = structuredClone(source.formations.filter((f) => f.armyId === sourceSide));
  const { formations: rebasedIncoming, rebasedIds } = rebaseSideFormationIds(
    recipeId,
    sourceSide,
    targetSide,
    rawIncoming,
    existingIds,
  );

  // Copy army metadata (preserving player/army name verbatim) and side-local command traits.
  const sourceArmy = source.armies[sourceSide];
  candidate.armies[targetSide] = {
    id: targetSide,
    name: sourceArmy.name,
    factionId: sourceArmy.factionId,
    primaryColor: sourceArmy.primaryColor,
    secondaryColor: sourceArmy.secondaryColor,
  };

  const incomingTraits = source.commanders?.sides[sourceSide] ?? null;
  const otherTraits = target.commanders?.sides[otherSide] ?? null;
  if (incomingTraits || otherTraits) {
    const sides: [CommanderTraits | null, CommanderTraits | null] = [null, null];
    sides[otherSide] = otherTraits ? { ...otherTraits } : null;
    sides[targetSide] = incomingTraits ? { ...incomingTraits } : null;
    candidate.commanders = { version: 1, sides };
  } else {
    delete candidate.commanders;
  }

  if (candidate.mission) {
    // No previous orders, recovery state, or old objective data may follow.
    candidate.mission.orders = [];
    if (candidate.mission.engine === 'command-v1' && source.mission?.generals?.[sourceSide]) {
      const generals: [
        NonNullable<NonNullable<ScenarioV1['mission']>['generals']>[0],
        NonNullable<NonNullable<ScenarioV1['mission']>['generals']>[1],
      ] = [...(candidate.mission.generals ?? ['fair', 'fair'])];
      generals[targetSide] = source.mission.generals[sourceSide];
      candidate.mission.generals = generals;
    }
  }
  delete candidate.historicalNote;
  if (!candidate.id.startsWith('custom_')) candidate.id = `custom_${candidate.id}`.slice(0, 80);
  candidate.era = 'Custom matchup';

  const m = candidate.mission;
  const terrain = new BattlefieldTerrain(candidate.terrain, m?.district, m?.expanded, m?.streets);
  const seedKey = `${candidate.seed}/saved-side/${recipeId}/${sourceSide}/${targetSide}`;
  const fit = fitSideOnBoard(candidate, targetSide, keptFormations, rebasedIncoming, terrain, seedKey);
  if (!fit.ok) {
    const reasons = [fit.reason ?? 'The saved army could not fit on this side of the board.'];
    return {
      ok: false,
      summary,
      compatibility: { ...compatibility, compatible: false, reasons },
      rebasedIds,
      preserved: [],
      excluded: compatibility.excluded,
      placedCount: 0,
      totalCount: summary.totalCount,
      reasons,
    };
  }

  candidate.formations = [...keptFormations, ...fit.placed];
  const checked = validateScenario(candidate);
  if (!checked.ok || !checked.value) {
    return {
      ok: false,
      summary,
      compatibility: { ...compatibility, compatible: false, reasons: checked.errors },
      rebasedIds,
      preserved: [],
      excluded: compatibility.excluded,
      placedCount: 0,
      totalCount: summary.totalCount,
      reasons: checked.errors,
    };
  }

  // Final check: ensure our newly placed formations weren't edge-adjusted by resolveDeployment.
  const resolved = resolveDeployment(checked.value, terrain);
  const placedIds = new Set(fit.placed.map((f) => f.id));
  const adjusted = resolved.edgeAdjusted.filter((id) => placedIds.has(id));
  if (adjusted.length > 0) {
    const reasons = [
      `Placed formations (${adjusted.join(', ')}) did not have enough turning room at the map border.`,
    ];
    return {
      ok: false,
      summary,
      compatibility: { ...compatibility, compatible: false, reasons },
      rebasedIds,
      preserved: [],
      excluded: compatibility.excluded,
      placedCount: 0,
      totalCount: summary.totalCount,
      reasons,
    };
  }

  const preserved: string[] = [
    `${summary.totalCount.toLocaleString('en-US')} members in ${summary.groupCount} group${summary.groupCount === 1 ? '' : 's'}`,
    `Army name & colors (${sourceArmy.name})`,
  ];
  if (summary.hasDrillOrDuty) preserved.push('drills, duties, riders, and platforms');
  if (summary.hasProtection) preserved.push('equipment protection');
  if (incomingTraits) preserved.push(`command traits (${formatCommander(incomingTraits)})`);
  if (checked.value.mission?.generals?.[targetSide] && source.mission?.generals?.[sourceSide]) {
    preserved.push(`general mode (${source.mission.generals[sourceSide]})`);
  }

  return {
    ok: true,
    scenario: checked.value,
    summary,
    compatibility,
    rebasedIds,
    preserved,
    excluded: compatibility.excluded,
    placedCount: fit.placed.length,
    totalCount: summary.totalCount,
    reasons: [],
  };
}
