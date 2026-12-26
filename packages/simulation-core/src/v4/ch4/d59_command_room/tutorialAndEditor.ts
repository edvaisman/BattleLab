/** Short 5-step guided tutorial and free battle editor for Command Room. */
import {
  contestedRidge,
  convoyLive150,
  supplyLines,
  type ArmyId,
  type ScenarioV1,
} from '@battlelab/scenario-schema';
import {
  assertValidD59Seed,
  isValidD59Seed,
  type BattleEditorConfig,
  type EditorUnitPlacement,
  type EditorValidationResult,
  type ScenarioBuildResult,
  type ScenarioPresetId,
  type TutorialState,
  type TutorialStep,
  type TutorialStepId,
} from './types.js';

export const SHORT_TUTORIAL_STEPS: readonly TutorialStep[] = [
  {
    id: 'one-tap-start',
    order: 1,
    title: 'One-Tap Start',
    instruction: 'Tap Start (or press Enter) to launch the battle in fog-of-war view.',
    targetControlId: 'one-tap-start',
  },
  {
    id: 'read-objectives',
    order: 2,
    title: 'Check Objectives',
    instruction: 'Open Objectives (O) to see zones and mission goals.',
    targetControlId: 'toggle-objectives',
  },
  {
    id: 'issue-map-order',
    order: 3,
    title: 'Issue a Map Order',
    instruction: 'Tap a friendly unit or route waypoint to dispatch a legal order.',
    targetControlId: 'map-canvas',
  },
  {
    id: 'next-decision',
    order: 4,
    title: 'Step to Next Decision',
    instruction: 'Use Next (N) or Slow (1) to advance cleanly to the next decision point.',
    targetControlId: 'next-decision',
  },
  {
    id: 'review-aar',
    order: 5,
    title: 'Review After-Action Report',
    instruction: 'Open AAR (R) to inspect survival, objectives, and equal-time comparison.',
    targetControlId: 'toggle-aar',
  },
];

export function createInitialTutorialState(active = true): TutorialState {
  return {
    active,
    skipped: false,
    completedStepIds: [],
    currentStepIndex: 0,
    currentStep: active ? SHORT_TUTORIAL_STEPS[0] : null,
    completionPct: 0,
  };
}

export function advanceTutorialState(
  state: TutorialState,
  completedStepId: TutorialStepId,
): TutorialState {
  if (state.skipped) return state;
  const completedSet = new Set<TutorialStepId>(state.completedStepIds);
  completedSet.add(completedStepId);
  const completedStepIds = SHORT_TUTORIAL_STEPS.map((s) => s.id).filter((id) =>
    completedSet.has(id),
  );
  const nextIndex = SHORT_TUTORIAL_STEPS.findIndex((s) => !completedSet.has(s.id));
  const done = nextIndex === -1;
  const completionPct = Math.round((completedStepIds.length / SHORT_TUTORIAL_STEPS.length) * 100);
  return {
    active: done ? false : state.active,
    skipped: false,
    completedStepIds,
    currentStepIndex: done ? SHORT_TUTORIAL_STEPS.length : nextIndex,
    currentStep: done ? null : SHORT_TUTORIAL_STEPS[nextIndex],
    completionPct,
  };
}

export function skipTutorialState(state: TutorialState): TutorialState {
  return {
    ...state,
    active: false,
    skipped: true,
    currentStep: null,
  };
}

export function buildPresetScenario(presetId: ScenarioPresetId, seed: number): ScenarioV1 {
  assertValidD59Seed(seed);
  switch (presetId) {
    case 'convoy-live-150':
      return convoyLive150(seed);
    case 'contested-ridge':
      return contestedRidge(seed);
    case 'supply-lines':
      return supplyLines(seed);
  }
}

export function createDefaultEditorConfig(
  presetId: ScenarioPresetId,
  seed: number,
  playerSide: ArmyId = 0,
): BattleEditorConfig {
  const scenario = buildPresetScenario(presetId, seed);
  const units: EditorUnitPlacement[] = scenario.formations.map((f) => ({
    id: f.id,
    name: f.name,
    armyId: f.armyId,
    unitClass:
      f.unitType.includes('cav') || f.unitType.includes('horse')
        ? 'cavalry'
        : f.unitType.includes('arch') || f.unitType.includes('bow')
          ? 'archers'
          : 'infantry',
    count: f.count,
    x: Number(f.x.toFixed(1)),
    z: Number(f.z.toFixed(1)),
  }));
  return {
    presetId,
    title: scenario.name,
    seed,
    playerSide,
    arenaHalfSizeM: 220,
    units,
    updatedAtTick: 0,
  };
}

export function applyEditorUnitUpdate(
  config: BattleEditorConfig,
  unitId: string,
  patch: Partial<Pick<EditorUnitPlacement, 'name' | 'count' | 'x' | 'z' | 'armyId'>>,
  currentTick = 0,
): BattleEditorConfig {
  const half = Math.max(40, config.arenaHalfSizeM);
  const units = config.units.map((u) => {
    if (u.id !== unitId) return u;
    const nextCount =
      patch.count !== undefined ? Math.max(1, Math.min(500, Math.round(patch.count))) : u.count;
    const nextX =
      patch.x !== undefined ? Math.max(-half, Math.min(half, Number(patch.x.toFixed(1)))) : u.x;
    const nextZ =
      patch.z !== undefined ? Math.max(-half, Math.min(half, Number(patch.z.toFixed(1)))) : u.z;
    return {
      ...u,
      name: patch.name !== undefined ? patch.name.trim().slice(0, 48) || u.name : u.name,
      armyId: patch.armyId ?? u.armyId,
      count: nextCount,
      x: nextX,
      z: nextZ,
    };
  });
  return {
    ...config,
    units,
    updatedAtTick: currentTick,
  };
}

export function validateEditorConfig(config: BattleEditorConfig): EditorValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!isValidD59Seed(config.seed)) {
    errors.push(`Seed ${config.seed} must be in Neon D59 partition 127000000–127999999.`);
  }
  if (!config.title.trim()) {
    errors.push('Scenario title cannot be empty.');
  }
  if (config.units.length < 2) {
    errors.push('At least 2 formations (one per army) are required.');
  }
  const army0Count = config.units.filter((u) => u.armyId === 0).length;
  const army1Count = config.units.filter((u) => u.armyId === 1).length;
  if (army0Count === 0) errors.push('Army 0 has no formations.');
  if (army1Count === 0) errors.push('Army 1 has no formations.');

  const totalSoldiers = config.units.reduce((sum, u) => sum + u.count, 0);
  if (totalSoldiers > 3000) {
    warnings.push(`Large unit total (${totalSoldiers}) may slow mobile devices.`);
  }
  for (const u of config.units) {
    if (!Number.isFinite(u.count) || u.count <= 0) {
      errors.push(`Formation ${u.id} has invalid count ${u.count}.`);
    }
    if (Math.abs(u.x) > config.arenaHalfSizeM || Math.abs(u.z) > config.arenaHalfSizeM) {
      errors.push(`Formation ${u.id} position (${u.x}, ${u.z}) exceeds arena bounds.`);
    }
  }
  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

export function buildScenarioFromEditor(config: BattleEditorConfig): ScenarioBuildResult {
  const validation = validateEditorConfig(config);
  if (!validation.valid) {
    return { scenario: buildPresetScenario(config.presetId, 127_000_000), validation };
  }
  const base = buildPresetScenario(config.presetId, config.seed);
  const unitMap = new Map(config.units.map((u) => [u.id, u]));
  const updatedFormations = base.formations.map((f) => {
    const edit = unitMap.get(f.id);
    if (!edit) return f;
    return {
      ...f,
      name: edit.name,
      armyId: edit.armyId,
      count: edit.count,
      x: edit.x,
      z: edit.z,
    };
  });
  const scenario: ScenarioV1 = {
    ...base,
    name: config.title.trim() || base.name,
    seed: config.seed,
    formations: updatedFormations,
  };
  return { scenario, validation };
}
