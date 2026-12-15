import { expect, it } from 'vitest';
import {
  capabilityCheck,
  createMission,
  createComparison,
  parseScenarioJson,
  serializeScenario,
  validateScenario,
  RULES_REVISION,
} from '@battlelab/scenario-schema';
import { BattleSimulation } from '@battlelab/simulation-core';
import { missionCard } from '@battlelab/analytics';

it('validates an authored capability list before accepting the setup', () => {
  const s = createMission('gate', { bridge: true });
  const m = s.mission!;
  m.requires = ['riders', 'crews', 'crossings'];
  expect(parseScenarioJson(serializeScenario(s)).value).toEqual(s);
  expect(capabilityCheck(s, ['orders', 'crossings', 'outriders', 'indoor']).map((c) => c.level)).toEqual([
    'implemented',
    'approximate',
    'missing',
    'unsupported',
  ]);
  m.requires = ['outriders', 'gates', 'passengers'];
  const e = validateScenario(s);
  expect(e.ok).toBe(false);
  expect(e.errors).toHaveLength(3);
  expect(e.errors.join('/')).toMatch(/Mounted marker/);
  for (const value of [
    { requires: ['unavailable'] },
    { requires: ['orders', 'orders'] },
    { requires: 'riders' },
    { requires: ['__proto__'] },
    { requires: [null] },
    { revision: RULES_REVISION + 1 },
    { revision: 5.5 },
    { revision: 3 },
    { revision: '6' },
    { authored: '2026-02-29' },
  ]) {
    expect(validateScenario({ ...s, mission: { ...m, requires: [], ...value } }).ok).toBe(false);
  }
  delete m.requires;
  for (const revision of [4, 5, 6]) {
    m.revision = revision;
    const prior = validateScenario(s).value!;
    expect(prior.mission!.revision).toBe(revision);
    expect(missionCard(new BattleSimulation(prior, false)).limits[0]).toMatch(/earlier playtest/);
  }
  delete m.revision;
  delete m.authored;
  expect(validateScenario(s).ok).toBe(true);
  expect(missionCard(new BattleSimulation(s, false)).limits[0]).toMatch(/earlier playtest/);
});
it('reconciles every roster member and assignment with the initialized world without reading a later balance', () => {
  for (const s of [
    createMission('court'),
    createMission('junction'),
    createComparison('district', 'traffic'),
    createComparison('grand', 'commanders'),
  ]) {
    const w = new BattleSimulation(s, false),
      card = missionCard(w),
      state = w.mission!.current;
    expect(card.teams.map((a) => a.people)).toEqual(state.initial);
    expect(card.roster.map((g) => g.tokensPerPerson * g.count)).toEqual(state.groups.map((g) => g.tokens));
    const slots = card.roster.flatMap((g) => g.carts.flatMap((c) => Object.values(c)));
    expect(new Set(slots).size).toBe(slots.length);
    expect(slots).toHaveLength(state.groups.reduce((n, g) => n + 4 * g.crews.length, 0));
    expect(card.teams.reduce((n, g) => n + g.carts, 0) * 4).toBe(slots.length);
    for (const [i, g] of card.roster.entries()) {
      expect(g.first).toBe(w.formations[i].startAgentIdx);
      expect(g.last).toBe(g.first + w.formations[i].initialCount - 1);
      expect(g.start.initiallyReleased).toBe(state.groups[i].released);
      expect(g.guard).toBe(state.groups[i].profile.panel);
    }
    w.step();
    expect(missionCard(w)).toEqual(card);
    card.goals.orders.length = 0;
    expect(w.mission!.spec.orders).toEqual(s.mission!.orders);
  }
}, 15000);
it('can represent a depleted starting stock without pretending that a crew has replenishment', () => {
  const s = createMission('district');
  s.mission!.stock = 0;
  const card = missionCard(new BattleSimulation(s, false));
  expect(card.teams.map((t) => t.tokens)).toEqual([0, 0]);
  expect(card.limits.join(' ')).toMatch(/empty/);
  expect(card.teams.map((t) => t.carts)).toEqual([36, 24]);
  expect(
    capabilityCheck(createComparison('district', 'foot'), ['crews', 'passengers']).map((e) => e.level),
  ).toEqual(['missing', 'missing']);
});
