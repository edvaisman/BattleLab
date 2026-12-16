import { expect, it } from 'vitest';
import { BattleSimulation } from '@battlelab/simulation-core';
import { parseScenarioJson, serializeScenario } from '@battlelab/scenario-schema';
import { rallyReport, standingSummary, sideReport } from '../apps/web/src/rallyReport.js';
import { boards, newGame } from '../apps/web/src/battleSetup.js';
import { fairGeneralView, generalView } from '../packages/simulation-core/src/v3/generalView.js';
import { MEMORY_TICKS } from '../packages/simulation-core/src/v3/knowledge.js';

it('uses only delivered, unexpired evidence for reports, even when the old location is now empty', () => {
  const game = newGame(boards[0], ['default', 'default'], 'deathmatch');
  const w = new BattleSimulation(game, false);
  for (let i = 0; i < 40; i++) w.step();
  const state = w.mission!.current;
  const f = w.formations.find((g) => g.armyId === 1)!;
  const observer = w.formations.find((g) => g.armyId === 0)!;
  const prior = {
    army: 0 as const,
    source: observer.index,
    post: 0,
    x: f.centroidX,
    z: f.centroidZ,
    tick: 20,
    received: 40,
    front: { x: f.centroidX, z: f.centroidZ, span: 9, facing: 0, engaged: true },
  };
  state.reports[0] = null;
  state.pendingReports[0] = prior;
  state.groups[observer.index].contact = {
    group: f.index,
    tick: 20,
    x: prior.x,
    z: prior.z,
    seen: true,
    signal: true,
  };
  expect(fairGeneralView(w, 0).groups.some((g) => g.relation === 'other')).toBe(false);
  state.reports[0] = prior;
  const known = fairGeneralView(w, 0);
  expect(known.groups.filter((g) => g.relation === 'other')).toHaveLength(1);
  const full = generalView(w, 0);
  f.centroidX += 80;
  f.aliveCount = 0;
  expect(generalView(w, 0)).not.toEqual(full);
  expect(fairGeneralView(w, 0)).toEqual(known);
  prior.tick = w.tick - MEMORY_TICKS;
  expect(fairGeneralView(w, 0).groups.some((g) => g.relation === 'other')).toBe(false);
});

it.each(['deathmatch', 'occupation'] as const)(
  'dispatches real orders and honors human locks in %s',
  (mode) => {
    const game = newGame(boards[0], ['default', 'default'], mode === 'occupation' ? 'authored' : mode);
    expect(game.mission!.kind).toBe(mode);
    game.mission!.generals = ['full-board', 'fair'];
    const parsed = parseScenarioJson(serializeScenario(game));
    expect(parsed.ok).toBe(true);
    const w = new BattleSimulation(parsed.value!, false);
    const state = w.mission!.current;
    const index = w.formations.find((f) => f.armyId === 0)!.index;
    expect(w.mission!.queue(w, index, 'hold')).toBe(true);
    for (let i = 0; i < 540 && w.winnerArmyId < 0; i++) w.step();
    const hq = state.generalDecision!;
    expect(hq.sides.map((a) => a.vision)).toEqual(['full-board', 'fair-reports']);
    expect(hq.sides.every((a) => a.reviewCount >= 2 && Number.isFinite(a.chosenScore))).toBe(true);
    expect(state.groups[index].lock).toBe('hold');
    expect(hq.sides[0].recipients.some((r) => r.accepted && r.groupIndex === index)).toBe(false);
    if (mode === 'deathmatch') {
      expect(state.score.zones).toEqual([]);
      expect(hq.sides[0].replanCount).toBeGreaterThan(0);
      expect(state.groups.some((g, i) => i !== index && g.reassignments > 0)).toBe(true);
    } else expect(state.score.zones.every((z) => !!z.ward)).toBe(true);
  },
  30000,
);

// Real play, no injected losses, altered morale, or forced state transitions.
// Count an action only if it happens *after* this particular return and before
// the next break. A changed status alone is not a useful return.
it('returns groups on both sides to active play after natural retreats', () => {
  const w = new BattleSimulation(newGame(boards[0], ['default', 'default'], 'deathmatch'), false);
  const state = w.mission!.current;
  const pending = new Map<number, number>();
  const names = w.scenario.armies.map((a) => a.name);
  let sawRanks = false;
  expect(rallyReport(state, names)).toBe('');
  expect(standingSummary(state)).toContain('active');
  const back = [0, 0],
    acted = [0, 0];
  while (w.tick < 6000 && w.winnerArmyId < 0) {
    w.step();
    for (const f of w.formations) {
      const g = state.groups[f.index];
      const r = g.rally!;
      const actions = g.stats.close + g.stats.spent;
      if (r.reformedAt === w.tick && !sawRanks) {
        const army = w.getArmySummaries()[f.armyId];
        expect(rallyReport(state, names)).toContain('re-forming');
        expect(sideReport(w, army)).toContain(state.score.present[f.armyId] + ' active, ');
        expect(sideReport(w, army)).toContain('re-forming');
        sawRanks = true;
      }
      if (r.rejoinedAt === w.tick) {
        expect(r.recoverAt).toBeGreaterThan(r.brokenAt);
        expect(r.reformedAt).toBeGreaterThan(r.recoverAt);
        expect(r.rejoinedAt).toBeGreaterThan(r.reformedAt);
        expect(r.phase).toBe('none');
        expect(f.isRouting).toBe(false);
        expect(f.aliveCount).toBeGreaterThan(0);
        back[f.armyId]++;
        pending.set(f.index, actions);
      } else if (r.phase !== 'none' || !f.aliveCount) {
        pending.delete(f.index);
      } else if (actions > (pending.get(f.index) ?? Infinity)) {
        acted[f.armyId]++;
        pending.delete(f.index);
      }
    }
  }
  expect(state.score.reason).toBe('last-standing');
  expect(sawRanks).toBe(true);
  expect(rallyReport(state, names)).toContain('returns from');
  expect(back).toEqual(state.rallyCounts!.returned);
  expect(acted[0]).toBeGreaterThan(0);
  expect(acted[1]).toBeGreaterThan(0);
}, 45000);
