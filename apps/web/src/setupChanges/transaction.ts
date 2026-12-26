import {
  GENERAL_MODES,
  MISSION_NAMES,
  validateScenario,
  type ArmyId,
  type FormationPlacement,
  type GeneralMode,
  type Mission,
  type RecordedDirective,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import { spawnOffsets } from '@battlelab/simulation-core';
import { BattlefieldTerrain } from '@battlelab/terrain';
import {
  boards,
  boardTemplate,
  firstBoard,
  modeOptions,
  newGame,
  setupSides,
  sideOptions,
  type Board,
  type GameMode,
  type Sides,
} from '../battleSetup.js';
import { validateFormationPlacement } from '../deployment/DeploymentEditorController.js';
import { setGenerals } from '../profileSetup.js';
import type {
  CustomizeSyncResult,
  EditDetailKind,
  FormationEditSummary,
  LostEditItem,
  PendingSetupChange,
  SetupChangeOutcome,
  SetupChangeRequest,
  SetupControlId,
  SetupRole,
  SetupSelection,
  SetupTransactionHistoryEntry,
  SetupTransactionOptions,
  SetupTransactionState,
} from './types.js';

const SIDE_LABELS = ['Side A', 'Side B'] as const;

function findBoard(mapId: string): Board | undefined {
  return boards.find((b) => b.id === mapId);
}

function defaultGeneralsForBoard(board: Board, options: SetupTransactionOptions): [GeneralMode, GeneralMode] {
  if (options.matchupTrial && board.id === 'v3_contested_ridge') {
    return ['neural-v2', 'balanced-v1'];
  }
  const base = boardTemplate(board);
  return [base.mission?.generals?.[0] ?? 'fair', base.mission?.generals?.[1] ?? 'fair'];
}

function defaultModeForBoard(board: Board): GameMode {
  const base = boardTemplate(board);
  return base.mission?.commandRules ? 'authored' : 'deathmatch';
}

export function defaultSelectionForBoard(
  boardId = firstBoard,
  options: SetupTransactionOptions = {},
  role: SetupRole = 'watch',
): SetupSelection {
  const board = findBoard(boardId) ?? findBoard(firstBoard) ?? boards[0];
  return {
    map: board.id,
    sides: ['default', 'default'],
    mode: defaultModeForBoard(board),
    generals: defaultGeneralsForBoard(board, options),
    role,
  };
}

export function buildCleanScenario(
  selection: SetupSelection,
  options: SetupTransactionOptions = {},
): { ok: true; scenario: ScenarioV1 } | { ok: false; errors: string[] } {
  const board = findBoard(selection.map);
  if (!board) return { ok: false, errors: [`Unknown map "${selection.map}".`] };
  const base = boardTemplate(board);
  for (const side of [0, 1] as const) {
    if (!sideOptions(base, side).has(selection.sides[side])) {
      return { ok: false, errors: [`Unknown roster "${selection.sides[side]}" for ${SIDE_LABELS[side]}.`] };
    }
  }
  for (const side of [0, 1] as const) {
    if (!GENERAL_MODES.includes(selection.generals[side])) {
      return { ok: false, errors: [`Unknown general "${selection.generals[side]}" for ${SIDE_LABELS[side]}.`] };
    }
  }
  const roster = setupSides(board, selection.sides);
  if (!modeOptions(board, roster).has(selection.mode)) {
    return { ok: false, errors: [`Objective "${selection.mode}" is not available for this matchup.`] };
  }
  let game: ScenarioV1;
  try {
    game = newGame(board, selection.sides, selection.mode);
  } catch (err) {
    return { ok: false, errors: [err instanceof Error ? err.message : 'Could not build scenario.'] };
  }
  if (options.matchupTrial && board.id === 'v3_contested_ridge') {
    game.seed = 8_952_000;
  }
  if (game.mission) {
    setGenerals(game.mission, selection.generals[0], selection.generals[1]);
  }
  const checked = validateScenario(game);
  if (!checked.ok || !checked.value) {
    return { ok: false, errors: checked.errors };
  }
  return { ok: true, scenario: checked.value };
}

function stripSideSuffix(name: string): string {
  return name.replace(/ [AB]$/, '');
}

function sameFormation(a: FormationPlacement, b: FormationPlacement): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function describeFormationChanges(draft: FormationPlacement, base: FormationPlacement): EditDetailKind[] {
  const details: EditDetailKind[] = [];
  if (draft.x !== base.x || draft.z !== base.z) details.push('moved');
  if (draft.facing !== base.facing) details.push('rotated');
  if (draft.shape !== base.shape || draft.spacing !== base.spacing) details.push('resized');
  if (draft.pinned && !base.pinned) details.push('pinned');
  if (
    draft.name !== base.name ||
    draft.unitType !== base.unitType ||
    draft.count !== base.count ||
    draft.stance !== base.stance ||
    draft.drill !== base.drill ||
    draft.duty !== base.duty ||
    draft.protection !== base.protection ||
    draft.rider !== base.rider ||
    draft.platforms !== base.platforms ||
    draft.model !== base.model ||
    draft.tempo !== base.tempo
  ) {
    details.push('edited');
  }
  if (!details.length && !sameFormation(draft, base)) details.push('edited');
  return details;
}

export interface DraftDiff {
  edited: FormationEditSummary[];
  removed: FormationEditSummary[];
  editedById: Map<string, FormationEditSummary>;
  editedIds: string[];
  removedIds: string[];
  pinnedIds: string[];
  armyEdited: [boolean, boolean];
  customTitle: boolean;
  customSeed: boolean;
  customAssumptions: boolean;
  customCommanders: boolean;
  customTerrain: boolean;
  customMissionTuning: boolean;
  orderCount: number;
}

function sameMissionTuning(a?: Mission, b?: Mission): boolean {
  if (!a || !b) return !a && !b;
  return (
    a.seconds === b.seconds &&
    a.sustain === b.sustain &&
    a.stock === b.stock &&
    a.radius === b.radius &&
    a.x === b.x &&
    a.z === b.z &&
    a.opening === b.opening &&
    a.scoring === b.scoring
  );
}

export function diffDraftAgainstBaseline(baseline: ScenarioV1, draft: ScenarioV1): DraftDiff {
  const baseById = new Map(baseline.formations.map((f) => [f.id, f]));
  const draftById = new Map(draft.formations.map((f) => [f.id, f]));
  const edited: FormationEditSummary[] = [];
  const removed: FormationEditSummary[] = [];
  const editedById = new Map<string, FormationEditSummary>();
  const pinnedIds: string[] = [];

  for (const f of draft.formations) {
    if (f.pinned) pinnedIds.push(f.id);
    const base = baseById.get(f.id);
    if (!base) {
      const summary: FormationEditSummary = {
        id: f.id,
        name: f.name,
        armyId: f.armyId,
        armyName: draft.armies[f.armyId].name,
        pinned: !!f.pinned,
        details: f.pinned ? ['added', 'pinned'] : ['added'],
      };
      edited.push(summary);
      editedById.set(f.id, summary);
      continue;
    }
    const details = describeFormationChanges(f, base);
    if (details.length) {
      const summary: FormationEditSummary = {
        id: f.id,
        name: f.name,
        armyId: f.armyId,
        armyName: draft.armies[f.armyId].name,
        pinned: !!f.pinned,
        details,
      };
      edited.push(summary);
      editedById.set(f.id, summary);
    }
  }

  for (const b of baseline.formations) {
    if (!draftById.has(b.id)) {
      removed.push({
        id: b.id,
        name: b.name,
        armyId: b.armyId,
        armyName: draft.armies[b.armyId].name,
        pinned: !!b.pinned,
        details: ['removed'],
      });
    }
  }

  const armyEdited: [boolean, boolean] = [false, false];
  for (const side of [0, 1] as const) {
    const ba = baseline.armies[side];
    const da = draft.armies[side];
    const nameMatch = da.name === ba.name || stripSideSuffix(da.name) === stripSideSuffix(ba.name);
    armyEdited[side] =
      !nameMatch ||
      da.factionId !== ba.factionId ||
      da.primaryColor !== ba.primaryColor ||
      da.secondaryColor !== ba.secondaryColor;
  }

  return {
    edited,
    removed,
    editedById,
    editedIds: edited.map((e) => e.id),
    removedIds: removed.map((r) => r.id),
    pinnedIds,
    armyEdited,
    customTitle: draft.name !== baseline.name || draft.description !== baseline.description,
    customSeed: draft.seed !== baseline.seed,
    customAssumptions: JSON.stringify(draft.assumptions) !== JSON.stringify(baseline.assumptions),
    customCommanders: JSON.stringify(draft.commanders ?? null) !== JSON.stringify(baseline.commanders ?? null),
    customTerrain: JSON.stringify(draft.terrain) !== JSON.stringify(baseline.terrain),
    customMissionTuning: !sameMissionTuning(baseline.mission, draft.mission),
    orderCount: draft.mission?.orders.length ?? 0,
  };
}

function formatEditDetails(details: EditDetailKind[]): string {
  const words: string[] = [];
  if (details.includes('added')) words.push('added');
  if (details.includes('removed')) words.push('removed');
  if (details.includes('moved')) words.push('moved');
  if (details.includes('rotated')) words.push('rotated');
  if (details.includes('resized')) words.push('resized');
  if (details.includes('edited')) words.push('edited');
  if (details.includes('pinned')) words.push('pinned');
  return words.length ? words.join(', ') : 'edited';
}

function formationSummaryToLostItem(summary: FormationEditSummary, reason?: string): LostEditItem {
  const baseDetail = formatEditDetails(summary.details);
  return {
    scope: 'formation',
    id: summary.id,
    side: summary.armyId,
    pinned: summary.pinned,
    label: `${SIDE_LABELS[summary.armyId]} · ${summary.name}`,
    detail: reason ? `${baseDetail} — ${reason}` : baseDetail,
  };
}

interface PlacementConflict {
  id: string;
  name: string;
  armyId: ArmyId;
  pinned: boolean;
  message: string;
}

function findPlacementConflicts(
  scenario: ScenarioV1,
  targetIds: ReadonlySet<string>,
): PlacementConflict[] {
  const m = scenario.mission;
  const terrain = new BattlefieldTerrain(scenario.terrain, m?.district, m?.expanded, m?.streets);
  const offsets = spawnOffsets(scenario);
  const conflicts: PlacementConflict[] = [];
  for (let i = 0; i < scenario.formations.length; i++) {
    const f = scenario.formations[i];
    if (!targetIds.has(f.id) && !f.pinned) continue;
    const res = validateFormationPlacement(scenario, terrain, i, f, offsets);
    if (!res.valid) {
      conflicts.push({
        id: f.id,
        name: f.name,
        armyId: f.armyId,
        pinned: !!f.pinned,
        message: res.issues[0]?.message ?? `${f.name} no longer fits here.`,
      });
    }
  }
  return conflicts;
}

function partitionOrders(
  orders: readonly RecordedDirective[],
  formations: readonly FormationPlacement[],
  mission: Mission | undefined,
): { kept: RecordedDirective[]; dropped: RecordedDirective[]; reason: string } {
  if (!orders.length) return { kept: [], dropped: [], reason: '' };
  const ids = new Set(formations.map((f) => f.id));
  const areaAllowed = mission?.kind === 'plazas' || mission?.kind === 'occupation';
  const maxTick = mission?.kind === 'deathmatch' ? 0x7fffffff : (mission?.seconds ?? 1800) * 20;
  const kept: RecordedDirective[] = [];
  const dropped: RecordedDirective[] = [];
  const reasons = new Set<string>();
  for (const order of orders) {
    if (!ids.has(order.group)) {
      dropped.push(order);
      reasons.add('references a replaced group');
    } else if (order.order.startsWith('plaza-') && !areaAllowed) {
      dropped.push(order);
      reasons.add('square/town orders require Four squares or Town occupation');
    } else if (order.tick > maxTick) {
      dropped.push(order);
      reasons.add('exceeds the new time limit');
    } else {
      kept.push(structuredClone(order));
    }
  }
  return { kept, dropped, reason: [...reasons].join('; ') };
}

function makeHistoryEntry(
  prev: readonly SetupTransactionHistoryEntry[],
  kind: SetupTransactionHistoryEntry['kind'],
  selection: SetupSelection,
  diff: DraftDiff,
): SetupTransactionHistoryEntry[] {
  const nextSeq = (prev.at(-1)?.seq ?? 0) + 1;
  return [
    ...prev,
    {
      seq: nextSeq,
      kind,
      selection: structuredClone(selection),
      editedCount: diff.edited.length + diff.removed.length,
      pinnedCount: diff.pinnedIds.length,
    },
  ];
}

function makePreservedNote(
  diff: DraftDiff,
  preservedSide: ArmyId,
  lostFormationIds: ReadonlySet<string>,
): string | undefined {
  const kept = diff.edited.filter((e) => e.armyId === preservedSide && !lostFormationIds.has(e.id));
  if (!kept.length) return undefined;
  const pinnedCount = kept.filter((e) => e.pinned).length;
  const groupWord = kept.length === 1 ? 'group' : 'groups';
  return pinnedCount
    ? `${SIDE_LABELS[preservedSide]} edits (${kept.length} ${groupWord}, ${pinnedCount} pinned) will be kept.`
    : `${SIDE_LABELS[preservedSide]} edits (${kept.length} ${groupWord}) will be kept.`;
}

function formatModeLabel(board: Board, mode: GameMode): string {
  if (mode === 'authored') {
    const base = boardTemplate(board);
    return `${board.scenario} · ${MISSION_NAMES[base.mission!.kind]}`;
  }
  return mode === 'deathmatch' ? 'None · Last side standing' : MISSION_NAMES[mode];
}

function formatSideLabel(board: Board, side: ArmyId, rosterKey: string): string {
  const opts = sideOptions(boardTemplate(board), side);
  return opts.get(rosterKey) ?? rosterKey;
}

function applyScenarioMetaPreservation(
  candidate: ScenarioV1,
  state: SetupTransactionState,
  nextBaseline: ScenarioV1,
  diff: DraftDiff,
  preserveTitle: boolean,
  preserveMissionTuning: boolean,
  preserveTerrain: boolean,
): void {
  if (diff.customSeed) candidate.seed = state.draft.seed;
  if (diff.customAssumptions) candidate.assumptions = structuredClone(state.draft.assumptions);
  if (diff.customCommanders) {
    if (state.draft.commanders) candidate.commanders = structuredClone(state.draft.commanders);
    else delete candidate.commanders;
  }
  if (preserveTerrain && diff.customTerrain) {
    candidate.terrain = structuredClone(state.draft.terrain);
  }
  if (preserveTitle && diff.customTitle) {
    if (state.draft.name !== state.baseline.name) candidate.name = state.draft.name;
    if (state.draft.description !== state.baseline.description) candidate.description = state.draft.description;
  }
  if (preserveMissionTuning && candidate.mission && state.draft.mission && state.baseline.mission) {
    const dm = state.draft.mission;
    const bm = state.baseline.mission;
    if (dm.seconds !== bm.seconds) candidate.mission.seconds = dm.seconds;
    if (dm.sustain !== bm.sustain) candidate.mission.sustain = dm.sustain;
    if (dm.stock !== bm.stock) candidate.mission.stock = dm.stock;
    if (dm.radius !== bm.radius) candidate.mission.radius = dm.radius;
    if (dm.x !== bm.x) candidate.mission.x = dm.x;
    if (dm.z !== bm.z) candidate.mission.z = dm.z;
    if (dm.opening !== bm.opening) candidate.mission.opening = dm.opening;
    if (dm.scoring !== bm.scoring) {
      if (dm.scoring) candidate.mission.scoring = dm.scoring;
      else delete candidate.mission.scoring;
    }
  }
  if (
    candidate.mission &&
    state.draft.mission?.commandRules &&
    state.draft.mission.commandRules !== state.baseline.mission?.commandRules
  ) {
    candidate.mission.commandRules = state.draft.mission.commandRules;
  }
  if (candidate.mission) {
    const [g0, g1] = [
      nextBaseline.mission?.generals?.[0] ?? 'legacy',
      nextBaseline.mission?.generals?.[1] ?? 'legacy',
    ] as [GeneralMode, GeneralMode];
    setGenerals(candidate.mission, g0, g1);
  }
}

function collectAllLostEdits(state: SetupTransactionState, diff: DraftDiff): LostEditItem[] {
  const lost: LostEditItem[] = [];
  for (const item of diff.edited) lost.push(formationSummaryToLostItem(item));
  for (const item of diff.removed) lost.push(formationSummaryToLostItem(item));
  for (const side of [0, 1] as const) {
    if (diff.armyEdited[side]) {
      lost.push({
        scope: 'army',
        side,
        label: `${SIDE_LABELS[side]} · ${state.draft.armies[side].name}`,
        detail: 'custom army name, faction, or colors',
      });
    }
  }
  if (diff.orderCount > 0) {
    lost.push({
      scope: 'orders',
      label: `${diff.orderCount} dated ${diff.orderCount === 1 ? 'order' : 'orders'}`,
      detail: 'recorded mission orders',
    });
  }
  if (diff.customTerrain) {
    lost.push({ scope: 'scenario', label: 'Custom terrain', detail: 'edited terrain parameters' });
  }
  if (diff.customMissionTuning) {
    lost.push({ scope: 'scenario', label: 'Custom mission settings', detail: 'edited timer, supply, or zone' });
  }
  if (diff.customTitle) {
    lost.push({ scope: 'scenario', label: state.draft.name, detail: 'custom battle title or description' });
  }
  if (diff.customSeed) {
    lost.push({ scope: 'scenario', label: `Seed ${state.draft.seed}`, detail: 'custom deterministic seed' });
  }
  if (diff.customAssumptions) {
    lost.push({ scope: 'scenario', label: 'Simulation assumptions', detail: 'custom physics/combat sliders' });
  }
  if (diff.customCommanders) {
    lost.push({ scope: 'scenario', label: 'Commander traits', detail: 'custom briefing commander styles' });
  }
  return lost;
}

function mergeSideFormations(
  nextBaseline: ScenarioV1,
  draft: ScenarioV1,
  otherSide: ArmyId,
  changedSide: ArmyId,
  resetOtherIds: ReadonlySet<string> = new Set(),
): FormationPlacement[] {
  const baselineOtherById = new Map(
    nextBaseline.formations.filter((f) => f.armyId === otherSide).map((f) => [f.id, f]),
  );
  const keptOther: FormationPlacement[] = [];
  for (const f of draft.formations) {
    if (f.armyId !== otherSide) continue;
    if (resetOtherIds.has(f.id)) {
      const base = baselineOtherById.get(f.id);
      if (base) keptOther.push(structuredClone(base));
    } else {
      keptOther.push(structuredClone(f));
    }
  }
  const freshChanged = nextBaseline.formations
    .filter((f) => f.armyId === changedSide)
    .map((f) => structuredClone(f));

  // Preserve nextBaseline side ordering so unedited drafts stay byte-identical to newGame().
  const firstArmy = nextBaseline.formations[0]?.armyId ?? 0;
  return firstArmy === otherSide ? [...keptOther, ...freshChanged] : [...freshChanged, ...keptOther];
}

function buildSideCandidate(
  state: SetupTransactionState,
  diff: DraftDiff,
  changedSide: ArmyId,
  nextBaseline: ScenarioV1,
  preserveModeTuning: boolean,
  resetOtherIds: ReadonlySet<string> = new Set(),
): { candidate: ScenarioV1; droppedOrders: RecordedDirective[]; orderDropReason: string } {
  const otherSide: ArmyId = changedSide === 0 ? 1 : 0;
  const candidate = structuredClone(nextBaseline);

  const otherHasEdits =
    diff.edited.some((e) => e.armyId === otherSide && !resetOtherIds.has(e.id)) ||
    diff.removed.some((r) => r.armyId === otherSide);

  if (otherHasEdits || resetOtherIds.size > 0) {
    candidate.formations = mergeSideFormations(nextBaseline, state.draft, otherSide, changedSide, resetOtherIds);
  }
  if (diff.armyEdited[otherSide]) {
    candidate.armies[otherSide] = structuredClone(state.draft.armies[otherSide]);
  }
  applyScenarioMetaPreservation(candidate, state, nextBaseline, diff, true, preserveModeTuning, true);
  if (candidate.commanders) {
    candidate.commanders.sides[changedSide] = null;
    if (!candidate.commanders.sides[0] && !candidate.commanders.sides[1]) delete candidate.commanders;
  }

  const orders = partitionOrders(state.draft.mission?.orders ?? [], candidate.formations, candidate.mission);
  if (candidate.mission) candidate.mission.orders = orders.kept;

  return { candidate, droppedOrders: orders.dropped, orderDropReason: orders.reason };
}

function invalidOutcome(
  state: SetupTransactionState,
  request: SetupChangeRequest,
  controlId: SetupControlId,
  title: string,
  errors: string[],
): SetupChangeOutcome {
  const pending: PendingSetupChange = {
    request,
    controlId,
    title,
    summary: errors[0] ?? 'That setup change is not valid.',
    lostEdits: [],
    nextSelection: structuredClone(state.selection),
    nextBaseline: structuredClone(state.baseline),
    nextDraft: structuredClone(state.draft),
    canConfirm: false,
    validationErrors: errors,
  };
  return {
    status: 'invalid',
    state: { ...state, pending },
    errors,
    pending,
  };
}

/** The saved-side importer rebases the incoming IDs to keep the two
 * armies disjoint. The original menu value remains the clean baseline. */
export function hasSavedRoster(scenario: ScenarioV1, side: ArmyId): boolean {
  return scenario.formations.some(f => f.armyId === side && /^ss_[a-f0-9]{8}_s[01]t[01]_/.test(f.id));
}

function applySideChange(
  state: SetupTransactionState,
  changedSide: ArmyId,
  roster: string,
  controlId: SetupControlId,
  request: SetupChangeRequest,
  options: SetupTransactionOptions,
): SetupChangeOutcome {
  if (state.selection.sides[changedSide] === roster && !hasSavedRoster(state.draft, changedSide)) {
    return { status: 'noop', state: { ...state, pending: null } };
  }
  const board = findBoard(state.selection.map);
  if (!board) {
    return invalidOutcome(state, request, controlId, 'Cannot change side', ['Current board is unavailable.']);
  }
  const validRosters = sideOptions(boardTemplate(board), changedSide);
  if (!validRosters.has(roster)) {
    return invalidOutcome(state, request, controlId, 'Cannot change side', [
      `Roster "${roster}" is not available for ${SIDE_LABELS[changedSide]}.`,
    ]);
  }

  const otherSide: ArmyId = changedSide === 0 ? 1 : 0;
  const nextSides: Sides = [state.selection.sides[0], state.selection.sides[1]];
  nextSides[changedSide] = roster;
  const availableModes = modeOptions(board, setupSides(board, nextSides));
  const modeFallback = !availableModes.has(state.selection.mode);
  const nextMode: GameMode = modeFallback ? 'deathmatch' : state.selection.mode;
  const nextSelection: SetupSelection = {
    ...state.selection,
    sides: nextSides,
    mode: nextMode,
  };

  const built = buildCleanScenario(nextSelection, options);
  if (!built.ok) {
    return invalidOutcome(state, request, controlId, 'Cannot change side', built.errors);
  }
  const nextBaseline = built.scenario;
  const diff = diffDraftAgainstBaseline(state.baseline, state.draft);

  const lostEdits: LostEditItem[] = [];
  for (const item of diff.edited) {
    if (item.armyId === changedSide) lostEdits.push(formationSummaryToLostItem(item));
  }
  for (const item of diff.removed) {
    if (item.armyId === changedSide) lostEdits.push(formationSummaryToLostItem(item));
  }
  if (diff.armyEdited[changedSide]) {
    lostEdits.push({
      scope: 'army',
      side: changedSide,
      label: `${SIDE_LABELS[changedSide]} · ${state.draft.armies[changedSide].name}`,
      detail: 'custom army name, faction, or colors',
    });
  }

  const initial = buildSideCandidate(state, diff, changedSide, nextBaseline, !modeFallback);
  if (initial.droppedOrders.length) {
    lostEdits.push({
      scope: 'orders',
      label: `${initial.droppedOrders.length} dated ${initial.droppedOrders.length === 1 ? 'order' : 'orders'}`,
      detail: initial.orderDropReason || 'incompatible with the new roster',
    });
  }
  if (modeFallback && diff.customMissionTuning) {
    lostEdits.push({
      scope: 'scenario',
      label: 'Custom objective settings',
      detail: `switched objective to ${formatModeLabel(board, nextMode)}`,
    });
  }

  // Validate preserved other-side edited/pinned formations against the new opponent's spawn positions.
  const otherEditedIds = new Set(
    diff.edited.filter((e) => e.armyId === otherSide).map((e) => e.id),
  );
  let finalCandidate = initial.candidate;
  const resetOtherIds = new Set<string>();

  const placementTargets = diff.customTerrain
    ? new Set(finalCandidate.formations.map((f) => f.id))
    : otherEditedIds;
  const checkedInitial = validateScenario(finalCandidate);
  let placementConflicts = checkedInitial.ok && checkedInitial.value
    ? findPlacementConflicts(checkedInitial.value, placementTargets).filter(
        (c) => diff.customTerrain || c.armyId === otherSide,
      )
    : [];

  if (placementConflicts.length) {
    let changedSideTerrainConflict = false;
    for (const conflict of placementConflicts) {
      if (conflict.armyId !== otherSide) {
        changedSideTerrainConflict = true;
        continue;
      }
      resetOtherIds.add(conflict.id);
      const summary = diff.editedById.get(conflict.id);
      lostEdits.push(
        summary
          ? formationSummaryToLostItem(summary, conflict.message)
          : {
              scope: 'formation',
              id: conflict.id,
              side: conflict.armyId,
              pinned: conflict.pinned,
              label: `${SIDE_LABELS[conflict.armyId]} · ${conflict.name}`,
              detail: conflict.message,
            },
      );
    }
    if (!changedSideTerrainConflict) {
      const rebuilt = buildSideCandidate(state, diff, changedSide, nextBaseline, !modeFallback, resetOtherIds);
      finalCandidate = rebuilt.candidate;
    }
  }

  let validated = validateScenario(finalCandidate);
  if (validated.ok && validated.value) {
    const checkIds = diff.customTerrain
      ? new Set(validated.value.formations.map((f) => f.id))
      : otherEditedIds;
    const remainingConflicts = findPlacementConflicts(validated.value, checkIds).filter(
      (c) => diff.customTerrain || c.armyId === otherSide,
    );
    if (remainingConflicts.length) {
      validated = { ok: false, errors: remainingConflicts.map((c) => c.message) };
    }
  }

  // If the merged scenario still violates a mission prerequisite (e.g. occupation counts or agent cap),
  // fall back cleanly to nextBaseline on confirm and preview every lost edit honestly.
  if (!validated.ok || !validated.value) {
    const fallbackReason = validated.errors[0] ?? 'Incompatible with the selected roster.';
    const allLost = collectAllLostEdits(state, diff);
    if (!allLost.length) {
      return invalidOutcome(state, request, controlId, 'Cannot change side', [fallbackReason]);
    }
    const pending: PendingSetupChange = {
      request,
      controlId,
      title: `Replace ${SIDE_LABELS[changedSide]} with ${formatSideLabel(board, changedSide, roster)}?`,
      summary: `${fallbackReason} Confirming replaces the current edits with starting positions.`,
      lostEdits: allLost,
      nextSelection,
      nextBaseline,
      nextDraft: structuredClone(nextBaseline),
      canConfirm: true,
      validationErrors: validated.errors,
    };
    return { status: 'confirm-required', state: { ...state, pending }, pending };
  }

  finalCandidate = validated.value;
  if (lostEdits.length > 0) {
    const preservedSummary = makePreservedNote(diff, otherSide, resetOtherIds);
    const pending: PendingSetupChange = {
      request,
      controlId,
      title: `Change ${SIDE_LABELS[changedSide]} to ${formatSideLabel(board, changedSide, roster)}?`,
      summary:
        lostEdits.length === 1
          ? 'This replaces 1 custom edit.'
          : `This replaces ${lostEdits.length} custom edits.`,
      lostEdits,
      preservedSummary,
      nextSelection,
      nextBaseline,
      nextDraft: finalCandidate,
      canConfirm: true,
      validationErrors: [],
    };
    return { status: 'confirm-required', state: { ...state, pending }, pending };
  }

  const nextDiff = diffDraftAgainstBaseline(nextBaseline, finalCandidate);
  const nextState: SetupTransactionState = {
    selection: nextSelection,
    baseline: nextBaseline,
    draft: finalCandidate,
    editedFormationIds: nextDiff.editedIds,
    removedFormationIds: nextDiff.removedIds,
    pending: null,
    history: makeHistoryEntry(state.history, 'side', nextSelection, nextDiff),
    available: true,
  };
  const preservedIds = nextDiff.edited.filter((e) => e.armyId === otherSide).map((e) => e.id);
  const preservedPinnedCount = nextDiff.edited.filter((e) => e.armyId === otherSide && e.pinned).length;
  return { status: 'applied', state: nextState, preservedIds, preservedPinnedCount };
}

function applyModeChange(
  state: SetupTransactionState,
  nextMode: GameMode,
  controlId: SetupControlId,
  request: SetupChangeRequest,
  options: SetupTransactionOptions,
): SetupChangeOutcome {
  if (state.selection.mode === nextMode) {
    return { status: 'noop', state: { ...state, pending: null } };
  }
  const board = findBoard(state.selection.map);
  if (!board) {
    return invalidOutcome(state, request, controlId, 'Cannot change objective', ['Current board is unavailable.']);
  }
  const nextSelection: SetupSelection = { ...state.selection, mode: nextMode };
  const built = buildCleanScenario(nextSelection, options);
  if (!built.ok) {
    return invalidOutcome(state, request, controlId, 'Cannot change objective', built.errors);
  }
  const nextBaseline = built.scenario;
  const diff = diffDraftAgainstBaseline(state.baseline, state.draft);

  const buildCandidate = (resetIds: ReadonlySet<string>): {
    candidate: ScenarioV1;
    droppedOrders: RecordedDirective[];
    orderDropReason: string;
  } => {
    const candidate = structuredClone(state.draft);
    const nextBaseById = new Map(nextBaseline.formations.map((f) => [f.id, f]));
    const nextFormations: FormationPlacement[] = [];
    for (const f of candidate.formations) {
      const isEdited = diff.editedById.has(f.id) || !!f.pinned;
      if (resetIds.has(f.id)) {
        const base = nextBaseById.get(f.id);
        if (base) nextFormations.push(structuredClone(base));
      } else if (isEdited) {
        nextFormations.push(structuredClone(f));
      } else {
        nextFormations.push(structuredClone(nextBaseById.get(f.id) ?? f));
      }
    }
    candidate.formations = nextFormations;
    candidate.id = nextBaseline.id;
    candidate.era = nextBaseline.era;
    if (nextBaseline.historicalNote) candidate.historicalNote = structuredClone(nextBaseline.historicalNote);
    else delete candidate.historicalNote;
    if (state.draft.name === state.baseline.name) candidate.name = nextBaseline.name;
    if (state.draft.description === state.baseline.description) candidate.description = nextBaseline.description;

    const prevMission = state.draft.mission;
    const baseMission = state.baseline.mission;
    const nextMission = structuredClone(nextBaseline.mission!);
    if (prevMission && baseMission) {
      if (prevMission.stock !== baseMission.stock) nextMission.stock = prevMission.stock;
      if (prevMission.commandRules && prevMission.commandRules !== baseMission.commandRules) {
        nextMission.commandRules = prevMission.commandRules;
      }
    }
    setGenerals(nextMission, nextSelection.generals[0], nextSelection.generals[1]);
    const orders = partitionOrders(prevMission?.orders ?? [], candidate.formations, nextMission);
    nextMission.orders = orders.kept;
    candidate.mission = nextMission;
    return { candidate, droppedOrders: orders.dropped, orderDropReason: orders.reason };
  };

  const lostEdits: LostEditItem[] = [];
  const initial = buildCandidate(new Set());
  if (initial.droppedOrders.length) {
    lostEdits.push({
      scope: 'orders',
      label: `${initial.droppedOrders.length} dated ${initial.droppedOrders.length === 1 ? 'order' : 'orders'}`,
      detail: initial.orderDropReason || `incompatible with ${formatModeLabel(board, nextMode)}`,
    });
  }

  let candidate = initial.candidate;
  const resetIds = new Set<string>();
  const editedIdSet = new Set(diff.editedIds);
  let checked = validateScenario(candidate);

  if (checked.ok && checked.value) {
    const conflicts = findPlacementConflicts(checked.value, editedIdSet);
    if (conflicts.length) {
      for (const c of conflicts) {
        resetIds.add(c.id);
        const summary = diff.editedById.get(c.id);
        lostEdits.push(
          summary
            ? formationSummaryToLostItem(summary, c.message)
            : {
                scope: 'formation',
                id: c.id,
                side: c.armyId,
                pinned: c.pinned,
                label: `${SIDE_LABELS[c.armyId]} · ${c.name}`,
                detail: c.message,
              },
        );
      }
      candidate = buildCandidate(resetIds).candidate;
      checked = validateScenario(candidate);
      if (checked.ok && checked.value) {
        const remaining = findPlacementConflicts(checked.value, editedIdSet);
        if (remaining.length) checked = { ok: false, errors: remaining.map((r) => r.message) };
      }
    }
  }

  if (!checked.ok || !checked.value) {
    const reason = checked.errors[0] ?? 'Current custom formations do not satisfy the new objective.';
    const allLost = collectAllLostEdits(state, diff);
    if (!allLost.length) {
      return invalidOutcome(state, request, controlId, 'Cannot change objective', [reason]);
    }
    const pending: PendingSetupChange = {
      request,
      controlId,
      title: `Switch objective to ${formatModeLabel(board, nextMode)}?`,
      summary: `${reason} Confirming resets custom edits to starting positions for this objective.`,
      lostEdits: allLost,
      nextSelection,
      nextBaseline,
      nextDraft: structuredClone(nextBaseline),
      canConfirm: true,
      validationErrors: checked.errors,
    };
    return { status: 'confirm-required', state: { ...state, pending }, pending };
  }

  candidate = checked.value;
  if (lostEdits.length > 0) {
    const keptCount = diff.edited.filter((e) => !resetIds.has(e.id)).length;
    const keptPinned = diff.edited.filter((e) => !resetIds.has(e.id) && e.pinned).length;
    const preservedSummary = keptCount
      ? `Your other ${keptCount} edited ${keptCount === 1 ? 'group' : 'groups'}${keptPinned ? ` (${keptPinned} pinned)` : ''} will be kept.`
      : undefined;
    const pending: PendingSetupChange = {
      request,
      controlId,
      title: `Switch objective to ${formatModeLabel(board, nextMode)}?`,
      summary:
        lostEdits.length === 1
          ? '1 edit conflicts with this objective and would be reset.'
          : `${lostEdits.length} edits conflict with this objective and would be reset.`,
      lostEdits,
      preservedSummary,
      nextSelection,
      nextBaseline,
      nextDraft: candidate,
      canConfirm: true,
      validationErrors: [],
    };
    return { status: 'confirm-required', state: { ...state, pending }, pending };
  }

  const nextDiff = diffDraftAgainstBaseline(nextBaseline, candidate);
  const nextState: SetupTransactionState = {
    selection: nextSelection,
    baseline: nextBaseline,
    draft: candidate,
    editedFormationIds: nextDiff.editedIds,
    removedFormationIds: nextDiff.removedIds,
    pending: null,
    history: makeHistoryEntry(state.history, 'mode', nextSelection, nextDiff),
    available: true,
  };
  return {
    status: 'applied',
    state: nextState,
    preservedIds: nextDiff.editedIds,
    preservedPinnedCount: nextDiff.pinnedIds.length,
  };
}

function applyGeneralChange(
  state: SetupTransactionState,
  nextGenerals: [GeneralMode, GeneralMode],
  controlId: SetupControlId,
  request: SetupChangeRequest,
  options: SetupTransactionOptions,
): SetupChangeOutcome {
  if (
    state.selection.generals[0] === nextGenerals[0] &&
    state.selection.generals[1] === nextGenerals[1]
  ) {
    return { status: 'noop', state: { ...state, pending: null } };
  }
  const nextSelection: SetupSelection = {
    ...state.selection,
    generals: [nextGenerals[0], nextGenerals[1]],
  };
  const built = buildCleanScenario(nextSelection, options);
  if (!built.ok) {
    return invalidOutcome(state, request, controlId, 'Cannot change general', built.errors);
  }
  const nextBaseline = built.scenario;
  const candidate = structuredClone(state.draft);
  if (candidate.mission) {
    const customCommandRules =
      state.draft.mission?.commandRules !== state.baseline.mission?.commandRules;
    if (!customCommandRules) {
      if (nextBaseline.mission?.commandRules) {
        candidate.mission.commandRules = nextBaseline.mission.commandRules;
      } else {
        delete candidate.mission.commandRules;
      }
    }
    setGenerals(candidate.mission, nextGenerals[0], nextGenerals[1]);
  }
  const checked = validateScenario(candidate);
  if (!checked.ok || !checked.value) {
    return invalidOutcome(state, request, controlId, 'Cannot change general', checked.errors);
  }
  const nextDiff = diffDraftAgainstBaseline(nextBaseline, checked.value);
  const nextState: SetupTransactionState = {
    selection: nextSelection,
    baseline: nextBaseline,
    draft: checked.value,
    editedFormationIds: nextDiff.editedIds,
    removedFormationIds: nextDiff.removedIds,
    pending: null,
    history: makeHistoryEntry(state.history, request.kind, nextSelection, nextDiff),
    available: true,
  };
  return {
    status: 'applied',
    state: nextState,
    preservedIds: nextDiff.editedIds,
    preservedPinnedCount: nextDiff.pinnedIds.length,
  };
}

function applyMapChange(
  state: SetupTransactionState,
  nextMap: string,
  controlId: SetupControlId,
  request: SetupChangeRequest,
  options: SetupTransactionOptions,
): SetupChangeOutcome {
  if (state.selection.map === nextMap) {
    return { status: 'noop', state: { ...state, pending: null } };
  }
  const nextBoard = findBoard(nextMap);
  if (!nextBoard) {
    return invalidOutcome(state, request, controlId, 'Cannot change map', [`Unknown map "${nextMap}".`]);
  }
  const nextSelection = defaultSelectionForBoard(nextBoard.id, options, state.selection.role);
  const built = buildCleanScenario(nextSelection, options);
  if (!built.ok) {
    return invalidOutcome(state, request, controlId, 'Cannot change map', built.errors);
  }
  const nextBaseline = built.scenario;
  const diff = diffDraftAgainstBaseline(state.baseline, state.draft);
  const lostEdits = collectAllLostEdits(state, diff);
  if (lostEdits.length > 0) {
    const currentBoard = findBoard(state.selection.map);
    const pending: PendingSetupChange = {
      request,
      controlId,
      title: `Switch map to ${nextBoard.name}?`,
      summary: `Changing from ${currentBoard?.name ?? state.selection.map} to ${nextBoard.name} will discard ${lostEdits.length} custom ${lostEdits.length === 1 ? 'edit' : 'edits'}.`,
      lostEdits,
      nextSelection,
      nextBaseline,
      nextDraft: structuredClone(nextBaseline),
      canConfirm: true,
      validationErrors: [],
    };
    return { status: 'confirm-required', state: { ...state, pending }, pending };
  }

  const nextDiff = diffDraftAgainstBaseline(nextBaseline, nextBaseline);
  const nextState: SetupTransactionState = {
    selection: nextSelection,
    baseline: nextBaseline,
    draft: structuredClone(nextBaseline),
    editedFormationIds: [],
    removedFormationIds: [],
    pending: null,
    history: makeHistoryEntry(state.history, 'map', nextSelection, nextDiff),
    available: true,
  };
  return { status: 'applied', state: nextState, preservedIds: [], preservedPinnedCount: 0 };
}

function applyResetSides(
  state: SetupTransactionState,
  controlId: SetupControlId,
  request: SetupChangeRequest,
  options: SetupTransactionOptions,
): SetupChangeOutcome {
  const [s0, s1] = state.selection.sides;
  const defaultA = s0 === 'default' && !hasSavedRoster(state.draft, 0);
  const defaultB = s1 === 'default' && !hasSavedRoster(state.draft, 1);
  if (defaultA && defaultB) {
    return { status: 'noop', state: { ...state, pending: null } };
  }
  // If only one side is non-default, resetting sides only touches that side so the other side stays intact!
  if (defaultA && !defaultB) {
    return applySideChange(state, 1, 'default', controlId, request, options);
  }
  if (defaultB && !defaultA) {
    return applySideChange(state, 0, 'default', controlId, request, options);
  }

  const board = findBoard(state.selection.map);
  if (!board) {
    return invalidOutcome(state, request, controlId, 'Cannot reset sides', ['Current board is unavailable.']);
  }
  const nextSides: Sides = ['default', 'default'];
  const availableModes = modeOptions(board, setupSides(board, nextSides));
  const nextMode: GameMode = availableModes.has(state.selection.mode) ? state.selection.mode : 'deathmatch';
  const nextSelection: SetupSelection = { ...state.selection, sides: nextSides, mode: nextMode };
  const built = buildCleanScenario(nextSelection, options);
  if (!built.ok) {
    return invalidOutcome(state, request, controlId, 'Cannot reset sides', built.errors);
  }
  const nextBaseline = built.scenario;
  const diff = diffDraftAgainstBaseline(state.baseline, state.draft);

  const lostEdits: LostEditItem[] = [];
  for (const item of diff.edited) lostEdits.push(formationSummaryToLostItem(item));
  for (const item of diff.removed) lostEdits.push(formationSummaryToLostItem(item));
  for (const side of [0, 1] as const) {
    if (diff.armyEdited[side]) {
      lostEdits.push({
        scope: 'army',
        side,
        label: `${SIDE_LABELS[side]} · ${state.draft.armies[side].name}`,
        detail: 'custom army name, faction, or colors',
      });
    }
  }
  const nextDraft = structuredClone(nextBaseline);
  applyScenarioMetaPreservation(nextDraft, state, nextBaseline, diff, true, nextMode === state.selection.mode, true);
  const orders = partitionOrders(state.draft.mission?.orders ?? [], nextDraft.formations, nextDraft.mission);
  if (nextDraft.mission) nextDraft.mission.orders = orders.kept;
  if (orders.dropped.length) {
    lostEdits.push({
      scope: 'orders',
      label: `${orders.dropped.length} dated ${orders.dropped.length === 1 ? 'order' : 'orders'}`,
      detail: orders.reason || 'references replaced groups',
    });
  }
  const checked = validateScenario(nextDraft);
  const finalDraft = checked.ok && checked.value ? checked.value : structuredClone(nextBaseline);

  if (lostEdits.length > 0) {
    const pending: PendingSetupChange = {
      request,
      controlId,
      title: 'Reset both sides to default?',
      summary: `Resetting both sides will replace ${lostEdits.length} custom ${lostEdits.length === 1 ? 'edit' : 'edits'}.`,
      lostEdits,
      nextSelection,
      nextBaseline,
      nextDraft: finalDraft,
      canConfirm: true,
      validationErrors: [],
    };
    return { status: 'confirm-required', state: { ...state, pending }, pending };
  }

  const nextDiff = diffDraftAgainstBaseline(nextBaseline, finalDraft);
  const nextState: SetupTransactionState = {
    selection: nextSelection,
    baseline: nextBaseline,
    draft: finalDraft,
    editedFormationIds: nextDiff.editedIds,
    removedFormationIds: nextDiff.removedIds,
    pending: null,
    history: makeHistoryEntry(state.history, 'reset-sides', nextSelection, nextDiff),
    available: true,
  };
  return { status: 'applied', state: nextState, preservedIds: [], preservedPinnedCount: 0 };
}

export function createSetupTransactionState(
  boardId = firstBoard,
  options: SetupTransactionOptions = {},
  role: SetupRole = 'watch',
  historyKind: 'init' | 'fresh-start' = 'init',
): SetupTransactionState {
  const selection = defaultSelectionForBoard(boardId, options, role);
  const built = buildCleanScenario(selection, options);
  if (!built.ok) {
    throw new Error(built.errors.join(' '));
  }
  const baseline = built.scenario;
  const draft = structuredClone(baseline);
  const diff = diffDraftAgainstBaseline(baseline, draft);
  return {
    selection,
    baseline,
    draft,
    editedFormationIds: [],
    removedFormationIds: [],
    pending: null,
    history: makeHistoryEntry([], historyKind, selection, diff),
    available: true,
  };
}

export function resetToFreshStart(
  boardId = firstBoard,
  options: SetupTransactionOptions = {},
): SetupTransactionState {
  return createSetupTransactionState(boardId, options, 'watch', 'fresh-start');
}

export function requestSetupChange(
  state: SetupTransactionState,
  request: SetupChangeRequest,
  options: SetupTransactionOptions = {},
): SetupChangeOutcome {
  switch (request.kind) {
    case 'map':
      return applyMapChange(state, request.map, request.controlId ?? 'map', request, options);
    case 'side':
      return applySideChange(
        state,
        request.side,
        request.roster,
        request.controlId ?? (request.side === 0 ? 'side0' : 'side1'),
        request,
        options,
      );
    case 'reset-sides':
      return applyResetSides(state, request.controlId ?? 'reset', request, options);
    case 'general': {
      const nextGenerals: [GeneralMode, GeneralMode] = [
        state.selection.generals[0],
        state.selection.generals[1],
      ];
      nextGenerals[request.side] = request.general;
      return applyGeneralChange(
        state,
        nextGenerals,
        request.controlId ?? (request.side === 0 ? 'general0' : 'general1'),
        request,
        options,
      );
    }
    case 'swap-generals':
      return applyGeneralChange(
        state,
        [state.selection.generals[1], state.selection.generals[0]],
        request.controlId ?? 'swap',
        request,
        options,
      );
    case 'mode':
      return applyModeChange(state, request.mode, request.controlId ?? 'mode', request, options);
    case 'role': {
      if (state.selection.role === request.role) {
        return { status: 'noop', state: { ...state, pending: null } };
      }
      const nextSelection: SetupSelection = { ...state.selection, role: request.role };
      const diff = diffDraftAgainstBaseline(state.baseline, state.draft);
      return {
        status: 'applied',
        state: {
          ...state,
          selection: nextSelection,
          pending: null,
          history: makeHistoryEntry(state.history, 'role', nextSelection, diff),
        },
        preservedIds: diff.editedIds,
        preservedPinnedCount: diff.pinnedIds.length,
      };
    }
  }
}

export function confirmPendingSetupChange(state: SetupTransactionState): SetupChangeOutcome {
  const pending = state.pending;
  if (!pending || !pending.canConfirm) {
    return { status: 'noop', state: { ...state, pending: null } };
  }
  const checked = validateScenario(pending.nextDraft);
  if (!checked.ok || !checked.value) {
    return {
      status: 'invalid',
      state: { ...state, pending: { ...pending, canConfirm: false, validationErrors: checked.errors } },
      errors: checked.errors,
      pending: { ...pending, canConfirm: false, validationErrors: checked.errors },
    };
  }
  const nextDraft = checked.value;
  const nextDiff = diffDraftAgainstBaseline(pending.nextBaseline, nextDraft);
  const nextState: SetupTransactionState = {
    selection: structuredClone(pending.nextSelection),
    baseline: structuredClone(pending.nextBaseline),
    draft: nextDraft,
    editedFormationIds: nextDiff.editedIds,
    removedFormationIds: nextDiff.removedIds,
    pending: null,
    history: makeHistoryEntry(state.history, pending.request.kind, pending.nextSelection, nextDiff),
    available: true,
  };
  return {
    status: 'applied',
    state: nextState,
    preservedIds: nextDiff.editedIds,
    preservedPinnedCount: nextDiff.pinnedIds.length,
  };
}

/** Cancelling an invalid or conflicting change retains draft, controls, pins, history and setup availability. */
export function cancelPendingSetupChange(state: SetupTransactionState): SetupTransactionState {
  if (!state.pending) return state;
  return { ...state, pending: null };
}

export function commitDeploymentDraft(
  state: SetupTransactionState,
  committed: ScenarioV1,
): { ok: true; state: SetupTransactionState } | { ok: false; errors: string[]; state: SetupTransactionState } {
  const checked = validateScenario(committed);
  if (!checked.ok || !checked.value) {
    return { ok: false, errors: checked.errors, state };
  }
  const nextDraft = checked.value;
  if (JSON.stringify(nextDraft) === JSON.stringify(state.draft)) {
    return { ok: true, state: { ...state, pending: null } };
  }
  const nextDiff = diffDraftAgainstBaseline(state.baseline, nextDraft);
  return {
    ok: true,
    state: {
      ...state,
      draft: nextDraft,
      editedFormationIds: nextDiff.editedIds,
      removedFormationIds: nextDiff.removedIds,
      pending: null,
      history: makeHistoryEntry(state.history, 'deploy', state.selection, nextDiff),
      available: true,
    },
  };
}

/** Hydrate edits made in Customize (formations, pins, armies, generals, rules, seed, assumptions, commanders)
 * back into the launcher transaction without dropping prior Deploy edits or mislabeling the controls. */
export function syncFromCustomizedScenario(
  state: SetupTransactionState,
  liveScenario: ScenarioV1,
  options: SetupTransactionOptions = {},
): CustomizeSyncResult {
  const checked = validateScenario(liveScenario);
  if (!checked.ok || !checked.value) {
    return { synced: false, state, reason: checked.errors[0] ?? 'Invalid scenario.' };
  }
  const live = checked.value;
  if (!live.mission || live.mission.engine !== 'command-v1') {
    return {
      synced: false,
      state,
      reason: 'Current battle does not use the launcher command rules.',
    };
  }
  const board = findBoard(state.selection.map);
  if (!board) {
    return { synced: false, state, reason: 'Current launcher board is unavailable.' };
  }

  const nextGenerals: [GeneralMode, GeneralMode] = [
    live.mission.generals?.[0] ?? 'legacy',
    live.mission.generals?.[1] ?? 'legacy',
  ];
  let nextMode: GameMode = state.selection.mode;
  const availableModes = modeOptions(board, setupSides(board, state.selection.sides));
  const boardDefaultKind = boardTemplate(board).mission?.kind;
  if (live.mission.kind !== state.draft.mission?.kind) {
    if (availableModes.has(live.mission.kind)) {
      nextMode = live.mission.kind;
    } else if (live.mission.kind === boardDefaultKind && availableModes.has('authored')) {
      nextMode = 'authored';
    }
  }

  const nextSelection: SetupSelection = {
    ...state.selection,
    mode: nextMode,
    generals: nextGenerals,
  };
  let nextBaseline = state.baseline;
  if (
    nextSelection.mode !== state.selection.mode ||
    nextSelection.generals[0] !== state.selection.generals[0] ||
    nextSelection.generals[1] !== state.selection.generals[1]
  ) {
    const built = buildCleanScenario(nextSelection, options);
    if (built.ok) nextBaseline = built.scenario;
  }

  const nextDiff = diffDraftAgainstBaseline(nextBaseline, live);
  return {
    synced: true,
    state: {
      ...state,
      selection: nextSelection,
      baseline: nextBaseline,
      draft: live,
      editedFormationIds: nextDiff.editedIds,
      removedFormationIds: nextDiff.removedIds,
      pending: null,
      history: makeHistoryEntry(state.history, 'customize-sync', nextSelection, nextDiff),
      available: true,
    },
  };
}
