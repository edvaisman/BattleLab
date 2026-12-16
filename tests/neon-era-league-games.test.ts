import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  applyDesign,
  getDefaultScenario,
  parseLibrary,
  parseScenarioJson,
  serializeScenario,
  validateScenario,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';

describe('Issue #33 Era Pack: Classical Mediterranean · Games of the League', () => {
  it('parses all 3 V1 reusable company designs and transplants them cleanly onto an unrelated scenario', () => {
    const raw = readFileSync('content/designs/neon/league-games.battlelab-designs.json', 'utf8');
    const designs = parseLibrary(raw);
    expect(designs).toHaveLength(3);
    const names = new Set(designs.map((d) => d.formation.name));
    expect(names.size).toBe(3);

    const base = getDefaultScenario();
    for (const design of designs) {
      const applied = applyDesign(base, 0, design, 'all');
      expect(applied.errors).toEqual([]);
      expect(applied.value).toBeDefined();
      expect(applied.value!.formations[0].id).toBe(base.formations[0].id);
      const sim = new BattleSimulation(applied.value!, false);
      sim.step();
      expect(sim.agentCount).toBeGreaterThan(0);
    }
  });

  it('validates the V3 scenario, runs headlessly to a legitimate conclusion, and replays bit-identically', () => {
    const raw = readFileSync('content/scenarios/neon/league_games.battlelab.json', 'utf8');
    const parsed = parseScenarioJson(raw);
    expect(parsed.errors).toEqual([]);
    expect(parsed.value).toBeDefined();
    const scenario = parsed.value!;
    expect(scenario.id).toBe('neon_league_games');
    expect(scenario.mission?.engine).toBe('command-v1');
    expect(validateScenario(scenario).errors).toEqual([]);
    expect(parseScenarioJson(serializeScenario(scenario)).value).toEqual(scenario);

    const sim1 = new BattleSimulation(scenario, false);
    const totalPeople = sim1.agentCount;
    expect(totalPeople).toBeGreaterThan(0);
    const maxTicks = (scenario.mission!.seconds + 5) * 20;
    while (sim1.winnerArmyId < 0 && sim1.tick < maxTicks) {
      sim1.step();
    }
    expect(sim1.winnerArmyId).toBeGreaterThanOrEqual(0);
    const finishTick = sim1.tick;
    const digest1 = sim1.getStateDigest();

    const sim2 = new BattleSimulation(scenario, false);
    while (sim2.tick < finishTick) sim2.step();
    expect(sim2.winnerArmyId).toBe(sim1.winnerArmyId);
    expect(sim2.getStateDigest()).toBe(digest1);
  });
});
