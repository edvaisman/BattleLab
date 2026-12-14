import type { ArmyConfig, FormationPlacement, ScenarioV1 } from './types.js';
import { getDefaultScenario } from './presets.js';
import { MAX_JSON_BYTES, validateScenario } from './validation.js';

export interface Design {
  army: ArmyConfig;
  formation: FormationPlacement;
}
export type DesignPart = 'all' | 'unit' | 'army' | 'layout';
export function designOf(scenario: ScenarioV1, index: number): Design {
  const formation = scenario.formations[index];
  return {
    army: { ...scenario.armies[formation.armyId], id: 0 },
    formation: { ...formation, id: 'template', armyId: 0, x: 0, z: 0, facing: 0 },
  };
}
export function parseLibrary(text: string): Design[] {
  if (text.length > MAX_JSON_BYTES || new TextEncoder().encode(text).length > MAX_JSON_BYTES)
    throw Error('Library exceeds 256 KiB');
  const root = JSON.parse(text);
  if (
    root?.version !== 1 ||
    Object.keys(root).length !== 2 ||
    !Array.isArray(root.designs) ||
    root.designs.length > 64
  )
    throw Error('Expected a version 1 library with up to 64 designs');
  const base = getDefaultScenario();
  return root.designs.map((entry: Design) => {
    if (!entry?.army || !entry?.formation || Object.keys(entry).length !== 2)
      throw Error('Incomplete design');
    const result = validateScenario({
      ...base,
      armies: [entry.army, base.armies[1]],
      formations: [entry.formation, base.formations.find((f) => f.armyId === 1)],
    });
    if (!result.ok || !result.value) throw Error(result.errors[0]);
    return designOf(result.value, 0);
  });
}
export function applyDesign(scenario: ScenarioV1, index: number, design: Design, part: DesignPart) {
  const next = structuredClone(scenario);
  const f = next.formations[index],
    from = design.formation;
  if (part === 'all' || part === 'army') next.armies[f.armyId] = { ...design.army, id: f.armyId };
  if (part === 'all' || part === 'unit')
    Object.assign(f, { name: from.name, unitType: from.unitType, tempo: from.tempo, model: from.model });
  if (part === 'all' || part === 'layout')
    Object.assign(f, { count: from.count, shape: from.shape, stance: from.stance, spacing: from.spacing });
  return validateScenario(next);
}
