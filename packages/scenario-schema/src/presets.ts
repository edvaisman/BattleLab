import type { ScenarioV1 } from './types.js';
import cannae_inspired from '../../../content/scenarios/cannae_inspired.battlelab.json' with { type: 'json' };
import granicus_river from '../../../content/scenarios/granicus_river.battlelab.json' with { type: 'json' };
import hilltop_siege from '../../../content/scenarios/hilltop_siege.battlelab.json' with { type: 'json' };
import siege_10k from '../../../content/scenarios/siege_10k.battlelab.json' with { type: 'json' };
import teutoburg_ambush from '../../../content/scenarios/teutoburg_ambush.battlelab.json' with { type: 'json' };
import benchmark_10k from '../../../content/scenarios/benchmark_10k.battlelab.json' with { type: 'json' };
import era_encounter from '../../../content/scenarios/era_encounter.battlelab.json' with { type: 'json' };
import bronze_encounter from '../../../content/scenarios/bronze_encounter.battlelab.json' with { type: 'json' };
import han_exercise from '../../../content/scenarios/han_exercise.battlelab.json' with { type: 'json' };
import modern_arena from '../../../content/scenarios/modern_arena.battlelab.json' with { type: 'json' };

export const SCENARIO_PRESETS = [
  cannae_inspired,
  granicus_river,
  hilltop_siege,
  teutoburg_ambush,
  benchmark_10k,
  era_encounter,
  bronze_encounter,
  han_exercise,
  modern_arena,
  siege_10k,
] as ScenarioV1[];

export function getPresetById(id: string): ScenarioV1 | undefined {
  const found = SCENARIO_PRESETS.find((s) => s.id === id);
  return found ? structuredClone(found) : undefined;
}

export function getDefaultScenario(): ScenarioV1 {
  return structuredClone(SCENARIO_PRESETS[0]);
}
