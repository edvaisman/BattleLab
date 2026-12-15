import { createHash } from 'node:crypto';
import { parseScenarioJson, serializeScenario, type ScenarioV1 } from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { releaseRows } from '../analysis.js';
import { design, fronts, key, prepare, seedSet, type ReleaseResult } from '../release.js';

export function checkStart(scenario: ScenarioV1, row: ReleaseResult) {
  const id = key(row);
  if (row.front !== 'intact') throw Error('Only the intact front is portable');
  const imported = parseScenarioJson(serializeScenario({ ...scenario, seed: row.seed }));
  if (!imported.ok || !imported.value) throw Error('Invalid V2.1 export ' + id);
  const start = new BattleSimulation(imported.value, false);
  // Match the same input fingerprint used by the frozen release recorder.
  const input = createHash('sha256')
    .update(JSON.stringify(start.scenario))
    .update(new Uint8Array(start.terrain.heights.buffer))
    .update(new Uint8Array(start.kinematicsA.buffer))
    .digest('hex')
    .slice(0, 20);
  if (input !== row.input) throw Error('Export changed starting layout ' + id);
}

// The regular import format records the starting scenario. Open segments
// applied after deployment belong to the experiment and cannot be exported.
export function inspectStarts(rows: ReleaseResult[], n = 64) {
  const ordered = releaseRows(rows, n);
  const lookup = new Map(ordered.map((row) => [key(row), row]));
  const draws = seedSet(n);
  const profiles = design([]).filter((j) => j.front === 'intact');
  return profiles.map((profile) => {
    const scenario = prepare(profile).scenario;
    const trials = [profile.seed, ...draws].map((seed) => {
      checkStart(scenario, lookup.get(key({ ...profile, seed }))!);
      const outcomes = fronts.map((front) => {
        const row = lookup.get(key({ ...profile, seed, front }))!;
        return {
          winner: row.winner,
          ticks: row.ticks,
          entry: row.entry,
          peakInside: row.peakInside,
          active: row.sides.map((s) => s[0]),
          hud: row.hud,
        };
      });
      return { seed, outcomes };
    });
    return { scenario, generals: profile.generals, trials };
  });
}
